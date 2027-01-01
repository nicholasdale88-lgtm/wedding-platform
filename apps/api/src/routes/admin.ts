import { chosenTools, toolPatch, toolsShown, DELIVERY, GUEST_SIDES, InvitationContent,joinCircles, MAX_CIRCLES, parseCircles, parseRelation, parseSide, PartySetup, randomToken, RELATION_KEYS, splitCircles, splitDiet, toE164, contactGaps } from '@wp/shared';
import { clearDietIfDeclinedAll, clearMealsIfDeclined, releaseShuttlesIfDeclined, unseatIfNotComing } from '../lib/seatingRules';
import { afterCommit, isBusy, MAX_IMPORT, readJson } from '../lib/security';
import { hasFeature, needsUpgrade, roomFor, weddingPlan } from '../lib/plan';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { loadWedding } from '../admin/data';
import { buildOverview } from '../admin/overview';
import { weddingFlags } from '../lib/flags';
import { isTestWedding } from '../lib/qaTest';
import { homeBannerOf } from './homeBanner';
import type { Env } from '../env';
import { estimate, sendNow, type EngineDeps } from '../sms/engine';
import { jsonWritesOnly, requireMember, requireUser, type AdminEnv } from './auth';
import { plannerNeedsYou } from './planner';
import { giveBack } from './seating';

/** The invitation's wax seal: its colour and design, read one field at a time so one odd field never hides the rest. */
function sealOf(invitation: unknown) {
  const inv = (invitation && typeof invitation === 'object' ? invitation : {}) as Record<string, unknown>;
  const colour = InvitationContent.shape.seal.safeParse(inv.seal).data;
  const design = InvitationContent.shape.sealDesign.safeParse(inv.sealDesign).data;
  return { colour: colour ?? 'Sandstone', design: design ?? {} };
}

/**
 * Per-wedding admin API (/api/a/w/:wid/...). Every route needs a session and membership;
 * writes need owner or editor. Edits to an invitation send If-Match: <version> and get 409
 * if someone else changed it first ("Updated elsewhere, reloaded").
 */

type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 404 | 409 | 428, code: string, message: string) => c.json({ error: { code, message } }, status);
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const wid = (c: C) => c.req.param('wid')!;

const GuestPatch = z
  .object({
    people: z.array(z.string().trim().max(120)).min(1).max(30),
    phone: z.string().max(40).nullable(),
    /** A second mobile (the other person on the invitation); null or '' takes it off. */
    phone2: z.string().max(40).nullable(),
    /** The main contact's email (for emailing their invitation, and knowing who wrote in). */
    email: z.union([z.literal(''), z.string().trim().toLowerCase().email().max(200)]).nullable(),
    /** How they hear from the couple: '' (text when there's a mobile, otherwise email), text, email or both. */
    channel: z.enum(['', 'text', 'email', 'both', 'phone']),
    seatsHeld: z.number().int().min(1).max(60),
    party: z.string().trim().max(60),
    /** Whose side they're on, how they know the couple, and their circles (who knows who), for seating. */
    side: z.enum(GUEST_SIDES),
    relation: z.union([z.literal(''), z.enum(RELATION_KEYS)]),
    circles: z.array(z.string().max(80)).max(MAX_CIRCLES * 2),
    /** Their postal address (one per household), for a printed invitation; and how the invitation reaches them. */
    address: z.object({ street: z.string().trim().max(300), suburb: z.string().trim().max(80), state: z.string().trim().max(40), postcode: z.string().trim().max(12), country: z.string().trim().max(60) }).partial(),
    delivery: z.enum(DELIVERY),
    invited: z.array(z.string()).max(20),
    table: z.string().trim().max(40).nullable(),
    /** The event the table is for (the section it was typed in): only that event's tables and seats. */
    tableEvent: z.string().max(40),
    /** Which people on the invitation are children, in order (everyone is an adult unless marked). */
    children: z.array(z.boolean()).max(30),
  })
  .partial()
  .strict();

const RsvpPut = z
  .object({
    events: z.record(z.object({ attending: z.boolean().nullable(), answers: z.record(z.string().max(200)).optional() })),
    count: z.number().int().min(1).max(60).optional(),
    diet: z.string().max(500).optional(),
    message: z.string().max(1000).optional(),
  })
  .strict();

const AdminLook = z
  .object({ palette: z.enum(['invitation', 'sage', 'eucalyptus', 'navy', 'blush', 'terracotta', 'charcoal']), eventColours: z.boolean(), large: z.boolean() })
  .partial()
  .strict();

export function adminRoutes(deps: (env: Env) => EngineDeps) {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const writer = requireMember('owner', 'editor');

  const audit = (c: C, action: string, target: string, detail?: unknown) =>
    c.env.DB.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(id(), wid(c), c.get('user').id, action, target, detail === undefined ? null : JSON.stringify(detail), now());

  /** Bump the version if it matches; false means someone else saved first (or it doesn't exist). */
  async function claimVersion(c: C, invitationId: string): Promise<'ok' | 'missing' | 'conflict' | 'no-version'> {
    const v = Number(c.req.header('If-Match'));
    if (!Number.isInteger(v)) return 'no-version';
    const at = now();
    const claim = () =>
      c.env.DB.prepare(`UPDATE invitation SET version = version + 1, updated_at = ? WHERE id = ? AND wedding_id = ? AND version = ? AND deleted_at IS NULL`)
        .bind(at, invitationId, wid(c), v)
        .run();
    let r: Awaited<ReturnType<typeof claim>>;
    try {
      r = await claim();
    } catch (e) {
      if (!isBusy(e)) throw e;
      // "Busy" can come back after the claim saved. Ours if the version moved on by one with our own time on it;
      // otherwise it didn't save, and is tried again. (A 503 here made the page's retry say "Updated elsewhere".)
      const row = await afterCommit(() => c.env.DB.prepare(`SELECT version, updated_at FROM invitation WHERE id = ? AND wedding_id = ?`).bind(invitationId, wid(c)).first<{ version: number; updated_at: string }>());
      if (row && row.version === v + 1 && row.updated_at === at) return 'ok';
      r = await afterCommit(claim);
    }
    if (r.meta.changes) return 'ok';
    const exists = await c.env.DB.prepare(`SELECT 1 FROM invitation WHERE id = ? AND wedding_id = ? AND deleted_at IS NULL`).bind(invitationId, wid(c)).first();
    return exists ? 'conflict' : 'missing';
  }
  /**
   * The change after a claimed version. If it fails (the database briefly busy), the version is given back, so the
   * page's automatic retry saves instead of being told "Updated elsewhere" (found by the stress run).
   */
  async function afterClaim(c: C, invitationId: string, stmts: D1PreparedStatement[]) {
    try {
      await c.env.DB.batch(stmts);
    } catch (e) {
      const v = Number(c.req.header('If-Match'));
      await giveBack(() => c.env.DB.prepare(`UPDATE invitation SET version = ? WHERE id = ? AND wedding_id = ? AND version = ?`).bind(v, invitationId, wid(c), v + 1).run());
      throw e;
    }
  }
  /**
   * A retry that arrives with the version it started from, after its own change already saved (the reply was lost
   * or came back "busy"): the invitation moved on by exactly one version, and that version's change is this very
   * change (the audit keeps it). Then it's a success, not "Updated elsewhere" (YL-19; a children's update said so).
   */
  async function alreadySaved(c: C, invitationId: string, action: string, detail: unknown): Promise<boolean> {
    const v = Number(c.req.header('If-Match'));
    if (!Number.isInteger(v)) return false;
    const row = await afterCommit(() =>
      c.env.DB.prepare(
        `SELECT i.version, (SELECT a.detail FROM audit a WHERE a.action = ? AND a.target = ?2 AND a.wedding_id = ?3 ORDER BY a.at DESC LIMIT 1) AS detail,
                (SELECT a.at FROM audit a WHERE a.target = ?2 AND a.wedding_id = ?3 ORDER BY a.at DESC LIMIT 1) AS last_at,
                (SELECT a.action FROM audit a WHERE a.target = ?2 AND a.wedding_id = ?3 ORDER BY a.at DESC LIMIT 1) AS last_action
           FROM invitation i WHERE i.id = ?2 AND i.wedding_id = ?3 AND i.deleted_at IS NULL`,
      )
        .bind(action, invitationId, wid(c))
        .first<{ version: number; detail: string | null; last_at: string | null; last_action: string | null }>(),
    );
    if (!row || row.version !== v + 1 || row.last_action !== action || row.detail !== JSON.stringify(detail)) return false;
    // Only a recent change counts as this one (a page left open for a day isn't a retry).
    return !!row.last_at && Date.now() - Date.parse(row.last_at) < 15 * 60_000;
  }
  const versionError = (c: C, r: 'missing' | 'conflict' | 'no-version') =>
    r === 'missing'
      ? err(c, 404, 'not_found', 'That guest no longer exists.')
      : r === 'conflict'
        ? err(c, 409, 'conflict', 'Updated elsewhere, reloaded.')
        : err(c, 428, 'version_required', 'Reload and try again.');

  async function guestJson(c: C, guestId: string) {
    const data = await loadWedding(c.env.DB, wid(c));
    const g = data?.guests.find((x) => x.id === guestId);
    if (!data || !g) return null;
    const row = await c.env.DB.prepare(`SELECT token FROM invitation WHERE id = ?`).bind(guestId).first<{ token: string }>();
    const { results: sms } = await c.env.DB.prepare(
      `SELECT COALESCE(c.name, CASE o.kind WHEN 'reply' THEN 'Reply to their text' ELSE 'Text' END) AS name,
              COALESCE(o.sent_at, o.created_at) AS at, o.status
         FROM sms_out o LEFT JOIN campaign c ON c.id = o.campaign_id
        WHERE o.invitation_id = ? AND o.status != 'cancelled' ORDER BY at DESC LIMIT 50`,
    )
      .bind(guestId)
      .all<{ name: string; at: string; status: string }>();
    const base = (c.env.PUBLIC_BASE_URL ?? '').replace(/\/+$/, '');
    // A guest's link lets anyone answer as them: owners and editors only (a viewer only reads).
    const link = c.get('role') === 'viewer' ? '' : `${base}/w/${data.wedding.slug}/?g=${row!.token}`;
    return { guest: g, link, sms, events: data.events, campaigns: data.campaigns.map(({ id, name }) => ({ id, name })) };
  }

  app.get('/overview', async (c) => {
    const data = await loadWedding(c.env.DB, wid(c));
    if (!data) return err(c, 404, 'not_found', 'Wedding not found.');
    const w = data.wedding;
    const now = new Date();
    const ov = buildOverview(data, now, c.req.query('event') || undefined);
    // The planner lives with the first event: its reminders show in Account and in that event.
    const first = data.events[0];
    if (first && (!ov.focus || ov.focus === first.key)) {
      // A busy database is tried again, then answered as busy (the page retries): the planner's reminders once went
      // missing from Home without a word (1 Jan 2027, the stress run). Anything else still opens Home without them.
      const fromPlanner = await afterCommit(() => plannerNeedsYou(c.env.DB, wid(c), { key: first.key, starts_at: first.startsAt }, now, w.timezone)).catch((e: unknown) => {
        if (isBusy(e)) throw e;
        console.error('overview: planner reminders', String(e));
        return [];
      });
      ov.needsYou.push(...fromPlanner);
      // The couple's celebrant comes here for the ceremony: it's the first thing they see.
      const me = await c.env.DB.prepare(`SELECT relation FROM membership WHERE wedding_id = ? AND user_id = ?`).bind(wid(c), c.get('user').id).first<{ relation: string }>();
      if (me?.relation === 'celebrant') {
        ov.needsYou.unshift({ kind: 'ceremony-celebrant', title: `${w.name1.split(' ')[0] ?? ''} and ${w.name2.split(' ')[0] ?? ''}’s ceremony`, detail: 'Your questionnaires, the legal paperwork and the order of the ceremony.', cta: 'Open the ceremony', link: 'planner?view=ceremony', event: first.key });
      }
    }
    // What the wedding party's two sides are called (the menu shows them under Wedding party).
    const setupRow = await c.env.DB.prepare(`SELECT data FROM planner_doc WHERE wedding_id = ? AND kind = 'party-setup' AND scope = ''`).bind(wid(c)).first<{ data: string }>();
    let setup = PartySetup.parse({});
    try {
      setup = PartySetup.parse(setupRow ? JSON.parse(setupRow.data) : {});
    } catch {
      /* the defaults */
    }
    // The tools they've switched on (Settings → What you're using), and text credits: texts show once bought.
    const money = await c.env.DB.prepare(
      `SELECT plan, wallet_credits AS credits, EXISTS (SELECT 1 FROM audit a WHERE a.wedding_id = wedding.id AND a.action = 'texts.paid') AS bought FROM wedding WHERE id = ?`,
    )
      .bind(w.id)
      .first<{ plan: string; credits: number | null; bought: number }>();
    const founders = money?.plan === 'trial';
    const textsBought = !!money?.bought || (money?.credits ?? 0) > 0;
    const chosen = chosenTools(w.content);
    return c.json({
      tools: {
        chosen,
        on: toolsShown(chosen, { founders, textsBought }),
        textsBought,
        // Founders' weddings were never charged for texts: their balance reads as unlimited (null).
        credits: founders && money?.credits == null ? null : Math.max(0, money?.credits ?? 0),
      },
      wedding: {
        id: w.id,
        slug: w.slug,
        name1: w.name1,
        name2: w.name2,
        monogram: w.monogram,
        theme: w.theme,
        timezone: w.timezone,
        adminName: (w.content.adminName as string | undefined) ?? '',
        adminLook: AdminLook.safeParse(w.content.adminLook ?? {}).data ?? {},
        // What this wedding's plan includes (the admin shows Upgrade where it doesn't).
        plan: await weddingPlan(c.env.DB, w.id),
        planRequested: (w.content.planRequested as string | undefined) ?? '',
        // Private: its pages open only with each guest's own link.
        private: w.content.private === true,
        // The reply-by date (Invitation → the RSVP), for Home's Coming up.
        rsvpClose: ((w.content.invitation as { rsvpClose?: unknown } | undefined)?.rsvpClose as string | undefined) ?? '',
        // Their wax seal as chosen in Setup → Invitation (the admin's header wears it).
        seal: sealOf(w.content.invitation),
        // YL-09: a QA test wedding (its owner signs in with an .invalid address): nothing is ever sent for it.
        qaTest: await isTestWedding(c.env.DB, w.id),
      },
      ...ov,
      partySides: { p1: setup.p1, p2: setup.p2 },
      // build-specs-07: the new menu and the Home banner photo (and whether a banner photo is set).
      flags: await weddingFlags(c.env, w.id),
      homeBanner: await homeBannerOf(c.env.DB, w.id),
    });
  });

  /**
   * Settings → What you're using: switch a tool on or off for this wedding. Off only hides it; nothing is
   * deleted. A wedding from before the switches gets them all written down, as on, before the change.
   */
  app.put('/tools', writer, async (c) => {
    const patch = toolPatch(await readJson(c.req.raw));
    if (!patch) return err(c, 400, 'invalid', 'Choose a tool to switch on or off.');
    // Only the switches sent change, in the one step that writes them: two switches tapped at the same moment
    // (or two tabs) both stay as tapped (a read-then-write let the second put the first one back; nightly
    // 31 Dec 2026). A wedding from before the switches starts from all on.
    await c.env.DB.prepare(
      `UPDATE wedding SET content = json_set(content, '$.tools', json(CASE WHEN json_type(content, '$.tools') = 'object' THEN json_patch(json_extract(content, '$.tools'), ?1) ELSE ?2 END)), updated_at = ?3
        WHERE id = ?4 AND json_valid(content)`,
    )
      .bind(JSON.stringify(patch), JSON.stringify({ ...chosenTools({}), ...patch }), new Date().toISOString(), wid(c))
      .run();
    const row = await c.env.DB.prepare(`SELECT content FROM wedding WHERE id = ?`).bind(wid(c)).first<{ content: string }>();
    let content: Record<string, unknown> = {};
    try {
      content = JSON.parse(row?.content ?? '{}') as Record<string, unknown>;
    } catch {
      /* an empty start */
    }
    await audit(c, 'tools.set', wid(c), patch).run();
    return c.json({ chosen: { ...chosenTools(content), ...patch } });
  });

  /**
   * Save the date cards (send-24 item 3): tick an invitation's card off as received, or untick it. Kept whether or
   * not the tool is on (switching it off only hides the ticks).
   */
  app.put('/guests/:id/save-the-date', writer, async (c) => {
    const b = z.object({ received: z.boolean() }).strict().safeParse(await readJson(c.req.raw));
    if (!b.success) return err(c, 400, 'invalid', 'Received or not?');
    const at = b.data.received ? new Date().toISOString() : null;
    // A tick that's already there keeps its first date (a double tap, a retry).
    const r = await c.env.DB.prepare(
      `UPDATE invitation SET save_the_date_at = CASE WHEN ?1 IS NULL THEN NULL ELSE COALESCE(save_the_date_at, ?1) END WHERE id = ?2 AND wedding_id = ?3 AND deleted_at IS NULL`,
    )
      .bind(at, c.req.param('id'), wid(c))
      .run();
    if (!r.meta.changes) return err(c, 404, 'not_found', 'That guest no longer exists.');
    const row = await c.env.DB.prepare(`SELECT save_the_date_at AS at FROM invitation WHERE id = ?`).bind(c.req.param('id')).first<{ at: string | null }>();
    return c.json({ saveTheDateAt: row?.at ?? null });
  });

  /**
   * Settings → Text credits: move unused credits to another of this person's events (the engagement party's
   * left over go to the wedding). Owners of both only; never more than this event has.
   */
  app.post('/texts/move', requireMember('owner'), async (c) => {
    const b = z.object({ to: z.string().min(1).max(60), credits: z.number().int().min(1).max(1_000_000) }).strict().safeParse(await readJson(c.req.raw));
    if (!b.success || b.data.to === wid(c)) return err(c, 400, 'invalid', 'Choose an event and how many credits to move.');
    const user = c.get('user');
    const mine = await c.env.DB.prepare(`SELECT 1 FROM membership WHERE wedding_id = ? AND user_id = ? AND role = 'owner'`).bind(b.data.to, user.id).first();
    if (!mine) return err(c, 404, 'not_found', 'You can move credits only to an event you own.');
    const src = await c.env.DB.prepare(`SELECT wallet_credits AS n FROM wedding WHERE id = ?`).bind(wid(c)).first<{ n: number | null }>();
    const have = src?.n ?? 0;
    if (src?.n == null || have < b.data.credits) return err(c, 400, 'not_enough', `This event has ${Math.max(0, have)} credits to move.`);
    const at = new Date().toISOString();
    const left = have - b.data.credits;
    const [taken] = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE wedding SET wallet_credits = ?, updated_at = ? WHERE id = ? AND wallet_credits = ?`).bind(left, at, wid(c), have),
      // Added only if they were taken (the same moment's other move changes nothing twice).
      c.env.DB.prepare(`UPDATE wedding SET wallet_credits = COALESCE(wallet_credits, 0) + ?, updated_at = ? WHERE id = ? AND (SELECT wallet_credits FROM wedding WHERE id = ?) = ?`).bind(b.data.credits, at, b.data.to, wid(c), left),
      audit(c, 'texts.moved', b.data.to, { credits: b.data.credits }),
    ]);
    if (!taken?.meta.changes) return err(c, 409, 'conflict', 'Your credits changed just then. Please try again.');
    return c.json({ ok: true, left });
  });

  /** Settings → Text credits: every purchase, newest first (date, credits, what was paid). */
  app.get('/texts/purchases', async (c) => {
    const { results } = await c.env.DB.prepare(`SELECT at, detail FROM audit WHERE wedding_id = ? AND action = 'texts.paid' ORDER BY at DESC LIMIT 100`).bind(wid(c)).all<{ at: string; detail: string }>();
    return c.json({
      purchases: results.map((r) => {
        let d: { credits?: number; amount?: number | null } = {};
        try {
          d = JSON.parse(r.detail) as typeof d;
        } catch {
          /* kept as it was */
        }
        return { at: r.at, credits: Number(d.credits ?? 0), cents: d.amount == null ? null : Number(d.amount) };
      }),
    });
  });

  /** Account → Admin look: the admin's colours for everyone who runs this wedding. */
  app.put('/look', writer, async (c) => {
    const body = AdminLook.safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Choose a look.');
    await c.env.DB.prepare(`UPDATE wedding SET content = json_set(content, '$.adminLook', json(?)), updated_at = ? WHERE id = ? AND json_valid(content)`)
      .bind(JSON.stringify(body.data), new Date().toISOString(), wid(c))
      .run();
    return c.json({ ok: true, look: body.data });
  });

  /** Account → Admin look → Name: what the admin's header calls this wedding ('' shows the couple's names). */
  app.put('/admin-name', writer, async (c) => {
    const body = z.object({ name: z.string().trim().max(80) }).strict().safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Use up to 80 characters.');
    await c.env.DB.prepare(`UPDATE wedding SET content = json_set(content, '$.adminName', ?), updated_at = ? WHERE id = ? AND json_valid(content)`)
      .bind(body.data.name, new Date().toISOString(), wid(c))
      .run();
    return c.json({ ok: true, name: body.data.name });
  });

  app.get('/guests', async (c) => {
    const data = await loadWedding(c.env.DB, wid(c));
    if (!data) return err(c, 404, 'not_found', 'Wedding not found.');
    // Each guest's personal invitation link (for exports and sending by WhatsApp or Messenger).
    const base = (c.env.PUBLIC_BASE_URL ?? new URL(c.req.url).origin).replace(/\/+$/, '');
    const { results } = await c.env.DB.prepare(`SELECT id, token FROM invitation WHERE wedding_id = ? AND deleted_at IS NULL`).bind(wid(c)).all<{ id: string; token: string }>();
    const links = c.get('role') === 'viewer' ? {} : Object.fromEntries(results.map((r) => [r.id, `${base}/w/${data.wedding.slug}/?g=${r.token}`]));
    return c.json({ events: data.events, guests: data.guests, links });
  });

  app.get('/guests/:id', async (c) => {
    const g = await guestJson(c, c.req.param('id'));
    return g ? c.json(g) : err(c, 404, 'not_found', 'That guest no longer exists.');
  });

  app.post('/guests', writer, async (c) => {
    const w = wid(c);
    if (!(await roomFor(c.env.DB, w, 1))) return needsUpgrade(c, 'unlimitedGuests');
    const invId = id();
    const t = now();
    const { results: all } = await c.env.DB.prepare(`SELECT id, key FROM event WHERE wedding_id = ? AND deleted_at IS NULL`).bind(w).all<{ id: string; key: string }>();
    // Added from inside an event's section: invited to that event only. Otherwise to every event.
    const body = z.object({ invited: z.array(z.string().max(40)).max(20).optional() }).safeParse(await readJson(c.req.raw).catch(() => ({})));
    const wanted = body.success ? body.data.invited : undefined;
    const events = wanted?.length ? all.filter((e) => wanted.includes(e.key)) : all;
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO invitation (id, wedding_id, token, seats_held, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)`).bind(invId, w, randomToken(), t, t),
      c.env.DB.prepare(`INSERT INTO person (id, invitation_id, idx, name) VALUES (?, ?, 0, '')`).bind(id(), invId),
      ...events.map((e) => c.env.DB.prepare(`INSERT INTO invite_event (invitation_id, event_id) VALUES (?, ?)`).bind(invId, e.id)),
      audit(c, 'guest.add', invId),
    ]);
    return c.json(await guestJson(c, invId), 201);
  });

  /**
   * Import from a spreadsheet. Every row is checked first; anyone already on the list (same mobile or
   * same main name) is skipped, never doubled. ?dry=1 reports what would happen without adding anyone.
   */
  app.post('/guests/import', writer, async (c) => {
    const Row = z.object({
      people: z.array(z.string().trim().max(120)).max(12),
      phone: z.string().max(40).optional(),
      /** A "Mobile 2" column, or a contact's second mobile. */
      phone2: z.string().max(40).optional(),
      email: z.string().max(200).optional(),
      seats: z.number().int().min(1).max(60).optional(),
      party: z.string().trim().max(60).optional(),
      /** Optional columns: "Side" (a partner's name, Bride/Groom, both), "Relationship" and "Circles" / "Knows". */
      side: z.string().trim().max(60).optional(),
      relation: z.string().trim().max(60).optional(),
      circles: z.string().max(400).optional(),
      /** A postal address (from a contacts file or the Address columns), and "post" / "both" for a printed invitation. */
      street: z.string().trim().max(300).optional(),
      suburb: z.string().trim().max(80).optional(),
      state: z.string().trim().max(40).optional(),
      postcode: z.string().trim().max(12).optional(),
      country: z.string().trim().max(60).optional(),
      delivery: z.enum(DELIVERY).optional(),
      invited: z.array(z.string().max(40)).max(20).optional(),
    });
    const body = z.object({ rows: z.array(Row).min(1).max(1000) }).strict().safeParse(await readJson(c.req.raw, MAX_IMPORT));
    if (!body.success) return err(c, 400, 'invalid', 'That file could not be read. Up to 1,000 rows at a time.');
    const w = wid(c);
    const db = c.env.DB;
    const [{ results: events }, { results: existing }, couple, setupRow] = await Promise.all([
      db.prepare(`SELECT id, key FROM event WHERE wedding_id = ? AND deleted_at IS NULL ORDER BY sort`).bind(w).all<{ id: string; key: string }>(),
      db
        .prepare(
          `SELECT i.phone, i.phone2, (SELECT p.name FROM person p WHERE p.invitation_id = i.id AND p.idx = 0) AS name
             FROM invitation i WHERE i.wedding_id = ? AND i.deleted_at IS NULL`,
        )
        .bind(w)
        .all<{ phone: string | null; phone2: string | null; name: string | null }>(),
      db.prepare(`SELECT name1, name2 FROM wedding WHERE id = ?`).bind(w).first<{ name1: string; name2: string }>(),
      db.prepare(`SELECT data FROM planner_doc WHERE wedding_id = ? AND kind = 'party-setup' AND scope = ''`).bind(w).first<{ data: string }>(),
    ]);
    let sideNames: { p1?: string; p2?: string } | undefined;
    try {
      sideNames = PartySetup.safeParse(setupRow ? JSON.parse(setupRow.data) : {}).data;
    } catch {
      /* the usual names */
    }
    const couple_ = { name1: couple?.name1 ?? '', name2: couple?.name2 ?? '' };
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const phones = new Set(existing.flatMap((e) => [e.phone, e.phone2]).filter(Boolean));
    const names = new Set(existing.map((e) => norm(e.name ?? '')).filter(Boolean));
    const byKey = new Map(events.map((e) => [e.key, e.id]));

    const ok: { people: string[]; phone: string | null; phone2: string | null; email: string | null; seats: number; party: string; side: string; relation: string; circles: string; address: [string, string, string, string, string]; delivery: string; eventIds: string[] }[] = [];
    const skipped: { row: number; name: string; reason: string }[] = [];
    const problems: { row: number; name: string; reason: string }[] = [];
    body.data.rows.forEach((r, i) => {
      const row = i + 1;
      const people = r.people.map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const name = people[0] ?? '';
      if (!name) return problems.push({ row, name: '', reason: 'No name' });
      const phone = r.phone && r.phone.trim() ? toE164(r.phone) : null;
      if (r.phone && r.phone.trim() && !phone) return problems.push({ row, name, reason: `Mobile "${r.phone}" doesn't look Australian` });
      const second = r.phone2 && r.phone2.trim() ? toE164(r.phone2) : null;
      if (r.phone2 && r.phone2.trim() && !second) return problems.push({ row, name, reason: `Mobile 2 "${r.phone2}" doesn't look Australian` });
      // Only one of them given: it's the first mobile. The same number twice is one.
      const phone2 = phone ? (second === phone ? null : second) : null;
      const phone1 = phone ?? second;
      const email = r.email?.trim() ? r.email.trim().toLowerCase() : null;
      if (email && !z.string().email().safeParse(email).success) return problems.push({ row, name, reason: `Email "${r.email}" doesn't look right` });
      const unknown = (r.invited ?? []).filter((k) => !byKey.has(k));
      if (unknown.length) return problems.push({ row, name, reason: `Unknown event "${unknown[0]}"` });
      if ((phone1 && phones.has(phone1)) || (phone2 && phones.has(phone2)) || names.has(norm(name))) return skipped.push({ row, name, reason: 'Already on your list' });
      if (phone1) phones.add(phone1);
      if (phone2) phones.add(phone2);
      names.add(norm(name));
      // A "Side" that isn't one of the couple (an older sheet's "Side: Family") is kept as the group.
      const side = parseSide(r.side, couple_, sideNames);
      const party = r.party ?? (side === null ? (r.side ?? '') : '');
      ok.push({ people, phone: phone1, phone2, email, seats: r.seats ?? people.length, party, side: side ?? '', relation: parseRelation(r.relation), circles: joinCircles(parseCircles(r.circles)), address: [r.street ?? '', r.suburb ?? '', r.state ?? '', r.postcode ?? '', r.country ?? ''], delivery: r.delivery ?? 'digital', eventIds: (r.invited?.length ? r.invited : events.map((e) => e.key)).map((k) => byKey.get(k)!) });
    });

    if (c.req.query('dry') || problems.length) {
      const refused = problems.length > 0 && !c.req.query('dry');
      return c.json(
        { added: 0, wouldAdd: ok.length, skipped, problems, dry: true, ...(refused ? { error: { code: 'problems', message: `${problems.length} ${problems.length === 1 ? 'row needs' : 'rows need'} fixing first.` } } : {}) },
        refused ? 400 : 200,
      );
    }

    if (!(await roomFor(db, w, ok.reduce((n, g) => n + g.people.length, 0)))) return needsUpgrade(c, 'unlimitedGuests');
    const t = now();
    // D1 batches are all-or-nothing and up to ~100 statements: pack whole guests, never half of one.
    // A batch that fails is retried once (each batch is all-or-nothing). If it still fails, say exactly how many
    // were added: running the import again adds the rest and skips everyone already added.
    // A batch whose answer was lost after it saved (a busy moment) isn't run again: its last guest being there says
    // the whole batch is (stress run, seed 20261205: the page's retry was told "0 added, 135 already on your list").
    let added = 0;
    let pending = 0;
    let lastId = '';
    const landed = (invId: string) =>
      db
        .prepare(`SELECT 1 AS x FROM invitation WHERE id = ?`)
        .bind(invId)
        .first()
        .then((r) => !!r)
        .catch(() => false);
    const commit = async (stmts: D1PreparedStatement[], guests: number) => {
      try {
        await db.batch(stmts);
      } catch {
        if (!(await landed(lastId))) await db.batch(stmts);
      }
      added += guests;
    };
    let batch: D1PreparedStatement[] = [];
    try {
    for (const g of ok) {
      const invId = id();
      const one = [
        db.prepare(`INSERT INTO invitation (id, wedding_id, token, phone, phone2, email, seats_held, party, side, relation, circles, address_street, address_suburb, address_state, address_postcode, address_country, delivery, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(invId, w, randomToken(), g.phone, g.phone2, g.email, Math.max(g.seats, g.people.length), g.party, g.side, g.relation, g.circles, ...g.address, g.delivery, t, t),
        ...g.people.map((p, idx) => db.prepare(`INSERT INTO person (id, invitation_id, idx, name) VALUES (?, ?, ?, ?)`).bind(id(), invId, idx, p)),
        ...g.eventIds.map((e) => db.prepare(`INSERT INTO invite_event (invitation_id, event_id) VALUES (?, ?)`).bind(invId, e)),
      ];
      if (batch.length + one.length > 90) {
        await commit(batch, pending);
        batch = [];
        pending = 0;
      }
      batch.push(...one);
      pending++;
      lastId = invId;
    }
    if (batch.length) await commit(batch, pending);
    } catch {
      await audit(c, 'guest.import', w, { added, skipped: skipped.length, stopped: true }).run().catch(() => {});
      return c.json(
        { error: { code: 'import_partial', message: `Added ${added} of ${ok.length} guests before the connection dropped. Run the same import again to add the rest: nobody is added twice.` }, added },
        503,
      );
    }
    // Everyone is in: a busy moment writing the log line doesn't turn that into an error (whose retry would report
    // "0 added"). Tried twice.
    const importLog = audit(c, 'guest.import', w, { added, skipped: skipped.length });
    await importLog
      .run()
      .catch(() => importLog.run())
      .catch((e: unknown) => console.error('guest.import: audit', String(e)));
    return c.json({ added, wouldAdd: ok.length, skipped, problems: [], dry: false });
  });

  /**
   * Several guests at once (ticked on the guest list, or two people paired on the seating screen): their
   * side, how they know the couple, and circles added or taken away. Each one's version moves on, so a
   * guest open elsewhere reloads rather than saving over it.
   */
  app.post('/guests/bulk', writer, async (c) => {
    const body = z
      .object({
        ids: z.array(z.string().max(60)).min(1).max(1000),
        side: z.enum(GUEST_SIDES).optional(),
        relation: z.union([z.literal(''), z.enum(RELATION_KEYS)]).optional(),
        addCircles: z.array(z.string().max(80)).max(MAX_CIRCLES).optional(),
        removeCircles: z.array(z.string().max(80)).max(MAX_CIRCLES * 2).optional(),
        /** How the invitation goes (digital, post, both) and how messages reach them. */
        delivery: z.enum(['digital', 'post', 'both']).optional(),
        channel: z.enum(['', 'text', 'email', 'both', 'phone']).optional(),
      })
      .strict()
      .safeParse(await readJson(c.req.raw, MAX_IMPORT));
    if (!body.success) return err(c, 400, 'invalid', 'Choose some guests and what to set.');
    const b = body.data;
    const db = c.env.DB;
    const { results } = await db
      .prepare(`SELECT id, circles FROM invitation WHERE wedding_id = ? AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`)
      .bind(wid(c), JSON.stringify(b.ids))
      .all<{ id: string; circles: string }>();
    if (!results.length) return err(c, 404, 'not_found', 'Those guests no longer exist.');
    const drop = new Set((b.removeCircles ?? []).map((x) => x.trim().toLowerCase()));
    const t = now();
    const stmts = results.map((r) => {
      const circles = b.addCircles || b.removeCircles ? joinCircles([...splitCircles(r.circles).filter((x) => !drop.has(x.toLowerCase())), ...(b.addCircles ?? [])]) : r.circles;
      return db
        .prepare(
          `UPDATE invitation SET side = COALESCE(?, side), relation = COALESCE(?, relation), circles = ?, delivery = COALESCE(?, delivery), channel = COALESCE(?, channel), version = version + 1, updated_at = ? WHERE id = ?`,
        )
        .bind(b.side ?? null, b.relation ?? null, circles, b.delivery ?? null, b.channel ?? null, t, r.id);
    });
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
    await audit(c, 'guest.bulk', wid(c), { count: results.length, side: b.side, relation: b.relation, add: b.addCircles, remove: b.removeCircles, delivery: b.delivery, channel: b.channel }).run();
    // Anyone the way they're now set can't reach: no mobile for texts, no email for emails, no address for post.
    const now2 = await db
      .prepare(
        `SELECT i.phone, i.email, i.channel, i.delivery, i.address_street AS street, (SELECT name FROM person p WHERE p.invitation_id = i.id AND p.deleted_at IS NULL ORDER BY idx LIMIT 1) AS name
           FROM invitation i WHERE i.wedding_id = ? AND i.deleted_at IS NULL AND i.id IN (SELECT value FROM json_each(?))`,
      )
      .bind(wid(c), JSON.stringify(results.map((r) => r.id)))
      .all<{ phone: string | null; email: string | null; channel: string | null; delivery: string | null; street: string | null; name: string | null }>();
    const flagged = now2.results.map((r) => ({ name: r.name || 'A guest', gaps: contactGaps(r) })).filter((r) => r.gaps.length);
    return c.json({ updated: results.length, flagged });
  });

  app.patch('/guests/:id', writer, async (c) => {
    const body = GuestPatch.safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Check the details and try again.');
    const p = body.data;
    const invId = c.req.param('id');
    // Seats held follow the people on the invitation: add a second person and 2 seats are held. Extra seats
    // set by hand (a +1 not yet named) are kept; seats held set in this same change win.
    let seatsFollow: number | undefined;
    if (p.people) {
      const had = await c.env.DB.prepare(`SELECT (SELECT COUNT(*) FROM person WHERE invitation_id = ?1 AND deleted_at IS NULL) AS n, (SELECT seats_held FROM invitation WHERE id = ?1) AS held`)
        .bind(invId)
        .first<{ n: number; held: number | null }>();
      const more = p.people.length - (had?.n ?? 0);
      if (more > 0 && !(await roomFor(c.env.DB, wid(c), more))) return needsUpgrade(c, 'unlimitedGuests');
      const held = had?.held ?? 1;
      const n = Math.max(1, p.people.length);
      if (p.seatsHeld === undefined && (held < n || held === Math.max(1, had?.n ?? 0))) seatsFollow = Math.min(60, n);
    }

    let phone: string | null | undefined;
    if (p.phone !== undefined) {
      phone = p.phone && p.phone.trim() ? toE164(p.phone) : null;
      if (p.phone && p.phone.trim() && !phone) {
        return err(c, 400, 'bad_mobile', 'This mobile looks wrong. Australian mobiles start with 04 and have 10 digits.');
      }
    }
    let phone2: string | null | undefined;
    if (p.phone2 !== undefined) {
      phone2 = p.phone2 && p.phone2.trim() ? toE164(p.phone2) : null;
      if (p.phone2 && p.phone2.trim() && !phone2) return err(c, 400, 'bad_mobile', 'The second mobile looks wrong. Australian mobiles start with 04 and have 10 digits.');
    }
    let tableId: string | null | undefined;
    let tableEvent = '';
    if (p.table !== undefined) {
      tableId = null;
      if (p.table) {
        const t = await c.env.DB.prepare(
          `SELECT t.id, t.event_id, e.name AS event,
                  EXISTS (SELECT 1 FROM invite_event ie LEFT JOIN rsvp r ON r.invitation_id = ie.invitation_id AND r.event_id = ie.event_id
                           WHERE ie.invitation_id = ? AND ie.event_id = t.event_id AND (r.attending IS NULL OR r.attending = 1)) AS seatable
             FROM seat_table t JOIN event e ON e.id = t.event_id
            WHERE t.wedding_id = ? AND t.deleted_at IS NULL AND lower(t.name) = lower(?) AND (? = '' OR e.key = ?) ORDER BY e.has_seating DESC, e.sort LIMIT 1`,
        )
          .bind(invId, wid(c), p.table, p.tableEvent ?? '', p.tableEvent ?? '')
          .first<{ id: string; event_id: string; event: string; seatable: number }>();
        if (!t) return err(c, 400, 'no_table', `There's no table called "${p.table}" yet. Add it in Seating.`);
        // Same rule as Seating: invited to that event and not said no. Still to reply is fine (pencilled in).
        if (!t.seatable) return err(c, 400, 'not_coming', `They've said no to the ${t.event} (or aren't invited to it), so they can't have a table there.`);
        tableId = t.id;
        tableEvent = t.event_id;
      }
    }

    const v = await claimVersion(c, invId);
    if (v === 'conflict' && (await alreadySaved(c, invId, 'guest.edit', p))) return c.json(await afterCommit(() => guestJson(c, invId)));
    if (v !== 'ok') return versionError(c, v);

    const db = c.env.DB;
    const stmts: D1PreparedStatement[] = [];
    if (phone !== undefined) stmts.push(db.prepare(`UPDATE invitation SET phone = ? WHERE id = ?`).bind(phone, invId));
    if (phone2 !== undefined) stmts.push(db.prepare(`UPDATE invitation SET phone2 = ? WHERE id = ?`).bind(phone2, invId));
    if (p.email !== undefined) stmts.push(db.prepare(`UPDATE invitation SET email = ? WHERE id = ?`).bind(p.email || null, invId));
    if (p.channel !== undefined) stmts.push(db.prepare(`UPDATE invitation SET channel = ? WHERE id = ?`).bind(p.channel, invId));
    if (p.seatsHeld !== undefined) stmts.push(db.prepare(`UPDATE invitation SET seats_held = ? WHERE id = ?`).bind(p.seatsHeld, invId));
    else if (seatsFollow !== undefined) stmts.push(db.prepare(`UPDATE invitation SET seats_held = ? WHERE id = ?`).bind(seatsFollow, invId));
    if (p.party !== undefined) stmts.push(db.prepare(`UPDATE invitation SET party = ? WHERE id = ?`).bind(p.party, invId));
    if (p.side !== undefined) stmts.push(db.prepare(`UPDATE invitation SET side = ? WHERE id = ?`).bind(p.side, invId));
    if (p.relation !== undefined) stmts.push(db.prepare(`UPDATE invitation SET relation = ? WHERE id = ?`).bind(p.relation, invId));
    if (p.circles !== undefined) stmts.push(db.prepare(`UPDATE invitation SET circles = ? WHERE id = ?`).bind(joinCircles(p.circles), invId));
    if (p.delivery !== undefined) stmts.push(db.prepare(`UPDATE invitation SET delivery = ? WHERE id = ?`).bind(p.delivery, invId));
    if (p.address) {
      const a = p.address;
      stmts.push(
        db
          .prepare(`UPDATE invitation SET address_street = COALESCE(?, address_street), address_suburb = COALESCE(?, address_suburb), address_state = COALESCE(?, address_state), address_postcode = COALESCE(?, address_postcode), address_country = COALESCE(?, address_country) WHERE id = ?`)
          .bind(a.street ?? null, a.suburb ?? null, a.state ?? null, a.postcode ?? null, a.country ?? null, invId),
      );
    }
    if (p.people) {
      const names = p.people.map((n, i) => n || (i === 0 ? '' : 'Guest'));
      names.forEach((name, idx) =>
        stmts.push(
          db
            .prepare(
              `INSERT INTO person (id, invitation_id, idx, name) VALUES (?, ?, ?, ?)
               ON CONFLICT (invitation_id, idx) DO UPDATE SET name = excluded.name, deleted_at = NULL, version = version + 1`,
            )
            .bind(id(), invId, idx, name),
        ),
      );
      stmts.push(db.prepare(`UPDATE person SET deleted_at = ? WHERE invitation_id = ? AND idx >= ? AND deleted_at IS NULL`).bind(now(), invId, names.length));
      // Their seats and meals go with them (no empty chair counted as taken, no plate for the caterer).
      stmts.push(db.prepare(`DELETE FROM seat WHERE person_id IN (SELECT id FROM person WHERE invitation_id = ? AND idx >= ?)`).bind(invId, names.length));
      stmts.push(db.prepare(`DELETE FROM meal_choice WHERE person_id IN (SELECT id FROM person WHERE invitation_id = ? AND idx >= ?)`).bind(invId, names.length));
    }
    if (p.children) {
      p.children.forEach((kid, idx) =>
        stmts.push(db.prepare(`UPDATE person SET child = ?, version = version + 1 WHERE invitation_id = ? AND idx = ? AND deleted_at IS NULL`).bind(kid && idx > 0 ? 1 : 0, invId, idx)),
      );
    }
    if (p.invited) {
      stmts.push(db.prepare(`DELETE FROM invite_event WHERE invitation_id = ?`).bind(invId));
      stmts.push(
        db
          .prepare(
            `INSERT INTO invite_event (invitation_id, event_id)
             SELECT ?, id FROM event WHERE wedding_id = ? AND deleted_at IS NULL AND key IN (SELECT value FROM json_each(?))`,
          )
          .bind(invId, wid(c), JSON.stringify(p.invited)),
      );
    }
    // A table belongs to one event: the party sits there for that event (no table = no seats at all).
    if (tableId === null) {
      // Cleared in one event's section: that event's seats only (their table at the other event stays).
      stmts.push(
        p.tableEvent
          ? db.prepare(`DELETE FROM seat WHERE person_id IN (SELECT id FROM person WHERE invitation_id = ?) AND event_id IN (SELECT id FROM event WHERE wedding_id = ? AND key = ?)`).bind(invId, wid(c), p.tableEvent)
          : db.prepare(`DELETE FROM seat WHERE person_id IN (SELECT id FROM person WHERE invitation_id = ?)`).bind(invId),
      );
    }
    if (tableId) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO seat (person_id, event_id, table_id) SELECT id, ?2, ?3 FROM person WHERE invitation_id = ?1 AND deleted_at IS NULL
             ON CONFLICT (person_id, event_id) DO UPDATE SET table_id = excluded.table_id`,
          )
          .bind(invId, tableEvent, tableId),
      );
    }
    if (p.invited || tableId !== undefined) stmts.push(unseatIfNotComing(db, invId)); // not invited any more, or declined
    // Never fewer places than people named on it (each named person is a guest; shared/counts placesOf).
    if (p.seatsHeld !== undefined || p.people)
      stmts.push(db.prepare(`UPDATE invitation SET seats_held = MIN(60, MAX(seats_held, (SELECT COUNT(*) FROM person WHERE invitation_id = ?1 AND deleted_at IS NULL AND trim(name) != ''))) WHERE id = ?1`).bind(invId));
    stmts.push(audit(c, 'guest.edit', invId, p));
    await afterClaim(c, invId, stmts);
    return c.json(await afterCommit(() => guestJson(c, invId)));
  });

  /** The couple records or corrects a reply (by phone, in person, on paper). */
  app.put('/guests/:id/rsvp', writer, async (c) => {
    const body = RsvpPut.safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Check the reply and try again.');
    const r = body.data;
    const invId = c.req.param('id');
    const db = c.env.DB;
    const t = now();
    // Read first, then claim the version just before the change (nothing between them can fail half-way).
    const { results: events } = await db
      .prepare(`SELECT e.id, e.key FROM invite_event ie JOIN event e ON e.id = ie.event_id WHERE ie.invitation_id = ? AND e.deleted_at IS NULL ORDER BY e.sort`)
      .bind(invId)
      .all<{ id: string; key: string }>();
    const stmts: D1PreparedStatement[] = [];
    events.forEach((e, i) => {
      const ev = r.events[e.key];
      if (!ev && r.count === undefined && r.message === undefined) return;
      stmts.push(
        db
          .prepare(
            `INSERT INTO rsvp (invitation_id, event_id, attending, count, answers, message, via, updated_at)
             VALUES (?1, ?2, ?3, COALESCE(?4, 1), COALESCE(?5, '{}'), COALESCE(?6, ''), 'admin', ?7)
             ON CONFLICT (invitation_id, event_id) DO UPDATE SET
               attending = CASE WHEN ?8 THEN ?3 ELSE attending END,
               count = COALESCE(?4, count),
               answers = COALESCE(?5, answers),
               message = COALESCE(?6, message),
               via = 'admin',
               -- the reply time moves only when the answer itself changes (it drives the thank-you text)
               updated_at = CASE WHEN ?8 AND attending IS NOT ?3 THEN ?7 ELSE updated_at END`,
          )
          .bind(
            invId, e.id, ev ? (ev.attending === null ? null : ev.attending ? 1 : 0) : null, r.count ?? null,
            ev?.answers ? JSON.stringify(ev.answers) : null, i === 0 ? (r.message ?? null) : null, t, ev ? 1 : 0,
          ),
      );
    });
    if (r.diet !== undefined) {
      const { results: people } = await db.prepare(`SELECT idx, name FROM person WHERE invitation_id = ? AND deleted_at IS NULL ORDER BY idx`).bind(invId).all<{ idx: number; name: string }>();
      // One note for the invitation, split so each person gets their own part (splitDiet).
      const parts = splitDiet(r.diet, people.map((p) => p.name));
      people.forEach((p, i) => stmts.push(db.prepare(`UPDATE person SET diet = ? WHERE invitation_id = ? AND idx = ? AND deleted_at IS NULL`).bind(parts[i] ?? '', invId, p.idx)));
    }
    stmts.push(unseatIfNotComing(db, invId)); // declined: their seat is freed
    stmts.push(releaseShuttlesIfDeclined(db, invId)); // and their shuttle seats
    stmts.push(clearMealsIfDeclined(db, invId)); // and their meals at the events they said no to
    stmts.push(clearDietIfDeclinedAll(db, invId)); // not coming to anything: no dietary on any list
    stmts.push(audit(c, 'guest.rsvp', invId, r));
    const v = await claimVersion(c, invId);
    if (v === 'conflict' && (await alreadySaved(c, invId, 'guest.rsvp', r))) return c.json(await afterCommit(() => guestJson(c, invId)));
    if (v !== 'ok') return versionError(c, v);
    await afterClaim(c, invId, stmts);
    return c.json(await afterCommit(() => guestJson(c, invId)));
  });

  app.delete('/guests/:id', writer, async (c) => {
    const invId = c.req.param('id');
    const at = now();
    const remove = () =>
      c.env.DB.prepare(`UPDATE invitation SET deleted_at = ?, version = version + 1 WHERE id = ? AND wedding_id = ? AND deleted_at IS NULL`).bind(at, invId, wid(c)).run();
    let removed: boolean;
    try {
      removed = !!(await remove()).meta.changes;
    } catch (e) {
      if (!isBusy(e)) throw e;
      // "Busy" can come back after the removal saved: ours if it carries our own time. (A 503 here made the
      // page's retry say "That guest no longer exists" while the guest was in fact removed.)
      const row = await afterCommit(() => c.env.DB.prepare(`SELECT deleted_at FROM invitation WHERE id = ? AND wedding_id = ?`).bind(invId, wid(c)).first<{ deleted_at: string | null }>());
      removed = row?.deleted_at === at || !!(await afterCommit(remove)).meta.changes;
    }
    if (!removed) return err(c, 404, 'not_found', 'That guest no longer exists.');
    // Removed: the rest goes through even if the database is briefly busy (each step is safe to repeat).
    // Texts waiting to go to them don't (ones already handed to the provider can't be recalled).
    await afterCommit(() => c.env.DB.prepare(`UPDATE sms_out SET status = 'cancelled', error = 'Guest removed' WHERE invitation_id = ? AND status = 'queued' AND batch_key IS NULL`).bind(invId).run());
    // Emails waiting to go, and messages waiting for the couple's own phone (Texts → Ready to send from your phone):
    // a removed guest is never emailed or texted from the list afterwards.
    await afterCommit(() =>
      c.env.DB.prepare(`UPDATE email_out SET status = 'cancelled', error = 'Guest removed' WHERE invitation_id = ? AND wedding_id = ? AND status IN ('queued', 'ready')`).bind(invId, wid(c)).run(),
    );
    // Their seats are free again.
    await afterCommit(() => c.env.DB.prepare(`DELETE FROM seat WHERE person_id IN (SELECT id FROM person WHERE invitation_id = ?)`).bind(invId).run());
    // And their shuttle seats (put back, they book again: the run may have filled meanwhile).
    await afterCommit(() => c.env.DB.prepare(`DELETE FROM shuttle_booking WHERE invitation_id = ? AND wedding_id = ?`).bind(invId, wid(c)).run());
    await afterCommit(() => audit(c, 'guest.remove', invId).run());
    return c.json({ ok: true });
  });

  app.post('/guests/:id/restore', writer, async (c) => {
    const invId = c.req.param('id');
    const people = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.id = ? AND i.wedding_id = ? AND p.deleted_at IS NULL`).bind(invId, wid(c)).first<{ n: number }>();
    if ((people?.n ?? 0) > 0 && !(await roomFor(c.env.DB, wid(c), people!.n))) return needsUpgrade(c, 'unlimitedGuests');
    const restore = () => c.env.DB.prepare(`UPDATE invitation SET deleted_at = NULL, version = version + 1 WHERE id = ? AND wedding_id = ? AND deleted_at IS NOT NULL`).bind(invId, wid(c)).run();
    let restored: boolean;
    try {
      restored = !!(await restore()).meta.changes;
    } catch (e) {
      if (!isBusy(e)) throw e;
      // "Busy" can come back after it saved: back on the list means put back. (A 503 here made the page's retry say
      // "Nothing to restore" while the guest was in fact back, found by the stress run.)
      const row = await afterCommit(() => c.env.DB.prepare(`SELECT deleted_at FROM invitation WHERE id = ? AND wedding_id = ?`).bind(invId, wid(c)).first<{ deleted_at: string | null }>());
      restored = (!!row && row.deleted_at === null) || !!(await afterCommit(restore)).meta.changes;
    }
    if (!restored) return err(c, 404, 'not_found', 'Nothing to restore.');
    await afterCommit(() => audit(c, 'guest.restore', invId).run());
    return c.json(await afterCommit(() => guestJson(c, invId)));
  });

  /** Dietary → meals: what the kitchen serves this person, course by course (blank = set menu). */
  /**
   * A person's meal at one event: a special menu (by id; '' is the set menu) and any course changed just for
   * them. `event` is the event's key (the first event when left out, as before meals were per event).
   */
  app.put('/people/:pid/meal', writer, async (c) => {
    const body = z
      .object({
        event: z.string().max(40).optional(),
        menu: z.string().max(40).default(''),
        entree: z.string().trim().max(200),
        main: z.string().trim().max(200),
        dessert: z.string().trim().max(200),
      })
      .strict()
      .safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Keep each course under 200 characters.');
    const pid = c.req.param('pid');
    const b = body.data;
    const row = await c.env.DB.prepare(
      `SELECT p.id AS pid, (SELECT e.id FROM event e WHERE e.wedding_id = ?1 AND e.deleted_at IS NULL AND (?3 IS NULL OR e.key = ?3) ORDER BY e.sort LIMIT 1) AS eid
         FROM person p JOIN invitation i ON i.id = p.invitation_id AND i.wedding_id = ?1 AND i.deleted_at IS NULL
        WHERE p.id = ?2 AND p.deleted_at IS NULL`,
    )
      .bind(wid(c), pid, b.event ?? null)
      .first<{ pid: string; eid: string | null }>();
    if (!row) return err(c, 404, 'not_found', 'Guest not found.');
    if (!row.eid) return err(c, 404, 'not_found', 'That event no longer exists.');
    // A meal is for someone coming (or still to reply): a no would only end up on the caterer's list.
    const open = await c.env.DB.prepare(
      `SELECT 1 FROM person p JOIN invite_event ie ON ie.invitation_id = p.invitation_id AND ie.event_id = ?2
         LEFT JOIN rsvp r ON r.invitation_id = p.invitation_id AND r.event_id = ?2
        WHERE p.id = ?1 AND (r.attending IS NULL OR r.attending = 1)`,
    )
      .bind(pid, row.eid)
      .first();
    if (!open) return err(c, 400, 'not_coming', 'They’ve said no to that event (or aren’t invited to it), so there’s no meal to choose.');
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO meal_choice (person_id, event_id, menu_id, entree, main, dessert, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (person_id, event_id) DO UPDATE SET menu_id = excluded.menu_id, entree = excluded.entree, main = excluded.main, dessert = excluded.dessert, updated_at = excluded.updated_at`,
      ).bind(pid, row.eid, b.menu, b.entree, b.main, b.dessert, now()),
      audit(c, 'meal.set', pid, b),
    ]);
    return c.json({ ok: true });
  });

  /** "Send now" from the guest drawer: one text to this guest. Shows count and cost first via ?dry=1. */
  app.post('/guests/:id/send', writer, async (c) => {
    const body = z.object({ campaignId: z.string() }).safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Choose a message.');
    if (!c.req.query('dry') && !(await hasFeature(c.env.DB, wid(c), 'texts'))) return needsUpgrade(c, 'texts');
    const d = deps(c.env);
    const invId = c.req.param('id');
    try {
      if (c.req.query('dry')) return c.json(await estimate(d, wid(c), body.data.campaignId, [invId]));
      const res = await sendNow(d, wid(c), body.data.campaignId, [invId]);
      await afterCommit(() => audit(c, 'sms.send-one', invId, { campaignId: body.data.campaignId, sent: res.sent }).run());
      return c.json(res);
    } catch (e) {
      if (isBusy(e)) throw e; // busy for a moment: try again (the same text, never sent twice)
      return err(c, 400, 'send_failed', (e as Error).message);
    }
  });

  return app;
}
