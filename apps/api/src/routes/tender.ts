import { checkQuoteLink, coupleStage, dateIn, guidesOf, inclusionLabel, inclusionsFor, MAX_QUOTE_UPLOAD, QuoteIn, quoteFileKind, SiteSettings, TENDER_CAPS, TENDER_KIND_LABEL, TENDER_SAY, TenderRequestIn, ThreadReply, VENDOR_SEARCH, type InclusionAnswer } from '@wp/shared';
import { Hono, type Context } from 'hono';
import type { Env } from '../env';
import { kmBetween } from '../lib/directory';
import { buttonEmail, emailReady, sendEmail } from '../lib/email';
import { weddingFacts } from '../lib/quoteRequests';
import { allow } from '../lib/rateLimit';
import { readBytes, readJson } from '../lib/security';
import { isSuppressed } from '../lib/suppression';
import { readSetting } from './company';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';
import { leadLink, listedNear } from './vendorListings';

/**
 * The couple's tender board (send-20: build-specs-04 Jobs 30 to 34; build-specs-05 Job 36's quote, inclusions,
 * upload and link). One request (tender_request) to several directory vendors; each vendor's lead is a Job 18 / 19
 * vendor_enquiry row: the same inbox, stages and Booked → Plan sync. Behind tenderBoard (off: every route here is
 * the not-found answer). Emails go only when every check passes (the flag, the kill switch, the site's email and its
 * published contact address and business address, a sourced business email, no suppression, the caps); otherwise
 * that business isn't included (a claimed vendor still gets the request in Enquiries).
 */
type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 403 | 404 | 409 | 413 | 429 | 503, code: string, message: string) => c.json({ error: { code, message } }, status);
const TZ = 'Australia/Sydney';

export async function tenderSettings(db: D1Database) {
  const s = await readSetting(db, 'site', SiteSettings);
  return { on: s.tenderBoard, kill: s.tenderEmailKill, contact: s.supportEmail.trim(), address: s.businessAddress.trim() };
}
type TenderSettings = Awaited<ReturnType<typeof tenderSettings>>;
const emailKey = (e: string) => e.trim().toLowerCase();

/** Monday 00:00 in Sydney, this week, as an instant. */
function weekStart(now: Date) {
  const day = dateIn(TZ, now);
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = new Date(Date.parse(`${day}T12:00:00Z`) - dow * 86_400_000).toISOString().slice(0, 10);
  // Sydney is ten or eleven hours ahead: midnight there is 13:00 or 14:00 the day before in UTC.
  for (const h of [13, 14]) {
    const t = new Date(Date.parse(`${monday}T00:00:00Z`) - (24 - h) * 3_600_000);
    if (dateIn(TZ, t) === monday && dateIn(TZ, new Date(t.getTime() - 60_000)) !== monday) return t;
  }
  return new Date(Date.parse(`${monday}T00:00:00Z`) - 11 * 3_600_000);
}

/**
 * Why a business can't be emailed right now (a plain reason), or '' when it can (Job 30): the board and its email
 * on, the site's email set up with its published contact email and business address, a business email recorded
 * with its source, not on the remove-me list, and under two a Sydney week and none in the last 48 hours.
 */
export async function emailBlock(env: Env, t: TenderSettings, v: { listingId: string; email: string }, now = new Date()): Promise<string> {
  if (!t.on) return 'The board is off.';
  if (t.kill) return 'Emails are paused.';
  if (!emailReady(env) || !t.contact || !t.address) return 'The site’s email isn’t ready yet.';
  const email = emailKey(v.email);
  if (!email) return 'No business email on file.';
  if (await isSuppressed(env.DB, email, 'tender')) return 'They asked not to be emailed.';
  const src = await env.DB.prepare(`SELECT 1 FROM listing_email_source WHERE listing_id = ? AND email = ? LIMIT 1`).bind(v.listingId, email).first();
  if (!src) return 'No public business email on file.';
  const last = await env.DB.prepare(`SELECT at FROM tender_email_log WHERE email_key = ? ORDER BY at DESC LIMIT 1`).bind(email).first<{ at: string }>();
  if (last && now.getTime() - Date.parse(last.at) < TENDER_CAPS.cooldownHours * 3_600_000) return TENDER_SAY.cantEmail;
  const week = await env.DB.prepare(`SELECT COUNT(*) AS n FROM tender_email_log WHERE email_key = ? AND at >= ?`).bind(email, weekStart(now).toISOString()).first<{ n: number }>();
  if ((week?.n ?? 0) >= TENDER_CAPS.emailsPerAddressPerWeek) return TENDER_SAY.cantEmail;
  return '';
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const hashToken = async (t: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const newToken = () => {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};
const base = (env: Env) => env.PUBLIC_BASE_URL.replace(/\/+$/, '');

/** A lead as the couple's board and compare see it (Jobs 32 and 33). */
interface LeadRow {
  id: string;
  request_id: string;
  listing_id: string;
  directory_id: string | null;
  name: string;
  stage: string;
  viewed_at: string | null;
  declined_at: string | null;
  accepted_at: string | null;
  quote_amount: number;
  quote_includes: string;
  quote_note: string;
  quote_inclusions: string;
  quote_file_key: string | null;
  quote_file_name: string | null;
  quote_link_url: string | null;
  quote_link_disabled_at: string | null;
  vendor: string | null;
  slug: string | null;
  claimed: number;
  vendor_messages?: number;
}
const json = <T>(s: string | null | undefined, d: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : d;
  } catch {
    return d;
  }
};

/** The private venue's street address never leaves: only its name, or "Private venue, {area}". */
async function venueLabelFor(db: D1Database, weddingId: string, venueId: string | undefined, label: string) {
  if (!venueId) return label.slice(0, 120);
  const v = await db.prepare(`SELECT name, suburb, region, visibility, wedding_id FROM venues WHERE id = ?`).bind(venueId).first<{ name: string; suburb: string; region: string; visibility: string; wedding_id: string | null }>();
  if (!v) return label.slice(0, 120);
  if (v.visibility === 'private') return v.wedding_id === weddingId ? (v.name || `Private venue${v.suburb ? `, ${v.suburb}` : ''}`).slice(0, 120) : label.slice(0, 120);
  return v.name.slice(0, 120);
}

/** The emails (Job 34): the request first, then Claim, then at most three pitch lines; the Spam Act footer. */
function tenderEmail(env: Env, t: TenderSettings, o: { couple: string; when: string; venue: string; category: string; budget: number | null; kind: string; notes: string; token: string; unsub: string; claimed: boolean; enquiryId: string }) {
  const what = (VENDOR_SEARCH[o.category]?.label ?? 'vendor').toLowerCase().replace(/s$/, '');
  const ask = TENDER_KIND_LABEL[o.kind as 'quote'] ?? 'Quote';
  const lines = [
    `The Yes List is sending you a real request from a couple planning their wedding.`,
    `${o.couple}${o.when ? `, ${o.when}` : ''}${o.venue ? `, ${o.venue}` : ''}: a ${what} ${ask.toLowerCase()} request.`,
    ...(o.budget ? [`Their budget: $${o.budget.toLocaleString('en-AU')}.`] : []),
    ...(o.notes ? [o.notes.slice(0, 600)] : []),
  ];
  const footer = `The Yes List · ${t.contact} · ${t.address}. You're getting this because a couple asked us to send their request to your business email, as listed publicly. Don't want these? Unsubscribe: ${o.unsub}`;
  const replyLink = o.claimed ? leadLink(env, o.enquiryId) : `${base(env)}/vendors/request/${o.token}`;
  const m = buttonEmail({ heading: `${o.couple} would like a ${what} ${ask.toLowerCase()}`, lines, button: o.claimed ? 'Open it in your Enquiries' : 'Reply / quote free', link: replyLink, footer, brand: true });
  if (!o.claimed) {
    // Job 34: the claim button second, then at most three short lines (Echo: placeholder copy, to finalise).
    const claim = `${base(env)}/vendors/request/${o.token}?claim=1`;
    const pitch = [
      // Echo: placeholder
      'Listing is free, forever. No lead fees and no paid ranking.',
      // Echo: placeholder
      'Couples on The Yes List can send you enquiries like this one.',
      // Echo: placeholder
      'Claim your listing to manage them in Enquiries, a simple pipeline, on us.',
    ];
    const extraHtml = `<p style="margin:16px 0"><a href="${claim}" style="display:inline-block;padding:12px 20px;border:1px solid #3a2532;border-radius:999px;color:#3a2532;text-decoration:none;font-weight:600">Claim your free listing</a></p>${pitch.map((p) => `<p style="margin:4px 0;color:#5b4a52;font-size:14px">${p}</p>`).join('')}`;
    m.html = m.html.replace(/(<\/a>\s*<\/p>)/, `$1${extraHtml}`);
    m.text = `${m.text}\n\nClaim your free listing: ${claim}\n${pitch.join('\n')}`;
  }
  return { ...m, subject: `${o.couple} would like a ${what} ${ask.toLowerCase()}` };
}

/** The couple's side, at /api/a/w/:wid/tender. */
export function coupleTenderRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');
  const wid = (c: C) => c.req.param('wid')!;
  // Flag off: none of this exists.
  app.use('*', async (c, next) => {
    if (!(await tenderSettings(c.env.DB)).on) return err(c, 404, 'not_found', 'Not here.');
    await next();
  });

  /** The prefilled summary (date, about how many guests, the venue) and what can be ticked for this kind. */
  app.get('/prefill', async (c) => {
    const f = await weddingFacts(c.env.DB, wid(c));
    if (!f) return err(c, 404, 'not_found', 'Wedding not found.');
    let date = '';
    try {
      date = f.ev ? new Date(f.ev.starts_at).toLocaleDateString('en-CA', { timeZone: f.w.timezone || TZ }) : '';
    } catch {
      date = '';
    }
    return c.json({ couple: f.couple, date, guests: f.guests, venue: f.ev?.venue ?? '', inclusions: inclusionsFor(c.req.query('category') ?? '') });
  });

  /**
   * Who they can pick for a kind of vendor near their venue: listed vendors (claimed) and businesses from the
   * directory that aren't on The Yes List yet (unclaimed). An unclaimed one that can't be emailed now says why.
   */
  app.get('/candidates', async (c) => {
    const db = c.env.DB;
    const category = c.req.query('category') ?? '';
    if (!Object.hasOwn(VENDOR_SEARCH, category)) return err(c, 400, 'invalid', 'Choose what you need.');
    const km = Math.min(100, Math.max(1, Number(c.req.query('km')) || 25));
    const w = await db.prepare(`SELECT guide FROM wedding WHERE id = ?`).bind(wid(c)).first<{ guide: string }>();
    const { results: evs } = await db.prepare(`SELECT key FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`).bind(wid(c)).all<{ key: string }>();
    const guides = guidesOf(json(w?.guide, {}), evs.map((e) => e.key));
    const g = evs.map((e) => guides[e.key]).find((x) => x?.lat !== undefined && x?.lon !== undefined);
    if (!g || g.lat === undefined || g.lon === undefined) return err(c, 400, 'invalid', "Add your venue's pin first (Setup → Night-before page).");
    const t = await tenderSettings(db);
    const listed = (await listedNear(db, category, g.lat, g.lon, km)).map((h) => ({ id: h.id, name: h.name, slug: h.slug, km: h.km, claimed: true, note: '' }));
    const d = 0.9 * (km / 100);
    const { results: places } = await db
      .prepare(`SELECT id, name, email, lat, lon FROM vendor_directory WHERE category = ? AND hidden = 0 AND source <> 'listed' AND email <> '' AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT 120`)
      .bind(category, g.lat - d, g.lat + d, g.lon - d * 1.3, g.lon + d * 1.3)
      .all<{ id: string; name: string; email: string; lat: number; lon: number }>();
    const unclaimed = [];
    for (const p of places) {
      const k = Math.round(kmBetween(g.lat, g.lon, p.lat, p.lon));
      if (k > km) continue;
      const why = await emailBlock(c.env, t, { listingId: p.id, email: p.email });
      unclaimed.push({ id: p.id, name: p.name, slug: '', km: k, claimed: false, note: why ? (why === TENDER_SAY.cantEmail ? why : `We can’t email this business: ${why.charAt(0).toLowerCase()}${why.slice(1)}`) : 'Not yet on The Yes List — we’ll email their business address.', blocked: !!why });
    }
    unclaimed.sort((a, b) => a.km - b.km);
    return c.json({ vendors: [...listed, ...unclaimed.slice(0, 40)] });
  });

  /** Send one request to the vendors picked (Job 31): one tender_request, one lead each; mail only where allowed. */
  app.post('/', writer, async (c) => {
    const db = c.env.DB;
    const b = TenderRequestIn.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the request.');
    const r = b.data;
    const ids = [...new Set(r.vendors)];
    if (ids.length > TENDER_CAPS.vendorsPerRequest) return err(c, 400, 'too_many', TENDER_SAY.tooMany);
    const claimedIds = ids.filter((id) => id.startsWith('v:')).map((id) => id.slice(2));
    const unclaimedIds = ids.filter((id) => !id.startsWith('v:'));
    if (unclaimedIds.length > TENDER_CAPS.unclaimedPerRequest) return err(c, 400, 'too_many', TENDER_SAY.tooManyUnclaimed);
    // A double tap is the first send.
    const dupKey = `tender:${wid(c)}:${r.clientKey}`;
    const seen = await db.prepare(`SELECT id FROM tender_request WHERE wedding_id = ? AND created_by = ?`).bind(wid(c), dupKey).first<{ id: string }>();
    if (seen) return c.json({ ok: true, id: seen.id, duplicate: true });
    const day = dateIn(TZ, new Date());
    const dayStart = new Date(Date.parse(`${day}T00:00:00Z`) - 11 * 3_600_000).toISOString();
    const sends = await db.prepare(`SELECT COUNT(*) AS n FROM tender_request WHERE wedding_id = ? AND created_at >= ?`).bind(wid(c), dayStart).first<{ n: number }>();
    if ((sends?.n ?? 0) >= TENDER_CAPS.sendsPerDay) return err(c, 429, 'slow_down', TENDER_SAY.sendsToday);
    const rows = await db.prepare(`SELECT COUNT(*) AS n FROM vendor_enquiry WHERE wedding_id = ? AND created_at >= ?`).bind(wid(c), new Date(Date.now() - 86_400_000).toISOString()).first<{ n: number }>();
    if ((rows?.n ?? 0) + ids.length > TENDER_CAPS.enquiriesPerDay) return err(c, 429, 'slow_down', TENDER_SAY.enquiriesToday);
    // The vendors: listed ones shown and approved; unclaimed ones from the directory with a business email.
    const listings = claimedIds.length
      ? (await db.prepare(`SELECT id, name, email, category FROM vendor_listing WHERE id IN (${claimedIds.map(() => '?').join(', ')}) AND hidden = 0 AND approved_at IS NOT NULL`).bind(...claimedIds).all<{ id: string; name: string; email: string; category: string }>()).results
      : [];
    if (listings.length !== claimedIds.length) return err(c, 404, 'not_found', 'One of those vendors isn’t listed any more.');
    const places = unclaimedIds.length
      ? (await db.prepare(`SELECT id, name, email, category FROM vendor_directory WHERE id IN (${unclaimedIds.map(() => '?').join(', ')}) AND hidden = 0 AND email <> ''`).bind(...unclaimedIds).all<{ id: string; name: string; email: string; category: string }>()).results
      : [];
    if (places.length !== unclaimedIds.length) return err(c, 404, 'not_found', 'One of those businesses can’t be reached any more.');
    // Three to the same listing a day, per wedding (Job 18's cap).
    for (const l of listings) {
      const n = await db.prepare(`SELECT COUNT(*) AS n FROM vendor_enquiry WHERE wedding_id = ? AND listing_id = ? AND created_at >= ?`).bind(wid(c), l.id, new Date(Date.now() - 86_400_000).toISOString()).first<{ n: number }>();
      if ((n?.n ?? 0) >= TENDER_CAPS.sameListingPer24h) return err(c, 429, 'slow_down', `${l.name}: ${TENDER_SAY.sameListing}`);
    }
    const t = await tenderSettings(db);
    // An unclaimed business that can't be emailed can't be included (never a silent queue).
    for (const p of places) {
      const why = await emailBlock(c.env, t, { listingId: p.id, email: p.email });
      if (why) return err(c, 409, 'cant_email', `${p.name}: ${why === TENDER_SAY.cantEmail ? why : `we can’t email this business (${why.replace(/\.$/, '').toLowerCase()}).`}`);
    }
    const f = await weddingFacts(db, wid(c));
    if (!f) return err(c, 404, 'not_found', 'Wedding not found.');
    const allowed = new Set(inclusionsFor(r.category).map((x) => x.id));
    const inclusionIds = r.inclusionIds.filter((id) => allowed.has(id));
    const venue = await venueLabelFor(db, wid(c), r.venueId, r.venueLabel);
    const now = new Date().toISOString();
    const requestId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO tender_request (id, wedding_id, category, kind, date, guests, venue_id, venue_label, budget_cents, notes, inclusion_ids, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(requestId, wid(c), r.category, r.kind, r.date, r.guests, r.venueId ?? null, venue, r.budget === null ? null : r.budget * 100, r.notes, JSON.stringify(inclusionIds), dupKey, now)
      .run();
    const message = r.notes || `${TENDER_KIND_LABEL[r.kind]} request from ${f.couple}.`;
    const includes = inclusionIds.map(inclusionLabel).filter(Boolean);
    const when = r.date ? new Date(`${r.date}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
    let emailed = 0;
    for (const v of [...listings.map((l) => ({ ...l, claimed: true })), ...places.map((p) => ({ ...p, claimed: false }))]) {
      const id = crypto.randomUUID();
      await db
        .prepare(
          `INSERT INTO vendor_enquiry (id, listing_id, name, email, phone, date, guests, message, read, created_at, kind, venue, includes, wedding_id, request_id, directory_id) VALUES (?, ?, ?, ?, '', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, v.claimed ? v.id : `dir:${v.id}`, f.couple, c.get('user').email, r.date, r.guests, message, now, r.kind, venue, JSON.stringify(includes), wid(c), requestId, v.claimed ? null : v.id)
        .run();
      // A reply link for every lead (the unclaimed reply with it; a claimed vendor can too).
      const token = newToken();
      await db.prepare(`INSERT INTO tender_reply_token (id, enquiry_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), id, await hashToken(token), new Date(Date.now() + 90 * 86_400_000).toISOString(), now).run();
      const listingKey = v.claimed ? v.id : v.id;
      const why = await emailBlock(c.env, t, { listingId: listingKey, email: v.email });
      if (why) continue; // a claimed vendor still has it in Enquiries
      const unsub = `${base(c.env)}/api/tender/unsubscribe/${token}`;
      const m = tenderEmail(c.env, t, { couple: f.couple, when, venue, category: r.category, budget: r.budget, kind: r.kind, notes: r.notes, token, unsub, claimed: v.claimed, enquiryId: id });
      const sent = await sendEmail(c.env, { to: v.email, ...m, headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }).catch(() => false);
      if (sent) {
        emailed += 1;
        await db.prepare(`INSERT INTO tender_email_log (id, email_key, listing_id, request_id, enquiry_id, at) VALUES (?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), emailKey(v.email), listingKey, requestId, id, new Date().toISOString()).run();
      }
    }
    return c.json({ ok: true, id: requestId, emailed });
  });

  /** A category's board (Job 32): each request's summary and its leads with the couple's stage. */
  app.get('/board', async (c) => {
    const db = c.env.DB;
    const category = c.req.query('category') ?? '';
    const { results: reqs } = await db
      .prepare(`SELECT * FROM tender_request WHERE wedding_id = ? ${category ? 'AND category = ?' : ''} ORDER BY created_at DESC LIMIT 40`)
      .bind(...(category ? [wid(c), category] : [wid(c)]))
      .all<{ id: string; category: string; kind: string; date: string; guests: number; venue_label: string; budget_cents: number | null; notes: string; inclusion_ids: string; created_at: string }>();
    const out = [];
    for (const q of reqs) {
      const leads = await leadsOf(db, q.id);
      const asked = json<string[]>(q.inclusion_ids, []);
      out.push({
        id: q.id,
        category: q.category,
        kind: q.kind,
        date: q.date,
        guests: q.guests,
        venue: q.venue_label,
        budget: q.budget_cents === null ? null : Math.round(q.budget_cents / 100),
        notes: q.notes,
        inclusions: asked.map((id) => ({ id, label: inclusionLabel(id) })).filter((x) => x.label),
        at: q.created_at,
        leads: leads.map((l) => leadView(l, asked)),
      });
    }
    return c.json({ requests: out });
  });

  /** One lead's thread (Ask a question): a short summary, then the conversation. */
  app.get('/leads/:id/thread', async (c) => {
    const l = await coupleLead(c);
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t on your board any more.');
    return c.json({ thread: await threadOf(c.env.DB, l.id) });
  });
  app.post('/leads/:id/messages', writer, async (c) => {
    const b = ThreadReply.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Write a message first.');
    const l = await coupleLead(c);
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t on your board any more.');
    if (!(await allow(c.env.DB, `thread:${wid(c)}`, 120, 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of messages. Try again in a little while.');
    await c.env.DB.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) VALUES (?, ?, 'couple', ?, ?)`).bind(crypto.randomUUID(), l.id, b.data.body, new Date().toISOString()).run();
    await c.env.DB.prepare(`UPDATE vendor_enquiry SET read = 0 WHERE id = ?`).bind(l.id).run();
    return c.json({ ok: true, thread: await threadOf(c.env.DB, l.id) });
  });
  /** Accept (Job 33): the vendor is told and confirms; Booked then follows Job 19's own path. Nothing is charged. */
  app.post('/leads/:id/accept', writer, async (c) => {
    const l = await coupleLead(c);
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t on your board any more.');
    if (!l.accepted_at) {
      await c.env.DB.prepare(`UPDATE vendor_enquiry SET accepted_at = ?, read = 0 WHERE id = ?`).bind(new Date().toISOString(), l.id).run();
      await c.env.DB.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) VALUES (?, ?, 'couple', ?, ?)`).bind(crypto.randomUUID(), l.id, 'We’d like to go ahead with your quote. Please confirm.', new Date().toISOString()).run();
    }
    return c.json({ ok: true });
  });
  /** More → not going ahead with this vendor (their card mutes; nothing is sent beyond the thread note). */
  app.post('/leads/:id/decline', writer, async (c) => {
    const l = await coupleLead(c);
    if (!l) return err(c, 404, 'not_found', 'That vendor isn’t on your board any more.');
    if (!l.declined_at) await c.env.DB.prepare(`UPDATE vendor_enquiry SET declined_at = ? WHERE id = ?`).bind(new Date().toISOString(), l.id).run();
    return c.json({ ok: true });
  });
  /** The vendor's quote file: only this couple (and that vendor) can open it. */
  app.get('/leads/:id/quote-file', async (c) => {
    const l = await coupleLead(c);
    if (!l?.quote_file_key) return err(c, 404, 'not_found', 'No quote file here.');
    return fileResponse(c.env, l);
  });

  const coupleLead = (c: C) =>
    c.env.DB.prepare(`SELECT * FROM vendor_enquiry WHERE id = ? AND wedding_id = ? AND request_id IS NOT NULL`).bind(c.req.param('id'), wid(c)).first<LeadRow & { wedding_id: string; quote_file_type: string | null }>();

  return app;
}

async function leadsOf(db: D1Database, requestId: string): Promise<LeadRow[]> {
  return (
    await db
      .prepare(
        `SELECT e.*, COALESCE(l.name, d.name) AS vendor, l.slug AS slug, CASE WHEN l.id IS NOT NULL THEN 1 ELSE 0 END AS claimed,
                (SELECT COUNT(*) FROM vendor_enquiry_messages m WHERE m.enquiry_id = e.id AND m.sender = 'vendor') AS vendor_messages
           FROM vendor_enquiry e LEFT JOIN vendor_listing l ON l.id = e.listing_id LEFT JOIN vendor_directory d ON d.id = e.directory_id
          WHERE e.request_id = ? ORDER BY e.created_at`,
      )
      .bind(requestId)
      .all<LeadRow>()
  ).results;
}

/** What the couple sees of one lead: never another vendor's answers; a link only by its host until they open it. */
function leadView(l: LeadRow, asked: string[]) {
  const answers = json<Record<string, InclusionAnswer>>(l.quote_inclusions, {});
  const link = l.quote_link_url && !l.quote_link_disabled_at ? l.quote_link_url : null;
  return {
    id: l.id,
    vendor: l.vendor ?? 'A vendor',
    slug: l.slug ?? '',
    claimed: !!l.claimed,
    stage: coupleStage(l),
    price: l.quote_amount || 0,
    includes: l.quote_includes,
    note: l.quote_note,
    answers: Object.fromEntries(asked.map((id) => [id, answers[id] ?? null])),
    file: l.quote_file_key ? { name: l.quote_file_name ?? 'Quote' } : null,
    link: link ? { url: link, host: new URL(link).hostname } : l.quote_link_disabled_at ? { disabled: true } : null,
    accepted: !!l.accepted_at,
    declined: !!l.declined_at,
  };
}

/** Decline (Job 30 / 36): declined and Lost; a reason goes in the thread for the couple. */
async function declineLead(db: D1Database, id: string, reason: string) {
  await db.prepare(`UPDATE vendor_enquiry SET declined_at = COALESCE(declined_at, ?), stage = 'lost' WHERE id = ?`).bind(new Date().toISOString(), id).run();
  if (reason) await db.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) VALUES (?, ?, 'vendor', ?, ?)`).bind(crypto.randomUUID(), id, reason, new Date().toISOString()).run();
}

const threadOf = async (db: D1Database, enquiryId: string) =>
  (await db.prepare(`SELECT id, sender, body, created_at FROM vendor_enquiry_messages WHERE enquiry_id = ? ORDER BY created_at LIMIT 300`).bind(enquiryId).all<{ id: string; sender: string; body: string; created_at: string }>()).results.map((m) => ({
    id: m.id,
    from: m.sender as 'couple' | 'vendor',
    body: m.body,
    at: m.created_at,
  }));

/** A quote file as the browser should get it: PDF and pictures in place (sandboxed), Word and Excel as downloads. */
async function fileResponse(env: Env, l: { quote_file_key: string | null; quote_file_name: string | null; quote_file_type?: string | null }) {
  const obj = l.quote_file_key ? await env.MEDIA?.get(l.quote_file_key) : null;
  if (!obj || !('body' in obj)) return new Response(JSON.stringify({ error: { code: 'not_found', message: 'No quote file here.' } }), { status: 404, headers: { 'content-type': 'application/json' } });
  const type = l.quote_file_type ?? obj.httpMetadata?.contentType ?? 'application/octet-stream';
  const inline = type === 'application/pdf' || type === 'image/jpeg' || type === 'image/png';
  const name = (l.quote_file_name ?? 'quote').replace(/[^\w. -]+/g, '_').slice(0, 100);
  return new Response(obj.body, {
    headers: {
      'content-type': type,
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    },
  });
}

/** Save a quote (Job 36) on a lead: the total, what's included, the ticked items' answers, a note, a link. */
async function saveQuote(env: Env, leadId: string, q: QuoteIn) {
  const db = env.DB;
  const lead = await db.prepare(`SELECT e.*, r.inclusion_ids FROM vendor_enquiry e LEFT JOIN tender_request r ON r.id = e.request_id WHERE e.id = ?`).bind(leadId).first<LeadRow & { inclusion_ids: string | null; quote_file_type: string | null }>();
  if (!lead) return { error: 'That request isn’t here any more.' };
  if (lead.accepted_at) return { error: 'The couple has accepted; the quote can’t change now.', status: 409 as const };
  const asked = new Set(json<string[]>(lead.inclusion_ids, []));
  if (Object.keys(q.inclusions).some((id) => !asked.has(id))) return { error: 'Answer only the items the couple asked about.' };
  const answers = q.inclusions;
  let link: string | null = lead.quote_link_url;
  let fileKey = lead.quote_file_key;
  if (q.link !== undefined) {
    if (q.link.trim() === '') link = null;
    else {
      const ok = checkQuoteLink(q.link);
      if (!ok.ok) return { error: ok.why };
      link = ok.url;
      // A link clears the file (never both).
      if (fileKey) await env.MEDIA?.delete(fileKey);
      fileKey = null;
    }
  }
  const stage = lead.stage === 'new' || lead.stage === 'followup' ? 'quoted' : lead.stage;
  await db
    .prepare(
      `UPDATE vendor_enquiry SET quote_amount = ?, quote_includes = ?, quote_note = ?, quote_inclusions = ?, quote_link_url = ?, quote_link_disabled_at = CASE WHEN ? IS NULL THEN NULL ELSE quote_link_disabled_at END,
         quote_file_key = ?, quote_file_name = CASE WHEN ? IS NULL THEN NULL ELSE quote_file_name END, quote_file_type = CASE WHEN ? IS NULL THEN NULL ELSE quote_file_type END, quote_file_size = CASE WHEN ? IS NULL THEN NULL ELSE quote_file_size END,
         stage = ?, quoted_at = COALESCE(quoted_at, ?), viewed_at = COALESCE(viewed_at, ?) WHERE id = ?`,
    )
    .bind(q.amount, q.includes, q.note, JSON.stringify(answers), link, link, fileKey, fileKey, fileKey, fileKey, stage, new Date().toISOString(), new Date().toISOString(), leadId)
    .run();
  return { ok: true };
}

/** One quote file per lead (Job 36): up to 10 MB, the right kind by name and first bytes, replaceable until accepted. */
async function saveQuoteFile(env: Env, leadId: string, name: string, bytes: Uint8Array | null) {
  if (!env.MEDIA) return { status: 503 as const, error: 'Quote uploads aren’t open yet.' };
  if (!bytes) return { status: 413 as const, error: 'That file is over 10 MB. Try a smaller one.' };
  const kind = quoteFileKind(name, bytes);
  if ('why' in kind) return { status: 400 as const, error: kind.why };
  const lead = await env.DB.prepare(`SELECT id, quote_file_key, accepted_at FROM vendor_enquiry WHERE id = ?`).bind(leadId).first<{ id: string; quote_file_key: string | null; accepted_at: string | null }>();
  if (!lead) return { status: 404 as const, error: 'That request isn’t here any more.' };
  if (lead.accepted_at) return { status: 409 as const, error: 'The couple has accepted; the quote can’t change now.' };
  const w = await env.DB.prepare(`SELECT wedding_id FROM vendor_enquiry WHERE id = ?`).bind(leadId).first<{ wedding_id: string | null }>();
  const key = `tender-quotes/${w?.wedding_id ?? 'none'}/${leadId}/${crypto.randomUUID()}.${kind.ext}`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: kind.type } });
  if (lead.quote_file_key) await env.MEDIA.delete(lead.quote_file_key);
  // A file clears the link (never both).
  await env.DB.prepare(`UPDATE vendor_enquiry SET quote_file_key = ?, quote_file_name = ?, quote_file_type = ?, quote_file_size = ?, quote_link_url = NULL, quote_link_disabled_at = NULL WHERE id = ?`)
    .bind(key, name.slice(0, 120), kind.type, bytes.byteLength, leadId)
    .run();
  return { status: 200 as const, ok: true };
}

/** The no-login reply page's API (Job 34), at /api/tender: the request, the quote, the thread, decline, unsubscribe. */
export function tenderTokenRoutes() {
  const app = new Hono<AdminEnv>();
  const ipOf = (c: C) => c.req.header('CF-Connecting-IP') ?? 'local';
  const leadOf = async (c: C) => {
    const t = c.req.param('token') ?? '';
    if (!/^[0-9a-f]{48}$/.test(t)) return null;
    const row = await c.env.DB.prepare(`SELECT enquiry_id FROM tender_reply_token WHERE token_hash = ? AND expires_at > ?`).bind(await hashToken(t), new Date().toISOString()).first<{ enquiry_id: string }>();
    return row ? c.env.DB.prepare(`SELECT e.*, r.category, r.kind AS rkind, r.date AS rdate, r.guests AS rguests, r.venue_label, r.budget_cents, r.notes, r.inclusion_ids FROM vendor_enquiry e JOIN tender_request r ON r.id = e.request_id WHERE e.id = ?`).bind(row.enquiry_id).first<LeadRow & { category: string; rkind: string; rdate: string; rguests: number; venue_label: string; budget_cents: number | null; notes: string; inclusion_ids: string; quote_file_type: string | null }>() : null;
  };

  /** One-click unsubscribe (RFC 8058): GET or POST adds the address to the remove-me list at once. */
  const unsubscribe = async (c: C) => {
    const l = await leadOf(c);
    if (l) {
      const to = l.directory_id
        ? (await c.env.DB.prepare(`SELECT email FROM vendor_directory WHERE id = ?`).bind(l.directory_id).first<{ email: string }>())?.email
        : (await c.env.DB.prepare(`SELECT email FROM vendor_listing WHERE id = ?`).bind(l.listing_id).first<{ email: string }>())?.email;
      if (to) {
        const e = emailKey(to);
        const h = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(e)));
        await c.env.DB.prepare(`INSERT OR IGNORE INTO email_suppression (email, email_hash, scope, reason, source, created_at) VALUES (?, ?, 'tender', 'unsubscribe_link', 'tender', ?)`).bind(e, h, new Date().toISOString()).run();
      }
    }
    return c.html('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed</title><body style="font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;padding:0 16px;color:#3a2532"><h1 style="font-weight:500">Done: we won’t email you again.</h1><p>The Yes List</p></body>');
  };
  app.get('/unsubscribe/:token', unsubscribe);
  app.post('/unsubscribe/:token', unsubscribe);

  app.get('/t/:token', async (c) => {
    if (!(await allow(c.env.DB, `tender-page:${ipOf(c)}`, 300, 3_600_000))) return err(c, 429, 'slow_down', 'Please wait a minute.');
    const l = await leadOf(c);
    if (!l) return err(c, 404, 'not_found', 'This link has expired or isn’t right.');
    if (!l.viewed_at) await c.env.DB.prepare(`UPDATE vendor_enquiry SET viewed_at = ? WHERE id = ?`).bind(new Date().toISOString(), l.id).run();
    const f = await weddingFacts(c.env.DB, (l as unknown as { wedding_id: string }).wedding_id);
    const asked = json<string[]>(l.inclusion_ids, []);
    return c.json({
      request: {
        couple: f?.couple ?? 'A couple',
        category: l.category,
        kind: l.rkind,
        date: l.rdate,
        guests: l.rguests,
        venue: l.venue_label,
        budget: l.budget_cents === null ? null : Math.round(l.budget_cents / 100),
        notes: l.notes,
        inclusions: asked.map((id) => ({ id, label: inclusionLabel(id) })).filter((x) => x.label),
      },
      quote: { amount: l.quote_amount, includes: l.quote_includes, note: l.quote_note, inclusions: json(l.quote_inclusions, {}), file: l.quote_file_key ? { name: l.quote_file_name } : null, link: l.quote_link_url && !l.quote_link_disabled_at ? l.quote_link_url : '' },
      declined: !!l.declined_at,
      accepted: !!l.accepted_at,
      claimed: !!l.claimed || !l.directory_id,
      thread: await threadOf(c.env.DB, l.id),
    });
  });
  app.post('/t/:token/quote', async (c) => {
    const l = await leadOf(c);
    if (!l) return err(c, 404, 'not_found', 'This link has expired or isn’t right.');
    const b = QuoteIn.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the quote.');
    const r = await saveQuote(c.env, l.id, b.data);
    if ('error' in r) return err(c, 'status' in r && r.status === 409 ? 409 : 400, 'invalid', r.error ?? 'Please check the quote.');
    return c.json({ ok: true });
  });
  app.put('/t/:token/file', async (c) => {
    const l = await leadOf(c);
    if (!l) return err(c, 404, 'not_found', 'This link has expired or isn’t right.');
    if (!(await allow(c.env.DB, `tender-up:${c.req.param('token')}`, TENDER_CAPS.uploadsPerTokenPerHour, 3_600_000)) || !(await allow(c.env.DB, `tender-up-ip:${ipOf(c)}`, TENDER_CAPS.uploadsPerIpPerHour, 3_600_000)))
      return err(c, 429, 'slow_down', 'That’s a lot of uploads. Try again in an hour.');
    if (Number(c.req.header('content-length') ?? 0) > MAX_QUOTE_UPLOAD) return err(c, 413, 'too_large', 'That file is over 10 MB. Try a smaller one.');
    const r = await saveQuoteFile(c.env, l.id, decodeURIComponent(c.req.header('X-File-Name') ?? ''), await readBytes(c.req.raw, MAX_QUOTE_UPLOAD));
    if (!('ok' in r)) return err(c, r.status, 'invalid', r.error);
    return c.json({ ok: true });
  });
  app.get('/t/:token/file', async (c) => {
    const l = await leadOf(c);
    if (!l?.quote_file_key) return err(c, 404, 'not_found', 'No quote file here.');
    return fileResponse(c.env, l);
  });
  app.post('/t/:token/messages', async (c) => {
    const l = await leadOf(c);
    if (!l) return err(c, 404, 'not_found', 'This link has expired or isn’t right.');
    const b = ThreadReply.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Write a message first.');
    if (!(await allow(c.env.DB, `tender-msg:${ipOf(c)}`, 60, 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of messages. Try again in a little while.');
    await c.env.DB.prepare(`INSERT INTO vendor_enquiry_messages (id, enquiry_id, sender, body, created_at) VALUES (?, ?, 'vendor', ?, ?)`).bind(crypto.randomUUID(), l.id, b.data.body, new Date().toISOString()).run();
    return c.json({ ok: true, thread: await threadOf(c.env.DB, l.id) });
  });
  app.post('/t/:token/unavailable', async (c) => {
    const l = await leadOf(c);
    if (!l) return err(c, 404, 'not_found', 'This link has expired or isn’t right.');
    await declineLead(c.env.DB, l.id, 'Unavailable on this date.');
    return c.json({ ok: true });
  });
  app.post('/t/:token/decline', async (c) => {
    const l = await leadOf(c);
    if (!l) return err(c, 404, 'not_found', 'This link has expired or isn’t right.');
    await c.env.DB.prepare(`UPDATE vendor_enquiry SET declined_at = COALESCE(declined_at, ?), stage = 'lost' WHERE id = ?`).bind(new Date().toISOString(), l.id).run();
    return c.json({ ok: true });
  });
  return app;
}

/** A signed-in vendor's quote on a lead (Job 36): the same quote, file and link as the token page. */
export function vendorQuoteRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser);
  const mine = async (c: C) => {
    const l = await c.env.DB.prepare(`SELECT id FROM vendor_listing WHERE user_id = ?`).bind(c.get('user').id).first<{ id: string }>();
    if (!l) return null;
    return c.env.DB.prepare(`SELECT * FROM vendor_enquiry WHERE id = ? AND listing_id = ?`).bind(c.req.param('id'), l.id).first<LeadRow & { quote_file_type: string | null; wedding_id: string | null }>();
  };
  app.put('/:id/quote', async (c) => {
    const lead = await mine(c);
    if (!lead) return err(c, 404, 'not_found', 'That enquiry isn’t here.');
    const b = QuoteIn.safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', b.error.issues[0]?.message ?? 'Please check the quote.');
    const r = await saveQuote(c.env, lead.id, b.data);
    if ('error' in r) return err(c, 'status' in r && r.status === 409 ? 409 : 400, 'invalid', r.error ?? 'Please check the quote.');
    return c.json({ ok: true });
  });
  app.put('/:id/quote-file', async (c) => {
    const lead = await mine(c);
    if (!lead) return err(c, 404, 'not_found', 'That enquiry isn’t here.');
    if (Number(c.req.header('content-length') ?? 0) > MAX_QUOTE_UPLOAD) return err(c, 413, 'too_large', 'That file is over 10 MB. Try a smaller one.');
    const r = await saveQuoteFile(c.env, lead.id, decodeURIComponent(c.req.header('X-File-Name') ?? ''), await readBytes(c.req.raw, MAX_QUOTE_UPLOAD));
    if (!('ok' in r)) return err(c, r.status, 'invalid', r.error);
    return c.json({ ok: true });
  });
  app.get('/:id/quote-file', async (c) => {
    const lead = await mine(c);
    if (!lead?.quote_file_key) return err(c, 404, 'not_found', 'No quote file here.');
    return fileResponse(c.env, lead);
  });
  app.post('/:id/decline', async (c) => {
    const lead = await mine(c);
    if (!lead) return err(c, 404, 'not_found', 'That enquiry isn’t here.');
    await declineLead(c.env.DB, lead.id, '');
    return c.json({ ok: true });
  });
  /** Unavailable on this date (Job 36): the day goes on their calendar, and the request is declined with that reason. */
  app.post('/:id/unavailable', async (c) => {
    const lead = await mine(c);
    if (!lead) return err(c, 404, 'not_found', 'That enquiry isn’t here.');
    const day = (lead as unknown as { date: string }).date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) await c.env.DB.prepare(`INSERT OR IGNORE INTO vendor_busy (listing_id, date, note) VALUES (?, ?, '')`).bind(lead.listing_id, day).run();
    await declineLead(c.env.DB, lead.id, 'Unavailable on this date.');
    return c.json({ ok: true });
  });
  /** First look at a tender lead: the couple's board shows Viewed. */
  app.post('/:id/viewed', async (c) => {
    const lead = await mine(c);
    if (lead && !lead.viewed_at) await c.env.DB.prepare(`UPDATE vendor_enquiry SET viewed_at = ? WHERE id = ?`).bind(new Date().toISOString(), lead.id).run();
    return c.json({ ok: true });
  });
  return app;
}
