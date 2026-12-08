import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * Seating and Settings save by claiming the wedding's version. When the database says "busy" after the claim has in
 * fact saved, the save still goes through first time: never a 503 whose retry is told "Updated elsewhere" (found by
 * the stress run, seed 20261129: weddings 326, 460 and 851).
 */
describe('a save the database reports busy after it landed', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let real: D1Database;
  let cookie = '';
  let wid = '';
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}) => app.request(`/api/a/w/${wid}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie, ...init.headers } }, env, ctx);

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    real = t.db;
    const res = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }, env, ctx);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    wid = ((await res.json()) as { weddings: { id: string }[] }).weddings[0]!.id;
  });
  afterEach(() => t.dispose());

  /** The first statement matching `pattern` saves, then its answer is lost. */
  const loseAnswer = (pattern: RegExp) => {
    const state = { failed: false };
    env.DB = new Proxy(real, {
      get(target, prop) {
        if (prop === 'prepare')
          return (sql: string) => {
            const st = target.prepare(sql);
            if (state.failed || !pattern.test(sql)) return st;
            return {
              bind: (...args: unknown[]) => ({
                run: async () => {
                  await st.bind(...args).run(); // it saves...
                  state.failed = true;
                  throw new Error('D1_ERROR: Network connection lost.'); // ...but the answer is lost
                },
              }),
            } as unknown as D1PreparedStatement;
          };
        const v = Reflect.get(target, prop) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    return state;
  };

  it('seating: the plan saves, first time', async () => {
    const before = (await (await call('/seating?event=wedding')).json()) as { version: number };
    const state = loseAnswer(/^\s*UPDATE wedding SET version = version \+ 1/);
    const table = { id: crypto.randomUUID(), name: 'Table 1', shape: 'round', dir: 'h', len: 30, x: 20, y: 20, seats: 10 };
    const res = await call('/seating', { method: 'PUT', headers: { 'If-Match': String(before.version) }, body: JSON.stringify({ event: 'wedding', aspect: '4 / 3', tables: [table], areas: [], seats: {} }) });
    env.DB = real;
    expect(state.failed).toBe(true);
    expect(res.status).toBe(200);
    const after = (await res.json()) as { version: number; tables: { name: string }[] };
    expect(after.version).toBe(before.version + 1);
    expect(after.tables.map((x) => x.name)).toContain('Table 1');
  });

  it('settings: the change saves, first time', async () => {
    const before = (await (await call('/settings')).json()) as { version: number };
    const state = loseAnswer(/^\s*UPDATE wedding SET .*version = version \+ 1/s);
    const res = await call('/settings', { method: 'PUT', headers: { 'If-Match': String(before.version) }, body: JSON.stringify({ adminMobile: '0412 000 777' }) });
    env.DB = real;
    expect(state.failed).toBe(true);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { version: number }).version).toBe(before.version + 1);
  });

  // 5 December (stress run, seed 20261205, wedding 573): publishing had the same gap, so the page's retry was told
  // "Save your changes (or reload) before publishing".
  it('seating: publishing goes through, first time', async () => {
    const before = (await (await call('/seating?event=wedding')).json()) as { version: number };
    const state = loseAnswer(/^\s*UPDATE wedding SET version = version \+ 1/);
    const res = await call('/seating/publish', { method: 'POST', headers: { 'If-Match': String(before.version) }, body: JSON.stringify({ event: 'wedding' }) });
    env.DB = real;
    expect(state.failed).toBe(true);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { version: number }).version).toBe(before.version + 1);
    const row = await real.prepare(`SELECT COUNT(*) AS n FROM seat_publish`).first<{ n: number }>();
    expect(row!.n).toBeGreaterThan(0);
  });

  // 8 December (stress run, seed 20261208, wedding 506): the publish landed but "busy" came back at the very end, so the
  // page's retry (same If-Match) found the version moved and was told "Save your changes (or reload) before publishing".
  it('seating: a publish sent again after it landed is fine; a stale one after a later save still isn’t', async () => {
    const before = (await (await call('/seating?event=wedding')).json()) as { version: number };
    const publish = (v: number) => call('/seating/publish', { method: 'POST', headers: { 'If-Match': String(v) }, body: JSON.stringify({ event: 'wedding' }) });
    expect((await publish(before.version)).status).toBe(200);
    const again = await publish(before.version);
    expect(again.status).toBe(200);
    expect(((await again.json()) as { version: number }).version).toBe(before.version + 1);
    const cur = (await (await call('/seating?event=wedding')).json()) as { version: number; tables: unknown[] };
    const saved = await call('/seating', { method: 'PUT', headers: { 'If-Match': String(cur.version) }, body: JSON.stringify({ event: 'wedding', aspect: '4 / 3', tables: [{ id: crypto.randomUUID(), name: 'Table 9', shape: 'round', dir: 'h', len: 30, x: 20, y: 20, seats: 10 }], areas: [], seats: {} }) });
    expect(saved.status).toBe(200);
    const stale = await publish(before.version + 1);
    expect(stale.status).toBe(409);
  });

  /** The first batch with a statement matching `pattern` saves, then its answer is lost. */
  const loseBatchAnswer = (pattern: RegExp) => {
    const state = { failed: false };
    // Each statement is wrapped to remember its SQL; the real one goes to the database.
    const sqlOf = new WeakMap<object, string>();
    const realOf = new WeakMap<object, D1PreparedStatement>();
    const wrap = (st: D1PreparedStatement, sql: string): D1PreparedStatement => {
      const p = new Proxy(st, {
        get(t, prop) {
          if (prop === 'bind') return (...args: unknown[]) => wrap(t.bind(...args), sql);
          const v = Reflect.get(t, prop) as unknown;
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
        },
      });
      sqlOf.set(p, sql);
      realOf.set(p, st);
      return p;
    };
    env.DB = new Proxy(real, {
      get(target, prop) {
        if (prop === 'prepare') return (sql: string) => wrap(target.prepare(sql), sql);
        if (prop === 'batch')
          return async (stmts: D1PreparedStatement[]) => {
            const out = await target.batch(stmts.map((s) => realOf.get(s) ?? s)); // it saves...
            if (!state.failed && stmts.some((s) => pattern.test(sqlOf.get(s) ?? ''))) {
              state.failed = true;
              throw new Error('D1_ERROR: Network connection lost.'); // ...but the answer is lost
            }
            return out;
          };
        const v = Reflect.get(target, prop) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    return state;
  };

  // 5 December (stress run, seed 20261205): an import whose batch saved but whose answer was lost ran the batch again,
  // which the database refused, so the page's retry reported "0 added, 135 already on your list".
  it('guests: an import adds everyone once and says so, first time', async () => {
    const count = async () => (await real.prepare(`SELECT COUNT(*) AS n FROM invitation WHERE wedding_id = ? AND deleted_at IS NULL`).bind(wid).first<{ n: number }>())!.n;
    const before = await count();
    const state = loseBatchAnswer(/^\s*INSERT INTO invitation /);
    const rows = [{ people: ['Busy Testguest One'] }, { people: ['Busy Testguest Two', 'Busy Testguest Three'] }];
    const res = await call('/guests/import', { method: 'POST', body: JSON.stringify({ rows }) });
    env.DB = real;
    expect(state.failed).toBe(true);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { added: number }).added).toBe(2);
    expect(await count()).toBe(before + 2);
  });

  // 5 December (stress run, seed 20261205, wedding 122): a wedding party member's password saved, then the answer was
  // lost; the page's retry was told "This link has expired or been used".
  it('wedding party: choosing a password from the invite signs them in, even when the page has to try again', async () => {
    const ella = (await real.prepare(`SELECT p.id FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE p.name = ?`).bind('Ella Thompson').first<{ id: string }>())!;
    await call(`/planner/people/${ella.id}/role`, { method: 'PUT', body: JSON.stringify({ role: 'Bridesmaid' }) });
    const inv = (await (await call(`/party-accounts/${ella.id}/invite`, { method: 'POST', body: '{}' })).json()) as { link: string };
    const t1 = new URL(inv.link).searchParams.get('t')!;
    const portal = (body: unknown) => app.request('/api/p/sophie-and-nicholas/portal/password-link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, env, ctx);
    const state = loseBatchAnswer(/^\s*UPDATE party_account SET email/);
    const first = await portal({ t: t1, email: 'ella-busy@example.com', password: 'bridesmaid-27' });
    expect(state.failed).toBe(true);
    expect(first.status).toBeGreaterThanOrEqual(500); // the answer was lost
    const retry = await portal({ t: t1, email: 'ella-busy@example.com', password: 'bridesmaid-27' });
    env.DB = real;
    expect(retry.status).toBe(200);
    expect(retry.headers.get('set-cookie')).toContain('wp_party=');
    // The link still works only once: a different password, or the link page, gets nothing.
    expect((await portal({ t: t1, password: 'another-password' })).status).toBe(404);
    expect((await app.request(`/api/p/sophie-and-nicholas/portal/link?t=${t1}`, {}, env, ctx)).status).toBe(404);
  });
});
