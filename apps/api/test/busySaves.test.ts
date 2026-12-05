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
});
