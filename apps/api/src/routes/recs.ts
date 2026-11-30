import { isBookedStage, Recommend, VendorSuggestion } from '@wp/shared';
import { Hono, type Context } from 'hono';
import { allow } from '../lib/rateLimit';
import { readJson } from '../lib/security';
import { keyOf, webKeyOf } from '../lib/venues';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';

/**
 * Job 24 (send-16): a couple suggests a vendor who isn't listed, and a booked couple recommends a vendor.
 * - A suggestion is for the company only (Blake's list in the company portal): nothing is ever sent to the
 *   business. A listing that already matches (the name or the website) is offered instead of filing it. The same
 *   business suggested again (by name or website) is one row with another sighting.
 * - A recommend needs the lead to be booked for their wedding (Enquiries: Booked, Deposit paid or Balance paid),
 *   one per couple per vendor, withdrawn by them or automatically when the lead leaves Booked. Only the count is
 *   shown, only from 1, and it never changes the order vendors are shown in. Nobody can pay for one.
 */
type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 403 | 404 | 429, code: string, message: string) => c.json({ error: { code, message } }, status);

/** How many booked couples recommend each listing (0 when none). */
export async function recommendCounts(db: D1Database, listingIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < listingIds.length; i += 50) {
    const ids = listingIds.slice(i, i + 50);
    if (!ids.length) continue;
    const { results } = await db.prepare(`SELECT listing_id, COUNT(*) AS n FROM vendor_recommends WHERE listing_id IN (${ids.map(() => '?').join(', ')}) GROUP BY listing_id`).bind(...ids).all<{ listing_id: string; n: number }>();
    for (const r of results) out.set(r.listing_id, r.n);
  }
  return out;
}

/** A couple's suggestions and recommends, at /api/a/w/:wid/vendor-recs. */
export function coupleRecRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');
  const wid = (c: C) => c.req.param('wid')!;

  /** Suggest a business that isn't listed (or be shown the listing that is). */
  app.post('/suggestions', writer, async (c) => {
    const b = VendorSuggestion.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the suggestion.');
    const s = b.data;
    if (s.company) return c.json({ ok: true }); // a bot
    const db = c.env.DB;
    const name_key = keyOf(s.name);
    const web_key = webKeyOf(s.website) || (s.email.includes('@') ? '' : '');
    // Already listed: offer it instead.
    const { results: live } = await db.prepare(`SELECT slug, name, category, website FROM vendor_listing WHERE hidden = 0 AND approved_at IS NOT NULL`).all<{ slug: string; name: string; category: string; website: string }>();
    const listed = live.find((l) => keyOf(l.name) === name_key || (web_key && webKeyOf(l.website) === web_key));
    if (listed) return c.json({ ok: true, listed: { slug: listed.slug, name: listed.name, category: listed.category } });
    if (!(await allow(db, `suggest:${wid(c)}`, 10, 86_400_000))) return err(c, 429, 'slow_down', 'That’s ten suggestions today. Thank you! Try again tomorrow.');
    const now = new Date().toISOString();
    const same = await db
      .prepare(`SELECT id FROM vendor_suggestions WHERE name_key = ? OR (? <> '' AND web_key = ?) ORDER BY created_at LIMIT 1`)
      .bind(name_key, web_key, web_key)
      .first<{ id: string }>();
    const id = same?.id ?? crypto.randomUUID();
    await db.batch([
      same
        ? db.prepare(`UPDATE vendor_suggestions SET seen_at = ?, website = CASE WHEN website = '' THEN ? ELSE website END, web_key = CASE WHEN web_key = '' THEN ? ELSE web_key END, email = CASE WHEN email = '' THEN ? ELSE email END WHERE id = ?`).bind(now, s.website, web_key, s.email, id)
        : db.prepare(`INSERT INTO vendor_suggestions (id, wedding_id, name, name_key, category, website, web_key, email, note, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
            id, wid(c), s.name, name_key, s.category, s.website, web_key, s.email, s.note, now, now,
          ),
      db.prepare(`INSERT INTO vendor_suggestion_sightings (suggestion_id, wedding_id, note, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (suggestion_id, wedding_id) DO UPDATE SET note = CASE WHEN excluded.note <> '' THEN excluded.note ELSE vendor_suggestion_sightings.note END`).bind(id, wid(c), s.note, now),
    ]);
    return c.json({ ok: true, filed: true });
  });

  /** Which listed vendors they're booked with (can recommend), and which they recommend. */
  app.get('/recommends', async (c) => {
    const db = c.env.DB;
    const { results: booked } = await db
      .prepare(`SELECT DISTINCT l.id, l.slug FROM vendor_enquiry e JOIN vendor_listing l ON l.id = e.listing_id WHERE e.wedding_id = ? AND e.stage IN ('booked', 'deposit', 'balance')`)
      .bind(wid(c))
      .all<{ id: string; slug: string }>();
    const { results: mine } = await db.prepare(`SELECT listing_id FROM vendor_recommends WHERE wedding_id = ?`).bind(wid(c)).all<{ listing_id: string }>();
    return c.json({ booked, recommended: mine.map((r) => r.listing_id) });
  });
  /** Recommend a vendor they're booked with (Enquiries says Booked for their wedding). */
  app.post('/recommends', writer, async (c) => {
    const b = Recommend.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check it.');
    const db = c.env.DB;
    const l = await db.prepare(`SELECT id FROM vendor_listing WHERE slug = ?`).bind(b.data.slug).first<{ id: string }>();
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t listed any more.');
    const { results } = await db.prepare(`SELECT stage FROM vendor_enquiry WHERE wedding_id = ? AND listing_id = ?`).bind(wid(c), l.id).all<{ stage: string }>();
    if (!results.some((r) => isBookedStage(r.stage))) return err(c, 403, 'not_booked', 'You can recommend them once they have you down as booked.');
    await db
      .prepare(`INSERT INTO vendor_recommends (listing_id, wedding_id, note, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (listing_id, wedding_id) DO UPDATE SET note = excluded.note`)
      .bind(l.id, wid(c), b.data.note, new Date().toISOString())
      .run();
    return c.json({ ok: true });
  });
  /** Withdraw it. */
  app.delete('/recommends/:slug', writer, async (c) => {
    await c.env.DB.prepare(`DELETE FROM vendor_recommends WHERE wedding_id = ? AND listing_id = (SELECT id FROM vendor_listing WHERE slug = ?)`).bind(wid(c), c.req.param('slug')).run();
    return c.json({ ok: true });
  });
  return app;
}

/** The company's list of couples' suggestions (vendor BDM), newest sighting first. No outreach from here. */
export async function suggestionsForCompany(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.name, s.category, s.website, s.email, s.created_at, s.seen_at,
              (SELECT COUNT(*) FROM vendor_suggestion_sightings x WHERE x.suggestion_id = s.id) AS sightings,
              (SELECT GROUP_CONCAT(x.note, ' / ') FROM vendor_suggestion_sightings x WHERE x.suggestion_id = s.id AND x.note <> '') AS notes
         FROM vendor_suggestions s ORDER BY s.seen_at DESC LIMIT 300`,
    )
    .all<{ id: string; name: string; category: string; website: string; email: string; created_at: string; seen_at: string; sightings: number; notes: string | null }>();
  return results.map((r) => ({ ...r, notes: r.notes ?? '' }));
}
