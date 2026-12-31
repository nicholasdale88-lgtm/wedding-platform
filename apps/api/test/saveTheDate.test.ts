import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/** Save the date cards (send-24 item 3): switched on in Settings, then each invitation ticked off as received. */
describe('save the date cards', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let wid = '';
  const cookies: Record<string, string> = {};
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const as = (who: string, path: string, init: RequestInit = {}) =>
    app.request(`/api/a/w/${wid}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie: cookies[who] ?? '', ...init.headers } }, env, ctx);
  const login = async (email: string, passcode: string) => {
    const res = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, passcode }) }, env, ctx);
    return { cookie: (res.headers.get('set-cookie') ?? '').split(';')[0]!, body: (await res.json()) as { weddings: { id: string }[] } };
  };
  const mark = (who: string, id: string, received: unknown) => as(who, `/guests/${id}/save-the-date`, { method: 'PUT', body: JSON.stringify({ received }) });
  const guests = async () => ((await (await as('owner', '/guests')).json()) as { guests: { id: string; saveTheDateAt: string | null }[] }).guests;

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    const o = await login('owner@example.com', 'valley-2027');
    cookies.owner = o.cookie;
    wid = o.body.weddings[0]!.id;
    await t.db.prepare(`INSERT INTO user (id, email, pass_hash, created_at) VALUES ('uview', 'viewer@example.com', ?, ?)`).bind(await hashPasscode('viewer-pass-1'), new Date().toISOString()).run();
    await t.db.prepare(`INSERT INTO membership (wedding_id, user_id, role, relation) VALUES (?, 'uview', 'viewer', 'family')`).bind(wid).run();
    cookies.viewer = (await login('viewer@example.com', 'viewer-pass-1')).cookie;
  });
  afterEach(() => t.dispose());

  it('two switches tapped at the same moment both stay as tapped (nightly 31 Dec 2026)', async () => {
    const tools = async () => ((await (await as('owner', '/tools', { method: 'PUT', body: JSON.stringify({ thankYou: true }) })).json()) as { chosen: Record<string, boolean> }).chosen;
    const start = await tools();
    const rs = await Promise.all([
      as('owner', '/tools', { method: 'PUT', body: JSON.stringify({ saveTheDate: !start.saveTheDate }) }),
      as('owner', '/tools', { method: 'PUT', body: JSON.stringify({ photos: !start.photos }) }),
      as('owner', '/tools', { method: 'PUT', body: JSON.stringify({ party: !start.party }) }),
    ]);
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    const end = await tools();
    expect([end.saveTheDate, end.photos, end.party]).toEqual([!start.saveTheDate, !start.photos, !start.party]);
    expect(end.seating).toBe(start.seating);
  });

  it('a setting, then a tick for each invitation: kept with its first date, unticked, and for this wedding’s guests only', async () => {
    // The setting (Settings → What you're using).
    expect((await as('owner', '/tools', { method: 'PUT', body: JSON.stringify({ saveTheDate: true }) })).status).toBe(200);
    expect((await as('owner', '/tools', { method: 'PUT', body: JSON.stringify({ saveTheDate: 'yes' }) })).status).toBe(400);
    const list = await guests();
    expect(list.length).toBeGreaterThan(1);
    expect(list.every((g) => g.saveTheDateAt === null)).toBe(true);
    const [a, b] = list as unknown as [{ id: string }, { id: string }];
    // Ticked: the date is kept; ticked again (a double tap), the first date stays.
    const r1 = (await (await mark('owner', a.id, true)).json()) as { saveTheDateAt: string };
    expect(r1.saveTheDateAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const r2 = (await (await mark('owner', a.id, true)).json()) as { saveTheDateAt: string };
    expect(r2.saveTheDateAt).toBe(r1.saveTheDateAt);
    const after = await guests();
    expect(after.find((g) => g.id === a.id)!.saveTheDateAt).toBe(r1.saveTheDateAt);
    expect(after.find((g) => g.id === b.id)!.saveTheDateAt).toBeNull();
    // The guest's own detail carries it too.
    expect(((await (await as('owner', `/guests/${a.id}`)).json()) as { guest: { saveTheDateAt: string } }).guest.saveTheDateAt).toBe(r1.saveTheDateAt);
    // Unticked.
    expect(((await (await mark('owner', a.id, false)).json()) as { saveTheDateAt: null }).saveTheDateAt).toBeNull();
    // Refused: not true or false, a guest that isn't there, a viewer, someone signed out.
    expect((await mark('owner', a.id, 'maybe')).status).toBe(400);
    expect((await mark('owner', 'no-such-guest', true)).status).toBe(404);
    expect((await mark('viewer', b.id, true)).status).toBe(403);
    expect((await mark('nobody', b.id, true)).status).toBe(401);
    // A removed guest can't be ticked.
    await t.db.prepare(`UPDATE invitation SET deleted_at = ? WHERE id = ?`).bind(new Date().toISOString(), b.id).run();
    expect((await mark('owner', b.id, true)).status).toBe(404);
  });
});
