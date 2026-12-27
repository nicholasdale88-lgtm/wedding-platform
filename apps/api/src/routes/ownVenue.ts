import { OwnVenue, regionOf, type OwnVenueView } from '@wp/shared';
import { Hono, type Context } from 'hono';
import { allow } from '../lib/rateLimit';
import { readJson } from '../lib/security';
import { keyOf, searchPublic } from '../lib/venues';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';

/**
 * Job 12, the minimum (send-19): a couple's own venue, at /api/a/w/:wid/own-venue.
 * - One private venues row per wedding (visibility 'private', wedding_id set, never a slug): seen by that couple
 *   only, never in the shared list, the vendor tag picker, a search or anyone's page.
 * - Chosen from the shared list: its name, place and pin are copied (source 'listed:<id>', so vendors who tagged
 *   that venue are found for them). Added by hand: name, address and a pin the couple pasted (nothing is looked
 *   up anywhere: their address never leaves this site).
 * - Find vendors uses its pin when the event has none of its own (Setup → Night-before page).
 */
type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 404 | 429, code: string, message: string) => c.json({ error: { code, message } }, status);

interface Row {
  id: string;
  name: string;
  address: string;
  suburb: string;
  state: string;
  region: string;
  lat: number | null;
  lon: number | null;
  approx: number;
  source: string;
}

export async function ownVenueOf(db: D1Database, weddingId: string): Promise<(Row & { listedId: string }) | null> {
  const r = await db
    .prepare(`SELECT id, name, address, suburb, state, region, lat, lon, approx, source FROM venues WHERE visibility = 'private' AND wedding_id = ? ORDER BY created_at LIMIT 1`)
    .bind(weddingId)
    .first<Row>();
  return r ? { ...r, listedId: r.source.startsWith('listed:') ? r.source.slice(7) : '' } : null;
}

const view = (r: Row & { listedId: string }): OwnVenueView => ({
  name: r.name,
  address: r.address || [r.suburb, r.state].filter(Boolean).join(', '),
  lat: r.lat,
  lon: r.lon,
  approx: r.lat !== null && !!r.approx,
  listedId: r.listedId,
});

export function ownVenueRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');
  const wid = (c: C) => c.req.param('wid')!;

  app.get('/', async (c) => {
    const r = await ownVenueOf(c.env.DB, wid(c));
    return c.json({ venue: r ? view(r) : null });
  });

  /** The shared list, to choose from (public venues only: never another couple's own). */
  app.get('/search', async (c) => {
    if (!(await allow(c.env.DB, `own-venue-search:${wid(c)}`, 300, 3_600_000))) return err(c, 429, 'slow_down', 'Please wait a minute.');
    return c.json({ venues: await searchPublic(c.env.DB, c.req.query('q') ?? '', 8) });
  });

  app.put('/', writer, async (c) => {
    const b = OwnVenue.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check your venue.');
    const db = c.env.DB;
    const now = new Date().toISOString();
    let f: { name: string; address: string; suburb: string; state: string; region: string; lat: number | null; lon: number | null; approx: number; source: string };
    if (b.data.listedId) {
      const v = await db
        .prepare(`SELECT id, name, address, suburb, state, region, lat, lon, approx FROM venues WHERE id = ? AND visibility = 'public' AND hidden_at IS NULL`)
        .bind(b.data.listedId)
        .first<Omit<Row, 'source'>>();
      if (!v) return err(c, 404, 'not_found', 'That venue isn’t on the list any more. Add it as your own instead.');
      // A seeded venue with no pin of its own: its region's centre, marked approximate.
      const centre = v.lat === null ? regionOf(v.region) : undefined;
      f = {
        name: v.name,
        address: v.address,
        suburb: v.suburb,
        state: v.state,
        region: v.region,
        lat: v.lat ?? centre?.lat ?? null,
        lon: v.lon ?? centre?.lon ?? null,
        approx: v.lat === null ? 1 : v.approx,
        source: `listed:${v.id}`,
      };
    } else {
      f = { name: b.data.name, address: b.data.address, suburb: '', state: '', region: '', lat: b.data.lat, lon: b.data.lon, approx: 0, source: 'couple' };
    }
    const update = (id: string) =>
      db
        .prepare(`UPDATE venues SET name = ?, name_key = ?, address = ?, suburb = ?, suburb_key = ?, state = ?, region = ?, lat = ?, lon = ?, approx = ?, source = ?, updated_at = ? WHERE id = ? AND wedding_id = ? AND visibility = 'private'`)
        .bind(f.name, keyOf(f.name), f.address, f.suburb, keyOf(f.suburb), f.state, f.region, f.lat, f.lon, f.approx, f.source, now, id, wid(c))
        .run();
    const mine = await ownVenueOf(db, wid(c));
    if (mine) {
      await update(mine.id);
    } else {
      if (!(await allow(db, `own-venue:${wid(c)}`, 30, 86_400_000))) return err(c, 429, 'slow_down', 'Please try again tomorrow.');
      // Only when the wedding still has none, in the same statement: two first saves at the same moment (a double
      // tap, two tabs) leave one venue, not two; the later one updates it.
      const made = await db
        .prepare(
          `INSERT INTO venues (id, name, name_key, address, suburb, suburb_key, state, region, lat, lon, approx, visibility, wedding_id, source, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private', ?, ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM venues WHERE visibility = 'private' AND wedding_id = ?)`,
        )
        .bind(`vp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`, f.name, keyOf(f.name), f.address, f.suburb, keyOf(f.suburb), f.state, f.region, f.lat, f.lon, f.approx, wid(c), f.source, now, now, wid(c))
        .run();
      if (!made.meta.changes) {
        const there = await ownVenueOf(db, wid(c));
        if (there) await update(there.id);
      }
    }
    const r = await ownVenueOf(db, wid(c));
    return c.json({ venue: r ? view(r) : null });
  });

  /** Take it away (it was theirs alone). */
  app.delete('/', writer, async (c) => {
    await c.env.DB.prepare(`DELETE FROM venues WHERE visibility = 'private' AND wedding_id = ?`).bind(wid(c)).run();
    return c.json({ venue: null });
  });

  return app;
}
