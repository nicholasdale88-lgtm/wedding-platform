import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEXT_COST_NOTE, TEXT_CREDIT_ALL_IN, TEXT_RATE, textCreditsCents, textCreditsForGuests, textServiceFee } from '@wp/shared';
import type { Env } from '../src/env';
import { engineDeps } from '../src/env';
import { createApp } from '../src/index';
import { smsAccountFor } from '../src/lib/smsAccount';
import { testD1 } from './support/d1';

/**
 * Texts are paid for by the couple: they buy exactly the credits they need by card (8c a credit,
 * all-in), Stripe's webhook adds them, and with no credits nothing is texted through
 * the site's account.
 */
describe('text credits', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}, cookie = '') => app.request(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  const WHSEC = 'whsec_test_secret';
  const form = { firstName: 'Alex', partnerName: 'Sam', email: 'alex@example.com', passcode: 'long-enough-1', date: '2027-03-14', plan: 'essentials', marketing: false, website: '' };
  let stripeCalls: { url: string; body: string }[] = [];

  const signup = async () => {
    const res = await call('/a/signup', { method: 'POST', body: JSON.stringify(form), headers: { 'CF-Connecting-IP': '1.1.1.1' } });
    expect(res.status).toBe(200);
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    const { weddingId } = (await res.json()) as { weddingId: string };
    return { cookie, wid: weddingId };
  };
  const credits = async (wid: string) => (await t.db.prepare(`SELECT wallet_credits AS n FROM wedding WHERE id = ?`).bind(wid).first<{ n: number | null }>())!.n;
  const sign = async (raw: string) => {
    const ts = Math.floor(Date.now() / 1000);
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(WHSEC), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${raw}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `t=${ts},v1=${mac}`;
  };
  const paid = (id: string, wid: string, n: number, amount = textCreditsCents(n)) =>
    JSON.stringify({ id: `evt_${id}`, type: 'checkout.session.completed', data: { object: { id, payment_status: 'paid', amount_total: amount, currency: 'aud', metadata: { wedding: wid, what: 'texts', credits: String(n) } } } });
  const hook = async (raw: string) => app.request('/api/hooks/stripe', { method: 'POST', headers: { 'content-type': 'application/json', 'Stripe-Signature': await sign(raw) }, body: raw }, env, ctx);

  beforeEach(async () => {
    t = await testD1();
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', STRIPE_SECRET_KEY: 'sk_test_123', STRIPE_WEBHOOK_SECRET: WHSEC, MM_USER: 'u', MM_PASS: 'p' };
    stripeCalls = [];
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      stripeCalls.push({ url, body: String(init?.body ?? '') });
      return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    t.dispose();
  });

  it('the rate: 8c a credit all-in, no other fee; worked out from the guests', () => {
    expect(TEXT_CREDIT_ALL_IN).toBe(8);
    expect(textServiceFee(720)).toBe(0);
    expect(textCreditsCents(720)).toBe(5760);
    expect(textCreditsForGuests(120)).toBe(2040); // 13 sent + 4 back-and-forth, a guest
    expect(textCreditsForGuests(3)).toBe(125); // the smallest purchase: A$10 at the rate (Nick, 31 Dec)
    expect(TEXT_RATE.minTopUpCents).toBe(1000);
    expect(textCreditsCents(TEXT_RATE.minCredits)).toBeGreaterThanOrEqual(TEXT_RATE.minTopUpCents);
    expect(textCreditsCents(TEXT_RATE.minCredits - 1)).toBeLessThan(TEXT_RATE.minTopUpCents); // the fewest that reach it
    expect(textCreditsForGuests(7)).toBe(125); // 119: under the minimum, so the minimum
    expect(textCreditsForGuests(8)).toBe(140); // 136, rounded up to the next 10
    expect(textCreditsForGuests(101)).toBe(1720); // 1717, rounded up to the next 10
    expect(TEXT_COST_NOTE).toMatch(/back-and-forth/);
    expect(TEXT_COST_NOTE).toMatch(/not included in the plan/);
    expect(TEXT_COST_NOTE).toMatch(/at cost/);
    expect(TEXT_COST_NOTE).toMatch(/8c a credit, all-in/);
    expect(TEXT_COST_NOTE).toMatch(/no other fees/);
  });

  it('bought by card for exactly the credits needed; the webhook adds them once; then texts can go', async () => {
    const { cookie, wid } = await signup();
    // Credits can be bought on any plan, before it's paid too (the plan gate on buying them is gone).
    await t.db.prepare(`UPDATE wedding SET plan = 'free'`).run();
    expect((await call(`/a/w/${wid}/texts/checkout`, { method: 'POST', body: JSON.stringify({ credits: 720 }) }, cookie)).status).not.toBe(400);
    await t.db.prepare(`UPDATE wedding SET plan = 'essentials'`).run();
    // Out of range.
    expect((await call(`/a/w/${wid}/texts/checkout`, { method: 'POST', body: JSON.stringify({ credits: 5 }) }, cookie)).status).toBe(400);
    // The A$10 minimum (Nick, 31 Dec): 124 credits ($9.92) is under it, 125 ($10.00) is the smallest top-up.
    const short = await call(`/a/w/${wid}/texts/checkout`, { method: 'POST', body: JSON.stringify({ credits: 124 }) }, cookie);
    expect(short.status).toBe(400);
    expect(((await short.json()) as { error: { message: string } }).error.message).toMatch(/between 125 and/);
    expect((await call(`/a/w/${wid}/texts/checkout`, { method: 'POST', body: JSON.stringify({ credits: 125 }) }, cookie)).status).toBe(200);
    expect(new URLSearchParams(stripeCalls.at(-1)!.body).get('line_items[0][price_data][unit_amount]')).toBe('1000');

    const res = await call(`/a/w/${wid}/texts/checkout`, { method: 'POST', body: JSON.stringify({ credits: 720 }) }, cookie);
    expect(res.status).toBe(200);
    const sent = new URLSearchParams(stripeCalls.at(-1)!.body);
    expect(sent.get('line_items[0][price_data][unit_amount]')).toBe('5760');
    expect(sent.get('line_items[0][price_data][product_data][name]')).toMatch(/720 text credits .*no GST charged/);
    expect(sent.get('metadata[what]')).toBe('texts');
    expect(sent.get('metadata[credits]')).toBe('720');

    // No credits yet: the site's texting account isn't used for this wedding.
    expect(await smsAccountFor(env, wid)).toBeNull();
    expect(await engineDeps(env).providerFor!(wid)).toBeNull();

    // Paid: added once, however often Stripe sends it.
    expect((await hook(paid('cs_a', wid, 720))).status).toBe(200);
    expect((await hook(paid('cs_a', wid, 720))).status).toBe(200);
    expect(await credits(wid)).toBe(720);
    // Never more credits than the amount paid covers.
    await hook(paid('cs_b', wid, 20000, 100));
    expect(await credits(wid)).toBe(720);

    expect(await smsAccountFor(env, wid)).toEqual({ user: 'u', pass: 'p' });
    expect(await engineDeps(env).providerFor!(wid)).not.toBeNull();

    // The Texting screen says texts aren't included, and what's left.
    const s = (await (await call(`/a/w/${wid}/settings`, {}, cookie)).json()) as { credits: number; connected: boolean; canBuy: boolean; costNote: string };
    expect(s).toMatchObject({ credits: 720, connected: true, canBuy: true });
    expect(s.costNote).toMatch(/not included in the plan/);
  });

  it('Settings: tools start off on a new wedding; buying credits switches texts on at once, and each top-up is in the history', async () => {
    const { cookie, wid } = await signup();
    type Ov = { tools: { chosen: Record<string, boolean>; on: Record<string, boolean>; textsBought: boolean; credits: number | null } };
    const ov = async () => ((await (await call(`/a/w/${wid}/overview`, {}, cookie)).json()) as Ov).tools;
    expect(Object.values((await ov()).on).every((v) => !v)).toBe(true);
    // Switching a tool on shows it; texts switched on stay hidden until credits are bought.
    expect((await call(`/a/w/${wid}/tools`, { method: 'PUT', body: JSON.stringify({ seating: true, texts: true }) }, cookie)).status).toBe(200);
    expect((await call(`/a/w/${wid}/tools`, { method: 'PUT', body: JSON.stringify({ wallet: true }) }, cookie)).status).toBe(400);
    let tools = await ov();
    expect(tools.on).toMatchObject({ seating: true, texts: false, photos: false });
    expect(tools.chosen.texts).toBe(true);
    // Switched back off: hidden, and switched texts off; then a purchase turns texts on by itself.
    await call(`/a/w/${wid}/tools`, { method: 'PUT', body: JSON.stringify({ texts: false }) }, cookie);
    const first = paid('cs_t1', wid, 100);
    expect((await hook(first)).status).toBe(200);
    tools = await ov();
    expect(tools).toMatchObject({ textsBought: true, credits: 100 });
    expect(tools.on.texts).toBe(true);
    // A top-up adds to the balance and a second row of history.
    expect((await hook(paid('cs_t2', wid, 63))).status).toBe(200);
    expect((await ov()).credits).toBe(163);
    const h = (await (await call(`/a/w/${wid}/texts/purchases`, {}, cookie)).json()) as { purchases: { credits: number; cents: number | null }[] };
    expect(h.purchases.map((x) => x.credits).sort((a, b) => a - b)).toEqual([63, 100]);
    expect(h.purchases.find((x) => x.credits === 100)!.cents).toBe(textCreditsCents(100));
  });
});
