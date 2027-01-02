import { publicLook, CoupleRequest, inclusionLabel, SiteSettings, MAX_LIVE_SPECIALS, SpecialFields, ENQUIRY_STAGES, isBookedStage, LeadUpdate, Vendor as VendorShape, DEFAULT_VENDOR_LOOK, Enquiry, REQUEST_KIND_LABEL, RFQ_LINES, ThreadReply, VENDOR_SEARCH, ListingFields, ListingJoin, ListingPackage, MAX_INTEREST_VENUES, MAX_WORKED_VENUES, Promos, regionOf, REGIONS, VENUE_CATEGORY, VendorLook, VenueTag, type Listing, type ListingCard } from '@wp/shared';
import { recordEmailSource } from '../lib/emailSource';
import { Hono, type Context } from 'hono';
import type { Env } from '../env';
import { z } from 'zod';
import { hashPasscode, passcodeProblem, verifyPasscode } from '../lib/auth';
import { cellOf, kmBetween } from '../lib/directory';
import { buttonEmail, sendEmail } from '../lib/email';
import { allow } from '../lib/rateLimit';
import { afterCommit, isBusy, readJson } from '../lib/security';
import { jsonWritesOnly, requireMember, requireUser, signIn, type AdminEnv } from './auth';
import { changeDoc } from './planner';
import { tellCouple, weddingFacts } from '../lib/quoteRequests';
import { upcomingFor } from './expos';
import { recommendCounts } from './recs';
import { auditStatement, currentSpecials, specialOf, statusOf, sydneyToday, type SpecialRow } from '../lib/specials';
import { slugPart } from './signup';
import { ensureVendorCode, promoUses, readSetting } from './company';
import { linkByEmail } from './vendorCouples';
import { claimStatement, emailHashOf, hitOf, keyOf, matchOrCreatePublic, matchUnclaimed, portfolioOn, searchPublic, type VenueRow } from '../lib/venues';

/**
 * The vendor directory of vendors who've signed up (/api/directory, public) and a vendor's own listing
 * (/api/a/vendor, signed in). Listing is free and goes live straight away; the platform owner can hide a
 * listing. Couples' enquiries are kept for the vendor to read when they sign in (their email isn't shown
 * publicly). Each listing is mirrored into vendor_directory so the planner's finder shows it near a venue.
 */

type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503, code: string, message: string) => c.json({ error: { code, message } }, status);
const list = (s: string): string[] => {
  try {
    const v = JSON.parse(s) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** A listing's packages from the database, dropping anything that isn't a valid package. */
const packagesOf = (s: string | undefined): ListingPackage[] => {
  try {
    const v = JSON.parse(s ?? '[]') as unknown;
    if (!Array.isArray(v)) return [];
    return v.flatMap((x) => {
      const p = ListingPackage.safeParse(x);
      return p.success ? [p.data] : [];
    });
  } catch {
    return [];
  }
};

/** The lowest priced package's price (0 when none has a price). */
const cheapest = (ps: ListingPackage[]): number => {
  const prices = ps.map((p) => p.price).filter((n) => n > 0);
  return prices.length ? Math.min(...prices) : 0;
};

interface Row {
  id: string;
  user_id: string;
  slug: string;
  name: string;
  category: string;
  region: string;
  regions: string;
  contact_name: string;
  email: string;
  phone: string;
  website: string;
  instagram: string;
  about: string;
  price_from: number;
  photos: string;
  /** Older rows (before migration 0052) have none. */
  packages?: string;
  hidden: number;
  /** migration 0055: when the company approved it; null = waiting, not in the directory yet. */
  approved_at: string | null;
  created_at: string;
  booked?: number;
  /** migration 0058 */
  look?: string;
  logo_at?: string | null;
  /** migration 0060: a venue's address, suburb and capacity; any listing's ABN (private). */
  abn?: string;
  address?: string;
  suburb?: string;
  capacity_ceremony?: number;
  capacity_reception?: number;
}
/** Their saved look, or the default (an older or damaged value never breaks their account). */
const lookOf = (s: string | undefined): VendorLook => {
  try {
    const r = VendorLook.safeParse(JSON.parse(s || '{}'));
    return r.success ? r.data : DEFAULT_VENDOR_LOOK;
  } catch {
    return DEFAULT_VENDOR_LOOK;
  }
};
/** A logo: PNG, JPEG or WebP (never SVG: it can carry script), up to 200 KB. */
export const MAX_LOGO = 200_000;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
const LogoUpload = z.object({ type: z.enum(LOGO_TYPES), data: z.string().max(Math.ceil(MAX_LOGO * 1.4)) }).strict();
/** A photo from a venue they've worked at (the browser shrinks it to 1600 px first). */
export const MAX_VENUE_PHOTO = 600_000;
export const MAX_VENUE_PHOTOS = 6;
const VenuePhotoUpload = z
  .object({ type: z.enum(LOGO_TYPES), data: z.string().max(Math.ceil(MAX_VENUE_PHOTO * 1.4)), width: z.number().int().min(200).max(4000), height: z.number().int().min(200).max(4000) })
  .strict();
const venuePhotoUrl = (id: string) => `/api/directory/venue-photo/${encodeURIComponent(id)}`;
/** The photos on one vendor's tag at one venue, in their order. */
async function tagPhotos(db: D1Database, listingId: string, venueId: string) {
  const { results } = await db
    .prepare(`SELECT id, width, height FROM vendor_venue_photos WHERE listing_id = ? AND venue_id = ? ORDER BY sort, created_at`)
    .bind(listingId, venueId)
    .all<{ id: string; width: number; height: number }>();
  return results.map((p) => ({ id: p.id, url: venuePhotoUrl(p.id), width: p.width, height: p.height }));
}
/** Every photo a vendor took at a venue: gone from R2 and the list (the venue came off their worked-at list). */
async function dropTagPhotos(env: { DB: D1Database; MEDIA?: R2Bucket }, listingId: string, venueId: string) {
  const { results } = await env.DB.prepare(`SELECT r2_key FROM vendor_venue_photos WHERE listing_id = ? AND venue_id = ?`).bind(listingId, venueId).all<{ r2_key: string }>();
  for (const p of results) await env.MEDIA?.delete(p.r2_key);
  await env.DB.prepare(`DELETE FROM vendor_venue_photos WHERE listing_id = ? AND venue_id = ?`).bind(listingId, venueId).run();
}
function imageBytes(data: string, type: (typeof LOGO_TYPES)[number], max = MAX_LOGO, tooBig = 'That logo is too big. Try a smaller one (under 200 KB).'): Uint8Array | string {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  } catch {
    return 'That image could not be read.';
  }
  if (!bytes.byteLength) return 'That image could not be read.';
  if (bytes.byteLength > max) return tooBig;
  const head = String.fromCharCode(...bytes.slice(0, 12));
  const real = type === 'image/jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 : type === 'image/png' ? bytes[0] === 0x89 && head.slice(1, 4) === 'PNG' : head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP';
  return real ? bytes : 'That isn’t the image it says it is. Save your logo as a PNG or JPEG.';
}
const imageResponse = (row: { type: string; data: ArrayBuffer | number[] }, cache: string) =>
  new Response(row.data instanceof ArrayBuffer ? row.data : new Uint8Array(row.data).buffer, {
    headers: { 'content-type': row.type, 'cache-control': cache, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" },
  });
const card = (r: Row): ListingCard => ({
  slug: r.slug,
  name: r.name,
  category: r.category,
  region: r.region,
  regions: list(r.regions),
  about: r.about.length > 220 ? `${r.about.slice(0, 217).trimEnd()}…` : r.about,
  // No "from" price set: their cheapest package can stand in.
  priceFrom: r.price_from || cheapest(packagesOf(r.packages)),
  photo: list(r.photos)[0] ?? '',
  booked: r.booked ?? 0,
});
const full = (r: Row): Listing => ({
  ...card(r),
  about: r.about,
  contactName: r.contact_name,
  phone: r.phone,
  website: r.website,
  instagram: r.instagram.replace(/^@/, ''),
  photos: list(r.photos),
  packages: packagesOf(r.packages),
  ...(r.logo_at ? { logo: `/api/directory/logo/${encodeURIComponent(r.slug)}?v=${encodeURIComponent(r.logo_at)}` } : {}),
  // A venue's own details (Job 14).
  ...(r.category === VENUE_CATEGORY ? { address: r.address ?? '', suburb: r.suburb ?? '', capacityCeremony: r.capacity_ceremony ?? 0, capacityReception: r.capacity_reception ?? 0 } : {}),
});

/** Approved, shown listings tagged at a venue (worked there, or happy to), most booked first. */
async function taggedAt(db: D1Database, table: 'vendor_venues' | 'vendor_venue_interests', venueId: string): Promise<ListingCard[]> {
  const { results } = await db
    .prepare(`SELECT l.*, ${BOOKED} AS booked FROM ${table} t JOIN vendor_listing l ON l.id = t.listing_id WHERE t.venue_id = ? AND l.hidden = 0 AND l.approved_at IS NOT NULL ORDER BY booked DESC, t.created_at LIMIT 60`)
    .bind(venueId)
    .all<Row>();
  return results.map(card);
}
const BOOKED = `(SELECT COUNT(*) FROM vendor_use u WHERE u.dir_id = 'v:' || l.id AND u.booked = 1)`;

/** Keep the listing's row in the shared directory in step (at its home region's centre). */
function mirror(db: D1Database, id: string, f: { name: string; category: string; region: string; phone: string; website: string }, hidden: boolean, now: string) {
  const r = regionOf(f.region)!;
  return db
    .prepare(
      `INSERT INTO vendor_directory (id, source, category, name, lat, lon, cell, address, phone, email, website, hidden, first_seen, updated_at)
       VALUES (?, 'listed', ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET category = excluded.category, name = excluded.name, lat = excluded.lat, lon = excluded.lon, cell = excluded.cell,
         address = excluded.address, phone = excluded.phone, website = excluded.website, hidden = excluded.hidden, updated_at = excluded.updated_at`,
    )
    .bind(`v:${id}`, f.category, f.name, r.lat, r.lon, cellOf(r.lat, r.lon), r.name, f.phone, f.website, hidden ? 1 : 0, now, now);
}

/** Listed vendors who work within `km` of a point (their home region or one they travel to), most booked first. */
export async function listedNear(db: D1Database, category: string, lat: number, lon: number, km: number): Promise<(ListingCard & { km: number; id: string; phone: string; website: string })[]> {
  const near = REGIONS.filter((r) => kmBetween(lat, lon, r.lat, r.lon) <= Math.max(km, 60)).map((r) => r.slug);
  if (!near.length) return [];
  const { results } = await db.prepare(`SELECT l.*, ${BOOKED} AS booked FROM vendor_listing l WHERE l.hidden = 0 AND l.approved_at IS NOT NULL AND l.category = ?`).bind(category).all<Row>();
  return results
    .filter((r) => near.includes(r.region) || list(r.regions).some((x) => near.includes(x)))
    .map((r) => {
      const home = regionOf(r.region)!;
      return { ...card(r), id: `v:${r.id}`, phone: r.phone, website: r.website, km: Math.round(kmBetween(lat, lon, home.lat, home.lon)) };
    })
    .sort((a, b) => b.booked - a.booked || a.km - b.km);
}

/**
 * The couple's venue in the shared list (Job 17; the part of Job 12 it needs): public venues with the name of
 * the event's venue, the wedding's own private venue (Job 12, when there is one), and any venue with a real pin
 * within about 200 m of theirs. Never shown to anyone: it only picks which tagged vendors to show this couple.
 */
export async function venueIdsFor(db: D1Database, weddingId: string, eventKey: string, lat: number, lon: number): Promise<string[]> {
  const ev = await db.prepare(`SELECT venue FROM event WHERE wedding_id = ? AND key = ? AND deleted_at IS NULL`).bind(weddingId, eventKey).first<{ venue: string | null }>();
  const name = (ev?.venue ?? '').trim();
  const keys = [...new Set([keyOf(name), keyOf(name.split(',')[0])].filter((k) => k.length >= 3))];
  const ids = new Set<string>();
  for (const k of keys) {
    const { results } = await db.prepare(`SELECT id FROM venues WHERE visibility = 'public' AND hidden_at IS NULL AND name_key = ?`).bind(k).all<{ id: string }>();
    for (const r of results) ids.add(r.id);
  }
  // Their own venue (Job 12), and the listed venue it was chosen from.
  const { results: own } = await db.prepare(`SELECT id, source FROM venues WHERE visibility = 'private' AND wedding_id = ?`).bind(weddingId).all<{ id: string; source: string }>();
  for (const r of own) {
    ids.add(r.id);
    if (r.source.startsWith('listed:')) ids.add(r.source.slice(7));
  }
  const d = 0.003;
  const { results: pins } = await db
    .prepare(`SELECT id, lat, lon FROM venues WHERE approx = 0 AND hidden_at IS NULL AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`)
    .bind(lat - d, lat + d, lon - d, lon + d)
    .all<{ id: string; lat: number; lon: number }>();
  for (const r of pins) if (kmBetween(lat, lon, r.lat, r.lon) <= 0.2) ids.add(r.id);
  return [...ids];
}

type NearHit = ListingCard & { km: number; id: string; phone: string; website: string };
/**
 * Listed vendors of this kind who've worked at the couple's venue, and (Job 17) those happy to work there, in
 * that order; a vendor on both is only in the first. Distance never hides them (their km is still shown).
 */
export async function taggedAtVenue(db: D1Database, category: string, venueIds: string[], lat: number, lon: number): Promise<{ worked: NearHit[]; happy: NearHit[] }> {
  if (!venueIds.length || !(await portfolioOn(db))) return { worked: [], happy: [] };
  const marks = venueIds.map(() => '?').join(', ');
  const of = async (table: 'vendor_venues' | 'vendor_venue_interests') =>
    (
      await db
        .prepare(`SELECT DISTINCT l.*, ${BOOKED} AS booked FROM ${table} t JOIN vendor_listing l ON l.id = t.listing_id WHERE t.venue_id IN (${marks}) AND l.hidden = 0 AND l.approved_at IS NOT NULL AND l.category = ?`)
        .bind(...venueIds, category)
        .all<Row>()
    ).results.map((r) => {
      const home = regionOf(r.region)!;
      return { ...card(r), id: `v:${r.id}`, phone: r.phone, website: r.website, km: Math.round(kmBetween(lat, lon, home.lat, home.lon)) };
    });
  const worked = (await of('vendor_venues')).sort((a, b) => b.booked - a.booked || a.km - b.km);
  const seen = new Set(worked.map((w) => w.id));
  const happy = (await of('vendor_venue_interests')).filter((h) => !seen.has(h.id)).sort((a, b) => a.km - b.km);
  return { worked, happy };
}

const longDate = (ymd: string) => (ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
/** The vendor's own link to one lead in their Enquiries. */
export const leadLink = (env: Env, id: string) => `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}/vendors/me?tab=enquiries&lead=${encodeURIComponent(id)}`;

/**
 * Files a request in the vendor's Enquiries (the one inbox: Job 18) and emails their business address a short
 * summary with a button straight to that lead (when the site's email is on; it's in Enquiries either way).
 */
export async function fileEnquiry(
  env: Env,
  l: { id: string; name: string; email: string },
  e: { name: string; email: string; phone: string; date: string; guests: number; message: string; kind: 'quote' | 'callback' | 'consult'; venue: string; includes: string[]; weddingId: string | null; specialId?: string | null },
): Promise<string> {
  const id = crypto.randomUUID();
  // The special it's about (Job 20): only one of this vendor's own, and only while it's showing.
  const special = e.specialId ? (await currentSpecials(env.DB, [l.id])).get(l.id)?.find((s) => s.id === e.specialId) : undefined;
  await env.DB.prepare(
    `INSERT INTO vendor_enquiry (id, listing_id, name, email, phone, date, guests, message, read, created_at, kind, venue, includes, wedding_id, special_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, l.id, e.name, e.email, e.phone, e.date, e.guests, e.message, new Date().toISOString(), e.kind, e.venue, JSON.stringify(e.includes), e.weddingId, special?.id ?? null)
    .run();
  const when = longDate(e.date);
  const what = REQUEST_KIND_LABEL[e.kind] ?? 'Quote';
  const m = buttonEmail({
    heading: `${what} request for ${l.name}`,
    lines: [
      `${e.name}${when ? `, marrying ${when}` : ''}${e.venue ? ` at ${e.venue}` : ''}${e.guests ? `, about ${e.guests} guests` : ''}.`,
      ...(special ? [`About your special: ${special.title}.`] : []),
      ...(e.includes.length ? [`They'd like: ${e.includes.join(', ')}.`] : []),
      ...(e.message ? [e.message.slice(0, 600)] : []),
      e.weddingId ? 'Reply in the app: they see it on their plan.' : `Reply in the app, or to them at ${e.email}${e.phone ? ` or ${e.phone}` : ''}.`,
    ],
    button: 'Open it in your Enquiries',
    link: leadLink(env, id),
  });
  await sendEmail(env, { to: l.email, subject: `${what} request from ${e.name}`, ...m }).catch(() => false);
  return id;
}

type ThreadRow = { id: string; sender: string; body: string; created_at: string; read_at: string | null };
const threadOf = async (db: D1Database, enquiryId: string) =>
  (await db.prepare(`SELECT id, sender, body, created_at, read_at FROM vendor_enquiry_messages WHERE enquiry_id = ? ORDER BY created_at LIMIT 300`).bind(enquiryId).all<ThreadRow>()).results.map((m) => ({
    id: m.id,
    from: m.sender as 'couple' | 'vendor',
    body: m.body,
    at: m.created_at,
    read: !!m.read_at,
  }));

/**
 * A couple's requests from their plan (Job 18), at /api/a/w/:wid/requests: what to prefill, send one (a quote,
 * a call back or a consult) to a listed vendor, and the thread of replies on each.
 */
export function coupleRequestRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');
  const wid = (c: C) => c.req.param('wid')!;

  /** The wedding's own details, to prefill a request: its date, about how many guests, the venue, who's asking. */
  app.get('/prefill', async (c) => {
    const f = await weddingFacts(c.env.DB, wid(c));
    if (!f) return err(c, 404, 'not_found', 'Wedding not found.');
    let date = '';
    try {
      date = f.ev ? new Date(f.ev.starts_at).toLocaleDateString('en-CA', { timeZone: f.w.timezone || 'Australia/Sydney' }) : '';
    } catch {
      date = '';
    }
    return c.json({ couple: f.couple, date, guests: f.guests, venue: f.ev?.venue ?? '', includes: RFQ_LINES });
  });

  /** Their requests and each thread (newest first). */
  app.get('/', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT e.id, e.kind, e.date, e.guests, e.venue, e.message, e.stage, e.created_at, l.slug, l.name AS vendor, l.category
         FROM vendor_enquiry e JOIN vendor_listing l ON l.id = e.listing_id WHERE e.wedding_id = ? ORDER BY e.created_at DESC LIMIT 100`,
    )
      .bind(wid(c))
      .all<{ id: string; kind: string; date: string; guests: number; venue: string; message: string; stage: string; created_at: string; slug: string; vendor: string; category: string }>();
    const out = [];
    for (const r of results) out.push({ id: r.id, kind: r.kind, date: r.date, guests: r.guests, venue: r.venue, message: r.message, at: r.created_at, slug: r.slug, vendor: r.vendor, category: r.category, thread: await threadOf(c.env.DB, r.id) });
    return c.json({ requests: out });
  });

  /** Send a request to a listed vendor: it lands in their Enquiries (and their inbox), and they're on the plan. */
  app.post('/', writer, async (c) => {
    const db = c.env.DB;
    if (!(await portfolioOn(db))) return err(c, 404, 'not_found', 'Requests from your plan are switched off; ask on the vendor’s page instead.');
    const b = CoupleRequest.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the request.');
    const l = await db.prepare(`SELECT id, name, email, category, phone, website, region FROM vendor_listing WHERE slug = ? AND hidden = 0 AND approved_at IS NOT NULL`).bind(b.data.slug).first<{
      id: string; name: string; email: string; category: string; phone: string; website: string; region: string;
    }>();
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t listed any more.');
    const t = b.data;
    const f = await weddingFacts(db, wid(c));
    if (!f) return err(c, 404, 'not_found', 'Wedding not found.');
    const message = t.message || `${REQUEST_KIND_LABEL[t.kind]} request from ${f.couple}.`;
    // A second tap on the same request (the same vendor, kind and words within ten minutes) is the first one.
    const dup = await db
      .prepare(`SELECT id FROM vendor_enquiry WHERE wedding_id = ? AND listing_id = ? AND kind = ? AND message = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1`)
      .bind(wid(c), l.id, t.kind, message, new Date(Date.now() - 600_000).toISOString())
      .first<{ id: string }>();
    if (dup) return c.json({ ok: true, id: dup.id });
    // Three to the same vendor a day, and twenty in all a day, per wedding.
    if (!(await allow(db, `req-l:${wid(c)}:${l.id}`, 3, 86_400_000))) return err(c, 429, 'slow_down', `You’ve sent ${l.name} three requests today. They’ll reply in the app; try again tomorrow if you need to.`);
    if (!(await allow(db, `req-w:${wid(c)}`, 20, 86_400_000))) return err(c, 429, 'slow_down', 'That’s twenty requests today. Try again tomorrow.');
    const id = await fileEnquiry(c.env, l, { name: f.couple, email: c.get('user').email, phone: '', date: t.date, guests: t.guests, message, kind: t.kind, venue: t.venue, includes: t.includes, weddingId: wid(c), specialId: t.specialId ?? null });
    // On their plan: added if they weren't, "Pricing" (asked) if they were only an idea.
    const today = new Date().toISOString().slice(0, 10);
    await afterCommit(() => changeDoc(db, wid(c), 'vendors', '', (d) => {
      const v = d.list.find((x) => x.dirId === `v:${l.id}`);
      if (v) {
        if (v.status === 'idea' || v.status === 'contacted') Object.assign(v, { status: 'requested', askedOn: v.askedOn || today });
        return;
      }
      if (d.list.length >= 200) return false;
      d.list.push({
        ...(VendorShape.parse({ id: crypto.randomUUID().slice(0, 12), name: l.name.slice(0, 120) })),
        category: (VENDOR_SEARCH[l.category]?.label ?? l.category).slice(0, 60),
        status: 'requested',
        phone: l.phone.slice(0, 40),
        website: l.website.slice(0, 300),
        dirId: `v:${l.id}`,
        askedOn: today,
      });
    })).catch(() => false);
    return c.json({ ok: true, id });
  });

  /** Reply in a request's thread (in the app only at launch). */
  app.post('/:id/messages', writer, async (c) => {
    const b = ThreadReply.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Write a reply first.');
    const e = await c.env.DB.prepare(`SELECT id FROM vendor_enquiry WHERE id = ? AND wedding_id = ?`).bind(c.req.param('id'), wid(c)).first<{ id: string }>();
    if (!e) return err(c, 404, 'not_found', 'That request isn’t here any more.');
    if (!(await allow(c.env.DB, `thread:${wid(c)}`, 120, 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of messages. Try again in a little while.');
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) VALUES (?, ?, 'couple', ?, ?)`).bind(crypto.randomUUID(), e.id, b.data.body, new Date().toISOString()),
      c.env.DB.prepare(`UPDATE vendor_enquiry_messages SET read_at = ? WHERE enquiry_id = ? AND sender = 'vendor' AND read_at IS NULL`).bind(new Date().toISOString(), e.id),
      c.env.DB.prepare(`UPDATE vendor_enquiry SET read = 0 WHERE id = ?`).bind(e.id),
    ]);
    return c.json({ ok: true, thread: await threadOf(c.env.DB, e.id) });
  });

  return app;
}

export function directoryRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly);
  const ipOf = (c: C) => c.req.header('CF-Connecting-IP') ?? 'local';

  /** Browse: by what they do, where they work, and words in their name or description. */
  app.get('/', async (c) => {
    if (!(await allow(c.env.DB, `dir:${ipOf(c)}`, 600, 3_600_000))) return err(c, 429, 'slow_down', 'Please wait a minute.');
    const category = c.req.query('category') ?? '';
    const region = c.req.query('region') ?? '';
    const q = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 60);
    const where = ['l.hidden = 0', 'l.approved_at IS NOT NULL'];
    const args: string[] = [];
    if (category) {
      where.push('l.category = ?');
      args.push(category);
    }
    if (region && regionOf(region)) {
      where.push(`(l.region = ? OR l.regions LIKE ?)`);
      args.push(region, `%"${region}"%`);
    }
    if (q) {
      where.push(`(LOWER(l.name) LIKE ? OR LOWER(l.about) LIKE ?)`);
      args.push(`%${q}%`, `%${q}%`);
    }
    const { results } = await c.env.DB.prepare(`SELECT l.*, ${BOOKED} AS booked FROM vendor_listing l WHERE ${where.join(' AND ')} ORDER BY booked DESC, l.created_at DESC LIMIT 120`)
      .bind(...args)
      .all<Row>();
    return c.json({ results: results.map(card) });
  });

  /** One vendor's page (no email: couples reach them with an enquiry). */
  app.get('/v/:slug', async (c) => {
    const r = await c.env.DB.prepare(`SELECT l.*, ${BOOKED} AS booked FROM vendor_listing l WHERE l.slug = ? AND l.hidden = 0 AND l.approved_at IS NOT NULL`).bind(c.req.param('slug')).first<Row>();
    if (!r) return err(c, 404, 'not_found', 'That vendor isn’t listed any more.');
    const page = full(r);
    page.look = publicLook(lookOf(r.look));
    // Its specials showing today (Job 20): the title, what's included, the dates, when it applies, the terms.
    if (await portfolioOn(c.env.DB)) {
      page.specials = (await currentSpecials(c.env.DB, [r.id])).get(r.id) ?? [];
      // Upcoming expos they're at (Job 21): "Find us at".
      page.expos = await upcomingFor(c.env.DB, r.id);
      // Booked couples who recommend them (Job 24): the count only.
      page.recommends = (await recommendCounts(c.env.DB, [r.id])).get(r.id) ?? 0;
    }
    // A venue's page (Job 14): vendors who've worked there, then (quieter) those happy to.
    if (r.category === VENUE_CATEGORY && (await portfolioOn(c.env.DB))) {
      const v = await c.env.DB.prepare(`SELECT id FROM venues WHERE listing_id = ? AND visibility = 'public'`).bind(r.id).first<{ id: string }>();
      page.workedHere = v ? await taggedAt(c.env.DB, 'vendor_venues', v.id) : [];
      // Photos from this venue by the vendors who've worked here (shown listings only), the newest twelve.
      page.venuePhotos = v
        ? (
            await c.env.DB.prepare(
              `SELECT p.id, p.width, p.height, l.name, l.slug FROM vendor_venue_photos p JOIN vendor_listing l ON l.id = p.listing_id
                 JOIN vendor_venues t ON t.listing_id = p.listing_id AND t.venue_id = p.venue_id
                WHERE p.venue_id = ? AND l.hidden = 0 AND l.approved_at IS NOT NULL ORDER BY p.created_at DESC LIMIT 12`,
            )
              .bind(v.id)
              .all<{ id: string; width: number; height: number; name: string; slug: string }>()
          ).results.map((p) => ({ id: p.id, url: venuePhotoUrl(p.id), width: p.width, height: p.height, by: p.name, slug: p.slug }))
        : [];
      page.happyHere = v ? await taggedAt(c.env.DB, 'vendor_venue_interests', v.id) : [];
    }
    return c.json(page);
  });

  /** The shared venue list, by name, suburb or area (public venues only; Job 10's picker and couples' search). */
  app.get('/venues', async (c) => {
    if (!(await portfolioOn(c.env.DB))) return err(c, 404, 'not_found', 'Not here.');
    if (!(await allow(c.env.DB, `dir-venues:${ipOf(c)}`, 600, 3_600_000))) return err(c, 429, 'slow_down', 'Please wait a minute.');
    return c.json({ results: await searchPublic(c.env.DB, c.req.query('q') ?? '') });
  });

  /** A listed vendor's logo (its address changes when they change it, so it can be kept a long time). */
  /** A photo from a venue (a shown vendor's, on their worked-at list; the venue not hidden). */
  app.get('/venue-photo/:id', async (c) => {
    if (!(await allow(c.env.DB, `dir-vphoto:${ipOf(c)}`, 2400, 3_600_000))) return err(c, 429, 'slow_down', 'Please wait a minute.');
    const p = await c.env.DB.prepare(
      `SELECT p.r2_key FROM vendor_venue_photos p JOIN vendor_listing l ON l.id = p.listing_id JOIN venues v ON v.id = p.venue_id
        WHERE p.id = ? AND l.hidden = 0 AND l.approved_at IS NOT NULL AND v.hidden_at IS NULL`,
    )
      .bind(c.req.param('id'))
      .first<{ r2_key: string }>();
    const obj = p ? await c.env.MEDIA?.get(p.r2_key) : null;
    if (!obj || !('body' in obj)) return err(c, 404, 'not_found', 'No photo here.');
    return new Response(obj.body, {
      headers: { 'content-type': obj.httpMetadata?.contentType ?? 'image/jpeg', 'cache-control': 'public, max-age=604800', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" },
    });
  });

  app.get('/logo/:slug', async (c) => {
    if (!(await allow(c.env.DB, `dir-logo:${ipOf(c)}`, 2400, 3_600_000))) return err(c, 429, 'slow_down', 'Please wait a minute.');
    const row = await c.env.DB.prepare(
      `SELECT g.type, g.data FROM vendor_logo g JOIN vendor_listing l ON l.id = g.listing_id WHERE l.slug = ? AND l.hidden = 0 AND l.approved_at IS NOT NULL`,
    )
      .bind(c.req.param('slug'))
      .first<{ type: string; data: ArrayBuffer | number[] }>();
    if (!row) return err(c, 404, 'not_found', 'No logo here.');
    return imageResponse(row, 'public, max-age=604800');
  });

  /** A visitor asks a vendor about their wedding from the vendor's page (Job 18: a quote, a call back or a consult). */
  app.post('/v/:slug/enquire', async (c) => {
    if (!(await allow(c.env.DB, `enquire:${ipOf(c)}`, 12, 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of enquiries. Try again in an hour.');
    const b = Enquiry.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the form.');
    if (b.data.company) return c.json({ ok: true }); // a bot
    const l = await c.env.DB.prepare(`SELECT id, name, email FROM vendor_listing WHERE slug = ? AND hidden = 0 AND approved_at IS NOT NULL`).bind(c.req.param('slug')).first<{ id: string; name: string; email: string }>();
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t listed any more.');
    const id = await fileEnquiry(c.env, l, { ...b.data, weddingId: null });
    return c.json({ ok: true, id });
  });

  /** A vendor joins: their account and their listing in one go, then signed in. */
  app.post('/join', async (c) => {
    if (!c.env.SESSION_SECRET) return err(c, 500, 'not_configured', 'Sign-up is not set up yet.');
    if (!(await allow(c.env.DB, `vjoin:${ipOf(c)}`, 5, 3_600_000))) return err(c, 429, 'slow_down', 'Too many sign-ups from here. Try again in an hour.');
    const b = ListingJoin.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the form.');
    const f = b.data;
    if (f.company) return c.json({ ok: true }); // a bot
    const weak = passcodeProblem(f.passcode);
    if (weak) return err(c, 400, 'weak_passcode', weak);
    const db = c.env.DB;
    // One email can be a couple and a vendor: an account that has no listing yet (a couple's) gets one added,
    // once its own passcode is given here. Never a second listing, and never without the passcode.
    const existing = await db.prepare(`SELECT id, pass_hash FROM user WHERE email = ?`).bind(f.email).first<{ id: string; pass_hash: string | null }>();
    if (existing) {
      if (await db.prepare(`SELECT 1 FROM vendor_listing WHERE user_id = ?`).bind(existing.id).first()) return err(c, 409, 'exists', 'That email already has a listing. Sign in to it instead.');
      if (!(await verifyPasscode(f.passcode, existing.pass_hash)))
        return err(c, 409, 'exists', 'There is already an account with that email (your wedding’s, perhaps). Use that account’s passcode here to add your listing to it, or sign in.');
    }
    // A venue (Job 14) is one place: the shared list's row for it is matched (an unclaimed seeded venue, by
    // email, ABN, phone, website or name) or made, and the new listing is attached to it (a basic claim).
    // Its listing has an address, not travel regions.
    const venue = f.category === VENUE_CATEGORY;
    let claim: { venue: VenueRow; by: 'email' | 'abn' | 'phone' | 'website' | 'name' | 'created' } | null = null;
    if (venue) {
      const match = await matchUnclaimed(db, { email: f.email, abn: f.abn, phone: f.phone, website: f.website, name: f.name, suburb: f.suburb, region: f.region });
      if (match) claim = match;
      else {
        const made = await matchOrCreatePublic(db, { name: f.name, suburb: f.suburb, region: f.region, address: f.address, website: f.website, source: 'join' });
        if (made.venue.listing_id) return err(c, 409, 'claimed', 'That venue is already listed by its own account. If it’s yours, sign in, or contact us and we’ll sort it out.');
        claim = { venue: made.venue, by: made.created ? 'created' : 'name' };
      }
    }
    const base = slugPart(f.name);
    const { results: taken } = await db.prepare(`SELECT slug FROM vendor_listing WHERE slug = ? OR slug LIKE ?`).bind(base, `${base}-%`).all<{ slug: string }>();
    const used = new Set(taken.map((r) => r.slug));
    let slug = base;
    const now = new Date().toISOString();
    const userId = existing?.id ?? crypto.randomUUID();
    const id = crypto.randomUUID();
    const regions = venue ? [] : [...new Set(f.regions.filter((r) => r !== f.region))];
    const passHash = existing ? '' : await hashPasscode(f.passcode);
    const emailHash = claim ? await emailHashOf(f.email) : '';
    const made = async () => !!(await db.prepare(`SELECT 1 FROM vendor_listing WHERE id = ?`).bind(id).first());
    for (let attempt = 0; ; attempt++) {
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      try {
        await db.batch([
          ...(existing
            ? []
            : [
                db.prepare(`INSERT INTO user (id, email, name, pass_hash, first_name, marketing_opt_in, marketing_opt_in_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`).bind(
                  userId, f.email, f.contactName || f.name, passHash, f.contactName.split(' ')[0] ?? '', now, now, now,
                ),
              ]),
          db.prepare(
            `INSERT INTO vendor_listing (id, user_id, slug, name, category, region, regions, contact_name, email, phone, website, instagram, about, price_from, photos, packages, hidden, approved_at, created_at, updated_at,
               abn, address, suburb, capacity_ceremony, capacity_reception)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(id, userId, slug, f.name, f.category, f.region, JSON.stringify(regions), f.contactName, f.email, f.phone, f.website, f.instagram.replace(/^@/, ''), f.about, f.priceFrom, JSON.stringify(f.photos), JSON.stringify(f.packages), now, now,
            f.abn, venue ? f.address : '', venue ? f.suburb : '', venue ? f.capacityCeremony : 0, venue ? f.capacityReception : 0),
          // Waiting for approval: not in the planner's finder yet either.
          mirror(db, id, f, true, now),
          ...(claim ? [claimStatement(db, claim.venue.id, id, claim.by, now, { abn: f.abn, phone: f.phone, email_hash: emailHash })] : []),
        ]);
        break;
      } catch (e) {
        // It saved, and only the answer was lost: they've joined.
        if (await afterCommit(made)) break;
        // The same email at the same moment: that one sign-up stands. Otherwise another business took the address
        // (the same name, just then) or the database was busy: the next free address, a few times. Never "there is
        // already an account" to someone who hasn't one.
        const theirs = await afterCommit(() => db.prepare(`SELECT (SELECT COUNT(*) FROM user WHERE email = ?1) AS account, (SELECT COUNT(*) FROM vendor_listing l JOIN user u ON u.id = l.user_id WHERE u.email = ?1) AS listing`).bind(f.email).first<{ account: number; listing: number }>());
        if (theirs && (existing ? theirs.listing : theirs.account)) return err(c, 409, 'exists', 'There is already an account with that email. Sign in instead.');
        if (/UNIQUE/i.test(String(e))) used.add(slug);
        else if (isBusy(e)) await new Promise((ok) => setTimeout(ok, 60 * (attempt + 1)));
        else throw e;
        if (attempt >= 4) return err(c, 503, 'busy', 'We couldn’t finish your listing just then. Please try again.');
      }
    }
    // Their business email, as they gave it to list themselves (send-20: the only kind ever emailed a request).
    await afterCommit(() => recordEmailSource(db, id, f.email, 'vendor_join', userId)).catch(() => undefined);
    // Their partner code for their couples (10% off), made straight away.
    await afterCommit(() => ensureVendorCode(db, id, f.name)).catch(() => '');
    // Couples who already have them in their planner (by this email: invited them, or asked for a quote) are
    // their couples from the start, with those quote requests waiting.
    await afterCommit(() => linkByEmail(db, id, f.email)).catch(() => undefined);
    await signIn(c, { id: userId, email: f.email });
    // A venue: which row it now owns, and how it was matched (the company sees this when approving).
    return c.json({ slug, ...(claim ? { venue: { id: claim.venue.id, name: claim.venue.name, matched: claim.by } } : {}) });
  });

  return app;
}

/** Where an enquiry is in the vendor's pipeline (Job 19); an old "replied" is "followup". */
type Stage = (typeof ENQUIRY_STAGES)[number];
const stageOf = (s: string): Stage => (s === 'replied' ? 'followup' : (ENQUIRY_STAGES as readonly string[]).includes(s) ? (s as Stage) : 'new');

/**
 * Job 19: a lead with a wedding moves onto or off Booked. On: the vendor is booked on the couple's plan (added if
 * they weren't on it; the quote and deposit filled in if the couple hadn't), so "still need a florist" clears. Off
 * (an earlier stage, or Lost): no longer booked there (quoted if there's a quote, else asked), and the prompt can
 * come back. Either way a short note goes in the request's thread, and an email when the site's email is on.
 * Nothing is charged: the amounts are a record.
 *
 * The couple's plan is changed first, and a busy database stops there: tried again, it's all done. (It used to be
 * the last step, so a busy moment left the lead Booked and the couple's plan never told.)
 */
async function bookOnPlan(db: D1Database, l: { id: string; name: string; category: string; phone: string; website: string }, e: { wedding_id: string; quote_amount: number; deposit_amount: number }, booked: boolean) {
  const dir = `v:${l.id}`;
  await changeDoc(db, e.wedding_id, 'vendors', '', (d) => {
    const v = d.list.find((x) => x.dirId === dir);
    if (booked) {
      if (v) {
        v.status = 'booked';
        if (!v.quote && e.quote_amount) v.quote = e.quote_amount;
        if (!v.deposit && e.deposit_amount) v.deposit = e.deposit_amount;
        return;
      }
      if (d.list.length >= 200) return false;
      d.list.push({
        ...VendorShape.parse({ id: crypto.randomUUID().slice(0, 12), name: l.name.slice(0, 120) }),
        category: (VENDOR_SEARCH[l.category]?.label ?? l.category).slice(0, 60),
        status: 'booked',
        phone: l.phone.slice(0, 40),
        website: l.website.slice(0, 300),
        dirId: dir,
        quote: e.quote_amount,
        deposit: e.deposit_amount,
      });
      return;
    }
    if (!v || v.status !== 'booked') return false;
    v.status = v.quotes.length || v.quote ? 'quoted' : 'requested';
  });
}
const BusyDates = z
  .object({
    dates: z
      .array(z.object({ date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Dates look like 2027-03-14.'), note: z.string().max(120, 'Keep each note short.').optional() }).strict())
      .max(400, 'That’s too many dates.'),
  })
  .strict();

/** A listing's busy dates, earliest first. */
async function busyOf(db: D1Database, listingId: string) {
  const { results } = await db.prepare(`SELECT date, note FROM vendor_busy WHERE listing_id = ? ORDER BY date ASC`).bind(listingId).all<{ date: string; note: string }>();
  return results.map((b) => ({ date: b.date, note: b.note }));
}

/** A vendor's own listing and enquiries, signed in. */
export function vendorAccountRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly);
  app.use('*', requireUser);
  const mine = (c: C) => c.env.DB.prepare(`SELECT l.*, ${BOOKED} AS booked FROM vendor_listing l WHERE l.user_id = ?`).bind(c.get('user').id).first<Row>();

  app.get('/', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const { results } = await c.env.DB.prepare(
      `SELECT id, name, email, phone, date, guests, message, read, stage, note, created_at, kind, venue, includes, wedding_id, quote_amount, deposit_amount, follow_up_on,
              request_id, viewed_at, declined_at, accepted_at, quote_includes, quote_note, quote_inclusions, quote_file_name, quote_link_url,
              (SELECT r.inclusion_ids FROM tender_request r WHERE r.id = vendor_enquiry.request_id) AS asked,
              (SELECT r.category FROM tender_request r WHERE r.id = vendor_enquiry.request_id) AS asked_category,
              (SELECT COUNT(*) FROM vendor_enquiry_messages m WHERE m.enquiry_id = vendor_enquiry.id AND m.sender = 'vendor') AS vendor_messages,
              (SELECT COUNT(*) FROM vendor_enquiry_messages m WHERE m.enquiry_id = vendor_enquiry.id) AS replies,
              (SELECT s.title FROM vendor_specials s WHERE s.id = vendor_enquiry.special_id) AS special_title,
              (SELECT COUNT(*) FROM vendor_enquiry_messages m WHERE m.enquiry_id = vendor_enquiry.id AND m.sender = 'couple' AND m.read_at IS NULL) AS unread
         FROM vendor_enquiry WHERE listing_id = ? ORDER BY created_at DESC LIMIT 200`,
    )
      .bind(r.id)
      .all<{
        id: string; name: string; email: string; phone: string; date: string; guests: number; message: string; read: number; stage: string; note: string; created_at: string;
        kind: string; venue: string; includes: string; wedding_id: string | null; replies: number; unread: number;
        quote_amount: number; deposit_amount: number; follow_up_on: string | null; special_title: string | null;
        request_id: string | null; viewed_at: string | null; declined_at: string | null; accepted_at: string | null; quote_includes: string; quote_note: string; quote_inclusions: string;
        quote_file_name: string | null; quote_link_url: string | null; asked: string | null; asked_category: string | null; vendor_messages: number;
      }>();
    const site = await readSetting(c.env.DB, 'site', SiteSettings);
    const codes = await readSetting(c.env.DB, 'promos', Promos);
    // Shown only while partner codes are on (send-22); off, a vendor isn't handed a code that checkout would refuse.
    const code = site.partnerCodes ? (codes.codes.find((p) => p.note === `vendor:${r.id}`)?.code ?? '') : '';
    const uses = code ? ((await promoUses(c.env.DB))[code] ?? 0) : 0;
    return c.json({
      partner: code ? { code, percentOff: 10, uses } : null,
      // Their own "from" price as they set it (the public card may stand in their cheapest package).
      // Their logo comes from their own account (it shows while the listing waits for approval too).
      listing: { ...full(r), ...(r.logo_at ? { logo: `/api/a/vendor/logo?v=${encodeURIComponent(r.logo_at)}` } : {}), priceFrom: r.price_from, email: r.email, abn: r.abn ?? '', hidden: !!r.hidden, pending: !r.approved_at, look: lookOf(r.look) },
      enquiries: results.map((e) => ({
        id: e.id, name: e.name, email: e.email, phone: e.phone, date: e.date, guests: e.guests, message: e.message, read: !!e.read, stage: stageOf(e.stage), note: e.note, at: e.created_at,
        kind: e.kind, venue: e.venue, includes: list(e.includes), couple: !!e.wedding_id, replies: e.replies, unread: e.unread,
        quoteAmount: e.quote_amount, depositAmount: e.deposit_amount, followUpOn: e.follow_up_on ?? '', special: e.special_title ?? '',
        // send-20 (Jobs 32 and 36): a tender lead's request, the vendor's quote and where it sits.
        tender: e.request_id
          ? {
              asked: (() => { try { return (JSON.parse(e.asked ?? '[]') as string[]).map((id) => ({ id, label: inclusionLabel(id) })).filter((x) => x.label); } catch { return []; } })(),
              category: e.asked_category ?? '',
              answers: (() => { try { return JSON.parse(e.quote_inclusions || '{}') as Record<string, unknown>; } catch { return {}; } })(),
              includes: e.quote_includes, note: e.quote_note, file: e.quote_file_name ?? '', link: e.quote_link_url ?? '', accepted: !!e.accepted_at,
            }
          : null,
        viewed: !!e.viewed_at, declined: !!e.declined_at, vendorMessages: e.vendor_messages,
      })),
      tenderBoard: site.tenderBoard,
      busy: await busyOf(c.env.DB, r.id),
    });
  });

  /** A request's thread (Job 18): reading it marks the couple's replies read. */
  app.get('/enquiries/:id/messages', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const e = await c.env.DB.prepare(`SELECT id FROM vendor_enquiry WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), r.id).first<{ id: string }>();
    if (!e) return err(c, 404, 'not_found', 'That enquiry isn’t here any more.');
    const thread = await threadOf(c.env.DB, e.id);
    await c.env.DB.prepare(`UPDATE vendor_enquiry_messages SET read_at = ? WHERE enquiry_id = ? AND sender = 'couple' AND read_at IS NULL`).bind(new Date().toISOString(), e.id).run();
    return c.json({ thread });
  });
  /** Reply in the thread: the couple sees it on their plan (in the app only at launch). */
  app.post('/enquiries/:id/messages', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = ThreadReply.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Write a reply first.');
    const e = await c.env.DB.prepare(`SELECT id, stage FROM vendor_enquiry WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), r.id).first<{ id: string; stage: string }>();
    if (!e) return err(c, 404, 'not_found', 'That enquiry isn’t here any more.');
    if (!(await allow(c.env.DB, `vthread:${r.id}`, 300, 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of messages. Try again in a little while.');
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) VALUES (?, ?, 'vendor', ?, ?)`).bind(crypto.randomUUID(), e.id, b.data.body, new Date().toISOString()),
      c.env.DB.prepare(`UPDATE vendor_enquiry SET read = 1 WHERE id = ?`).bind(e.id),
    ]);
    return c.json({ ok: true, thread: await threadOf(c.env.DB, e.id) });
  });

  /** Move an enquiry along the pipeline, or keep a note on it (either way it's been read). */
  app.put('/enquiries/:id', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = LeadUpdate.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the form.');
    const before = await c.env.DB.prepare(`SELECT id, stage, wedding_id, quote_amount, deposit_amount FROM vendor_enquiry WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), r.id).first<{ id: string; stage: string; wedding_id: string | null ; quote_amount: number | null; deposit_amount: number | null}>();
    if (!before) return err(c, 404, 'not_found', 'That enquiry isn’t here any more.');
    // The deposit is part of the quote, never more (send-24 item 6).
    const quote = b.data.quoteAmount ?? before.quote_amount ?? 0;
    const deposit = b.data.depositAmount ?? before.deposit_amount ?? 0;
    if (quote > 0 && deposit > quote) return err(c, 400, 'invalid', 'The deposit can’t be more than the quote.');
    const sets = ['read = 1'];
    const args: (string | number | null)[] = [];
    const put = (col: string, v: string | number | null | undefined) => {
      if (v === undefined) return;
      sets.push(`${col} = ?`);
      args.push(v);
    };
    put('stage', b.data.stage);
    put('note', b.data.note);
    put('quote_amount', b.data.quoteAmount);
    put('deposit_amount', b.data.depositAmount);
    put('follow_up_on', b.data.followUpOn === undefined ? undefined : b.data.followUpOn || null);
    const db = c.env.DB;
    const save = db.prepare(`UPDATE vendor_enquiry SET ${sets.join(', ')} WHERE id = ? AND listing_id = ?`).bind(...args, before.id, r.id);
    // Onto or off Booked, with a couple's wedding: their plan follows (Job 19).
    if (b.data.stage === undefined || !before.wedding_id || isBookedStage(stageOf(before.stage)) === isBookedStage(b.data.stage)) {
      await save.run();
      return c.json({ ok: true });
    }
    const booked = isBookedStage(b.data.stage);
    const wedding = before.wedding_id;
    await bookOnPlan(db, r, { wedding_id: wedding, quote_amount: quote, deposit_amount: deposit }, booked);
    const note = booked ? `${r.name} has you down as booked. It's marked booked on your plan.` : `${r.name} no longer has you down as booked. It's back to quoted on your plan.`;
    const res = await db.batch([
      // The note goes in once: only while the lead is still where it was (two taps at the same moment are one move).
      db.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) SELECT ?, id, 'vendor', ?, ? FROM vendor_enquiry WHERE id = ? AND stage = ?`).bind(crypto.randomUUID(), note, new Date().toISOString(), before.id, before.stage),
      save,
      // Job 24: a couple's recommend only stands while they're booked.
      ...(booked ? [] : [db.prepare(`DELETE FROM vendor_recommends WHERE listing_id = ? AND wedding_id = ?`).bind(r.id, wedding)]),
    ]);
    if (res[0]!.meta.changes) {
      const f = await afterCommit(() => weddingFacts(db, wedding));
      if (f) await tellCouple(c.env, f, booked ? `${r.name}: you're booked` : `${r.name}: no longer booked`, [note]);
    }
    return c.json({ ok: true });
  });

  /** The dates they're already booked or away: replaces the whole list. */
  app.put('/busy', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = BusyDates.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the dates.');
    const byDate = new Map<string, string>();
    for (const d of b.data.dates) if (!byDate.has(d.date)) byDate.set(d.date, (d.note ?? '').trim());
    const db = c.env.DB;
    await db.batch([
      db.prepare(`DELETE FROM vendor_busy WHERE listing_id = ?`).bind(r.id),
      ...[...byDate].map(([date, note]) => db.prepare(`INSERT INTO vendor_busy (listing_id, date, note) VALUES (?, ?, ?)`).bind(r.id, date, note)),
    ]);
    return c.json({ ok: true, busy: await busyOf(db, r.id) });
  });

  app.put('/', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = ListingFields.strict().safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the form.');
    const f = b.data;
    const now = new Date().toISOString();
    const venue = f.category === VENUE_CATEGORY;
    const regions = venue ? [] : [...new Set(f.regions.filter((x) => x !== f.region))];
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE vendor_listing SET name = ?, category = ?, region = ?, regions = ?, contact_name = ?, phone = ?, website = ?, instagram = ?, about = ?, price_from = ?, photos = ?, packages = ?,
           abn = ?, address = ?, suburb = ?, capacity_ceremony = ?, capacity_reception = ?, updated_at = ? WHERE id = ?`,
      ).bind(f.name, f.category, f.region, JSON.stringify(regions), f.contactName, f.phone, f.website, f.instagram.replace(/^@/, ''), f.about, f.priceFrom, JSON.stringify(f.photos), JSON.stringify(f.packages),
        f.abn, venue ? f.address : '', venue ? f.suburb : '', venue ? f.capacityCeremony : 0, venue ? f.capacityReception : 0, now, r.id),
      mirror(c.env.DB, r.id, f, !!r.hidden || !r.approved_at, now),
    ]);
    // A listing that became a venue owns its place in the shared list too.
    if (venue && !(await c.env.DB.prepare(`SELECT 1 FROM venues WHERE listing_id = ?`).bind(r.id).first())) {
      const made = await matchOrCreatePublic(c.env.DB, { name: f.name, suburb: f.suburb, region: f.region, address: f.address, website: f.website, source: 'listing' });
      if (!made.venue.listing_id) await claimStatement(c.env.DB, made.venue.id, r.id, made.created ? 'created' : 'name', now, { abn: f.abn, phone: f.phone, email_hash: await emailHashOf(r.email) }).run();
    }
    return c.json({ ok: true, slug: r.slug });
  });

  /** Their venues (Job 10): where they've worked (up to 20) and where they'd like to (up to 40). */
  app.get('/venues', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    if (!(await portfolioOn(c.env.DB))) return err(c, 404, 'not_found', 'Not here.');
    const of = async (table: string) =>
      (
        await c.env.DB.prepare(`SELECT v.*, t.created_at AS tagged_at FROM ${table} t JOIN venues v ON v.id = t.venue_id WHERE t.listing_id = ? ORDER BY t.created_at`)
          .bind(r.id)
          .all<VenueRow>()
      ).results.map(hitOf);
    const worked = await Promise.all((await of('vendor_venues')).map(async (v) => ({ ...v, photos: await tagPhotos(c.env.DB, r.id, v.id) })));
    return c.json({ worked, interests: await of('vendor_venue_interests'), max: { worked: MAX_WORKED_VENUES, interests: MAX_INTEREST_VENUES, photos: MAX_VENUE_PHOTOS }, photosOpen: !!c.env.MEDIA });
  });
  /** A photo from a venue they've worked at (up to six a venue; kept in the site's storage, R2). */
  app.post('/venues/:venueId/photos', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    if (!(await portfolioOn(c.env.DB))) return err(c, 404, 'not_found', 'Not here.');
    if (!c.env.MEDIA) return err(c, 503, 'closed', 'Photo uploads aren’t open yet.');
    const venueId = c.req.param('venueId');
    const db = c.env.DB;
    if (!(await db.prepare(`SELECT 1 FROM vendor_venues WHERE listing_id = ? AND venue_id = ?`).bind(r.id, venueId).first())) return err(c, 404, 'not_found', 'Add this venue to the venues you’ve worked at first.');
    const b = VenuePhotoUpload.safeParse(await readJson(c.req.raw, Math.ceil(MAX_VENUE_PHOTO * 1.4) + 1024));
    if (!b.success) return err(c, 400, 'invalid', 'Choose a photo (JPEG, PNG or WebP).');
    if (!(await allow(db, `venue-photo:${r.id}`, 60, 86_400_000))) return err(c, 429, 'slow_down', 'That’s a lot of photos today. Try again tomorrow.');
    const n = await db.prepare(`SELECT COUNT(*) AS n FROM vendor_venue_photos WHERE listing_id = ? AND venue_id = ?`).bind(r.id, venueId).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_VENUE_PHOTOS) return err(c, 400, 'too_many', `Up to ${MAX_VENUE_PHOTOS} photos a venue. Remove one to add another.`);
    const bytes = imageBytes(b.data.data, b.data.type, MAX_VENUE_PHOTO, 'That photo is too big. Try a smaller one.');
    if (typeof bytes === 'string') return err(c, 400, 'invalid', bytes);
    const id = `vvp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const key = `venue-photos/${r.id}/${venueId}/${id}.${b.data.type.split('/')[1]}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: b.data.type } });
    await db
      .prepare(`INSERT INTO vendor_venue_photos (id, listing_id, venue_id, r2_key, width, height, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, r.id, venueId, key, b.data.width, b.data.height, n?.n ?? 0, new Date().toISOString())
      .run();
    return c.json({ ok: true, photos: await tagPhotos(db, r.id, venueId) });
  });
  app.delete('/venues/:venueId/photos/:photoId', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const db = c.env.DB;
    const p = await db.prepare(`SELECT r2_key FROM vendor_venue_photos WHERE id = ? AND listing_id = ? AND venue_id = ?`).bind(c.req.param('photoId'), r.id, c.req.param('venueId')).first<{ r2_key: string }>();
    if (p) {
      await c.env.MEDIA?.delete(p.r2_key);
      await db.prepare(`DELETE FROM vendor_venue_photos WHERE id = ? AND listing_id = ?`).bind(c.req.param('photoId'), r.id).run();
    }
    return c.json({ ok: true, photos: await tagPhotos(db, r.id, c.req.param('venueId')) });
  });
  /** Add a venue to a list: one from the shared list, or a new public one (never twice; a venue is on one list only). */
  app.post('/venues', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    if (!(await portfolioOn(c.env.DB))) return err(c, 404, 'not_found', 'Not here.');
    const b = VenueTag.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the venue.');
    const t = b.data;
    const db = c.env.DB;
    let venue: VenueRow | null;
    if (t.venueId) {
      venue = await db.prepare(`SELECT * FROM venues WHERE id = ? AND visibility = 'public' AND hidden_at IS NULL`).bind(t.venueId).first<VenueRow>();
      if (!venue) return err(c, 404, 'not_found', 'That venue isn’t in the list.');
    } else {
      if (!(await allow(db, `venue-add:${c.get('user').id}`, 30, 86_400_000))) return err(c, 429, 'slow_down', 'That’s a lot of new venues today. Try again tomorrow.');
      venue = (await matchOrCreatePublic(db, { name: t.name!, suburb: t.suburb!, region: t.region ?? r.region, source: `vendor:${r.id}` })).venue;
    }
    const worked = t.list === 'worked';
    const table = worked ? 'vendor_venues' : 'vendor_venue_interests';
    const max = worked ? MAX_WORKED_VENUES : MAX_INTEREST_VENUES;
    const n = await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE listing_id = ? AND venue_id <> ?`).bind(r.id, venue.id).first<{ n: number }>();
    if ((n?.n ?? 0) >= max) return err(c, 400, 'too_many', worked ? `Up to ${max} venues you’ve worked at.` : `Up to ${max} venues you’d like to work at.`);
    // Worked at a venue: it comes off "would like to" (never on both lists). Already worked there: it stays there.
    if (!worked && (await db.prepare(`SELECT 1 FROM vendor_venues WHERE listing_id = ? AND venue_id = ?`).bind(r.id, venue.id).first()))
      return err(c, 409, 'already', 'That venue is already on the list of venues you’ve worked at.');
    const now = new Date().toISOString();
    await db.batch([
      worked
        ? db.prepare(`INSERT INTO vendor_venues (listing_id, venue_id, note, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (listing_id, venue_id) DO UPDATE SET note = excluded.note`).bind(r.id, venue.id, t.note, now)
        : db.prepare(`INSERT OR IGNORE INTO vendor_venue_interests (listing_id, venue_id, created_at) VALUES (?, ?, ?)`).bind(r.id, venue.id, now),
      ...(worked ? [db.prepare(`DELETE FROM vendor_venue_interests WHERE listing_id = ? AND venue_id = ?`).bind(r.id, venue.id)] : []),
    ]);
    return c.json({ ok: true, venue: hitOf(venue) });
  });
  /** Take a venue off one of their lists (the venue itself stays in the shared list). */
  app.delete('/venues/:venueId', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const table = c.req.query('list') === 'interest' ? 'vendor_venue_interests' : 'vendor_venues';
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE listing_id = ? AND venue_id = ?`).bind(r.id, c.req.param('venueId')).run();
    // Off the worked-at list: its photos go too.
    if (table === 'vendor_venues') await dropTagPhotos(c.env, r.id, c.req.param('venueId'));
    return c.json({ ok: true });
  });

  /**
   * Their specials (Job 20): free, under Your listing. Add, edit, end early; at most three showing at once (ones
   * waiting to start or past their dates don't count). Every change is kept in the audit trail.
   */
  app.get('/specials', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const today = sydneyToday();
    const { results } = await c.env.DB.prepare(`SELECT * FROM vendor_specials WHERE listing_id = ? ORDER BY created_at DESC LIMIT 50`).bind(r.id).all<SpecialRow>();
    return c.json({ specials: results.map((x) => specialOf(x, today)), max: MAX_LIVE_SPECIALS });
  });
  /** Showing today, other than `except`: the cap's count. */
  const liveCount = async (db: D1Database, listingId: string, except = '') => {
    const today = sydneyToday();
    const { results } = await db.prepare(`SELECT status, valid_from, valid_to FROM vendor_specials WHERE listing_id = ? AND id <> ?`).bind(listingId, except).all<{ status: string; valid_from: string; valid_to: string }>();
    return results.filter((x) => statusOf(x, today) === 'live').length;
  };
  const tooMany = `Up to ${MAX_LIVE_SPECIALS} specials can show at once. End one, or start this one later.`;
  app.post('/specials', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = SpecialFields.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the special.');
    const s = b.data;
    const today = sydneyToday();
    const status = statusOf({ status: '', valid_from: s.validFrom, valid_to: s.validTo }, today);
    if (status === 'expired') return err(c, 400, 'invalid', 'That special has already finished: choose an end date from today on.');
    if (status === 'live' && (await liveCount(c.env.DB, r.id)) >= MAX_LIVE_SPECIALS) return err(c, 400, 'too_many', tooMany);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO vendor_specials (id, listing_id, title, inclusions, valid_from, valid_to, applies, terms, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        id, r.id, s.title, s.inclusions, s.validFrom, s.validTo, JSON.stringify(s.applies), s.terms, status, now, now,
      ),
      auditStatement(c.env.DB, id, 'created', c.get('user').id, { ...s, status }),
    ]);
    return c.json({ ok: true, special: { ...s, id, status } });
  });
  app.put('/specials/:id', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const old = await c.env.DB.prepare(`SELECT * FROM vendor_specials WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), r.id).first<SpecialRow>();
    if (!old) return err(c, 404, 'not_found', 'That special isn’t here any more.');
    if (old.status === 'ended') return err(c, 409, 'ended', 'That special has ended. Add a new one instead.');
    const b = SpecialFields.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the special.');
    const s = b.data;
    const status = statusOf({ status: '', valid_from: s.validFrom, valid_to: s.validTo }, sydneyToday());
    if (status === 'live' && (await liveCount(c.env.DB, r.id, old.id)) >= MAX_LIVE_SPECIALS) return err(c, 400, 'too_many', tooMany);
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE vendor_specials SET title = ?, inclusions = ?, valid_from = ?, valid_to = ?, applies = ?, terms = ?, status = ?, updated_at = ? WHERE id = ?`).bind(
        s.title, s.inclusions, s.validFrom, s.validTo, JSON.stringify(s.applies), s.terms, status, new Date().toISOString(), old.id,
      ),
      auditStatement(c.env.DB, old.id, 'edited', c.get('user').id, { ...s, status }),
    ]);
    return c.json({ ok: true, special: { ...s, id: old.id, status } });
  });
  /** End a special early: it stops showing at once; requests about it stay. */
  app.post('/specials/:id/end', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const old = await c.env.DB.prepare(`SELECT * FROM vendor_specials WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), r.id).first<SpecialRow>();
    if (!old) return err(c, 404, 'not_found', 'That special isn’t here any more.');
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE vendor_specials SET status = 'ended', updated_at = ? WHERE id = ?`).bind(new Date().toISOString(), old.id),
      auditStatement(c.env.DB, old.id, 'ended', c.get('user').id, { ...specialOf(old, sydneyToday()), status: 'ended' }),
    ]);
    return c.json({ ok: true });
  });

  /** Their account's look: colours, menu style, logo shape, the line under their name, the menu's places. */
  app.put('/look', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = VendorLook.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check your choices.');
    const look = { ...b.data, bar: [...new Set(b.data.bar)].filter((k) => !b.data.hidden.includes(k)) };
    if (look.palette === 'custom' && !look.colour) return err(c, 400, 'invalid', 'Choose your colour.');
    await c.env.DB.prepare(`UPDATE vendor_listing SET look = ? WHERE id = ?`).bind(JSON.stringify(look), r.id).run();
    return c.json({ ok: true, look });
  });

  /** Their logo, for their own menu (while their listing waits for approval too). */
  app.get('/logo', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const row = await c.env.DB.prepare(`SELECT type, data FROM vendor_logo WHERE listing_id = ?`).bind(r.id).first<{ type: string; data: ArrayBuffer | number[] }>();
    if (!row) return err(c, 404, 'not_found', 'No logo yet.');
    return imageResponse(row, 'private, max-age=604800');
  });

  /** Add or change their logo. */
  app.put('/logo', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const b = LogoUpload.safeParse(await readJson(c.req.raw, Math.ceil(MAX_LOGO * 1.4) + 1024));
    if (!b.success) return err(c, 400, 'invalid', 'Choose your logo as a PNG, JPEG or WebP image.');
    if (!(await allow(c.env.DB, `vendor-logo:${r.id}`, 30, 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of logo changes. Try again in an hour.');
    const bytes = imageBytes(b.data.data, b.data.type);
    if (typeof bytes === 'string') return err(c, 400, 'invalid', bytes);
    const now = new Date().toISOString();
    const db = c.env.DB;
    await db.batch([
      db.prepare(
        `INSERT INTO vendor_logo (listing_id, type, bytes, data, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (listing_id) DO UPDATE SET type = excluded.type, bytes = excluded.bytes, data = excluded.data, updated_at = excluded.updated_at`,
      ).bind(r.id, b.data.type, bytes.byteLength, bytes, now),
      db.prepare(`UPDATE vendor_listing SET logo_at = ? WHERE id = ?`).bind(now, r.id),
    ]);
    return c.json({ ok: true, logo: `/api/a/vendor/logo?v=${encodeURIComponent(now)}` });
  });

  /** Take their logo off (their initials show instead). */
  app.post('/logo/remove', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    const db = c.env.DB;
    await db.batch([db.prepare(`DELETE FROM vendor_logo WHERE listing_id = ?`).bind(r.id), db.prepare(`UPDATE vendor_listing SET logo_at = NULL WHERE id = ?`).bind(r.id)]);
    return c.json({ ok: true });
  });

  app.post('/enquiries/:id/read', async (c) => {
    const r = await mine(c);
    if (!r) return err(c, 404, 'no_listing', 'This account has no vendor listing.');
    await c.env.DB.prepare(`UPDATE vendor_enquiry SET read = 1 WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), r.id).run();
    return c.json({ ok: true });
  });

  /** The platform owner hides (or shows again) a listing. */
  app.put('/super/hidden', async (c) => {
    if (!c.get('user').superAdmin) return err(c, 403, 'forbidden', 'Not allowed.');
    const b = (await readJson(c.req.raw)) as { slug?: unknown; hidden?: unknown } | null;
    if (typeof b?.slug !== 'string' || typeof b.hidden !== 'boolean') return err(c, 400, 'invalid', 'Send { slug, hidden }.');
    const l = await c.env.DB.prepare(`SELECT id FROM vendor_listing WHERE slug = ?`).bind(b.slug).first<{ id: string }>();
    if (!l) return err(c, 404, 'not_found', 'No such listing.');
    await c.env.DB.batch([
      // Shown again: a removal clock stops (lib/retention.ts).
      c.env.DB.prepare(`UPDATE vendor_listing SET hidden = ?1, removal_at = CASE WHEN ?1 THEN removal_at ELSE NULL END WHERE id = ?2`).bind(b.hidden ? 1 : 0, l.id),
      c.env.DB.prepare(`UPDATE vendor_directory SET hidden = ? WHERE id = ?`).bind(b.hidden ? 1 : 0, `v:${l.id}`),
    ]);
    return c.json({ ok: true });
  });
  return app;
}
