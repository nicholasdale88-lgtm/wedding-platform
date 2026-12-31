import { regionOf, SiteSettings, type VenueHit } from '@wp/shared';
import { readSetting } from '../routes/company';

/**
 * The shared venue list (send-12; build-specs-02 Jobs 10 and 14): public venues (the imported seed, venues
 * vendors add, venues that join) and couples' private ones (Job 12). Public rows are unique on name + suburb +
 * state, compared by their keys (keyOf: tools/venues/build_seed.py does exactly the same).
 *
 * A seeded venue is UNCLAIMED (listing_id NULL) until the venue joins: a sign-up that matches it (by email,
 * ABN, phone, website or name) attaches its new listing to the row instead of making a second one.
 */

/** Lower case, & -> and, punctuation out, spaces single, no leading "the" (build_seed.py key()). */
export const keyOf = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');

/** A website's host without www (build_seed.py web_key()). */
export function webKeyOf(url: string | null | undefined) {
  const u = (url ?? '').trim();
  if (!u) return '';
  try {
    return new URL(u.includes('://') ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** An Australian phone number's last nine digits (04xx / +61 4xx / (02) all compare the same); '' if too short. */
export const phoneKeyOf = (s: string | null | undefined) => {
  const d = (s ?? '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-9) : '';
};

/** An email's SHA-256, hex (the seed keeps only this). */
export async function emailHashOf(email: string | null | undefined) {
  const e = (email ?? '').trim().toLowerCase();
  if (!e.includes('@')) return '';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(e));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Venue portfolios switched on (company → Settings; on unless switched off). */
export async function portfolioOn(db: D1Database) {
  return (await readSetting(db, 'site', SiteSettings)).venuePortfolio;
}

export interface VenueRow {
  id: string;
  name: string;
  name_key: string;
  suburb: string;
  suburb_key: string;
  state: string;
  region: string;
  area: string;
  slug: string | null;
  listing_id: string | null;
  hidden_at: string | null;
}

export const hitOf = (v: VenueRow & { listing_slug?: string | null }): VenueHit => ({
  id: v.id,
  name: v.name,
  suburb: v.suburb,
  state: v.state,
  area: v.area,
  region: v.region,
  ...(v.listing_slug ? { listing: v.listing_slug } : {}),
});

/** Public venues by name, suburb or area (case-insensitive); never a private venue or a hidden one. */
export async function searchPublic(db: D1Database, q: string, limit = 20): Promise<VenueHit[]> {
  const k = keyOf(q).slice(0, 60);
  if (k.length < 2) return [];
  const { results } = await db
    .prepare(
      `SELECT v.*, l.slug AS listing_slug FROM venues v LEFT JOIN vendor_listing l ON l.id = v.listing_id AND l.hidden = 0 AND l.approved_at IS NOT NULL
        WHERE v.visibility = 'public' AND v.hidden_at IS NULL AND (v.name_key LIKE ?1 OR v.suburb_key LIKE ?1 OR LOWER(v.area) LIKE ?1)
        ORDER BY (v.name_key LIKE ?2) DESC, v.name_key LIMIT ?3`,
    )
    .bind(`%${k}%`, `${k}%`, limit)
    .all<VenueRow & { listing_slug: string | null }>();
  return results.map(hitOf);
}

/** The state a region is in ('' when there's no region). */
const stateOf = (region: string) => regionOf(region)?.state ?? '';

/**
 * The public venue with this name in this suburb (or a seeded row of that name in the state with no suburb
 * yet, which then takes the suburb), else a new public row. Never a second row for the same place.
 */
export async function matchOrCreatePublic(db: D1Database, f: { name: string; suburb: string; region: string; state?: string; address?: string; website?: string; source: string }): Promise<{ venue: VenueRow; created: boolean }> {
  const name_key = keyOf(f.name);
  const suburb_key = keyOf(f.suburb);
  const state = (f.state || stateOf(f.region)).toUpperCase();
  const found = await db
    .prepare(
      `SELECT * FROM venues WHERE visibility = 'public' AND name_key = ?1 AND (state = ?2 OR ?2 = '' OR state = '') AND (suburb_key = ?3 OR suburb_key = '' OR ?3 = '')
        ORDER BY (suburb_key = ?3) DESC, (state = ?2) DESC LIMIT 1`,
    )
    .bind(name_key, state, suburb_key)
    .first<VenueRow>();
  const now = new Date().toISOString();
  if (found) {
    // A seeded row with no suburb (or region) yet learns it.
    if ((!found.suburb_key && suburb_key) || (!found.region && f.region)) {
      await db
        .prepare(`UPDATE venues SET suburb = CASE WHEN suburb_key = '' THEN ?1 ELSE suburb END, suburb_key = CASE WHEN suburb_key = '' THEN ?2 ELSE suburb_key END, region = CASE WHEN region = '' THEN ?3 ELSE region END, updated_at = ?4 WHERE id = ?5`)
        .bind(f.suburb.trim(), suburb_key, f.region, now, found.id)
        .run()
        .catch(() => undefined); // the same name and suburb already exists in this state: keep the row as it was
    }
    return { venue: found, created: false };
  }
  const id = `v_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const base = slugPart(`${f.name} ${f.suburb}`);
  const { results: taken } = await db.prepare(`SELECT slug FROM venues WHERE slug = ? OR slug LIKE ?`).bind(base, `${base}-%`).all<{ slug: string }>();
  const used = new Set(taken.map((r) => r.slug));
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  const r = regionOf(f.region);
  await db
    .prepare(
      `INSERT OR IGNORE INTO venues (id, name, name_key, suburb, suburb_key, state, address, region, area, lat, lon, approx, website, web_key, visibility, slug, source, source_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'public', ?, ?, ?, ?, ?)`,
    )
    .bind(id, f.name.trim(), name_key, f.suburb.trim(), suburb_key, state, f.address ?? '', f.region, r?.name ?? '', r?.lat ?? null, r?.lon ?? null, f.website ?? '', webKeyOf(f.website), slug, f.source, now.slice(0, 10), now, now)
    .run();
  // Two at once: the other one's row is the row.
  const row = await db.prepare(`SELECT * FROM venues WHERE visibility = 'public' AND name_key = ? AND suburb_key = ? AND state = ?`).bind(name_key, suburb_key, state).first<VenueRow>();
  return { venue: row!, created: row?.id === id };
}

const slugPart = (s: string) =>
  keyOf(s)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'venue';

export type ClaimBy = 'email' | 'abn' | 'phone' | 'website' | 'name';

/**
 * An unclaimed public venue this sign-up is, if any: the strongest match first (the same email, ABN, phone or
 * website as the venue on file; else the same name in the same state, with the same suburb or none on file).
 * A name alone never matches across states or two different suburbs.
 */
export async function matchUnclaimed(
  db: D1Database,
  f: { email: string; abn?: string; phone?: string; website?: string; name: string; suburb?: string; region: string },
): Promise<{ venue: VenueRow; by: ClaimBy } | null> {
  const open = `visibility = 'public' AND listing_id IS NULL`;
  const tries: [ClaimBy, string, string][] = [
    ['email', 'email_hash', await emailHashOf(f.email)],
    ['abn', 'abn', (f.abn ?? '').replace(/\D/g, '')],
    ['phone', 'phone_key', phoneKeyOf(f.phone)],
    ['website', 'web_key', webKeyOf(f.website)],
  ];
  for (const [by, col, v] of tries) {
    if (!v) continue;
    const venue = await db.prepare(`SELECT * FROM venues WHERE ${open} AND ${col} = ? ORDER BY created_at LIMIT 1`).bind(v).first<VenueRow>();
    if (venue) return { venue, by };
  }
  const state = stateOf(f.region);
  const suburb = keyOf(f.suburb);
  if (!state) return null;
  const venue = await db
    .prepare(`SELECT * FROM venues WHERE ${open} AND name_key = ?1 AND state = ?2 AND (suburb_key = ?3 OR suburb_key = '' OR ?3 = '') ORDER BY (suburb_key = ?3) DESC LIMIT 1`)
    .bind(keyOf(f.name), state, suburb)
    .first<VenueRow>();
  return venue ? { venue, by: 'name' } : null;
}

/** Attach a venue's listing to its row (a claim): the statement, for the join's batch. */
export const claimStatement = (db: D1Database, venueId: string, listingId: string, by: ClaimBy | 'created', now: string, f: { abn?: string; phone?: string; email_hash?: string }) =>
  db
    .prepare(
      `UPDATE venues SET listing_id = ?1, claimed_at = ?2, claimed_by = ?3, abn = CASE WHEN abn = '' THEN ?4 ELSE abn END, phone_key = CASE WHEN phone_key = '' THEN ?5 ELSE phone_key END,
         email_hash = CASE WHEN email_hash = '' THEN ?6 ELSE email_hash END, updated_at = ?2 WHERE id = ?7 AND listing_id IS NULL`,
    )
    .bind(listingId, now, by, (f.abn ?? '').replace(/\D/g, ''), phoneKeyOf(f.phone), f.email_hash ?? '', venueId);

// ------------------------------------------------------------------------------------------------ suppression

/**
 * Add an address to the remove-me list: it is never emailed by us again, and the listings and venues that
 * carry it are hidden (reversibly: Show brings a listing back; the address stays on the list). Asked to be
 * removed (remove_me): the listing is deleted 60 days on, unless it's shown again first (lib/retention.ts).
 */
export async function suppress(db: D1Database, email: string, o: { scope?: string; reason?: string; source?: string; note?: string; by?: string }) {
  const e = email.trim().toLowerCase();
  const hash = await emailHashOf(e);
  const now = new Date().toISOString();
  const [, venues, listings] = await db.batch([
    db
      .prepare(
        `INSERT INTO email_suppression (email, email_hash, scope, reason, source, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET scope = CASE WHEN excluded.scope = 'all' THEN 'all' ELSE email_suppression.scope END, reason = excluded.reason, note = excluded.note`,
      )
      .bind(e, hash, o.scope ?? 'all', o.reason ?? 'remove_me', o.source ?? '', o.note ?? '', o.by ?? '', now),
    db.prepare(`UPDATE venues SET hidden_at = COALESCE(hidden_at, ?1), hidden_reason = 'Asked to be removed', updated_at = ?1 WHERE email_hash = ?2`).bind(now, hash),
    // Asked to be removed: the listing's deletion clock starts too (lib/retention.ts: 60 days, then backups 30).
    db.prepare(`UPDATE vendor_listing SET hidden = 1, removal_at = CASE WHEN ?3 = 'remove_me' THEN COALESCE(removal_at, ?1) ELSE removal_at END, updated_at = ?1 WHERE LOWER(email) = ?2`).bind(now, e, o.reason ?? 'remove_me'),
    db.prepare(`UPDATE vendor_directory SET hidden = 1, updated_at = ? WHERE id IN (SELECT 'v:' || id FROM vendor_listing WHERE LOWER(email) = ?)`).bind(now, e),
  ]);
  return { venuesHidden: venues!.meta.changes ?? 0, listingsHidden: listings!.meta.changes ?? 0 };
}
