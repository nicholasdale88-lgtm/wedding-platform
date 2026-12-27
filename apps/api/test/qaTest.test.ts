import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import { D1SmsStore } from '../src/db/smsStore';
import { createApp } from '../src/index';
import { flush } from '../src/sms/engine';
import { sendEmail } from '../src/lib/email';
import { isTestAddress, isTestWedding } from '../src/lib/qaTest';
import { testD1 } from './support/d1';

/** YL-09: a QA test couple (an .invalid sign-in) never sends an email or a text, and is labelled TEST. */
describe('the QA test couple', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const sent: string[] = [];
  beforeEach(async () => {
    t = await testD1();
    sent.length = 0;
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', RESEND_API_KEY: 're_test', EMAIL_FROM: 'The Yes List <hello@example.com>' } as Env;
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
      sent.push(String(JSON.parse(String(init.body)).to));
      return new Response('{"id":"x"}');
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    t.dispose();
  });
  const signUp = (email: string, ip: string) =>
    app.request('/api/a/signup', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ firstName: 'Harriet TEST', partnerName: 'Theo TEST', email, passcode: 'long-enough-123', date: '2027-11-18', guests: 50 }) }, env, ctx);

  it('.invalid addresses are never emailed; a test wedding sends nothing, even to its guests', async () => {
    expect(isTestAddress('test+yl09@example.invalid')).toBe(true);
    expect(isTestAddress('someone@example.com')).toBe(false);
    const res = await signUp('test+yl09@example.invalid', '4.4.4.1');
    expect(res.status).toBe(200);
    const wid = ((await res.json()) as { weddingId: string }).weddingId;
    expect(await isTestWedding(t.db, wid)).toBe(true);
    expect(sent.filter((to) => to.endsWith('.invalid'))).toEqual([]);
    expect(await sendEmail(env, { to: 'test+yl09@example.invalid', subject: 'x', text: 'x', html: 'x' })).toBe(false);
    expect(await sendEmail(env, { weddingId: wid, to: 'a.real.guest@example.com', subject: 'x', text: 'x', html: 'x' })).toBe(false);
    expect(sent).toEqual([]);
    // A real couple is untouched.
    const real = await signUp('real.couple@example.com', '4.4.4.2');
    const rid = ((await real.json()) as { weddingId: string }).weddingId;
    expect(await isTestWedding(t.db, rid)).toBe(false);
    expect(await sendEmail(env, { weddingId: rid, to: 'a.real.guest@example.com', subject: 'x', text: 'x', html: 'x' })).toBe(true);
    // Texts: the engine stops before the provider for a test wedding.
    const store = new D1SmsStore(t.db, 'https://example.com');
    const w = (await store.wedding(wid))!;
    expect(w.qaTest).toBe(true);
    expect((await store.wedding(rid))!.qaTest).toBe(false);
    const provider = { send: vi.fn(async () => ({ ok: true as const, results: [] })) };
    const out = await flush({ store, provider, now: () => new Date(), uuid: () => crypto.randomUUID() } as never, { ...w, sender: '0400000000' });
    expect(out.stopped?.error).toMatch(/test account/);
    expect(provider.send).not.toHaveBeenCalled();
    // The overview says so (the admin labels it TEST).
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    const o = (await (await app.request(`/api/a/w/${wid}/overview`, { headers: { cookie } }, env, ctx)).json()) as { wedding: { qaTest: boolean; name1: string } };
    expect(o.wedding.qaTest).toBe(true);
    expect(o.wedding.name1).toContain('TEST');
  });
});
