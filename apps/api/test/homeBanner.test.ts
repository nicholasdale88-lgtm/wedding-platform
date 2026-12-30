import { beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * build-specs-07: the flags for the new couple menu and the Home banner photo (off for everyone by default, on for
 * the company's own wedding), and the banner photo itself (Job 51): JPEG, PNG or HEIC up to 10 MB, the couple's
 * own members only, replaced in place, removed on request.
 */
describe('the new couple menu and the Home banner photo', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const store = new Map<string, { bytes: Uint8Array; type: string }>();
  const MEDIA = {
    put: async (key: string, bytes: Uint8Array, o: { httpMetadata: { contentType: string } }) => void store.set(key, { bytes: new Uint8Array(bytes), type: o.httpMetadata.contentType }),
    get: async (key: string) => (store.has(key) ? { body: store.get(key)!.bytes, httpMetadata: { contentType: store.get(key)!.type } } : null),
    delete: async (key: string) => void store.delete(key),
  } as unknown as R2Bucket;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  let ip = 0;
  const call = (path: string, init: RequestInit = {}, cookie = '') =>
    app.request(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `7.7.${++ip % 250}.1`, ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = async (email: string, passcode: string) => cookieOf(await call('/a/auth/login', { method: 'POST', body: JSON.stringify({ email, passcode }) }));
  const jpeg = (n = 400, fill = 7) => {
    const b = new Uint8Array(n).fill(fill);
    b.set([0xff, 0xd8, 0xff, 0xe0]);
    return b;
  };
  const heic = () => {
    const b = new Uint8Array(300);
    b.set([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic')]);
    return b;
  };
  const put = (wid: string, body: Uint8Array, cookie: string, type = 'image/jpeg') =>
    call(`/a/w/${wid}/home-banner`, { method: 'PUT', body, headers: { 'content-type': type, 'X-Photo-Upload': '1' } }, cookie);

  beforeEach(async () => {
    store.clear();
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', SUPER_ADMINS: 'owner@example.com', MEDIA };
  });

  const wid = async (cookie: string) => (await (await call('/a/me', {}, cookie)).json<{ weddings: { id: string }[] }>()).weddings[0]!.id;
  const flagsOf = async (w: string, cookie: string) => (await (await call(`/a/w/${w}/overview`, {}, cookie)).json<{ flags: { oneBarNav: boolean; homeBannerPhoto: boolean }; homeBanner: { at: string } | null }>());

  it('flags: on for the company’s own wedding, off for any other until the company portal turns them on for all', async () => {
    const boss = await login('owner@example.com', 'valley-2027');
    const w = await wid(boss);
    expect((await flagsOf(w, boss)).flags).toEqual({ oneBarNav: true, homeBannerPhoto: true, tenderBoard: false });
    // Another couple's wedding.
    const res = await call('/a/signup', { method: 'POST', body: JSON.stringify({ firstName: 'Harriet', partnerName: 'Theo', email: 'ht@example.com', passcode: 'long-enough-123', date: '2027-11-18', guests: 80 }) });
    expect(res.status).toBe(200);
    const ht = cookieOf(res);
    const w2 = await wid(ht);
    expect((await flagsOf(w2, ht)).flags).toEqual({ oneBarNav: false, homeBannerPhoto: false, tenderBoard: false });
    await t.db.prepare(`INSERT OR REPLACE INTO platform_setting (key, value, updated_at) VALUES ('site', '{"oneBarNav":true}', '2026-12-02')`).run();
    expect((await flagsOf(w2, ht)).flags).toEqual({ oneBarNav: true, homeBannerPhoto: false, tenderBoard: false });
  });

  it('upload: JPEG and HEIC up to 10 MB; over 10 MB or not a photo refused; replaced in place; the couple only; removed on request', async () => {
    const boss = await login('owner@example.com', 'valley-2027');
    const w = await wid(boss);
    expect((await flagsOf(w, boss)).homeBanner).toBeNull();
    // Signed out, and someone else's wedding: refused.
    expect((await put(w, jpeg(), '')).status).toBe(401);
    expect((await call(`/a/w/${w}/home-banner`)).status).toBe(401);
    // Not a photo, and a GIF: refused with a plain error.
    const bad = await put(w, new TextEncoder().encode('<html>not a photo</html>'), boss, 'image/jpeg');
    expect(bad.status).toBe(400);
    expect((await bad.json<{ error: { message: string } }>()).error.message).toMatch(/JPEG, PNG or HEIC/);
    const gif = new Uint8Array(100);
    gif.set(new TextEncoder().encode('GIF89a'));
    expect((await put(w, gif, boss, 'image/gif')).status).toBe(400);
    // Over 10 MB: refused.
    expect((await put(w, jpeg(10 * 1024 * 1024 + 1), boss)).status).toBe(413);
    // A JPEG: saved, private, served to the couple only.
    const ok = await put(w, jpeg(), boss);
    expect(ok.status).toBe(200);
    expect(store.size).toBe(1);
    const at = (await flagsOf(w, boss)).homeBanner!.at;
    expect(at).toBeTruthy();
    const got = await call(`/a/w/${w}/home-banner`, {}, boss);
    expect(got.status).toBe(200);
    expect(got.headers.get('cache-control')).toMatch(/^private/);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    // The same photo twice is one; a new one replaces it (the old object is deleted).
    expect((await put(w, jpeg(), boss)).status).toBe(200);
    expect(store.size).toBe(1);
    expect((await put(w, heic(), boss, 'image/heic')).status).toBe(200);
    expect(store.size).toBe(1);
    expect([...store.keys()][0]).toMatch(new RegExp(`^w/${w}/home-banner/[0-9a-f]+-[0-9a-f]+\\.heic$`));
    // Another couple can't see it or change it.
    const other = cookieOf(await call('/a/signup', { method: 'POST', body: JSON.stringify({ firstName: 'Jo', partnerName: 'Sam', email: 'js@example.com', passcode: 'long-enough-123', date: '2027-11-18', guests: 80 }) }));
    expect((await call(`/a/w/${w}/home-banner`, {}, other)).status).toBe(404);
    expect((await put(w, jpeg(500, 9), other)).status).toBe(404);
    // It is not the invitation's photo.
    expect(String((await t.db.prepare(`SELECT hero_key FROM wedding WHERE id = ?`).bind(w).first<{ hero_key: string | null }>())!.hero_key ?? '')).not.toMatch(/home-banner/);
    // Removed: the plain banner again, the object gone.
    expect((await call(`/a/w/${w}/home-banner`, { method: 'DELETE' }, boss)).status).toBe(200);
    expect(store.size).toBe(0);
    expect((await flagsOf(w, boss)).homeBanner).toBeNull();
    expect((await call(`/a/w/${w}/home-banner`, {}, boss)).status).toBe(404);
  });
  it('two photos chosen at the same moment (two tabs), or a photo and Remove: one banner, and no photo is left in storage with nothing pointing at it', async () => {
    const boss = await login('owner@example.com', 'valley-2027');
    const w = await wid(boss);
    for (let round = 0; round < 3; round++) {
      const rs = await Promise.all([put(w, jpeg(400, 10 + round), boss), put(w, jpeg(400, 20 + round), boss), put(w, jpeg(500, 30 + round), boss)]);
      expect(rs.every((r) => r.status === 200)).toBe(true);
      const now = (await t.db.prepare(`SELECT home_banner_key AS k FROM wedding WHERE id = ?`).bind(w).first<{ k: string }>())!.k;
      expect([...store.keys()]).toEqual([now]);
    }
    // The same photo chosen at the same moment as a different one (stress seed 20261230, wedding 304): the banner
    // always points at a photo that's still stored.
    for (let round = 0; round < 3; round++) {
      const rs = await Promise.all([put(w, jpeg(400, 40 + round), boss), put(w, jpeg(400, 50 + round), boss), put(w, jpeg(400, 40 + round), boss)]);
      expect(rs.every((r) => r.status === 200)).toBe(true);
      const now = (await t.db.prepare(`SELECT home_banner_key AS k FROM wedding WHERE id = ?`).bind(w).first<{ k: string }>())!.k;
      expect([...store.keys()]).toEqual([now]);
      expect((await call(`/a/w/${w}/home-banner`, {}, boss)).status).toBe(200);
    }
    const [a, b] = await Promise.all([put(w, jpeg(400, 99), boss), call(`/a/w/${w}/home-banner`, { method: 'DELETE' }, boss)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const now = (await t.db.prepare(`SELECT home_banner_key AS k FROM wedding WHERE id = ?`).bind(w).first<{ k: string | null }>())!.k;
    expect([...store.keys()]).toEqual(now ? [now] : []);
  });
});
