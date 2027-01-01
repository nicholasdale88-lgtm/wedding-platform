import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp, scheduled } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { BACKUP_DAYS, dueBefore, dueVendors, dueWeddings, eraseWedding, LIVE_DAYS, ownedRows, PROMISE_DAYS, runRetention } from '../src/lib/retention';
import { suppress } from '../src/lib/venues';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';
import { FakeProvider, fakeClock } from './support/fakes';
import { D1SmsStore } from '../src/db/smsStore';
import type { EngineDeps } from '../src/sms/engine';

/** A stand-in for R2: list by prefix, delete one or many. */
class Bucket {
  files = new Map<string, Uint8Array>();
  async put(key: string, bytes: Uint8Array) {
    this.files.set(key, bytes);
  }
  async list({ prefix = '' }: { prefix?: string; cursor?: string }) {
    return { objects: [...this.files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false };
  }
  async delete(keys: string | string[]) {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.files.delete(k);
  }
}

/**
 * Pre-launch privacy (Forge, after send-24) with Keeper's fix 5: a wedding's data is gone, backups included, within
 * 90 days after the couple's access ends: the live data at 60 days, the backups holding it 30 days later.
 */
describe('retention: a wedding deleted 60 days after access ends (backups 30 more: 90 in all)', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let bucket: Bucket;
  const ids: Record<'old' | 'live', string> = { old: '', live: '' };
  const NOW = new Date('2026-12-31T03:00:00Z');
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

  /** Every table with a wedding_id, and how many rows each wedding has in it. */
  const rowsOf = async (wid: string) => {
    const tables = (await t.db.prepare(`SELECT m.name AS t FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) p WHERE p.name = 'wedding_id') AND m.name NOT LIKE '\\_cf\\_%' ESCAPE '\\'`).all<{ t: string }>()).results.map((r) => r.t);
    const out: Record<string, number> = {};
    for (const tb of tables) out[tb] = (await t.db.prepare(`SELECT COUNT(*) AS n FROM "${tb}" WHERE wedding_id = ?`).bind(wid).first<{ n: number }>())!.n;
    return out;
  };
  /** Rows under the wedding's invitations, events and campaigns (no wedding_id of their own). */
  const underneath = async (wid: string) => {
    const one = async (sql: string) => (await t.db.prepare(sql).bind(wid).first<{ n: number }>())!.n;
    return {
      person: await one(`SELECT COUNT(*) AS n FROM person WHERE invitation_id IN (SELECT id FROM invitation WHERE wedding_id = ?)`),
      rsvp: await one(`SELECT COUNT(*) AS n FROM rsvp WHERE invitation_id IN (SELECT id FROM invitation WHERE wedding_id = ?)`),
      inviteEvent: await one(`SELECT COUNT(*) AS n FROM invite_event WHERE invitation_id IN (SELECT id FROM invitation WHERE wedding_id = ?)`),
      slots: await one(`SELECT COUNT(*) AS n FROM campaign_slot WHERE campaign_id IN (SELECT id FROM campaign WHERE wedding_id = ?)`),
    };
  };

  beforeEach(async () => {
    t = await testD1();
    bucket = new Bucket();
    for (const [k, slug, email] of [['old', 'ada-and-bo', 'old@example.com'], ['live', 'cy-and-di', 'live@example.com']] as const) {
      const seed = { ...seedJson, wedding: { ...seedJson.wedding, slug, name1: 'Ada Old', name2: 'Bo Old' } };
      const stmts = buildSeed(seed, { ownerEmail: email, ownerPassHash: await hashPasscode('valley-2027'), adminMobile: '0411000000' });
      await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
      ids[k] = (await t.db.prepare(`SELECT id FROM wedding WHERE slug = ?`).bind(slug).first<{ id: string }>())!.id;
    }
    env = { DB: t.db, MEDIA: bucket as unknown as R2Bucket, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    const at = NOW.toISOString();
    for (const [k, wid] of Object.entries(ids)) {
      // The old wedding was on 1 Oct 2025: access ended 1 Oct 2026; due from 1 Dec 2026. The live one: next year.
      await t.db.prepare(`UPDATE event SET starts_at = ? WHERE wedding_id = ?`).bind(k === 'old' ? '2025-10-01T05:00:00.000Z' : '2027-03-20T05:00:00.000Z', wid).run();
      await t.db.batch([
        t.db.prepare(`INSERT INTO planner_doc (wedding_id, kind, scope, data, version, updated_at) VALUES (?, 'ceremony', '', '{"vows":{"p1":{"text":"My words"}}}', 1, ?)`).bind(wid, at),
        t.db.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, NULL, 'plan.paid', 'cs_1', '{"amount":8700}', ?)`).bind(`${k}-paid`, wid, at),
        t.db.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, NULL, 'guest.edit', 'x', '{"name":"Robin Hart"}', ?)`).bind(`${k}-edit`, wid, at),
        t.db.prepare(`INSERT INTO media (id, wedding_id, kind, key, content_type, bytes, created_at) VALUES (?, ?, 'photo', ?, 'image/jpeg', 3, ?)`).bind(`${k}-m`, wid, `w/${wid}/photos/a.jpg`, at),
        t.db.prepare(`UPDATE wedding SET home_banner_key = ? WHERE id = ?`).bind(`w/${wid}/home-banner/b.jpg`, wid),
      ]);
      for (const f of [`w/${wid}/photos/a.jpg`, `w/${wid}/home-banner/b.jpg`, `tender-quotes/${wid}/lead/q.pdf`]) await bucket.put(f, new Uint8Array([1, 2, 3]));
    }
    await bucket.put('venue-photos/v1/x.jpg', new Uint8Array([1]));
  });
  afterEach(() => t.dispose());

  it('the policy’s 90 days: live data at 60, the backups holding it 30 days after (the nightly artifacts)', () => {
    expect(LIVE_DAYS + BACKUP_DAYS).toBeLessThanOrEqual(PROMISE_DAYS);
    expect([LIVE_DAYS, BACKUP_DAYS, PROMISE_DAYS]).toEqual([60, 30, 90]);
  });

  it('due: the last event more than 12 months and 60 days ago; never one with its date to be set', async () => {
    expect(dueBefore(NOW)).toBe('2025-11-01');
    expect(await dueWeddings(t.db, NOW)).toEqual([ids.old]);
    // Its access ended 1 Oct 2026: due from 1 Dec (60 days on), not on 30 Nov.
    expect(await dueWeddings(t.db, new Date('2026-12-01T03:00:00Z'))).toEqual([ids.old]);
    expect(await dueWeddings(t.db, new Date('2026-11-30T03:00:00Z'))).toEqual([]);
    // A later event (the 30th, a year on) keeps the whole wedding.
    await t.db.prepare(`UPDATE event SET starts_at = '2026-06-01T05:00:00.000Z' WHERE wedding_id = ? AND sort = 1`).bind(ids.old).run();
    expect(await dueWeddings(t.db, NOW)).toEqual([]);
    await t.db.prepare(`UPDATE event SET starts_at = '2025-10-01T05:00:00.000Z' WHERE wedding_id = ?`).bind(ids.old).run();
    await t.db.prepare(`UPDATE wedding SET content = json_set(content, '$.dateToBeSet', json('true')) WHERE id = ?`).bind(ids.old).run();
    expect(await dueWeddings(t.db, NOW)).toEqual([]);
  });

  it('deletes every row of the wedding and its files; keeps its payment records and an emptied row; the other wedding untouched', async () => {
    const liveBefore = await rowsOf(ids.live);
    const liveUnder = await underneath(ids.live);
    const oldBefore = await rowsOf(ids.old);
    expect(oldBefore.invitation).toBeGreaterThan(0);
    expect((await underneath(ids.old)).person).toBeGreaterThan(0);

    expect(await runRetention(env, NOW)).toEqual({ erased: 1, vendors: 0, failed: [] });

    const after = await rowsOf(ids.old);
    for (const [table, n] of Object.entries(after)) expect(n, table).toBe(table === 'audit' ? 2 : 0);
    const kept = (await t.db.prepare(`SELECT action FROM audit WHERE wedding_id = ? ORDER BY action`).bind(ids.old).all<{ action: string }>()).results.map((r) => r.action);
    expect(kept).toEqual(['plan.paid', 'wedding.erased']);
    expect(await underneath(ids.old)).toEqual({ person: 0, rsvp: 0, inviteEvent: 0, slots: 0 });
    const w = await t.db.prepare(`SELECT slug, name1, name2, content, admin_mobile, home_banner_key, deleted_at FROM wedding WHERE id = ?`).bind(ids.old).first<Record<string, string | null>>();
    expect(w).toEqual({ slug: `deleted-${ids.old}`, name1: '', name2: '', content: '{}', admin_mobile: null, home_banner_key: null, deleted_at: NOW.toISOString() });
    // Nothing of theirs is left anywhere in the database: their address (slug) and their vows.
    const tables = (await t.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`).all<{ name: string }>()).results.map((r) => r.name);
    for (const tb of tables) {
      const cols = (await t.db.prepare(`SELECT name, type FROM pragma_table_info(?)`).bind(tb).all<{ name: string; type: string }>()).results.filter((c) => /TEXT/i.test(c.type));
      if (!cols.length) continue;
      const hits = (await t.db.prepare(`SELECT * FROM "${tb}" WHERE ${cols.map((c) => `instr("${c.name}", ?1) > 0`).join(' OR ')}`).bind('ada-and-bo').all()).results;
      expect(hits, `their address in ${tb}`).toEqual([]);
    }
    const vows = (await t.db.prepare(`SELECT wedding_id FROM planner_doc WHERE instr(data, 'My words') > 0`).all<{ wedding_id: string }>()).results.map((r) => r.wedding_id);
    expect(vows).toEqual([ids.live]);
    // Their files have gone; the other wedding's, and anyone else's, stay.
    expect([...bucket.files.keys()].filter((k) => k.includes(ids.old))).toEqual([]);
    expect([...bucket.files.keys()].filter((k) => k.includes(ids.live))).toHaveLength(3);
    expect(bucket.files.has('venue-photos/v1/x.jpg')).toBe(true);
    // The other wedding is exactly as it was.
    expect(await rowsOf(ids.live)).toEqual(liveBefore);
    expect(await underneath(ids.live)).toEqual(liveUnder);
    // Again: nothing more to do.
    expect(await runRetention(env, NOW)).toEqual({ erased: 0, vendors: 0, failed: [] });
  });

  it('afterwards no one can open it: the owner’s sign-in doesn’t list it, its page is gone, its old address finds nothing', async () => {
    await eraseWedding(env, ids.old, 'expired', NOW);
    const login = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'old@example.com', passcode: 'valley-2027' }) }, env, ctx);
    const body = (await login.json().catch(() => ({}))) as { weddings?: { id: string }[] };
    expect((body.weddings ?? []).map((x) => x.id)).not.toContain(ids.old);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    if (cookie) expect((await app.request(`/api/a/w/${ids.old}/overview`, { headers: { cookie } }, env, ctx)).status).toBeGreaterThanOrEqual(400);
    expect((await app.request('/api/p/ada-and-bo/save-the-date', {}, env, ctx)).status).toBe(404);
    expect((await app.request(`/api/p/deleted-${ids.old}/save-the-date`, {}, env, ctx)).status).toBe(404);
  });

  it('Delete wedding (the couple): owners only, DELETE typed; then it all goes at once, the same way', async () => {
    const login = async (email: string, pass: string) =>
      ((await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, passcode: pass }) }, env, ctx)).headers.get('set-cookie') ?? '').split(';')[0]!;
    await t.db.batch([
      t.db.prepare(`INSERT INTO user (id, email, pass_hash, created_at) VALUES ('ued', 'editor@example.com', ?, ?)`).bind(await hashPasscode('editor-pass-1'), NOW.toISOString()),
      t.db.prepare(`INSERT INTO membership (wedding_id, user_id, role) VALUES (?, 'ued', 'editor')`).bind(ids.live),
    ]);
    const owner = await login('live@example.com', 'valley-2027');
    const editor = await login('editor@example.com', 'editor-pass-1');
    const del = (cookie: string, body: unknown) =>
      app.request(`/api/a/w/${ids.live}/settings/delete`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) }, env, ctx);
    expect((await del(editor, { confirm: 'DELETE' })).status).toBe(403);
    expect((await del(owner, {})).status).toBe(400);
    expect((await del(owner, { confirm: 'delete' })).status).toBe(400);
    expect((await t.db.prepare(`SELECT deleted_at FROM wedding WHERE id = ?`).bind(ids.live).first<{ deleted_at: string | null }>())!.deleted_at).toBeNull();
    // Someone else's wedding, even as an owner of theirs: not found.
    expect((await app.request(`/api/a/w/${ids.old}/settings/delete`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: owner }, body: JSON.stringify({ confirm: 'DELETE' }) }, env, ctx)).status).toBeGreaterThanOrEqual(403);
    expect((await t.db.prepare(`SELECT deleted_at FROM wedding WHERE id = ?`).bind(ids.old).first<{ deleted_at: string | null }>())!.deleted_at).toBeNull();
    expect((await del(owner, { confirm: 'DELETE' })).status).toBe(200);
    const after = await rowsOf(ids.live);
    for (const [table, n] of Object.entries(after)) expect(n, table).toBe(table === 'audit' ? 2 : 0);
    const kept = (await t.db.prepare(`SELECT action, detail FROM audit WHERE wedding_id = ? ORDER BY action`).bind(ids.live).all<{ action: string; detail: string }>()).results;
    expect(kept).toEqual([{ action: 'plan.paid', detail: '{"amount":8700}' }, { action: 'wedding.erased', detail: '{"why":"asked"}' }]);
    expect([...bucket.files.keys()].filter((k) => k.includes(ids.live))).toEqual([]);
    // They're signed in still, and the wedding has gone from their list; the old wedding is untouched.
    const me = (await (await app.request('/api/a/me', { headers: { cookie: owner } }, env, ctx)).json()) as { weddings: { id: string }[] };
    expect(me.weddings.map((x) => x.id)).not.toContain(ids.live);
    expect((await rowsOf(ids.old)).invitation).toBeGreaterThan(0);
  });

  it('runs in the scheduled job', async () => {
    const clock = fakeClock('2026-12-31T14:00');
    const provider = new FakeProvider();
    await scheduled(env, (e: Env): EngineDeps => ({ store: new D1SmsStore(e.DB, e.PUBLIC_BASE_URL), provider, now: clock.now, uuid: () => crypto.randomUUID() }));
    // Whatever else the run did, the due wedding went.
    const w = await t.db.prepare(`SELECT deleted_at FROM wedding WHERE id = ?`).bind(ids.old).first<{ deleted_at: string | null }>();
    expect(w?.deleted_at).toBeTruthy();
  });

  /** A row with only the columns given; every other required column gets an empty value. */
  const put = async (table: string, row: Record<string, string | number | null>) => {
    const cols = (await t.db.prepare(`SELECT name, type, "notnull" AS nn, dflt_value AS d FROM pragma_table_info(?)`).bind(table).all<{ name: string; type: string; nn: number; d: string | null }>()).results;
    const all = { ...Object.fromEntries(cols.filter((c) => c.nn && c.d === null && !(c.name in row)).map((c) => [c.name, /INT|REAL/i.test(c.type) ? 0 : ''])), ...row };
    await t.db.prepare(`INSERT INTO "${table}" (${Object.keys(all).map((k) => `"${k}"`).join(', ')}) VALUES (${Object.keys(all).map(() => '?').join(', ')})`).bind(...Object.values(all)).run();
  };
  const count = async (sql: string, ...args: string[]) => (await t.db.prepare(sql).bind(...args).first<{ n: number }>())!.n;

  it('rows with no link declared in the database go too: hearts on the board, copies of photos, the forecast (1 Jan: they were left behind)', async () => {
    const at = NOW.toISOString();
    for (const [k, wid] of Object.entries(ids)) {
      const inv = (await t.db.prepare(`SELECT id FROM invitation WHERE wedding_id = ? LIMIT 1`).bind(wid).first<{ id: string }>())!.id;
      const ev = (await t.db.prepare(`SELECT id FROM event WHERE wedding_id = ? LIMIT 1`).bind(wid).first<{ id: string }>())!.id;
      await put('board_post', { id: `${k}-post`, wedding_id: wid, author: 'Robin', body: 'So happy for you', status: 'shown', created_at: at });
      await put('board_like', { post_id: `${k}-post`, invitation_id: inv, created_at: at });
      await put('photo_copy', { media_id: `${k}-m`, link_id: `${k}-link`, status: 'done', remote_id: 'folder/a.jpg', updated_at: at });
      await put('weather_cache', { event_id: ev, json: '{}', fetched_at: at });
    }
    await eraseWedding(env, ids.old, 'asked', NOW);
    for (const tb of ['board_post', 'board_like', 'photo_copy', 'weather_cache']) expect(await count(`SELECT COUNT(*) AS n FROM ${tb}`), tb).toBe(1); // the other wedding's
    expect(await count(`SELECT COUNT(*) AS n FROM board_like WHERE post_id = 'live-post'`)).toBe(1);
  });

  it('every table is either a wedding’s or a vendor’s (and deleted with it), or listed here as neither: a new table can’t be missed', async () => {
    const NEITHER = new Set([
      'wedding', 'user', 'session', 'passcode_reset', 'consent_log', 'staff', 'staff_invite', 'bot_key', // people's own sign-ins, which stay
      'opt_out', 'email_suppression', // never to be texted or emailed again: kept, as the policy says
      'idempotency', 'rate_limit', 'error_log', 'platform_setting', 'site_day', 'site_visitor', 'help_audio', 'company_task', // the platform's own
      'trial_booking', 'vendor_waitlist', 'vendor_listing', 'vendor_directory', 'vendor_special_audit', 'vendor_area_search', 'expos',
    ]);
    const owned = new Set((await ownedRows(t.db)).map((s) => s.table));
    const tables = (await t.db.prepare(`SELECT m.name AS t, EXISTS (SELECT 1 FROM pragma_table_info(m.name) p WHERE p.name = 'listing_id') AS v FROM sqlite_master m WHERE m.type = 'table'`).all<{ t: string; v: number }>()).results;
    const missed = tables.filter((x) => !/^(_cf_|sqlite_|d1_)/.test(x.t) && !x.v && x.t !== 'audit' && !owned.has(x.t) && !NEITHER.has(x.t)).map((x) => x.t);
    expect(missed).toEqual([]);
  });

  /** The database, but the first batch of `min` statements or more (after `skip` of them) goes through `first` instead. */
  const meddled = (min: number, first: (stmts: D1PreparedStatement[]) => Promise<D1Result[]>, skip = 0): D1Database => {
    let passed = 0;
    let done = false;
    return new Proxy(t.db, {
      get(o, k) {
        if (k === 'batch')
          return (stmts: D1PreparedStatement[]) => {
            if (done || stmts.length < min || passed++ < skip) return o.batch(stmts);
            done = true;
            return first(stmts);
          };
        const v = Reflect.get(o, k) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(o) : v;
      },
    });
  };
  const ownerCookie = async () =>
    ((await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'live@example.com', passcode: 'valley-2027' }) }, env, ctx)).headers.get('set-cookie') ?? '').split(';')[0]!;

  it('a busy database just after the deletion landed: still done, noted once (the retry was told “not found”)', async () => {
    const cookie = await ownerCookie();
    const busy = meddled(10, async (stmts) => {
      await t.db.batch(stmts);
      throw new Error('D1_ERROR: database is locked: SQLITE_BUSY');
    }, 1); // the first big batch only reads which tables are the wedding's; the second is the deletion
    const r = await app.request(`/api/a/w/${ids.live}/settings/delete`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ confirm: 'DELETE' }) }, { ...env, DB: busy }, ctx);
    expect(r.status).toBe(200);
    expect(await count(`SELECT COUNT(*) AS n FROM audit WHERE action = 'wedding.erased' AND target = ?`, ids.live)).toBe(1);
    expect(await count(`SELECT COUNT(*) AS n FROM invitation WHERE wedding_id = ?`, ids.live)).toBe(0);
  });

  it('a guest replying at the very moment of the deletion is told it’s gone, not a server error; nothing of theirs is kept', async () => {
    const g = (await t.db
      .prepare(`SELECT i.token, e.key FROM invitation i JOIN invite_event ie ON ie.invitation_id = i.id JOIN event e ON e.id = ie.event_id WHERE i.wedding_id = ? AND i.token IS NOT NULL LIMIT 1`)
      .bind(ids.live)
      .first<{ token: string; key: string }>())!;
    const racing = meddled(5, async (stmts) => {
      await eraseWedding(env, ids.live, 'asked', NOW);
      return t.db.batch(stmts);
    });
    const r = await app.request('/api/p/cy-and-di/rsvp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: g.token, events: { [g.key]: { attending: true } } }) }, { ...env, DB: racing }, ctx);
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: { message: string } }).error.message).toBe('This wedding has been deleted.');
    expect(await underneath(ids.live)).toEqual({ person: 0, rsvp: 0, inviteEvent: 0, slots: 0 });
  });

  it('something saved just after the deletion is cleared by the next scheduled run; files the storage wouldn’t delete are tried again', async () => {
    const real = bucket.delete.bind(bucket);
    bucket.delete = () => Promise.reject(new Error('storage is down'));
    await eraseWedding(env, ids.old, 'asked', NOW); // not an error for the couple: their wedding has gone
    expect([...bucket.files.keys()].filter((k) => k.includes(ids.old))).toHaveLength(3);
    await put('board_post', { id: 'late', wedding_id: ids.old, author: 'Robin', body: 'Congratulations', status: 'shown', created_at: NOW.toISOString() });
    bucket.delete = real;
    expect(await runRetention(env, new Date(NOW.getTime() + 15 * 60_000))).toEqual({ erased: 0, vendors: 0, failed: [] });
    expect([...bucket.files.keys()].filter((k) => k.includes(ids.old))).toEqual([]);
    expect(await count(`SELECT COUNT(*) AS n FROM board_post WHERE id = 'late'`)).toBe(0);
    expect(await count(`SELECT COUNT(*) AS n FROM platform_setting WHERE key LIKE 'erase-files:%'`)).toBe(0);
    expect([...bucket.files.keys()].filter((k) => k.includes(ids.live))).toHaveLength(3);
  });

  it('a vendor who asked to be removed: 60 days on, the listing and everything of theirs goes; a claimed venue stays, unclaimed; couples keep their planner', async () => {
    const at = NOW.toISOString();
    for (const id of ['lst_gone', 'lst_stay']) {
      await put('vendor_listing', { id, user_id: `u_${id}`, slug: id, name: `Vendor ${id}`, category: 'florist', region: 'Hunter', email: `${id}@example.com`, created_at: at, updated_at: at });
      await put('vendor_directory', { id: `v:${id}`, source: 'listing', category: 'florist', name: `Vendor ${id}`, lat: 0, lon: 0, cell: 'x', address: '', phone: '', email: `${id}@example.com`, website: '', hidden: 0, first_seen: at, updated_at: at });
      await put('vendor_enquiry', { id: `enq_${id}`, listing_id: id, wedding_id: ids.live, created_at: at, quote_file_key: `tender-quotes/${ids.live}/enq_${id}/q.pdf` });
      await put('vendor_enquiry_messages', { id: `msg_${id}`, enquiry_id: `enq_${id}`, created_at: at });
      await put('vendor_couple', { listing_id: id, wedding_id: ids.live, created_at: at });
      await put('vendor_venue_photos', { id: `vvp_${id}`, listing_id: id, venue_id: 'ven_1', r2_key: `venue-photos/${id}/ven_1/a.jpg`, width: 1, height: 1, created_at: at });
      await put('vendor_use', { wedding_id: ids.live, dir_id: `v:${id}`, booked: 1, amount: 100, updated_at: at });
      await bucket.put(`venue-photos/${id}/ven_1/a.jpg`, new Uint8Array([1]));
      await bucket.put(`tender-quotes/${ids.live}/enq_${id}/q.pdf`, new Uint8Array([1]));
    }
    await put('venues', { id: 'ven_claimed', name: 'Larkwood', name_key: 'larkwood', listing_id: 'lst_gone', claimed_at: at, claimed_by: 'x', visibility: 'public', created_at: at, updated_at: at });
    const planner = await count(`SELECT COUNT(*) AS n FROM planner_doc WHERE wedding_id = ?`, ids.live);

    // Hidden by the company: no clock. Asked to be removed (the remove-me list): the clock starts.
    await suppress(t.db, 'lst_stay@example.com', { reason: 'bounce' });
    await suppress(t.db, 'lst_gone@example.com', { reason: 'remove_me' });
    const asked = (await t.db.prepare(`SELECT removal_at FROM vendor_listing WHERE id = 'lst_gone'`).first<{ removal_at: string }>())!.removal_at;
    expect(asked).toBeTruthy();
    expect(await t.db.prepare(`SELECT removal_at FROM vendor_listing WHERE id = 'lst_stay'`).first()).toEqual({ removal_at: null });
    const day = (n: number) => new Date(new Date(asked).getTime() + n * 86_400_000);
    expect(await dueVendors(t.db, day(59))).toEqual([]);
    expect(await dueVendors(t.db, day(61))).toEqual(['lst_gone']);

    const r = await runRetention(env, day(61));
    expect(r.vendors).toBe(1);
    expect(r.failed).toEqual([]);
    // Nothing with its id is left in any table, but the note that it was deleted and the remove-me list (kept, so
    // we never email them again, as the Privacy Policy says).
    const tables = (await t.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`).all<{ name: string }>()).results.map((x) => x.name);
    for (const tb of tables) {
      const cols = (await t.db.prepare(`SELECT name, type FROM pragma_table_info(?)`).bind(tb).all<{ name: string; type: string }>()).results.filter((c) => /TEXT/i.test(c.type));
      if (!cols.length) continue;
      const hits = (await t.db.prepare(`SELECT * FROM "${tb}" WHERE ${cols.map((c) => `instr("${c.name}", ?1) > 0`).join(' OR ')}`).bind('lst_gone').all()).results;
      if (tb === 'email_suppression') continue;
      expect(hits, `the vendor in ${tb}`).toEqual(tb === 'audit' ? [expect.objectContaining({ action: 'vendor.erased', target: 'lst_gone' })] : []);
    }
    expect(await count(`SELECT COUNT(*) AS n FROM vendor_enquiry_messages WHERE id = 'msg_lst_gone'`)).toBe(0);
    expect([...bucket.files.keys()].filter((k) => k.includes('lst_gone'))).toEqual([]);
    // The shared venue stays, unclaimed; the other vendor, and the couple's planner, exactly as they were.
    expect(await t.db.prepare(`SELECT listing_id, claimed_at FROM venues WHERE id = 'ven_claimed'`).first()).toEqual({ listing_id: null, claimed_at: null });
    expect(await count(`SELECT COUNT(*) AS n FROM vendor_listing WHERE id = 'lst_stay'`)).toBe(1);
    expect(await count(`SELECT COUNT(*) AS n FROM vendor_enquiry_messages WHERE id = 'msg_lst_stay'`)).toBe(1);
    expect([...bucket.files.keys()].filter((k) => k.includes('lst_stay'))).toHaveLength(2);
    expect(await count(`SELECT COUNT(*) AS n FROM planner_doc WHERE wedding_id = ?`, ids.live)).toBe(planner);
    // Again: nothing more to do.
    expect((await runRetention(env, day(62))).vendors).toBe(0);
  });
});
