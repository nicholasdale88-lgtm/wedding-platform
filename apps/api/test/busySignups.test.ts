import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode, sessionId } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * Accounts and vendors when the database is busy, or two people do the same thing at once (nightly 2 Jan 2027).
 * Nobody new is told they already have an account; a "set a new passcode" link isn't used up by a save that failed,
 * and stops working once the passcode or email changes; a vendor's Booked always reaches the couple's plan.
 */
describe('accounts and vendors at a busy moment', () => {
  const SECRET = 'test-secret-for-sessions-000000';
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let ip = 0;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const send = (path: string, method: string, body?: unknown, cookie = '') =>
    app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `9.1.${++ip}.1`, ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, env, ctx);
  const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
  const json = <T>(r: Response) => r.json() as Promise<T>;
  const login = (email: string, passcode: string) => send('/a/auth/login', 'POST', { email, passcode });
  const vendor = (name: string, email: string) => ({ name, category: 'florist', region: 'sydney', regions: [], contactName: 'Jo', phone: '', website: '', instagram: '', about: '', priceFrom: 0, photos: [], email, passcode: 'long-enough-1', company: '' });
  const couple = (email: string) => ({ firstName: 'Ava', partnerName: 'Leo', email, passcode: 'long-enough-1' });

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'boss@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: SECRET, SUPER_ADMINS: 'platform@example.com' };
  });
  afterEach(() => t.dispose());

  /**
   * The next `times` transactions holding a statement like `pattern` fail as busy: before they save, or (lost) after
   * they've saved, so only the answer is lost.
   */
  const busyBatch = (pattern: RegExp, { lost = false, times = 1 } = {}) => {
    const real = t.db;
    const state = { failed: 0 };
    const hit = new WeakSet<object>();
    env = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          const st = real.prepare(sql);
          if (!pattern.test(sql)) return st;
          return { bind: (...a: unknown[]) => { const b = st.bind(...a); hit.add(b); return b; } };
        },
        batch: async (s: D1PreparedStatement[]) => {
          if (state.failed >= times || !s.some((x) => hit.has(x))) return real.batch(s);
          state.failed++;
          if (lost) await real.batch(s);
          throw new Error('D1_ERROR: Network connection lost.');
        },
      } as unknown as D1Database,
    };
    return state;
  };
  const resetLink = async (email: string) => {
    const token = `reset-token-${crypto.randomUUID()}`;
    await t.db
      .prepare(`INSERT INTO passcode_reset (hash, user_id, expires_at) SELECT ?, id, ? FROM user WHERE email = ?`)
      .bind(await sessionId(`reset:${token}`, SECRET), new Date(Date.now() + 3_600_000).toISOString(), email)
      .run();
    return token;
  };
  const reset = (token: string, passcode: string) => send('/a/auth/reset', 'POST', { token, passcode });

  it('a new passcode that fails to save leaves the emailed link working for the retry', async () => {
    const token = await resetLink('boss@example.com');
    const state = busyBatch(/^UPDATE user SET pass_hash/);
    expect((await reset(token, 'new-valley-2028')).status).toBe(503);
    expect(state.failed).toBe(1);
    expect((await reset(token, 'new-valley-2028')).status).toBe(200);
    expect((await login('boss@example.com', 'new-valley-2028')).status).toBe(200);
    expect((await reset(token, 'another-2029')).status).toBe(400); // used once
  });

  it('a new passcode that saved, with only the answer lost, signs in on the retry; anyone else with the link gets nothing', async () => {
    const token = await resetLink('boss@example.com');
    busyBatch(/^UPDATE user SET pass_hash/, { lost: true });
    expect((await reset(token, 'new-valley-2028')).status).toBe(503);
    expect((await reset(token, 'another-2029')).status).toBe(400);
    const again = await reset(token, 'new-valley-2028');
    expect(again.status).toBe(200);
    expect(cookieOf(again)).toMatch(/=/);
  });

  it('two taps on the link at the same moment set one passcode', async () => {
    const token = await resetLink('boss@example.com');
    const rs = await Promise.all([reset(token, 'first-one-2028'), reset(token, 'second-one-2028')]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('a link already emailed stops working once the passcode, or the sign-in email, is changed', async () => {
    const me = cookieOf(await login('boss@example.com', 'valley-2027'));
    const one = await resetLink('boss@example.com');
    expect((await send('/a/auth/passcode', 'POST', { current: 'valley-2027', next: 'valley-2028' }, me)).status).toBe(200);
    expect((await reset(one, 'taken-over-1')).status).toBe(400);
    const two = await resetLink('boss@example.com');
    expect((await send('/a/me/email', 'POST', { email: 'new@example.com', passcode: 'valley-2028' }, me)).status).toBe(200);
    expect((await reset(two, 'taken-over-2')).status).toBe(400);
    expect((await login('new@example.com', 'valley-2028')).status).toBe(200);
  });

  it('two people taking one new email at the same moment: one gets it, the other is told it’s taken', async () => {
    const a = cookieOf(await send('/a/signup', 'POST', couple('a@example.com')));
    const b = cookieOf(await send('/a/signup', 'POST', couple('b@example.com')));
    const real = t.db;
    // Both look the address up before either saves.
    let waiting = 0;
    let open: () => void = () => {};
    const both = new Promise<void>((ok) => (open = ok));
    env = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          const st = real.prepare(sql);
          if (!sql.startsWith('SELECT 1 FROM user WHERE email = ? AND id')) return st;
          return { bind: (...x: unknown[]) => ({ first: async () => { const r = await st.bind(...x).first(); if (++waiting === 2) open(); await both; return r; } }) };
        },
        batch: (s: D1PreparedStatement[]) => real.batch(s),
      } as unknown as D1Database,
    };
    const rs = await Promise.all([a, b].map((cookie) => send('/a/me/email', 'POST', { email: 'same@example.com', passcode: 'long-enough-1' }, cookie)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('a vendor joining while the database is busy joins; they’re never told they already have an account', async () => {
    busyBatch(/^INSERT INTO vendor_listing/);
    const res = await send('/directory/join', 'POST', vendor('Petal House', 'petal@example.com'));
    expect(res.status).toBe(200);
    expect((await send('/a/vendor', 'GET', undefined, cookieOf(res))).status).toBe(200);
    // Busy the whole time: told to try again, and then it works.
    busyBatch(/^INSERT INTO vendor_listing/, { times: 5 });
    const busy = await send('/directory/join', 'POST', vendor('Stem House', 'stem@example.com'));
    expect(busy.status).toBe(503);
    expect((await send('/directory/join', 'POST', vendor('Stem House', 'stem@example.com'))).status).toBe(200);
  });

  it('a vendor or a couple whose sign-up saved, with only the answer lost, is signed in to it (made once)', async () => {
    busyBatch(/^INSERT INTO vendor_listing/, { lost: true });
    const v = await send('/directory/join', 'POST', vendor('Petal House', 'petal@example.com'));
    expect(v.status).toBe(200);
    expect(cookieOf(v)).toMatch(/=/);
    busyBatch(/^INSERT INTO wedding/, { lost: true });
    const c = await send('/a/signup', 'POST', couple('ava@example.com'));
    expect(c.status).toBe(200);
    expect((await json<{ weddings: unknown[] }>(await send('/a/me', 'GET', undefined, cookieOf(c)))).weddings).toHaveLength(1);
    // Another event on the account, the same: one, not two.
    busyBatch(/^INSERT INTO wedding/, { lost: true });
    expect((await send('/a/signup/another', 'POST', { name1: 'Ava', name2: 'Leo', event: 'Engagement party', date: '' }, cookieOf(c))).status).toBe(200);
    expect((await json<{ weddings: unknown[] }>(await send('/a/me', 'GET', undefined, cookieOf(c)))).weddings).toHaveLength(2);
  });

  it('vendors with the same name joining at the same moment each get their own page and partner code; the same email joins once', async () => {
    const rs = await Promise.all(['one', 'two', 'three'].map((x) => send('/directory/join', 'POST', vendor('Petal House', `${x}@example.com`))));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    const slugs = await Promise.all(rs.map(async (r) => (await json<{ slug: string }>(r)).slug));
    expect(new Set(slugs).size).toBe(3);
    const promos = JSON.parse((await t.db.prepare(`SELECT value FROM platform_setting WHERE key = 'promos'`).first<{ value: string }>())!.value) as { codes: { code: string }[] };
    expect(new Set(promos.codes.map((p) => p.code)).size).toBe(3);
    const same = await Promise.all([1, 2].map(() => send('/directory/join', 'POST', vendor('Stem House', 'stem@example.com'))));
    expect(same.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('a vendor’s Booked reaches the couple’s plan even if the database is busy; two taps make one note; a blank request tapped twice is one', async () => {
    const jo = cookieOf(await send('/directory/join', 'POST', vendor('Petal House', 'petal@example.com')));
    await t.db.prepare(`UPDATE vendor_listing SET approved_at = '2026-11-30T00:00:00.000Z'`).run();
    const me = cookieOf(await login('boss@example.com', 'valley-2027'));
    const wid = (await json<{ weddings: { id: string }[] }>(await send('/a/me', 'GET', undefined, me))).weddings[0]!.id;
    const ask = async () => (await json<{ id: string }>(await send(`/a/w/${wid}/requests`, 'POST', { slug: 'petal-house', kind: 'callback' }, me))).id;
    const id = await ask();
    expect(await ask()).toBe(id);

    const real = t.db;
    let fail = true;
    env = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          const st = real.prepare(sql);
          if (!fail || !/^(UPDATE|INSERT INTO) planner_doc/.test(sql)) return st;
          return { bind: () => ({ run: async () => { fail = false; throw new Error('D1_ERROR: database is locked'); } }) };
        },
        batch: (s: D1PreparedStatement[]) => real.batch(s),
      } as unknown as D1Database,
    };
    const book = () => send(`/a/vendor/enquiries/${id}`, 'PUT', { stage: 'booked', quoteAmount: 4200 }, jo);
    expect((await book()).status).toBe(503);
    expect(fail).toBe(false);
    expect((await Promise.all([book(), book()])).map((r) => r.status)).toEqual([200, 200]);
    const plan = await json<{ data: { list: { name: string; status: string; quote: number }[] } }>(await send(`/a/w/${wid}/planner/doc/vendors`, 'GET', undefined, me));
    expect(plan.data.list.find((v) => v.name === 'Petal House')).toMatchObject({ status: 'booked', quote: 4200 });
    const reqs = await json<{ requests: { thread: { body: string }[] }[] }>(await send(`/a/w/${wid}/requests`, 'GET', undefined, me));
    expect(reqs.requests).toHaveLength(1);
    expect(reqs.requests[0]!.thread.filter((m) => /has you down as booked/.test(m.body))).toHaveLength(1);
  });
});
