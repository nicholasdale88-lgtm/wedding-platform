import { ExpoAttend, ExpoPrefs, guidesOf, MAX_UPCOMING_EXPOS, regionOf, type Expo } from '@wp/shared';
import { Hono, type Context } from 'hono';
import type { Env } from '../env';
import { kmBetween } from '../lib/directory';
import { buttonEmail, emailReady, sendEmail } from '../lib/email';
import { ownerEmails } from '../lib/quoteRequests';
import { allow } from '../lib/rateLimit';
import { readJson } from '../lib/security';
import { sydneyToday } from '../lib/specials';
import { keyOf, portfolioOn } from '../lib/venues';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';
import { readDoc } from './planner';
import { venueIdsFor } from './vendorListings';

/**
 * Wedding expos (send-16, build-specs-02 Job 21). Vendors and venues list the expos they're at (Your listing →
 * Expos you're attending): an expo already listed by someone, or a new one (one row per name + date + venue).
 * Their page shows upcoming ones under "Find us at". Couples hear about an upcoming expo when one of *their*
 * vendors (on their plan, asked for a quote, or worked at / happy to work at their venue) is at one within their
 * radius of their venue or their home area: one row in Home's Next 3 things (in the app, on unless turned off)
 * and a weekly email digest (off unless turned on), at most one a week. A private venue's place is never shown:
 * an alert names the expo's own public venue only.
 */
type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 404 | 409 | 429, code: string, message: string) => c.json({ error: { code, message } }, status);

interface ExpoRow {
  id: string;
  name: string;
  date: string;
  venue: string;
  address: string;
  region: string;
  lat: number | null;
  lon: number | null;
  link: string;
  stand?: string;
}
const expoOf = (r: ExpoRow): Expo => ({ id: r.id, name: r.name, date: r.date, venue: r.venue, address: r.address, region: r.region, link: r.link, ...(r.stand !== undefined ? { stand: r.stand } : {}) });

/** A listing's upcoming expos (today on, Sydney), soonest first: "Find us at". */
export async function upcomingFor(db: D1Database, listingId: string, today = sydneyToday()): Promise<Expo[]> {
  const { results } = await db
    .prepare(`SELECT e.*, ve.stand FROM vendor_expos ve JOIN expos e ON e.id = ve.expo_id WHERE ve.listing_id = ? AND e.date >= ? ORDER BY e.date LIMIT 20`)
    .bind(listingId, today)
    .all<ExpoRow>();
  return results.map(expoOf);
}

/** Search upcoming expos by name or venue (to pick one already listed rather than add it twice). */
export function expoSearchRoutes() {
  const app = new Hono<AdminEnv>();
  app.get('/', async (c) => {
    if (!(await portfolioOn(c.env.DB))) return err(c, 404, 'not_found', 'Not here.');
    const q = keyOf(c.req.query('q') ?? '').slice(0, 60);
    if (q.length < 2) return c.json({ results: [] });
    const { results } = await c.env.DB.prepare(`SELECT * FROM expos WHERE date >= ?1 AND (name_key LIKE ?2 OR venue_key LIKE ?2) ORDER BY date LIMIT 20`)
      .bind(sydneyToday(), `%${q}%`)
      .all<ExpoRow>();
    return c.json({ results: results.map(expoOf) });
  });
  return app;
}

/** A vendor's expos (Your listing → Expos you're attending), at /api/a/vendor/expos. */
export function vendorExpoRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser);
  const mine = (c: C) => c.env.DB.prepare(`SELECT id FROM vendor_listing WHERE user_id = ?`).bind(c.get('user').id).first<{ id: string }>();
  app.get('/', async (c) => {
    const l = await mine(c);
    if (!l) return err(c, 404, 'not_found', 'This account has no vendor listing.');
    const { results } = await c.env.DB.prepare(`SELECT e.*, ve.stand FROM vendor_expos ve JOIN expos e ON e.id = ve.expo_id WHERE ve.listing_id = ? ORDER BY e.date DESC LIMIT 50`).bind(l.id).all<ExpoRow>();
    const today = sydneyToday();
    return c.json({ expos: results.map((r) => ({ ...expoOf(r), past: r.date < today })), max: MAX_UPCOMING_EXPOS });
  });
  app.post('/', async (c) => {
    const l = await mine(c);
    if (!l) return err(c, 404, 'not_found', 'This account has no vendor listing.');
    if (!(await portfolioOn(c.env.DB))) return err(c, 404, 'not_found', 'Not here.');
    const b = ExpoAttend.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the expo.');
    const db = c.env.DB;
    const today = sydneyToday();
    const t = b.data;
    let expoId = t.expoId ?? '';
    if (!expoId) {
      if (t.date! < today) return err(c, 400, 'invalid', 'That expo has already been.');
      if (!(await allow(db, `expo-add:${l.id}`, 20, 86_400_000))) return err(c, 429, 'slow_down', 'That’s a lot of new expos today. Try again tomorrow.');
      const r = regionOf(t.region!)!;
      const id = `x_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      // The same expo listed by someone else (its name, date and venue) is the same row.
      await db
        .prepare(
          `INSERT OR IGNORE INTO expos (id, name, name_key, date, venue, venue_key, address, region, lat, lon, approx, link, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'upcoming', ?)`,
        )
        .bind(id, t.name!, keyOf(t.name), t.date!, t.venue!, keyOf(t.venue), t.address, t.region!, r.lat, r.lon, t.link, new Date().toISOString())
        .run();
      const row = await db.prepare(`SELECT id FROM expos WHERE name_key = ? AND date = ? AND venue_key = ?`).bind(keyOf(t.name), t.date!, keyOf(t.venue)).first<{ id: string }>();
      expoId = row!.id;
    } else if (!(await db.prepare(`SELECT 1 FROM expos WHERE id = ? AND date >= ?`).bind(expoId, today).first())) {
      return err(c, 404, 'not_found', 'That expo isn’t coming up any more.');
    }
    const n = await db.prepare(`SELECT COUNT(*) AS n FROM vendor_expos ve JOIN expos e ON e.id = ve.expo_id WHERE ve.listing_id = ? AND e.date >= ? AND ve.expo_id <> ?`).bind(l.id, today, expoId).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_UPCOMING_EXPOS) return err(c, 400, 'too_many', `Up to ${MAX_UPCOMING_EXPOS} upcoming expos.`);
    await db.prepare(`INSERT INTO vendor_expos (listing_id, expo_id, stand, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (listing_id, expo_id) DO UPDATE SET stand = excluded.stand`).bind(l.id, expoId, t.stand, new Date().toISOString()).run();
    return c.json({ ok: true, expoId });
  });
  /** Their stand number, changed. */
  app.put('/:expoId', async (c) => {
    const l = await mine(c);
    if (!l) return err(c, 404, 'not_found', 'This account has no vendor listing.');
    const b = await readJson(c.req.raw);
    const stand = typeof (b as { stand?: unknown } | null)?.stand === 'string' ? String((b as { stand: string }).stand).trim().slice(0, 20) : null;
    if (stand === null) return err(c, 400, 'invalid', 'Their stand, please.');
    await c.env.DB.prepare(`UPDATE vendor_expos SET stand = ? WHERE listing_id = ? AND expo_id = ?`).bind(stand, l.id, c.req.param('expoId')).run();
    return c.json({ ok: true });
  });
  app.delete('/:expoId', async (c) => {
    const l = await mine(c);
    if (!l) return err(c, 404, 'not_found', 'This account has no vendor listing.');
    await c.env.DB.prepare(`DELETE FROM vendor_expos WHERE listing_id = ? AND expo_id = ?`).bind(l.id, c.req.param('expoId')).run();
    return c.json({ ok: true });
  });
  return app;
}

type Prefs = { home_suburb: string; home_region: string; radius_km: number; in_app: number; email: number; last_digest_at: string | null };
const prefsOf = async (db: D1Database, weddingId: string): Promise<Prefs> =>
  (await db.prepare(`SELECT * FROM expo_prefs WHERE wedding_id = ?`).bind(weddingId).first<Prefs>()) ?? { home_suburb: '', home_region: '', radius_km: 50, in_app: 1, email: 0, last_digest_at: null };

export interface ExpoAlert {
  vendor: string;
  slug: string;
  expo: Expo;
  km: number;
}
/**
 * A wedding's upcoming expo alerts: their vendors (on the plan, asked for a quote, or tagged at their venue) at an
 * upcoming expo within their radius of the venue's pin or their home region. Soonest first; one per vendor and expo.
 */
export async function alertsFor(db: D1Database, weddingId: string, today = sydneyToday()): Promise<{ alerts: ExpoAlert[]; where: boolean }> {
  const p = await prefsOf(db, weddingId);
  const w = await db.prepare(`SELECT guide FROM wedding WHERE id = ?`).bind(weddingId).first<{ guide: string }>();
  const { results: evs } = await db.prepare(`SELECT key FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`).bind(weddingId).all<{ key: string }>();
  let guide: Record<string, { lat?: number; lon?: number }> = {};
  try {
    guide = guidesOf(JSON.parse(w?.guide || '{}'), evs.map((e) => e.key)) as Record<string, { lat?: number; lon?: number }>;
  } catch {
    guide = {};
  }
  const ev = evs.find((e) => guide[e.key]?.lat !== undefined);
  const points: [number, number][] = [];
  if (ev) points.push([guide[ev.key]!.lat!, guide[ev.key]!.lon!]);
  const home = regionOf(p.home_region);
  if (home) points.push([home.lat, home.lon]);
  if (!points.length) return { alerts: [], where: false };
  // Their vendors: on the plan (listed ones), asked for a quote, or worked at / happy to work at their venue.
  const ids = new Set<string>();
  for (const v of (await readDoc(db, weddingId, 'vendors', '')).data.list) if (v.dirId.startsWith('v:')) ids.add(v.dirId.slice(2));
  const { results: asked } = await db.prepare(`SELECT DISTINCT listing_id FROM vendor_enquiry WHERE wedding_id = ?`).bind(weddingId).all<{ listing_id: string }>();
  for (const r of asked) ids.add(r.listing_id);
  if (ev) {
    const venues = await venueIdsFor(db, weddingId, ev.key, points[0]![0], points[0]![1]);
    if (venues.length) {
      const marks = venues.map(() => '?').join(', ');
      const { results: tagged } = await db
        .prepare(`SELECT listing_id FROM vendor_venues WHERE venue_id IN (${marks}) UNION SELECT listing_id FROM vendor_venue_interests WHERE venue_id IN (${marks})`)
        .bind(...venues, ...venues)
        .all<{ listing_id: string }>();
      for (const r of tagged) ids.add(r.listing_id);
    }
  }
  if (!ids.size) return { alerts: [], where: true };
  const list = [...ids].slice(0, 100);
  const { results } = await db
    .prepare(
      `SELECT e.*, ve.stand, l.name AS vendor, l.slug FROM vendor_expos ve JOIN expos e ON e.id = ve.expo_id JOIN vendor_listing l ON l.id = ve.listing_id
        WHERE ve.listing_id IN (${list.map(() => '?').join(', ')}) AND e.date >= ? AND l.hidden = 0 AND l.approved_at IS NOT NULL ORDER BY e.date LIMIT 50`,
    )
    .bind(...list, today)
    .all<ExpoRow & { vendor: string; slug: string }>();
  const alerts: ExpoAlert[] = [];
  for (const r of results) {
    if (r.lat === null || r.lon === null) continue;
    const km = Math.min(...points.map(([a, b]) => kmBetween(a, b, r.lat!, r.lon!)));
    if (km <= p.radius_km) alerts.push({ vendor: r.vendor, slug: r.slug, expo: expoOf(r), km: Math.round(km) });
  }
  return { alerts, where: true };
}

/** A couple's expo alerts and their settings, at /api/a/w/:wid/expos. */
export function coupleExpoRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const wid = (c: C) => c.req.param('wid')!;
  app.get('/prefs', async (c) => {
    const p = await prefsOf(c.env.DB, wid(c));
    return c.json({ homeSuburb: p.home_suburb, homeRegion: p.home_region, radiusKm: p.radius_km, inApp: !!p.in_app, email: !!p.email });
  });
  app.put('/prefs', requireMember('owner', 'editor'), async (c) => {
    const b = ExpoPrefs.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check your choices.');
    const p = b.data;
    await c.env.DB.prepare(
      `INSERT INTO expo_prefs (wedding_id, home_suburb, home_region, radius_km, in_app, email, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (wedding_id) DO UPDATE SET home_suburb = excluded.home_suburb, home_region = excluded.home_region, radius_km = excluded.radius_km, in_app = excluded.in_app, email = excluded.email, updated_at = excluded.updated_at`,
    )
      .bind(wid(c), p.homeSuburb, p.homeRegion, p.radiusKm, p.inApp ? 1 : 0, p.email ? 1 : 0, new Date().toISOString())
      .run();
    return c.json({ ok: true });
  });
  /** The in-app alert (Home's Next 3 things): the soonest one, when in-app alerts are on. */
  app.get('/alerts', async (c) => {
    if (!(await portfolioOn(c.env.DB))) return c.json({ alerts: [], where: true, inApp: false });
    const p = await prefsOf(c.env.DB, wid(c));
    const r = await alertsFor(c.env.DB, wid(c));
    return c.json({ ...r, alerts: p.in_app ? r.alerts : [], inApp: !!p.in_app });
  });
  return app;
}

const longDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The cron: past expos marked past; then a weekly expo digest by email to couples who turned it on (never more
 * than one a week each: the last-sent stamp and allow()), only when something matches. Plain, no urgency.
 */
export async function runExpoDigests(env: Env, now = new Date(), limit = 20) {
  const db = env.DB;
  const today = sydneyToday(now);
  await db.prepare(`UPDATE expos SET status = 'past' WHERE status = 'upcoming' AND date < ?`).bind(today).run();
  if (!emailReady(env) || !(await portfolioOn(db))) return { sent: 0 };
  const week = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const { results } = await db.prepare(`SELECT wedding_id FROM expo_prefs WHERE email = 1 AND (last_digest_at IS NULL OR last_digest_at < ?) LIMIT ?`).bind(week, limit).all<{ wedding_id: string }>();
  let sent = 0;
  for (const r of results) {
    const { alerts } = await alertsFor(db, r.wedding_id, today);
    await db.prepare(`UPDATE expo_prefs SET last_digest_at = ? WHERE wedding_id = ?`).bind(now.toISOString(), r.wedding_id).run();
    if (!alerts.length || !(await allow(db, `expo-digest:${r.wedding_id}`, 1, 7 * 86_400_000))) continue;
    const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '');
    const m = buttonEmail({
      heading: 'Wedding expos near you',
      lines: alerts.slice(0, 8).map((a) => `${a.vendor} is at ${a.expo.name}, ${longDay(a.expo.date)}, ${a.expo.venue}${a.expo.stand ? ` (stand ${a.expo.stand})` : ''}.`),
      button: `See ${alerts[0]!.vendor}’s page`,
      link: `${base}/vendors/${encodeURIComponent(alerts[0]!.slug)}#find-us-at`,
      footer: 'You get this weekly because you turned on expo emails (Settings → Profile → Wedding expos). Turn it off there any time.',
    });
    for (const to of await ownerEmails(db, r.wedding_id)) if (await sendEmail(env, { to, subject: 'Wedding expos near you', ...m })) sent++;
  }
  return { sent };
}
