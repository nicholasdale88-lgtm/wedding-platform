import { beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * Photo uploads (Nick, 31 Dec: "Tried adding a photo and didn't work" on a8e7ce3c). The cause was on the live site:
 * its R2 storage isn't switched on (the deploy takes the MEDIA binding away and says so), so every upload that keeps
 * a file there answered 503. These check every way a couple's photo goes in, with storage on, for the files phones
 * make: a JPEG, a PNG, an iPhone HEIC, and a 12 MB phone photo (JPEG and HEIC: a computer's Chrome or Edge can't
 * shrink a HEIC first, so it comes as it is; the Home banner refused it over 10 MB); and that with storage off each
 * says so plainly, through the website's own front door (sizes and the photo header included).
 */
describe('photo uploads: JPEG, PNG, HEIC and a big phone photo, everywhere a couple adds one', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const store = new Map<string, { bytes: number; type: string }>();
  const MEDIA = {
    put: async (key: string, bytes: Uint8Array, o: { httpMetadata: { contentType: string } }) => void store.set(key, { bytes: bytes.byteLength, type: o.httpMetadata.contentType }),
    get: async () => null,
    head: async () => null,
    delete: async (key: string | string[]) => {
      for (const k of Array.isArray(key) ? key : [key]) store.delete(k);
    },
    list: async () => ({ objects: [], truncated: false }),
  } as unknown as R2Bucket;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  let ip = 0;
  const call = (path: string, init: RequestInit = {}, cookie = '') =>
    app.request(`https://example.com/api${path}`, { ...init, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `8.8.${++ip % 250}.1`, ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  let cookie = '';
  let wid = '';

  const MB = 1024 * 1024;
  /** Files as phones make them, by their first bytes (the server checks those, not the name or the type). */
  const fill = (n: number, head: number[], seed: number) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 255;
    b.set(head);
    return b;
  };
  const ftyp = (brand: string) => [0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`)];
  const FILES: { name: string; type: string; bytes: () => Uint8Array; stored: string }[] = [
    { name: 'a JPEG', type: 'image/jpeg', bytes: () => fill(300_000, [0xff, 0xd8, 0xff, 0xe0], 1), stored: 'image/jpeg' },
    { name: 'a PNG', type: 'image/png', bytes: () => fill(250_000, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 2), stored: 'image/png' },
    { name: 'an iPhone HEIC', type: 'image/heic', bytes: () => fill(2 * MB, ftyp('heic'), 3), stored: 'image/heic' },
    { name: 'a 12 MB phone JPEG', type: 'image/jpeg', bytes: () => fill(12 * MB, [0xff, 0xd8, 0xff, 0xe1], 4), stored: 'image/jpeg' },
    { name: 'a 12 MB iPhone HEIC (as a computer sends it, not shrunk)', type: '', bytes: () => fill(12 * MB, ftyp('mif1'), 5), stored: 'image/heic' },
  ];
  const send = (path: string, body: Uint8Array, type: string) =>
    call(path, { method: 'PUT', body, headers: { 'content-type': type || 'application/octet-stream', 'content-length': String(body.byteLength), 'X-Photo-Upload': '1', origin: 'https://example.com' } }, cookie);

  beforeEach(async () => {
    store.clear();
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', SUPER_ADMINS: 'owner@example.com', MEDIA };
    const r = await call('/a/auth/login', { method: 'POST', body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) });
    cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
    wid = ((await r.json()) as { weddings: { id: string }[] }).weddings[0]!.id;
  });

  for (const f of FILES) {
    it(`the Home banner takes ${f.name}`, async () => {
      const r = await send(`/a/w/${wid}/home-banner`, f.bytes(), f.type);
      expect(r.status, await r.clone().text()).toBe(200);
      const kept = [...store.entries()].filter(([k]) => k.startsWith(`w/${wid}/home-banner/`));
      expect(kept).toHaveLength(1);
      expect(kept[0]![1].type).toBe(f.stored);
    });

    it(`the couple’s photos take ${f.name}`, async () => {
      const r = await send(`/a/w/${wid}/photos/upload`, f.bytes(), f.type);
      expect(r.status, await r.clone().text()).toBe(200);
      const kept = [...store.entries()].filter(([k]) => k.startsWith(`w/${wid}/photos/`));
      expect(kept).toHaveLength(1);
      expect(kept[0]![1].type).toBe(f.stored);
    });
  }

  it('too big: over 15 MB is refused with the reason, before it’s read', async () => {
    const big = fill(15 * MB + 1, [0xff, 0xd8, 0xff, 0xe0], 6);
    const r = await send(`/a/w/${wid}/home-banner`, big, 'image/jpeg');
    expect(r.status).toBe(413);
    expect(await r.text()).toMatch(/over 15 MB|too large/);
    expect(store.size).toBe(0);
  });

  it('OPTIONS (a browser’s preflight) on an upload route isn’t refused as "Send JSON" (QA: it was 415)', async () => {
    for (const path of [`/a/w/${wid}/home-banner`, `/a/w/${wid}/photos/upload`]) {
      const r = await call(path, { method: 'OPTIONS', headers: { origin: 'https://example.com', 'access-control-request-method': 'PUT' } }, cookie);
      expect(r.status, path).not.toBe(415);
    }
  });

  it('with the site’s storage off (the live site on a8e7ce3c), every upload says so plainly: never a bare failure', async () => {
    env = { ...env, MEDIA: undefined };
    const jpeg = FILES[0]!.bytes();
    const banner = await send(`/a/w/${wid}/home-banner`, jpeg, 'image/jpeg');
    expect(banner.status).toBe(503);
    expect(((await banner.json()) as { error: { message: string } }).error.message).toMatch(/aren’t open yet/);
    const photos = await send(`/a/w/${wid}/photos/upload`, jpeg, 'image/jpeg');
    expect(photos.status).toBe(503);
    expect(((await photos.json()) as { error: { message: string } }).error.message).toMatch(/not switched on yet/);
  });
});
