import { Hono, type Context } from 'hono';
import { imageType } from '../lib/images';
import { isBusy, MAX_HOME_BANNER, readBytes } from '../lib/security';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';

/**
 * The couple's Home banner photo (build-specs-07 Job 51), at /api/a/w/:wid/home-banner. One photo per wedding,
 * kept in R2 (MEDIA) under w/<wid>/home-banner/<fingerprint>-<id>.<ext> and named in wedding.home_banner_key. It is not the
 * invitation's photo (hero_key) and is never served to guests, vendors or anyone signed out: only the wedding's
 * own members, with Cache-Control private.
 * - PUT the photo itself (JPEG, PNG or HEIC; the browser shrinks it to 2400 px first when it can read it), with
 *   the X-Photo-Upload header (as the photo upload): up to 15 MB, checked again from its first bytes. A new one
 *   replaces the old (the old object is deleted). The same photo twice is one.
 * - DELETE: the plain ivory banner again (the object is deleted).
 */
type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 404 | 413 | 503, code: string, message: string) => c.json({ error: { code, message } }, status);

const keyOf = async (db: D1Database, wid: string) => (await db.prepare(`SELECT home_banner_key AS k FROM wedding WHERE id = ?`).bind(wid).first<{ k: string | null }>())?.k ?? null;

/**
 * Point the wedding at this photo (or none), then delete the one it replaced. The swap only lands if the photo is
 * still the one just read, so two saves at the same moment (two photos chosen in two tabs, or a photo and Remove)
 * each delete what they replaced: no photo is left in storage with nothing pointing at it. False when it kept
 * changing underneath (busy).
 */
async function swap(db: D1Database, media: R2Bucket | undefined, wid: string, key: string | null, at: string | null): Promise<boolean> {
  for (let tries = 0; tries < 6; tries++) {
    const was = await keyOf(db, wid);
    let changed: boolean;
    try {
      changed = !!(await db.prepare(`UPDATE wedding SET home_banner_key = ?, home_banner_at = ? WHERE id = ? AND home_banner_key IS ?`).bind(key, at, wid, was).run()).meta.changes;
    } catch (e) {
      // Busy: the change may have landed all the same. If it did, the one it replaced is deleted here (a retry would
      // find this photo already showing and stop, leaving that one in storage: the 31 Dec stress run, wedding 649).
      if (!isBusy(e)) throw e;
      changed = (await keyOf(db, wid).catch(() => undefined)) === key;
    }
    if (!changed) continue;
    if (was && was !== key) await media?.delete(was);
    return true;
  }
  return false;
}

export async function homeBannerOf(db: D1Database, weddingId: string): Promise<{ at: string } | null> {
  const r = await db.prepare(`SELECT home_banner_key AS k, home_banner_at AS at FROM wedding WHERE id = ?`).bind(weddingId).first<{ k: string | null; at: string | null }>();
  return r?.k ? { at: r.at ?? '' } : null;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export function homeBannerRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');
  const wid = (c: C) => c.req.param('wid')!;

  /** The photo itself, for this wedding's own members only. */
  app.get('/', async (c) => {
    const row = await c.env.DB.prepare(`SELECT home_banner_key AS k FROM wedding WHERE id = ?`).bind(wid(c)).first<{ k: string | null }>();
    const obj = row?.k ? await c.env.MEDIA?.get(row.k) : null;
    if (!obj || !('body' in obj)) return err(c, 404, 'not_found', 'No banner photo.');
    return new Response(obj.body, {
      headers: {
        'content-type': obj.httpMetadata?.contentType ?? 'image/jpeg',
        'cache-control': 'private, max-age=604800',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'",
      },
    });
  });

  app.put('/', writer, async (c) => {
    if (!c.env.MEDIA) return err(c, 503, 'closed', 'Photo uploads aren’t open yet.');
    if (Number(c.req.header('content-length') ?? 0) > MAX_HOME_BANNER) return err(c, 413, 'too_large', 'That photo is over 15 MB. Try a smaller one.');
    const bytes = await readBytes(c.req.raw, MAX_HOME_BANNER);
    if (!bytes) return err(c, 413, 'too_large', 'That photo is over 15 MB. Try a smaller one.');
    const kind = bytes.byteLength ? imageType(bytes) : null;
    if (!kind || !['image/jpeg', 'image/png', 'image/heic'].includes(kind.type)) return err(c, 400, 'invalid', 'Choose a photo: a JPEG, PNG or HEIC.');
    const db = c.env.DB;
    // The same photo again (a double tap) is one: its name starts with its own fingerprint, and the banner
    // already showing it is kept. Each upload still gets its own name, so two saves at the same moment never
    // share one stored photo (one would delete the photo the other had just pointed the banner at).
    const fp = hex(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 24);
    const prefix = `w/${wid(c)}/home-banner/${fp}-`;
    if ((await keyOf(db, wid(c)))?.startsWith(prefix)) {
      const now = await homeBannerOf(db, wid(c));
      if (now) return c.json({ ok: true, homeBanner: now });
    }
    const key = `${prefix}${crypto.randomUUID().slice(0, 8)}.${kind.ext}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: kind.type } });
    const at = new Date().toISOString();
    let ok: boolean;
    try {
      ok = await swap(db, c.env.MEDIA, wid(c), key, at);
    } catch (e) {
      // The database busy part-way: unless the banner now points at it, the photo just stored is taken away (the
      // page's retry stores its own), so nothing is left in storage with nothing pointing at it.
      const now = await keyOf(db, wid(c)).catch(() => undefined);
      if (now !== undefined && now !== key) await c.env.MEDIA.delete(key);
      throw e;
    }
    if (!ok) {
      await c.env.MEDIA.delete(key);
      return err(c, 503, 'busy', 'Busy, try again.');
    }
    return c.json({ ok: true, homeBanner: { at } });
  });

  app.delete('/', writer, async (c) => {
    if (!(await swap(c.env.DB, c.env.MEDIA, wid(c), null, null))) return err(c, 503, 'busy', 'Busy, try again.');
    return c.json({ ok: true, homeBanner: null });
  });

  return app;
}
