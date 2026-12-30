import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * The day-of coordinator's notes (/api/p/:slug/coordinator). A database that's briefly busy answers "Busy, try
 * again" (the page retries), never a server error; and the 200-note limit holds even for notes sent at once
 * (nightly stress run, 5 December 2026, step 12k).
 */
describe('the coordinator’s notes', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let real: D1Database;
  let cookie = '';
  let wid = '';
  let slug = '';
  let key = '';
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const admin = (path: string, init: RequestInit = {}) => app.request(`/api/a/w/${wid}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie, ...init.headers } }, env, ctx);
  const note = (body: Record<string, unknown>) =>
    app.request(`/api/p/${slug}/coordinator`, { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '10.0.0.9' }, body: JSON.stringify({ k: key, ...body }) }, env, ctx);

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    real = t.db;
    const res = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }, env, ctx);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    wid = ((await res.json()) as { weddings: { id: string }[] }).weddings[0]!.id;
    const on = await admin('/coordinator', { method: 'PUT', body: JSON.stringify({ on: true, name: 'Jo' }) });
    const url = new URL(((await on.json()) as { url: string }).url);
    key = url.searchParams.get('k') ?? '';
    slug = url.pathname.split('/')[2]!;
  });
  afterEach(() => t.dispose());

  it('a busy database is “Busy, try again”, not a crash', async () => {
    env.DB = new Proxy(real, {
      get(target, prop) {
        if (prop === 'prepare')
          return (sql: string) => {
            const st = target.prepare(sql);
            if (!/(INSERT INTO|UPDATE) planner_doc/.test(sql)) return st;
            return { bind: () => ({ run: async () => Promise.reject(new Error('D1_ERROR: database is locked: SQLITE_BUSY')) }) } as unknown as D1PreparedStatement;
          };
        const v = Reflect.get(target, prop) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const res = await note({ action: 'add', text: 'Mic battery low' });
    env.DB = real;
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('busy');
    const ok = await note({ action: 'add', text: 'Mic battery low' });
    expect(ok.status).toBe(200);
  });

  it('a database busy for a moment: adding, ticking and unticking a note go through first time (stress seed 20261227, wedding 409)', async () => {
    let fails = 0;
    env.DB = new Proxy(real, {
      get(target, prop) {
        if (prop === 'prepare')
          return (sql: string) => {
            const st = target.prepare(sql);
            // The next two writes to the log are refused as busy; then the database is fine again.
            if (!/(INSERT INTO|UPDATE) planner_doc/.test(sql) || fails >= 2) return st;
            return {
              bind: () => ({
                run: async () => {
                  fails++;
                  throw new Error('D1_ERROR: database is locked: SQLITE_BUSY');
                },
              }),
            } as unknown as D1PreparedStatement;
          };
        const v = Reflect.get(target, prop) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const add = await note({ action: 'add', text: 'Cake knife missing' });
    expect(add.status).toBe(200);
    const id = ((await add.json()) as { log: { id: string; text: string }[] }).log.find((e) => e.text === 'Cake knife missing')!.id;
    fails = 0;
    const done = await note({ action: 'done', id });
    expect(done.status).toBe(200);
    expect(((await done.json()) as { log: { id: string; done: boolean }[] }).log.find((e) => e.id === id)!.done).toBe(true);
    fails = 0;
    const undo = await note({ action: 'undo', id });
    env.DB = real;
    expect(undo.status).toBe(200);
    expect(((await undo.json()) as { log: { id: string; done: boolean }[] }).log.find((e) => e.id === id)!.done).toBe(false);
  });

  it('the 200-note limit holds for notes sent at the same moment', async () => {
    const entries = Array.from({ length: 199 }, (_, i) => ({ id: `n${i}`, at: new Date().toISOString(), text: `Note ${i}`, done: false }));
    await real.prepare(`INSERT INTO planner_doc (wedding_id, kind, scope, data, version, updated_at) VALUES (?, 'coord-log', '', ?, 1, ?)`).bind(wid, JSON.stringify({ entries }), new Date().toISOString()).run();
    const res = await Promise.all(Array.from({ length: 4 }, (_, i) => note({ action: 'add', text: `At once ${i}` })));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(res.every((r) => r.status === 200 || r.status === 400)).toBe(true);
    const row = await real.prepare(`SELECT data FROM planner_doc WHERE wedding_id = ? AND kind = 'coord-log'`).bind(wid).first<{ data: string }>();
    expect((JSON.parse(row!.data) as { entries: unknown[] }).entries).toHaveLength(200);
  });

  it('a note sent again (a retry whose first try saved) is kept once', async () => {
    expect((await note({ action: 'add', text: 'Bus 10 min late' })).status).toBe(200);
    const again = await note({ action: 'add', text: 'Bus 10 min late' });
    expect(again.status).toBe(200);
    const log = ((await again.json()) as { log: { text: string }[] }).log;
    expect(log.filter((e) => e.text === 'Bus 10 min late')).toHaveLength(1);
  });
});
