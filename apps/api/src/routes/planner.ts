import { bookedInBudget, bookedKinds, bookingTimeline, coveredByBooking, ASSISTANT_ACTIONS_HELP, ASSISTANT_SCREENS, assistantActions, hasContract, keepPrivateVows, noimStatus, questionnaireProgress, vowsFor, type Ceremony, PlanTask, randomToken, toE164, allPayments, searchHelp, quoteStatus, PARTY_PERMS, type PartyPerm, commitmentOf, dateIn, guidesOf, isToken, itemsFor, PARTY_ROLES, PartySide, PLANNER_DOCS, sideDoc, sideOf, VENDOR_SEARCH, type PlannerKind, type Vendor, type Vendors } from '@wp/shared';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { Env } from '../env';
import { allow } from '../lib/rateLimit';
import { MAX_PLANNER_FILE, readJson, MAX_PLANNER_DOC } from '../lib/security';
import { emailReady } from '../lib/email';
import { PLANNER_FILE_TYPES, sendRequests, storePlannerFile } from '../lib/quoteRequests';
import { openPhoto } from '../photos/store';
import { portalWho } from './partyPortal';
import { partyCalKey } from './partyCalendar';
import { vendorHubKey } from './vendorHub';
import { recordUse, searchDirectory } from '../lib/directory';
import { ownVenueOf } from './ownVenue';
import { listedNear, taggedAtVenue, venueIdsFor } from './vendorListings';
import { currentSpecials } from '../lib/specials';
import { recommendCounts } from './recs';
import { hasFeature, needsUpgrade, roomFor } from '../lib/plan';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';
import { PLACES, REAL_INVITATION } from '../lib/realGuests';

/**
 * The planner. Admin (/api/a/w/:wid/planner): the wedding party (roles on guests), its run sheet per
 * event, the partners' on-the-day checklists, and the generic planning documents behind them (JSON with
 * a version, checked against the shared schema on every save). Guests (/api/p/:slug/party?g=): a party
 * member's own run sheet, only the items for them, only for events they're invited to.
 */

type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 404 | 409 | 429 | 502, code: string, message: string) => c.json({ error: { code, message } }, status);
const wid = (c: C) => c.req.param('wid')!;
const json = <T>(s: string | null | undefined, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};
const isKind = (k: string): k is PlannerKind => Object.prototype.hasOwnProperty.call(PLANNER_DOCS, k); // not 'constructor' and friends

type DocOf<K extends PlannerKind> = z.infer<(typeof PLANNER_DOCS)[K]>;
export async function readDoc<K extends PlannerKind>(db: D1Database, weddingId: string, kind: K, scope: string): Promise<{ data: DocOf<K>; version: number }> {
  const row = await db.prepare(`SELECT data, version FROM planner_doc WHERE wedding_id = ? AND kind = ? AND scope = ?`).bind(weddingId, kind, scope).first<{ data: string; version: number }>();
  const schema = PLANNER_DOCS[kind];
  const parsed = schema.safeParse(json(row?.data, {}));
  return { data: (parsed.success ? parsed.data : schema.parse({})) as DocOf<K>, version: row?.version ?? 0 };
}

/** Days before the wedding each moment of the old day lists falls on (after the wedding: the day after). */
const DAY_LIST_BEFORE: Record<string, number> = { month: 30, week: 7, eve: 1, morning: 0, ceremony: 0, reception: 0, after: -1 };

/**
 * The couple's own day lists (Wedding party → Your checklists: each partner's and the shared one, a month
 * out to after the day) now live in the one planning checklist. Moved across once, the first time it's
 * read: each thing keeps whose it is, who it's handed to, whether it's done, and its time and tip (in the
 * note); nothing already there is added twice. Then the old lists are emptied, so helpers see it once.
 */
export async function absorbDayLists(db: D1Database, weddingId: string) {
  const ev = await db.prepare(`SELECT key FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort LIMIT 1`).bind(weddingId).first<{ key: string }>();
  if (!ev) return;
  const day = await readDoc(db, weddingId, 'day-checklist', ev.key);
  const items = (['p1', 'p2', 'both'] as const).flatMap((owner) => day.data[owner].map((it) => ({ it, owner })));
  if (!items.length) return;
  const moved = await changeDoc(db, weddingId, 'checklist', '', (d) => {
    const have = new Set(d.tasks.map((t) => `${t.owner}|${t.text.trim().toLowerCase()}`));
    for (const { it, owner } of items) {
      const key = `${owner}|${it.text.trim().toLowerCase()}`;
      if (!it.text.trim() || have.has(key) || d.tasks.length >= 300) continue;
      have.add(key);
      d.tasks.push(
        PlanTask.parse({
          id: it.id || crypto.randomUUID().slice(0, 12),
          text: it.text.trim(),
          before: DAY_LIST_BEFORE[it.phase] ?? 0,
          done: it.done,
          status: it.done ? 'done' : 'todo',
          note: [it.time, it.note].filter((x) => x?.trim()).join(' · ').slice(0, 600),
          owner,
          helper: it.helper ?? '',
        }),
      );
    }
  });
  if (moved)
    await changeDoc(db, weddingId, 'day-checklist', ev.key, (d) => {
      d.p1 = [];
      d.p2 = [];
      d.both = [];
    });
}

/**
 * Everyone the couple has booked, from everywhere they record it: the vendors list, the budget (a line with who
 * it's with, or money paid), the celebrant in the wedding party, on the Ceremony page or signed in as the
 * celebrant, and the venue on the first event. Each as a kind of supplier (Celebrant, Florist, …).
 */
export async function bookedSuppliers(db: D1Database, weddingId: string): Promise<Set<string>> {
  const [vendors, budget, ceremony, party, helpers, first] = await Promise.all([
    readDoc(db, weddingId, 'vendors', ''),
    readDoc(db, weddingId, 'budget', ''),
    readDoc(db, weddingId, 'ceremony', ''),
    members(db, weddingId),
    // Each read in its own async step: one that fails as it's made rejects here, never leaving the others unheard.
    (async () =>
      db.prepare(`SELECT COALESCE(NULLIF(u.name, ''), u.first_name, 'Celebrant') AS name FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = ? AND m.relation = 'celebrant'`).bind(weddingId).all<{ name: string }>())(),
    (async () => db.prepare(`SELECT venue FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort LIMIT 1`).bind(weddingId).first<{ venue: string | null }>())(),
  ]);
  const celebrants = [
    ...party.filter((m) => /celebrant|officiant/i.test(m.role)).map((m) => m.name),
    ...(ceremony.data.celebrant?.name?.trim() ? [ceremony.data.celebrant.name.trim()] : []),
    ...helpers.results.map((h) => h.name),
  ];
  const rows = bookingTimeline(vendors.data.list, Date.now(), Date.now(), !!first?.venue?.trim(), [...bookedInBudget(budget.data.lines), ...celebrants.map((name) => ({ what: 'Celebrant', name }))]);
  return bookedKinds(rows);
}

/**
 * Tick the checklist's "Book the…" items that a booking has already done ("Book the celebrant" once the
 * celebrant is booked, however the couple recorded it). Only ever ticks, never unticks; each keeps the day it
 * was done. Best effort: a busy moment just leaves it for the next read.
 */
export async function tickBookedTasks(db: D1Database, weddingId: string) {
  const booked = await bookedSuppliers(db, weddingId);
  if (!booked.size) return;
  const today = new Date().toISOString().slice(0, 10);
  await changeDoc(db, weddingId, 'checklist', '', (d) => {
    let changed = false;
    for (const t of d.tasks) {
      if (t.done || !coveredByBooking(t.text, booked)) continue;
      Object.assign(t, { done: true, status: 'done', doneOn: t.doneOn || today });
      changed = true;
    }
    return changed ? undefined : false;
  });
}

export async function members(db: D1Database, weddingId: string) {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.invitation_id, p.name, p.party_role, i.phone FROM person p JOIN invitation i ON i.id = p.invitation_id
        WHERE i.wedding_id = ? AND i.deleted_at IS NULL AND p.deleted_at IS NULL AND p.party_role != '' ORDER BY p.party_role, p.name`,
    )
    .bind(weddingId)
    .all<{ id: string; invitation_id: string; name: string; party_role: string; phone: string | null }>();
  return results.map((r) => ({ personId: r.id, invitationId: r.invitation_id, name: r.name, role: r.party_role, side: sideOf(r.party_role), phone: r.phone ?? '' }));
}

/**
 * Change a planning document on someone's behalf (a party member's tick, an emailed quote): read it, change
 * it, save only if no one saved in between; retried a few times. False when it couldn't be saved.
 */
/** How many times a change from a guest's or vendor's link is tried against others saving at the same moment. */
export const CHANGE_TRIES = 12;
export async function changeDoc<K extends PlannerKind>(db: D1Database, weddingId: string, kind: K, scope: string, fn: (d: DocOf<K>) => void | false): Promise<boolean> {
  // Each lost race means someone else's change went in, so a crowd saving at once (several vendors answering one
  // quote request, guests on the board) all get through within as many tries as there are of them.
  for (let attempt = 0; attempt < CHANGE_TRIES; attempt++) {
    const cur = await readDoc(db, weddingId, kind, scope);
    const next = structuredClone(cur.data);
    if (fn(next) === false) return true; // nothing to change
    if (JSON.stringify(next) === JSON.stringify(cur.data)) return true;
    const parsed = PLANNER_DOCS[kind].safeParse(next);
    if (!parsed.success) return false;
    const data = JSON.stringify(parsed.data);
    const now = new Date().toISOString();
    const res =
      cur.version === 0
        ? await db.prepare(`INSERT INTO planner_doc (wedding_id, kind, scope, data, version, updated_at) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT DO NOTHING`).bind(weddingId, kind, scope, data, now).run()
        : await db.prepare(`UPDATE planner_doc SET data = ?, version = version + 1, updated_at = ? WHERE wedding_id = ? AND kind = ? AND scope = ? AND version = ?`).bind(data, now, weddingId, kind, scope, cur.version).run();
    if (res.meta.changes) return true;
  }
  return false;
}

/** Change one side's document on behalf of a member. */
function changeSide(db: D1Database, weddingId: string, kind: 'party-p1' | 'party-p2' | 'party-help', fn: (d: PartySide) => void | false): Promise<boolean> {
  return changeDoc(db, weddingId, kind, '', fn as (d: DocOf<typeof kind>) => void | false);
}

/**
 * The planner's part of Overview → Needs you: overdue checklist tasks (legal ones first), payments due in
 * the next fortnight or overdue, quotes about to lapse, new song requests. They open the Wedding planner
 * in the first event's section.
 */
export async function plannerNeedsYou(db: D1Database, weddingId: string, first: { key: string; starts_at: string } | undefined, now: Date, tz = 'Australia/Sydney') {
  if (!first) return [];
  const day = Date.parse(first.starts_at);
  const [checklist, budget, vendors, songs] = await Promise.all([
    readDoc(db, weddingId, 'checklist', ''),
    readDoc(db, weddingId, 'budget', ''),
    readDoc(db, weddingId, 'vendors', ''),
    db.prepare(`SELECT COUNT(*) AS n FROM song_request WHERE wedding_id = ? AND status = 'new' AND invitation_id IS NOT NULL AND deleted_at IS NULL`).bind(weddingId).first<{ n: number }>(),
  ]);
  const out: { kind: string; title: string; detail: string; cta: string; link: string; event: string }[] = [];
  const iso = (ms: number) => dateIn(tz, new Date(ms)); // dates where the wedding is
  const today = iso(now.getTime());
  const soon = iso(now.getTime() + 14 * 86_400_000);
  const overdue = Number.isNaN(day) ? [] : checklist.data.tasks.filter((t) => !t.done && day - t.before * 86_400_000 < now.getTime());
  if (overdue.length) {
    const legal = overdue.find((t) => t.legal);
    out.push({
      kind: 'plan-overdue',
      title: overdue.length === 1 ? `Overdue: ${overdue[0]!.text}` : `${overdue.length} planning tasks overdue`,
      detail: legal ? `Including a legal one: ${legal.text}` : overdue.slice(0, 2).map((t) => t.text).join('; '),
      cta: 'Checklist',
      link: 'planner?view=checklist',
      event: first.key,
    });
  }
  const chase = vendors.data.list.filter((v) => quoteStatus(v, today).chase);
  if (chase.length) {
    out.push({
      kind: 'quotes-chase',
      title: chase.length === 1 ? `Chase ${chase[0]!.name} for their quote` : `${chase.length} quotes to chase`,
      detail: chase.slice(0, 3).map((v) => v.name).join(', '),
      cta: 'Quote tracker',
      link: 'planner?view=vendors',
      event: first.key,
    });
  }
  const due = allPayments(budget.data.lines, vendors.data.list)
    .filter((p) => !p.paid && p.due && p.due <= soon && p.amount > 0)
    .map((p) => ({ what: p.who, due: p.due, amount: p.amount }));
  if (due.length) {
    const late = due.filter((p) => p.due < today);
    out.push({
      kind: 'payments-due',
      title: late.length ? `${late.length} ${late.length === 1 ? 'payment' : 'payments'} overdue` : `${due.length} ${due.length === 1 ? 'payment' : 'payments'} due in the next fortnight`,
      detail: due
        .sort((a, b) => a.due.localeCompare(b.due))
        .slice(0, 3)
        .map((p) => `${p.what} $${Math.round(p.amount)}`)
        .join(', '),
      cta: 'Payments',
      link: 'planner?view=payments',
      event: first.key,
    });
  }
  const lapsing = vendors.data.list.flatMap((v) => (v.status === 'booked' || v.status === 'declined' ? [] : v.quotes.filter((q) => q.validUntil && q.validUntil >= today && q.validUntil <= soon).map(() => v.name)));
  if (lapsing.length) {
    out.push({ kind: 'quotes-lapsing', title: `${lapsing.length === 1 ? 'A quote runs' : `${lapsing.length} quotes run`} out soon`, detail: [...new Set(lapsing)].join(', '), cta: 'Vendors', link: 'planner?view=vendors', event: first.key });
  }
  // The wedding party: each side's overdue to-dos and fittings in the next fortnight.
  const sides = await Promise.all([readDoc(db, weddingId, 'party-p1', ''), readDoc(db, weddingId, 'party-p2', '')]);
  const lateSide = sides.flatMap((s) => s.data.tasks.filter((t) => !t.done && t.due && t.due < today));
  const fittings = sides.flatMap((s) => Object.values(s.data.people).filter((p) => p.fitting && p.fitting >= today && p.fitting <= soon));
  if (lateSide.length || fittings.length) {
    out.push({
      kind: 'party',
      title: lateSide.length ? `${lateSide.length} wedding party ${lateSide.length === 1 ? 'to-do is' : 'to-dos are'} overdue` : `${fittings.length} ${fittings.length === 1 ? 'fitting' : 'fittings'} in the next fortnight`,
      detail: lateSide.length ? lateSide.slice(0, 2).map((t) => t.text).join('; ') : fittings.map((p) => p.outfit || 'Fitting').slice(0, 3).join(', '),
      cta: 'Wedding party',
      link: 'party',
      event: first.key,
    });
  }
  // Booked without a signed contract: the deposit is at risk if anything goes wrong.
  const unsigned = vendors.data.list.filter((v) => v.status === 'booked' && !hasContract(v));
  if (unsigned.length) {
    out.push({
      kind: 'contracts',
      title: `${unsigned.length} booked ${unsigned.length === 1 ? 'vendor has' : 'vendors have'} no signed contract`,
      detail: unsigned.slice(0, 3).map((v) => v.name).join(', '),
      cta: 'Vendors',
      link: 'planner?view=vendors',
      event: first.key,
    });
  }
  // The ceremony: the Notice of Intended Marriage's window (it's the law), and the celebrant's questionnaires.
  const ceremony = (await readDoc(db, weddingId, 'ceremony', '')).data;
  if (!Number.isNaN(day)) {
    const noim = noimStatus(iso(day), today, ceremony.paperwork.noimLodged);
    const when = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (noim.state === 'late') {
      out.push({ kind: 'noim-late', title: 'The Notice of Intended Marriage is late', detail: `It had to reach your celebrant by ${when(noim.latest)}. Talk to them today: only a prescribed authority can allow a shorter time.`, cta: 'Ceremony', link: 'planner?view=ceremony', event: first.key });
    } else if (noim.state === 'closing' || (noim.state === 'open' && noim.daysLeft <= 60)) {
      out.push({ kind: 'noim-due', title: `Lodge your Notice of Intended Marriage by ${when(noim.latest)}`, detail: `${noim.daysLeft} ${noim.daysLeft === 1 ? 'day' : 'days'} left to get it to your celebrant.`, cta: 'Ceremony', link: 'planner?view=ceremony', event: first.key });
    } else if (noim.state === 'early' && noim.earliest <= iso(now.getTime() + 14 * 86_400_000)) {
      out.push({ kind: 'noim-opens', title: `You can lodge your Notice of Intended Marriage from ${when(noim.earliest)}`, detail: `Any time up to ${when(noim.latest)}. Your celebrant has the form.`, cta: 'Ceremony', link: 'planner?view=ceremony', event: first.key });
    }
  }
  const toAnswer = ceremony.questionnaires.filter((q) => !questionnaireProgress(q).done);
  if (toAnswer.length) {
    out.push({
      kind: 'ceremony-questions',
      title: toAnswer.length === 1 ? `Your celebrant’s questionnaire: ${toAnswer[0]!.title}` : `${toAnswer.length} questionnaires from your celebrant`,
      detail: 'Answer each on your own, then mark yours ready for the celebrant.',
      cta: 'Ceremony',
      link: 'planner?view=ceremony',
      event: first.key,
    });
  }
  const mail = await db.prepare(`SELECT COUNT(*) AS n, SUM(kind = 'vendor') AS v FROM inbox_email WHERE wedding_id = ? AND read_at IS NULL AND archived_at IS NULL`).bind(weddingId).first<{ n: number; v: number | null }>();
  if (mail?.n) {
    out.push({ kind: 'email-new', title: `${mail.n} new ${mail.n === 1 ? 'email' : 'emails'}`, detail: mail.v ? `${mail.v} from vendors` : 'To your event’s address', cta: 'Email', link: 'messages?view=email', event: first.key });
  }
  if (songs?.n) {
    out.push({ kind: 'songs-new', title: `${songs.n} new song ${songs.n === 1 ? 'request' : 'requests'}`, detail: 'Mark them for the DJ: must play, maybe or don’t play.', cta: 'Music', link: 'planner?view=music', event: first.key });
  }
  return out;
}

/** Planning documents that come with the planner (Essentials): the budget, the checklist, and vendors with their quotes and payments. */
const PAID_DOCS = new Set<string>(['budget', 'checklist', 'vendors']);

export function plannerRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');
  const audit = (c: C, action: string, target: string) =>
    c.env.DB.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, at) VALUES (?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), wid(c), c.get('user').id, action, target, new Date().toISOString());
  /** Who this person is to the couple (their membership's relation: 'celebrant', 'planner', and so on). */
  const relationOf = async (c: C) =>
    (await c.env.DB.prepare(`SELECT relation FROM membership WHERE wedding_id = ? AND user_id = ?`).bind(wid(c), c.get('user').id).first<{ relation: string }>())?.relation ?? '';
  /** Owners and editors; and the couple's celebrant (whatever their role) for the ceremony and its files. */
  const ceremonyWriter: MiddlewareHandler<AdminEnv> = async (c, next) => {
    const role = c.get('role');
    if (role === 'owner' || role === 'editor') return next();
    const forCeremony = c.req.method === 'POST' ? c.req.path.endsWith('/files') : c.req.param('kind') === 'ceremony' && !c.req.param('scope');
    if (forCeremony && (await relationOf(c)) === 'celebrant') return next();
    return c.json({ error: { code: 'forbidden', message: "Your role can't do that." } }, 403);
  };
  /** The ceremony as this person may see it (someone else's private vows hidden). */
  const shown = <T extends { data: unknown }>(c: C, kind: PlannerKind, doc: T): T => (kind === 'ceremony' ? ({ ...doc, data: vowsFor(doc.data as Ceremony, c.get('user').id) } as T) : doc);

  /** The ceremony page's people: who's signed in (for private vows), and the celebrant(s) who help run the wedding. */
  app.get('/ceremony/people', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT u.email, u.first_name, u.last_name, u.name FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = ? AND m.relation = 'celebrant' ORDER BY u.created_at`,
    )
      .bind(wid(c))
      .all<{ email: string; first_name: string | null; last_name: string | null; name: string | null }>();
    return c.json({
      me: c.get('user').id,
      role: c.get('role'),
      relation: await relationOf(c),
      celebrants: results.map((r) => ({ name: [r.first_name, r.last_name].filter(Boolean).join(' ') || r.name || '', email: r.email })),
    });
  });

  /** Everything the Wedding party screen needs, for one event. */
  app.get('/party', async (c) => {
    const db = c.env.DB;
    const w = await db.prepare(`SELECT slug, name1, name2 FROM wedding WHERE id = ?`).bind(wid(c)).first<{ slug: string; name1: string; name2: string }>();
    if (!w) return err(c, 404, 'not_found', 'Wedding not found.');
    const { results: events } = await db
      .prepare(`SELECT key, name, starts_at FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`)
      .bind(wid(c))
      .all<{ key: string; name: string; starts_at: string }>();
    const ev = events.find((e) => e.key === c.req.query('event')) ?? events[0];
    const people = await members(db, wid(c));
    // A member's own page opens with their link (owners and editors only: it lets them act as that guest).
    const tokens =
      c.get('role') === 'viewer' || !people.length
        ? new Map<string, string>()
        : new Map(
            (
              await db
                .prepare(`SELECT id, token FROM invitation WHERE id IN (${people.map(() => '?').join(',')})`)
                .bind(...people.map((p) => p.invitationId))
                .all<{ id: string; token: string }>()
            ).results.map((r) => [r.id, r.token]),
          );
    return c.json({
      slug: w.slug,
      names: { p1: w.name1.split(' ')[0] ?? '', p2: w.name2.split(' ')[0] ?? '' },
      roles: PARTY_ROLES,
      events: events.map((e) => ({ key: e.key, name: e.name, startsAt: e.starts_at })),
      event: ev?.key ?? null,
      members: people.map((p) => ({ ...p, token: tokens.get(p.invitationId) ?? null })),
      runsheet: ev ? await readDoc(db, wid(c), 'party-runsheet', ev.key) : null,
      setup: await readDoc(db, wid(c), 'party-setup', ''),
      checklist: ev ? await readDoc(db, wid(c), 'day-checklist', ev.key) : null,
    });
  });

  /**
   * Add someone new straight into the wedding party: they join the guest list as their own invitation (in
   * the "Wedding party" group, invited to the wedding), with their role. Adding them from the guest list
   * works the other way (a role on a person there puts them in the party).
   */
  app.post('/people', writer, async (c) => {
    const body = z
      .object({ name: z.string().trim().min(1).max(120), mobile: z.string().max(40).default(''), role: z.string().trim().min(1).max(40) })
      .strict()
      .safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Add their name and role.');
    const db = c.env.DB;
    const phone = body.data.mobile.trim() ? toE164(body.data.mobile) : null;
    if (body.data.mobile.trim() && !phone) return err(c, 400, 'invalid', 'That mobile doesn’t look Australian.');
    if (!(await roomFor(db, wid(c), 1))) return needsUpgrade(c, 'unlimitedGuests');
    const first = await db.prepare(`SELECT id FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort LIMIT 1`).bind(wid(c)).first<{ id: string }>();
    if (!first) return err(c, 400, 'invalid', 'Add your wedding as an event first.');
    const invId = crypto.randomUUID();
    const pid = crypto.randomUUID();
    const t = new Date().toISOString();
    await db.batch([
      db.prepare(`INSERT INTO invitation (id, wedding_id, token, phone, seats_held, party, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'Wedding party', ?, ?)`).bind(invId, wid(c), randomToken(), phone, t, t),
      db.prepare(`INSERT INTO person (id, invitation_id, idx, name, party_role) VALUES (?, ?, 0, ?, ?)`).bind(pid, invId, body.data.name, body.data.role),
      db.prepare(`INSERT INTO invite_event (invitation_id, event_id) VALUES (?, ?)`).bind(invId, first.id),
      audit(c, 'party.add', pid),
    ]);
    return c.json({ ok: true, personId: pid, members: await members(db, wid(c)) }, 201);
  });

  /** Give someone a wedding party role (or '' to take it away). */
  app.put('/people/:pid/role', writer, async (c) => {
    const body = z.object({ role: z.string().trim().max(40) }).strict().safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Keep the role under 40 characters.');
    const pid = c.req.param('pid');
    const r = await c.env.DB.prepare(
      `UPDATE person SET party_role = ?, version = version + 1 WHERE id = ? AND deleted_at IS NULL AND invitation_id IN (SELECT id FROM invitation WHERE wedding_id = ? AND deleted_at IS NULL)`,
    )
      .bind(body.data.role, pid, wid(c))
      .run();
    if (!r.meta.changes) return err(c, 404, 'not_found', 'Guest not found.');
    await audit(c, 'party.role', pid).run();
    return c.json({ ok: true, members: await members(c.env.DB, wid(c)) });
  });

  /**
   * Find vendors near the venue: OpenStreetMap (free, no key) within `km` of the event's venue (its
   * latitude and longitude from Setup → Night-before page), nearest first.
   */
  /** A vendor's own page link (owners and editors): the details they need, always up to date. */
  app.get('/vendors/:vid/hub', writer, async (c) => {
    if (!c.env.SESSION_SECRET) return err(c, 404, 'not_found', 'Not set up yet.');
    const v = (await readDoc(c.env.DB, wid(c), 'vendors', '')).data.list.find((x) => x.id === c.req.param('vid'));
    if (!v) return err(c, 404, 'not_found', 'That vendor is gone.');
    const w = await c.env.DB.prepare(`SELECT slug FROM wedding WHERE id = ?`).bind(wid(c)).first<{ slug: string }>();
    const key = await vendorHubKey(c.env.SESSION_SECRET, wid(c), v.id);
    return c.json({ url: `${c.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/w/${w?.slug ?? ''}/vendor?v=${encodeURIComponent(v.id)}&k=${key}` });
  });

  app.get('/vendors/search', async (c) => {
    const asked = c.req.query('category') ?? '';
    const cat = Object.hasOwn(VENDOR_SEARCH, asked) ? VENDOR_SEARCH[asked] : undefined;
    const km = Math.min(100, Math.max(1, Number(c.req.query('km')) || 25));
    if (!cat) return err(c, 400, 'invalid', 'Choose what to look for.');
    if (!(await allow(c.env.DB, `vendors:${wid(c)}`, 40, 3_600_000))) return err(c, 429, 'slow_down', 'That is a lot of searches. Try again in a little while.');
    const db = c.env.DB;
    const w = await db.prepare(`SELECT guide FROM wedding WHERE id = ?`).bind(wid(c)).first<{ guide: string }>();
    const { results: evs } = await db.prepare(`SELECT key, name FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`).bind(wid(c)).all<{ key: string; name: string }>();
    const guides = guidesOf(json(w?.guide, {}), evs.map((e) => e.key));
    const pinned = evs.find((e) => e.key === c.req.query('event') && guides[e.key]?.lat !== undefined) ?? evs.find((e) => guides[e.key]?.lat !== undefined);
    const g = pinned ? guides[pinned.key] : undefined;
    // No event with a pin of its own: their own venue's pin (Job 12: chosen from the list or added by hand).
    const own = g?.lat === undefined || g.lon === undefined ? await ownVenueOf(db, wid(c)) : null;
    const ev = pinned ?? evs[0];
    if (!ev || ((g?.lat === undefined || g.lon === undefined) && (own?.lat == null || own.lon == null))) {
      return err(c, 400, 'no_venue', 'Add your venue first: choose it from the list or add your own, with a pin.');
    }
    const lat0 = g?.lat ?? own!.lat!;
    const lon0 = g?.lon ?? own!.lon!;
    // Vendors who've signed up to the directory and work in this area come first. Places from the map
    // (OpenStreetMap: patchy for wedding vendors) are extra leads, left out with map=0.
    // Vendors who've worked at their venue, then those happy to work there (Job 17): never hidden by distance,
    // and not shown again in the distance group.
    const tagged = await taggedAtVenue(db, asked, await venueIdsFor(db, wid(c), ev.key, lat0, lon0), lat0, lon0);
    const atVenue = new Set([...tagged.worked, ...tagged.happy].map((h) => h.id));
    const listed = (await listedNear(db, asked, lat0, lon0, km)).filter((h) => !atVenue.has(h.id));
    const withMap = c.req.query('map') !== '0';
    const found: Awaited<ReturnType<typeof searchDirectory>> = withMap ? await searchDirectory(db, asked, lat0, lon0, km, wid(c)) : { results: [], price: null, offline: false };
    if (found.offline && !listed.length) return err(c, 502, 'unavailable', 'The map search is busy. Please try again in a minute.');
    // A quiet Special tag on cards with an offer showing today (Job 20).
    const all = [...tagged.worked, ...tagged.happy, ...listed];
    const specials = await currentSpecials(db, all.map((h) => h.id.replace(/^v:/, '')));
    // "Recommended by N couples" (Job 24): genuine booked couples only; never changes the order.
    const recs = await recommendCounts(db, all.map((h) => h.id.replace(/^v:/, '')));
    const tag = <T extends { id: string }>(hs: T[]) => hs.map((h) => {
      const sp = specials.get(h.id.replace(/^v:/, ''))?.[0];
      return { ...h, special: sp ? { id: sp.id, title: sp.title } : null, recommends: recs.get(h.id.replace(/^v:/, '')) ?? 0 };
    });
    return c.json({
      venue: { event: ev.name, lat: lat0, lon: lon0, approx: !g && !!own?.approx },
      km,
      category: cat.label,
      worked: tag(tagged.worked),
      happy: tag(tagged.happy),
      listed: tag(listed),
      results: found.results.filter((r) => !r.id.startsWith('v:')),
      price: found.price,
    });
  });

  /**
   * The planning assistant: answers from this wedding's own details (dates, numbers, budget, vendors,
   * the party), on Workers AI's free allowance; at most 40 questions a day per wedding.
   */
  /** Whether the assistant (and reading quotes) is switched on for this site. */
  app.get('/ask', async (c) => c.json({ on: !!c.env.AI, readsFiles: !!c.env.AI?.toMarkdown }));

  app.post('/ask', writer, async (c) => {
    const body = z
      .object({
        question: z.string().trim().min(1).max(800),
        history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(8).default([]),
        /** The screen they asked from (Ask, on every screen), so the answer fits what they're looking at. */
        page: z.string().max(40).optional(),
      })
      .strict()
      .safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Ask a question (up to 800 characters).');
    if (!c.env.AI) return err(c, 400, 'off', "The planning assistant isn't switched on for this site yet.");
    if (!(await allow(c.env.DB, `ask:${wid(c)}`, 40, 86_400_000))) return err(c, 429, 'slow_down', "That's today's questions used up. Ask again tomorrow.");
    const db = c.env.DB;
    const w = await db.prepare(`SELECT name1, name2, timezone FROM wedding WHERE id = ?`).bind(wid(c)).first<{ name1: string; name2: string; timezone: string }>();
    const { results: events } = await db
      .prepare(
        `SELECT e.key, e.name, e.starts_at, e.venue,
                (SELECT COALESCE(SUM(${PLACES}), 0) FROM invite_event ie JOIN invitation i ON i.id = ie.invitation_id AND i.deleted_at IS NULL AND ${REAL_INVITATION} WHERE ie.event_id = e.id) AS invited,
                (SELECT COUNT(*) FROM rsvp r JOIN invite_event ie ON ie.invitation_id = r.invitation_id AND ie.event_id = r.event_id JOIN invitation i ON i.id = r.invitation_id AND i.deleted_at IS NULL AND ${REAL_INVITATION} WHERE r.event_id = e.id AND r.attending = 1) AS yes,
                (SELECT COALESCE(SUM(MAX(1, COALESCE(r.count, 1))), 0) FROM rsvp r JOIN invite_event ie ON ie.invitation_id = r.invitation_id AND ie.event_id = r.event_id JOIN invitation i ON i.id = r.invitation_id AND i.deleted_at IS NULL AND ${REAL_INVITATION} WHERE r.event_id = e.id AND r.attending = 1) AS coming
           FROM event e WHERE e.wedding_id = ? AND e.deleted_at IS NULL ORDER BY e.sort`,
      )
      .bind(wid(c))
      .all<{ key: string; name: string; starts_at: string; venue: string | null; invited: number; yes: number; coming: number }>();
    const budget = (await readDoc(db, wid(c), 'budget', '')).data;
    const vendors = (await readDoc(db, wid(c), 'vendors', '')).data.list;
    const crew = await members(db, wid(c));
    const spend = budget.lines.reduce((a, l) => a + (l.quote || l.estimate), 0);
    const paid = budget.lines.reduce((a, l) => a + l.paid, 0);
    const facts = [
      `Today: ${dateIn(w?.timezone)}. Couple: ${w?.name1} and ${w?.name2}. Timezone ${w?.timezone}.`,
      ...events.map((e) => `Event "${e.name}" on ${e.starts_at.slice(0, 16).replace('T', ' ')}${e.venue ? ` at ${e.venue}` : ''}: ${e.invited} guests invited, ${e.yes} invitations replied yes (${e.coming} guests coming).`),
      budget.total ? `Budget: $${budget.total} total, $${spend} committed, $${paid} paid.` : 'No budget entered yet.',
      ...budget.lines.filter((l) => (l.quote || l.estimate) > l.paid && l.due).slice(0, 8).map((l) => `Owing: ${l.item || l.category} $${(l.quote || l.estimate) - l.paid} due ${l.due}.`),
      vendors.length ? `Vendors: ${vendors.map((v) => `${v.name} (${v.category || 'vendor'}, ${v.status})`).join('; ')}.` : 'No vendors recorded yet.',
      crew.length ? `Wedding party: ${crew.map((m) => `${m.name} (${m.role})`).join('; ')}.` : 'No wedding party recorded yet.',
    ].join('\n');
    const guides = searchHelp(body.data.question, 3);
    const system =
      'You are a warm, practical wedding planning assistant for an Australian couple using their wedding app. Use Australian spelling. ' +
      'Be concise: short paragraphs or a short list, under 220 words unless asked for a draft (vows, speeches, wording). ' +
      'Use the facts below about their wedding; never invent bookings, names, prices or dates that are not there, and say when something is missing. ' +
      'Australian law: the Notice of Intended Marriage must reach the celebrant at least one month (and no more than 18 months) before the wedding. ' +
      'When useful, point them to the app: Guest planning, Wedding party, SMS, Photos, Setup, Budget, Vendors. For "how do I" questions about the app, answer from the How-to guides below, step by step.\n' +
      (body.data.page ? `They are looking at the "${(ASSISTANT_SCREENS as Record<string, string>)[body.data.page] ?? 'app'}" screen right now.\n` : '') +
      ASSISTANT_ACTIONS_HELP +
      '\n\nFacts:\n' +
      facts +
      // The app's own help for what they asked (Account → Help has the same words).
      (guides.length ? `\n\nHow-to guides:\n${guides.map((g) => `${g.title}: ${g.steps.join(' ')}`).join('\n')}` : '');
    try {
      const out = (await c.env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
        messages: [{ role: 'system', content: system }, ...body.data.history.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: body.data.question }],
        max_tokens: 700,
        temperature: 0.4,
      })) as { response?: string };
      const { answer, actions } = assistantActions((out.response ?? '').trim());
      if (!answer) throw new Error('empty');
      return c.json({ answer, actions });
    } catch {
      return err(c, 502, 'unavailable', 'The assistant is busy right now. Please try again in a minute.');
    }
  });

  // ---------------------------------------------------------------- quote files

  /** File a quote (a PDF or photo, base64 in JSON, up to 1.5 MB). Returns its id for the vendor's quote. */
  app.post('/files', ceremonyWriter, async (c) => {
    const body = z
      .object({ name: z.string().trim().min(1).max(160), type: z.enum(PLANNER_FILE_TYPES), data: z.string().max(Math.ceil(MAX_PLANNER_FILE * 1.4)) })
      .strict()
      .safeParse(await readJson(c.req.raw, Math.ceil(MAX_PLANNER_FILE * 1.4) + 4096));
    if (!body.success) return err(c, 400, 'invalid', 'Choose a PDF, a Word document or a photo, up to 1.5 MB.');
    const r = await storePlannerFile(c.env, wid(c), body.data);
    if (!r.ok) return err(c, 400, r.code, r.message);
    await audit(c, 'planner.file', r.id).run();
    return c.json({ id: r.id, name: r.name, where: r.where });
  });

  /**
   * Send a quote request (or a reminder) to its vendors by email, from the site: each gets the couple's
   * message with their own private link, and replies go to the couple. Vendors with no email (or when
   * email isn't set up) are listed back, to text or copy the link instead.
   */
  app.get('/rfq/email', (c) => c.json({ on: emailReady(c.env) }));
  app.post('/rfq/:id/send', writer, async (c) => {
    if (!(await hasFeature(c.env.DB, wid(c), 'planner'))) return needsUpgrade(c, 'planner');
    const body = z.object({ vendorIds: z.array(z.string().max(40)).min(1).max(20), remind: z.boolean().default(false) }).strict().safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Choose who to send it to.');
    if (!emailReady(c.env)) return err(c, 400, 'off', 'Email isn’t set up on this site yet: use Email, Text or Copy link for each vendor.');
    if (!(await allow(c.env.DB, `rfq-send:${wid(c)}`, 60, 86_400_000))) return err(c, 429, 'slow_down', "That's a lot of emails today. Try again tomorrow, or copy the links.");
    const r = await sendRequests(c.env, wid(c), c.req.param('id'), body.data.vendorIds, body.data.remind);
    if ('error' in r) return err(c, r.status, r.error, r.message);
    return c.json(r);
  });

  /** A planning file and its bytes (from the linked storage it lives in, or the database). */
  const fileOf = async (c: C, id: string) => {
    const f = await c.env.DB.prepare(`SELECT name, type, data, remote FROM planner_file WHERE id = ? AND wedding_id = ? AND deleted_at IS NULL`)
      .bind(id, wid(c))
      .first<{ name: string; type: string; data: ArrayBuffer | number[]; remote: string | null }>();
    if (!f) return null;
    if (!f.remote) return { ...f, data: asBytes(f.data) };
    const res = await openPhoto(c.env, wid(c), f.remote);
    if (!res?.ok) return null;
    return { ...f, data: new Uint8Array(await res.arrayBuffer()) };
  };
  const asBytes = (d: ArrayBuffer | number[]) => (d instanceof ArrayBuffer ? new Uint8Array(d) : Uint8Array.from(d));

  /** The file itself, for members only; shown in the browser, never run. */
  app.get('/files/:id', async (c) => {
    const f = await fileOf(c, c.req.param('id'));
    if (!f) return err(c, 404, 'not_found', 'File not found.');
    return new Response(f.data, {
      headers: {
        'content-type': f.type,
        'content-disposition': `inline; filename="${f.name.replace(/[^\w. -]/g, '_')}"`,
        'cache-control': 'private, max-age=3600',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        'x-content-type-options': 'nosniff',
      },
    });
  });

  app.delete('/files/:id', writer, async (c) => {
    const r = await c.env.DB.prepare(`UPDATE planner_file SET deleted_at = ? WHERE id = ? AND wedding_id = ? AND deleted_at IS NULL`).bind(new Date().toISOString(), c.req.param('id'), wid(c)).run();
    if (!r.meta.changes) return err(c, 404, 'not_found', 'File not found.');
    return c.json({ ok: true });
  });

  /**
   * Read a quote for you: the file to text (Workers AI), then the numbers and what's in and out.
   * Returns a suggestion to check before saving; nothing is changed.
   */
  app.post('/files/:id/read', writer, async (c) => {
    if (!(await hasFeature(c.env.DB, wid(c), 'planner'))) return needsUpgrade(c, 'planner');
    if (!c.env.AI?.toMarkdown) return err(c, 400, 'off', "Reading quotes needs the planning assistant, which isn't switched on yet.");
    if (!(await allow(c.env.DB, `ask:${wid(c)}`, 40, 86_400_000))) return err(c, 429, 'slow_down', "That's today's assistant use up. Fill it in yourself, or try tomorrow.");
    const f = await fileOf(c, c.req.param('id'));
    if (!f) return err(c, 404, 'not_found', 'File not found.');
    let text = '';
    try {
      const md = await c.env.AI.toMarkdown([{ name: f.name, blob: new Blob([f.data], { type: f.type }) }]);
      text = (md[0]?.data ?? '').replace(/[ \t]+\n/g, '\n').slice(0, 12000);
    } catch {
      /* falls through to "couldn't read it" */
    }
    if (text.trim().length < 20) return err(c, 502, 'unreadable', "Couldn't read words in that file (a blurry photo?). Enter the numbers yourself.");
    try {
      const out = (await c.env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
        messages: [
          {
            role: 'system',
            content:
              'You read wedding vendor quotes. Reply with JSON only, no other text: {"amount": total price in AUD as a number (0 if not stated), "deposit": deposit in AUD as a number (0 if none), "validUntil": "yyyy-mm-dd" or "", "date": "yyyy-mm-dd" or "", "includes": "short list of what is included", "excludes": "short list of what is not included or costs extra", "summary": "two sentences: what this quote is for and anything to watch"}. Never guess numbers that are not in the text.',
          },
          { role: 'user', content: text.slice(0, 9000) },
        ],
        max_tokens: 600,
        temperature: 0,
      })) as { response?: string };
      const r = out.response ?? '';
      const j = JSON.parse(r.slice(r.indexOf('{'), r.lastIndexOf('}') + 1)) as Record<string, unknown>;
      const num = (v: unknown) => Math.max(0, Math.min(10_000_000, Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0));
      const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : '');
      const str = (v: unknown, n: number) => String(v ?? '').slice(0, n);
      return c.json({
        amount: num(j.amount),
        deposit: num(j.deposit),
        validUntil: day(j.validUntil),
        date: day(j.date),
        includes: str(j.includes, 1500),
        excludes: str(j.excludes, 1500),
        extract: `${str(j.summary, 600)}\n\n${text}`.slice(0, 6000),
      });
    } catch {
      return err(c, 502, 'unavailable', "The assistant couldn't make sense of it just now. Enter the numbers yourself, or try again.");
    }
  });

  /** Compare the quotes of the vendors you pick, with the assistant's view. */
  app.post('/compare', writer, async (c) => {
    if (!(await hasFeature(c.env.DB, wid(c), 'planner'))) return needsUpgrade(c, 'planner');
    const body = z.object({ vendorIds: z.array(z.string().max(40)).min(2).max(8) }).strict().safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Choose two or more vendors to compare.');
    if (!c.env.AI) return err(c, 400, 'off', "The planning assistant isn't switched on for this site yet.");
    const list = (await readDoc(c.env.DB, wid(c), 'vendors', '')).data.list.filter((v) => body.data.vendorIds.includes(v.id));
    if (list.length < 2) return err(c, 400, 'invalid', 'Choose two or more vendors to compare.');
    if (!(await allow(c.env.DB, `ask:${wid(c)}`, 40, 86_400_000))) return err(c, 429, 'slow_down', "That's today's assistant use up. Try again tomorrow.");
    const budget = (await readDoc(c.env.DB, wid(c), 'budget', '')).data;
    const facts = list
      .map((v) => {
        const qs = v.quotes.length
          ? v.quotes
              .map(
                (q) =>
                  `  Quote $${q.amount}${q.deposit ? `, deposit $${q.deposit}` : ''}${q.validUntil ? `, valid until ${q.validUntil}` : ''}. Includes: ${q.includes || '-'}. Excludes: ${q.excludes || '-'}.${q.notes ? ` Notes: ${q.notes}.` : ''}${q.extract ? `\n  From the quote: ${q.extract.slice(0, 1500)}` : ''}`,
              )
              .join('\n')
          : `  ${commitmentOf(v).amount ? `Quote $${commitmentOf(v).amount}` : 'No quote yet'}.`;
        return `${v.name} (${v.category || 'vendor'}, ${v.status}${v.km !== null ? `, ${v.km} km from the venue` : ''})${v.notes ? `. Our notes: ${v.notes}` : ''}\n${qs}`;
      })
      .join('\n\n');
    const word = (list[0]!.category.toLowerCase().split(' ')[0] ?? '').replace(/s$/, '');
    const line = word ? budget.lines.find((l) => l.category.toLowerCase().includes(word)) : undefined;
    try {
      const out = (await c.env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
        messages: [
          {
            role: 'system',
            content:
              'You help an Australian couple compare wedding vendor quotes. Use Australian spelling and only the facts given; never invent prices or inclusions. ' +
              'Reply in this shape: a one-line verdict; then "Price" (compare like for like, noting what is excluded); then "What you get"; then "Watch out for"; then "Ask them" (2 to 4 questions to send each vendor). Keep it under 260 words.' +
              (line ? ` Their budget for this is about $${line.quote || line.estimate}.` : ''),
          },
          { role: 'user', content: facts.slice(0, 11000) },
        ],
        max_tokens: 750,
        temperature: 0.3,
      })) as { response?: string };
      const answer = (out.response ?? '').trim();
      if (!answer) throw new Error('empty');
      return c.json({ answer });
    } catch {
      return err(c, 502, 'unavailable', 'The assistant is busy right now. Please try again in a minute.');
    }
  });

  /** A planning document. Saving needs the version you loaded (If-Match): two people never overwrite each other. */
  app.get('/doc/:kind/:scope?', async (c) => {
    const kind = c.req.param('kind');
    if (!isKind(kind)) return err(c, 404, 'not_found', 'Unknown document.');
    if (kind === 'checklist') await absorbDayLists(c.env.DB, wid(c)).catch((e) => console.error('absorb day lists', e));
    // "Book the celebrant" and the like, already done by a booking (also catches up checklists from before).
    if (kind === 'checklist' && !c.req.param('scope')) await tickBookedTasks(c.env.DB, wid(c)).catch((e) => console.error('tick booked', e));
    const doc = await readDoc(c.env.DB, wid(c), kind, c.req.param('scope') ?? '');
    // Helpers' private list keys are for the people who send them, not viewers.
    if (kind === 'checklist' && c.get('role') === 'viewer') {
      const d = doc.data as { helpers: { key: string }[] };
      return c.json({ ...doc, data: { ...d, helpers: d.helpers.map((h) => ({ ...h, key: '' })) } });
    }
    // Vendors' private quote links likewise.
    if (kind === 'vendors' && c.get('role') === 'viewer') {
      const d = doc.data as Vendors;
      return c.json({ ...doc, data: { ...d, rfqs: d.rfqs.map((r) => ({ ...r, vendors: r.vendors.map((v) => ({ ...v, key: '' })) })) } });
    }
    return c.json(shown(c, kind, doc));
  });

  app.put('/doc/:kind/:scope?', ceremonyWriter, async (c) => {
    const kind = c.req.param('kind');
    if (!isKind(kind)) return err(c, 404, 'not_found', 'Unknown document.');
    const scope = c.req.param('scope') ?? '';
    if (scope) {
      const ev = await c.env.DB.prepare(`SELECT 1 FROM event WHERE wedding_id = ? AND key = ? AND deleted_at IS NULL`).bind(wid(c), scope).first();
      if (!ev) return err(c, 404, 'not_found', 'That event no longer exists.');
    }
    const raw = (await readJson(c.req.raw, MAX_PLANNER_DOC)) ?? undefined;
    // A save of the vendor list alone (from Payments or the Checklist) keeps the quote requests as they are.
    if (kind === 'vendors' && raw && typeof raw === 'object' && !Array.isArray(raw) && !('rfqs' in raw)) {
      (raw as Record<string, unknown>).rfqs = (await readDoc(c.env.DB, wid(c), 'vendors', scope)).data.rfqs;
    }
    const parsed = PLANNER_DOCS[kind].safeParse(raw);
    if (!parsed.success) return err(c, 400, 'invalid', 'Some of it is too long or missing. Check and try again.');
    // The budget, checklist and vendors come with the planner (Essentials), seating rules with seating: they
    // can be opened on any plan, but saved only on one that has them. On the checklist, the people helping
    // (who the free day checklists hand things to) can always be added.
    const needs = kind === 'seat-rules' ? 'seating' : PAID_DOCS.has(kind) ? 'planner' : null;
    if (needs && !(await hasFeature(c.env.DB, wid(c), needs))) {
      const helpersOnly = kind === 'checklist' && JSON.stringify((parsed.data as unknown as { tasks: unknown }).tasks) === JSON.stringify((await readDoc(c.env.DB, wid(c), 'checklist', scope)).data.tasks);
      if (!helpersOnly) return needsUpgrade(c, needs, true);
    }
    const v = Number(c.req.header('If-Match') ?? '0');
    if (!Number.isInteger(v) || v < 0) return err(c, 400, 'invalid', 'Reload the page and try again.');
    const now = new Date().toISOString();
    // The ceremony: someone else's private vows stay exactly as they were.
    const data = JSON.stringify(kind === 'ceremony' ? keepPrivateVows(parsed.data as Ceremony, (await readDoc(c.env.DB, wid(c), 'ceremony', scope)).data, c.get('user').id) : parsed.data);
    // Version 0 = it didn't exist yet: insert (losing if someone else made it first); else bump only from v.
    const res =
      v === 0
        ? await c.env.DB.prepare(`INSERT INTO planner_doc (wedding_id, kind, scope, data, version, updated_at) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT DO NOTHING`)
            .bind(wid(c), kind, scope, data, now)
            .run()
        : await c.env.DB.prepare(`UPDATE planner_doc SET data = ?, version = version + 1, updated_at = ? WHERE wedding_id = ? AND kind = ? AND scope = ? AND version = ?`)
            .bind(data, now, wid(c), kind, scope, v)
            .run();
    if (!res.meta.changes) {
      const cur = await readDoc(c.env.DB, wid(c), kind, scope);
      // A retry of a save that already went in (the version moved on by one, to exactly this content): a success,
      // not "Changed elsewhere" (YL-19).
      const row = await c.env.DB.prepare(`SELECT data, version FROM planner_doc WHERE wedding_id = ? AND kind = ? AND scope = ?`).bind(wid(c), kind, scope).first<{ data: string; version: number }>();
      if (row && row.version === v + 1 && row.data === data) return c.json(shown(c, kind, cur));
      return c.json({ error: { code: 'conflict', message: 'Changed elsewhere, so this has been reloaded. Make your change again.' }, current: shown(c, kind, cur) }, 409);
    }
    await audit(c, `planner.${kind}`, scope).run();
    // A booking ticks its "Book the…" item on the checklist straight away.
    if (!scope && (kind === 'vendors' || kind === 'budget' || kind === 'ceremony')) await tickBookedTasks(c.env.DB, wid(c)).catch((e) => console.error('tick booked', e));
    if (kind === 'vendors') {
      // The shared directory learns which of its vendors couples add and book (and what they paid); never stops the save.
      try {
        const w = await c.env.DB.prepare(`SELECT guide FROM wedding WHERE id = ?`).bind(wid(c)).first<{ guide: string }>();
        const { results: evs } = await c.env.DB.prepare(`SELECT key FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`).bind(wid(c)).all<{ key: string }>();
        const guides = guidesOf(json(w?.guide, {}), evs.map((e) => e.key));
        const at = evs.map((e) => guides[e.key]).find((x) => x?.lat !== undefined && x.lon !== undefined);
        await recordUse(c.env.DB, wid(c), (parsed.data as { list: Vendor[] }).list, at?.lat !== undefined && at.lon !== undefined ? { lat: at.lat, lon: at.lon } : null);
      } catch (e) {
        console.error('vendor directory', e);
      }
    }
    return c.json(shown(c, kind, await readDoc(c.env.DB, wid(c), kind, scope)));
  });

  return app;
}

/** A wedding party member's run sheet: /api/p/:slug/party?g=<their token>. */
/** What the couple lets a member see beyond their own part: suppliers on the day, guest numbers, the seating plan. */
async function partyExtras(db: D1Database, weddingId: string, perms: Record<PartyPerm, boolean>) {
  const out: { vendors?: { name: string; category: string; arrival: string; phone: string; contact: string }[]; guests?: { coming: number; invited: number; waiting: number }; seating?: { table: string; people: string[] }[] } = {};
  if (perms.vendors) {
    const v = (await readDoc(db, weddingId, 'vendors', '')).data;
    out.vendors = v.list
      .filter((x) => x.status === 'booked')
      .sort((a, b) => (a.arrival || '~').localeCompare(b.arrival || '~', undefined, { numeric: true }))
      .map((x) => ({ name: x.name, category: x.category, arrival: x.arrival, phone: x.phone, contact: x.contact }));
  }
  const first = perms.guests || perms.seating ? await db.prepare(`SELECT id FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort LIMIT 1`).bind(weddingId).first<{ id: string }>() : null;
  if (perms.guests && first) {
    const g = await db
      .prepare(
        `SELECT SUM(${PLACES}) AS invited, SUM(CASE WHEN r.attending = 1 THEN MAX(1, COALESCE(r.count, 1)) ELSE 0 END) AS coming, SUM(CASE WHEN r.attending IS NULL THEN ${PLACES} ELSE 0 END) AS waiting
           FROM invite_event ie JOIN invitation i ON i.id = ie.invitation_id AND i.deleted_at IS NULL AND ${REAL_INVITATION} LEFT JOIN rsvp r ON r.invitation_id = i.id AND r.event_id = ie.event_id WHERE ie.event_id = ?`,
      )
      .bind(first.id)
      .first<{ invited: number; coming: number | null; waiting: number | null }>();
    out.guests = { invited: g?.invited ?? 0, coming: g?.coming ?? 0, waiting: g?.waiting ?? 0 };
  }
  if (perms.seating && first) {
    const { results } = await db
      .prepare(
        `SELECT t.name AS tname, p.name AS pname FROM seat_table t LEFT JOIN seat s ON s.table_id = t.id AND s.event_id = t.event_id LEFT JOIN person p ON p.id = s.person_id AND p.deleted_at IS NULL
          WHERE t.event_id = ? AND t.deleted_at IS NULL ORDER BY t.name, p.name`,
      )
      .bind(first.id)
      .all<{ tname: string; pname: string | null }>();
    const tables = new Map<string, string[]>();
    for (const r of results) {
      const list = tables.get(r.tname) ?? [];
      if (r.pname) list.push(r.pname);
      tables.set(r.tname, list);
    }
    out.seating = [...tables.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([table, people]) => ({ table, people }));
  }
  return out;
}

export function partyGuestRoutes() {
  const app = new Hono<{ Bindings: Env }>();
  app.get('/', async (c) => {
    const token = c.req.query('g') ?? '';
    const ip = c.req.header('CF-Connecting-IP') ?? 'local';
    if (!(await allow(c.env.DB, `party:${ip}`, 120, 60_000))) return c.json({ error: { code: 'slow_down', message: 'Too many tries. Please wait a minute.' } }, 429);
    const db = c.env.DB;
    const w = await db.prepare(`SELECT id, name1, name2, theme FROM wedding WHERE slug = ? AND deleted_at IS NULL`).bind(c.req.param('slug')).first<{ id: string; name1: string; name2: string; theme: string }>();
    if (!w) return c.json({ error: { code: 'no_link', message: 'Please open this page from the link you were sent.' } }, 404);
    const setupDoc = (await readDoc(db, w.id, 'party-setup', '')).data;
    // Who's here: someone signed in to the portal (with what the couple lets them see), or a private link.
    const who = await portalWho(c, w.id);
    if (!who && setupDoc.signIn) return c.json({ error: { code: 'sign_in', message: 'Please sign in to the wedding party portal.' } }, 401);
    const inv = who ? { id: who.person.invitation_id } : isToken(token) ? await db.prepare(`SELECT id FROM invitation WHERE token = ? AND wedding_id = ? AND deleted_at IS NULL`).bind(token, w.id).first<{ id: string }>() : null;
    if (!inv) return c.json({ error: { code: 'no_link', message: 'Please open this page from the link you were sent.' } }, 404);
    // A private link (no sign-in) sees what it always did: never phone numbers, suppliers, guest numbers or seating.
    const perms: Record<PartyPerm, boolean> = who ? who.perms : (Object.fromEntries(PARTY_PERMS.map((k) => [k, !['people', 'vendors', 'guests', 'seating'].includes(k)])) as Record<PartyPerm, boolean>);
    const { results: everyone } = await db.prepare(`SELECT id, name, party_role FROM person WHERE invitation_id = ? AND deleted_at IS NULL AND party_role != '' ORDER BY idx`).bind(inv.id).all<{ id: string; name: string; party_role: string }>();
    if (!everyone.length) return c.json({ error: { code: 'not_party', message: 'This page is for the wedding party.' } }, 404);
    // The couple can pause a member's page (Setup → Wedding party access); signed in, it's just them.
    const mine = everyone.filter((m) => setupDoc.access[m.id] !== false && (!who || m.id === who.person.id));
    if (!mine.length) return c.json({ error: { code: 'paused', message: 'This page is paused for now. The couple will let you know when it’s back.' } }, 403);
    const { results: events } = await db
      .prepare(`SELECT e.key, e.name, e.starts_at FROM event e JOIN invite_event ie ON ie.event_id = e.id AND ie.invitation_id = ? WHERE e.deleted_at IS NULL ORDER BY e.sort`)
      .bind(inv.id)
      .all<{ key: string; name: string; starts_at: string }>();
    const roles = [...new Set(mine.map((m) => m.party_role))];
    const out = [];
    // The wedding party belongs to the wedding (the first event): never another event's run sheet.
    const first = (await db.prepare(`SELECT key FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort LIMIT 1`).bind(w.id).first<{ key: string }>())?.key;
    for (const e of events.filter((x) => x.key === first)) {
      const doc = await readDoc(db, w.id, 'party-runsheet', e.key);
      const seen = new Set<string>();
      // Everything for any of the roles on this invitation, once each, in the couple's order.
      const items = doc.data.items.filter((it) => roles.some((r) => itemsFor([it], r).length) && !seen.has(JSON.stringify(it)) && seen.add(JSON.stringify(it)));
      const packSeen = new Set<string>();
      const packing = doc.data.packing.filter((p) => roles.some((r) => itemsFor([p], r).length) && !packSeen.has(p.text) && !!packSeen.add(p.text));
      // The speaking order (for everyone in the party), and what this member is holding on the day.
      const day = (await readDoc(db, w.id, 'day-roles', e.key)).data;
      const mineWords = [...mine.map((m) => m.name.toLowerCase()), ...mine.map((m) => m.name.split(' ')[0]!.toLowerCase()), ...roles.map((r) => r.toLowerCase())].filter(Boolean);
      const whole = (hay: string, x: string) => new RegExp(`(^|[^a-z])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z])`).test(hay);
      const holding = day.holds.filter((h) => h.who && mineWords.some((x) => whole(h.who.toLowerCase(), x))).map((h) => h.what);
      const speeches = day.speeches.map((s) => ({ who: s.who, minutes: s.minutes }));
      const shown = { items: perms.runsheet ? items : [], packing: perms.packing ? packing : [], speeches: perms.speeches ? speeches : [], holding: perms.speeches ? holding : [] };
      if (shown.items.length || doc.data.note || shown.packing.length || shown.speeches.length || shown.holding.length) out.push({ key: e.key, name: e.name, startsAt: e.starts_at, note: perms.runsheet ? doc.data.note : '', ...shown });
    }
    const crew = await members(db, w.id);
    const setup = setupDoc;
    // Each member's own to-dos (theirs and their whole side's) and packing ticks, kept with their side.
    const own = [];
    for (const m of mine) {
      const side = sideOf(m.party_role);
      const doc = (await readDoc(db, w.id, sideDoc(side), '')).data;
      const p = doc.people[m.id];
      own.push({
        personId: m.id,
        name: m.name,
        role: m.party_role,
        message: p?.message ?? '',
        tasks: perms.tasks ? doc.tasks.filter((t) => t.person === m.id || (perms.sideTasks && !t.person && side)).map((t) => ({ id: t.id, text: t.text, due: t.due, done: t.done, mine: t.person === m.id })) : [],
        packed: perms.packing ? (p?.packed ?? []) : [],
        pack: perms.packing ? (p?.pack ?? []) : [],
        // What they're wearing (their side's look, and their own size and fitting) and their side's night out.
        outfit: side
          ? { how: doc.attire.how, payer: doc.attire.payer ?? '', each: doc.attire.each, what: doc.attire.what, colour: doc.attire.colour, where: doc.attire.where, orderBy: doc.attire.orderBy, returnBy: doc.attire.returnBy, notes: doc.attire.notes, size: p?.size ?? '', fitting: p?.fitting ?? '', collected: !!p?.collected }
          : null,
        night: side && (doc.party.date || doc.party.place) ? { title: doc.party.title, date: doc.party.date, place: doc.party.place, organiser: doc.party.organiser } : null,
        // Their own calendar to subscribe to: their jobs, fittings, the hens or bucks, and their moments on the day.
        calendar: c.env.SESSION_SECRET
          ? `${c.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/api/p/${encodeURIComponent(c.req.param('slug') ?? '')}/party/cal/${m.id}/${await partyCalKey(c.env.SESSION_SECRET, m.id)}.ics`
          : '',
      });
    }
    return c.json({
      mine: own,
      couple: `${w.name1.split(' ')[0]} & ${w.name2.split(' ')[0]}`,
      sides: setup,
      names: { p1: w.name1.split(' ')[0] ?? '', p2: w.name2.split(' ')[0] ?? '' },
      theme: w.theme,
      me: mine.map((m) => ({ name: m.name, role: m.party_role })),
      // Who's who in the party (names and roles; their numbers too, if the couple allows).
      party: crew.map((m) => ({ name: m.name, role: m.role, side: m.side, ...(perms.people && m.phone ? { phone: m.phone } : {}) })),
      events: out,
      perms,
      account: who ? { name: who.person.name, token: who.person.token } : null,
      ...(await partyExtras(db, w.id, perms)),
    });
  });

  /** A member ticks or adds their own things: a to-do, a packing item, or one of the shared packing list. */
  const Act = z
    .object({
      token: z.string().default(''),
      personId: z.string().max(40),
      action: z.enum(['task', 'add-task', 'remove-task', 'packed', 'add-pack', 'own-pack', 'remove-pack']),
      id: z.string().max(40).optional(),
      text: z.string().trim().min(1).max(160).optional(),
      done: z.boolean().optional(),
    })
    .strict();
  app.post('/', async (c) => {
    const body = Act.safeParse(await readJson(c.req.raw));
    if (!body.success) return c.json({ error: { code: 'invalid', message: 'That didn’t save. Please try again.' } }, 400);
    const a = body.data;
    const db = c.env.DB;
    const w = await db.prepare(`SELECT id FROM wedding WHERE slug = ? AND deleted_at IS NULL`).bind(c.req.param('slug')).first<{ id: string }>();
    if (!w) return c.json({ error: { code: 'no_link', message: 'Please open this page from the link you were sent.' } }, 404);
    const who = await portalWho(c, w.id);
    if (!who && (await readDoc(db, w.id, 'party-setup', '')).data.signIn) return c.json({ error: { code: 'sign_in', message: 'Please sign in to the wedding party portal.' } }, 401);
    if (who && a.personId !== who.person.id) return c.json({ error: { code: 'not_yours', message: 'That’s someone else’s list.' } }, 403);
    // What this action needs the couple to have allowed (a private link can do everything it always could).
    const need: Record<typeof a.action, PartyPerm> = { task: 'tasks', 'add-task': 'addTasks', 'remove-task': 'addTasks', packed: 'packing', 'add-pack': 'packing', 'own-pack': 'packing', 'remove-pack': 'packing' };
    if (who && !who.perms[need[a.action]]) return c.json({ error: { code: 'not_allowed', message: 'The couple hasn’t switched that on for you.' } }, 403);
    const inv = who ? { id: who.person.invitation_id } : isToken(a.token) ? await db.prepare(`SELECT id FROM invitation WHERE token = ? AND wedding_id = ? AND deleted_at IS NULL`).bind(a.token, w.id).first<{ id: string }>() : null;
    if (!inv) return c.json({ error: { code: 'no_link', message: 'Please open this page from the link you were sent.' } }, 404);
    if (!(await allow(db, `party-act:${inv.id}`, 240, 3_600_000))) return c.json({ error: { code: 'slow_down', message: 'Please wait a minute.' } }, 429);
    const me = await db.prepare(`SELECT id, party_role FROM person WHERE id = ? AND invitation_id = ? AND deleted_at IS NULL AND party_role != ''`).bind(a.personId, inv.id).first<{ id: string; party_role: string }>();
    const setup = (await readDoc(db, w.id, 'party-setup', '')).data;
    if (!me || setup.access[me.id] === false) return c.json({ error: { code: 'not_party', message: 'This page is for the wedding party.' } }, 403);
    const side = sideOf(me.party_role);
    const person = (d: PartySide) => (d.people[me.id] ??= { outfit: '', size: '', fitting: '', collected: false, paid: false, gift: '', given: false, notes: '', message: '', packed: [], pack: [] });
    let ok = true;
    const saved = await changeSide(db, w.id, sideDoc(side), (d) => {
      switch (a.action) {
        case 'task': {
          // Their own to-dos, or their whole side's.
          const t = d.tasks.find((x) => x.id === a.id && (x.person === me.id || ((!who || who.perms.sideTasks) && !x.person && side)));
          if (t) t.done = !!a.done;
          else ok = false;
          break;
        }
        case 'add-task':
          if (!a.text || d.tasks.length >= 80) ok = false;
          else d.tasks.push({ id: crypto.randomUUID().slice(0, 10), text: a.text, person: me.id, due: '', done: false });
          break;
        case 'remove-task': {
          const n = d.tasks.length;
          d.tasks = d.tasks.filter((x) => !(x.id === a.id && x.person === me.id)); // only ones they added for themselves
          ok = d.tasks.length < n;
          break;
        }
        case 'packed': {
          if (!a.text) ok = false;
          else {
            const p = person(d);
            p.packed = a.done ? [...new Set([...p.packed, a.text])] : p.packed.filter((x) => x !== a.text);
          }
          break;
        }
        case 'add-pack': {
          const p = person(d);
          if (!a.text || p.pack.length >= 40) ok = false;
          else p.pack.push({ text: a.text, done: false });
          break;
        }
        case 'own-pack': {
          const it = person(d).pack.find((x) => x.text === a.text);
          if (it) it.done = !!a.done;
          else ok = false;
          break;
        }
        case 'remove-pack': {
          const p = person(d);
          p.pack = p.pack.filter((x) => x.text !== a.text);
          break;
        }
      }
    });
    if (!ok) return c.json({ error: { code: 'not_found', message: 'That one’s not on your list any more. Refresh the page.' } }, 404);
    if (!saved) return c.json({ error: { code: 'busy', message: 'Busy right now. Please try again.' } }, 409);
    return c.json({ ok: true });
  });
  return app;
}

