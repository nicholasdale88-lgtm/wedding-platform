import { ALL_TOOLS_OFF, cleanRef, zonedToUtc } from '@wp/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { hashPasscode, passcodeProblem, verifyPasscode } from '../lib/auth';
import { allow } from '../lib/rateLimit';
import { afterCommit, readJson } from '../lib/security';
import { addressFree, inboxDomain } from '../lib/weddingMail';
import { starterStatements } from '../sms/starter';
import { mainAccountOf } from './accounts';
import { jsonWritesOnly, requireMember, requireUser, signIn, type AdminEnv } from './auth';

/**
 * Sign up from the front page (/api/a/signup): a couple makes their account and their wedding in one
 * go and lands in it, signed in. The plan they picked is noted (paying comes later, from inside), and
 * nothing is sent anywhere: texts only go once they set texting up themselves.
 */

/** 'free' is Basic not paid yet; 'basic' is Basic paid (the company portal can set it). */
export const PLANS = ['free', 'basic', 'essentials', 'complete'] as const;

const Signup = z
  .object({
    firstName: z.string().trim().min(1, 'Add your first name.').max(60),
    partnerName: z.string().trim().min(1, "Add your partner's first name.").max(60),
    email: z.string().trim().toLowerCase().email('Check your email address.').max(200),
    passcode: z.string().max(200),
    date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
    /** About how many guests (optional). */
    guests: z.number().int().min(0).max(3000).default(0),
    plan: z.enum(PLANS).default('free'),
    marketing: z.boolean().default(false),
    /** Where they came from: a wedding's "Made with" link (its address), or a campaign (?ref= or utm_source). */
    ref: z.string().max(80).default(''),
    /** Left empty by people; filled in by bots. */
    website: z.string().max(200).default(''),
  })
  .strict();

export const slugPart = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30) || 'us';

/** Whether this wedding is there: a save the database reported as failed may in fact have landed. */
const madeIt = async (db: D1Database, weddingId: string) => !!(await db.prepare(`SELECT 1 FROM wedding WHERE id = ?`).bind(weddingId).first());

export function signupRoutes() {
  const app = new Hono<AdminEnv>();

  /**
   * Another event on this account (the event switcher's "+ Create new event"): an engagement party, then the
   * wedding. Its own plan, tools and text credits, made the way sign-up makes one, for the signed-in person.
   */
  app.post('/another', requireUser, async (c) => {
    const err = (status: 400 | 429 | 503, code: string, message: string) => c.json({ error: { code, message } }, status);
    const user = c.get('user');
    if (!(await allow(c.env.DB, `another:${user.id}`, 10, 3_600_000))) return err(429, 'slow_down', 'That’s a lot of new events. Try again in an hour.');
    const b = z
      .object({
        name1: z.string().trim().min(1, 'Add your first name.').max(60),
        name2: z.string().trim().min(1, "Add your partner's first name.").max(60),
        event: z.string().trim().max(60).default(''),
        date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
      })
      .strict()
      .safeParse(await readJson(c.req.raw));
    if (!b.success) return err(400, 'invalid', b.error.issues[0]?.message ?? 'Please check the form.');
    const db = c.env.DB;
    const tz = 'Australia/Sydney';
    const eventName = b.data.event || 'The wedding';
    const key = slugPart(eventName) === 'the-wedding' ? 'wedding' : slugPart(eventName);
    const base = `${slugPart(b.data.name1)}-and-${slugPart(b.data.name2)}${key === 'wedding' ? '' : `-${key}`}`;
    const { results: taken } = await db.prepare(`SELECT slug FROM wedding WHERE slug = ? OR slug LIKE ?`).bind(base, `${base}-%`).all<{ slug: string }>();
    const used = new Set(taken.map((r) => r.slug));
    for (let attempt = 0; attempt < 5; attempt++) {
      let slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      const now = new Date().toISOString();
      const weddingId = crypto.randomUUID();
      const startsAt = b.data.date ? zonedToUtc(`${b.data.date}T15:00`, tz).toISOString() : zonedToUtc(`${new Date().getUTCFullYear() + 1}-01-01T15:00`, tz).toISOString();
      const monogram = `${b.data.name1.charAt(0).toUpperCase()}&${b.data.name2.charAt(0).toUpperCase()}`;
      const content = JSON.stringify({ private: true, tools: ALL_TOOLS_OFF, mainAccount: user.id, invitation: { hidden: { '08 Accommodation': true }, dressPalette: false }, ...(b.data.date ? {} : { dateToBeSet: true }) });
      try {
        await db.batch([
          db.prepare(`INSERT INTO wedding (id, slug, name1, name2, monogram, timezone, content, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '${c.env.STAGING === '1' ? 'complete' : 'free'}', ?, ?)`).bind(
            weddingId, slug, b.data.name1, b.data.name2, monogram, tz, content, now, now,
          ),
          db.prepare(`INSERT INTO membership (wedding_id, user_id, role) VALUES (?, ?, 'owner')`).bind(weddingId, user.id),
          db.prepare(`INSERT INTO event (id, wedding_id, key, name, pending_label, starts_at, sort) VALUES (?, ?, ?, ?, ?, ?, 0)`).bind(crypto.randomUUID(), weddingId, key, eventName, eventName.toLowerCase(), startsAt),
          db.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, ?, 'account.another', ?, ?, ?)`).bind(crypto.randomUUID(), weddingId, user.id, weddingId, JSON.stringify({ event: eventName }), now),
          ...starterStatements(db, weddingId, { key, name: eventName }, { startsAt, tz, rsvpClose: '', dateSet: !!b.data.date }, new Date(now)),
        ]);
      } catch {
        // It may have saved and only the answer was lost: then it's made, never made twice.
        if (!(await afterCommit(() => madeIt(db, weddingId)))) {
          used.add(slug);
          continue;
        }
      }
      return c.json({ weddingId, slug });
    }
    return err(503, 'busy', 'We couldn’t make that event just then. Please try again.');
  });

  app.post('/', async (c) => {
    const err = (status: 400 | 409 | 429 | 500, code: string, message: string) => c.json({ error: { code, message } }, status);
    if (!c.env.SESSION_SECRET) return err(500, 'not_configured', 'Sign-up is not set up yet.');
    const ip = c.req.header('CF-Connecting-IP') ?? 'local';
    if (!(await allow(c.env.DB, `signup:${ip}`, 5, 3_600_000))) return err(429, 'slow_down', 'Too many sign-ups from here. Try again in an hour.');
    const parsed = Signup.safeParse(await readJson(c.req.raw));
    if (!parsed.success) return err(400, 'invalid', parsed.error.issues[0]?.message ?? 'Please check the form.');
    const b = parsed.data;
    if (b.website) return c.json({ ok: true }); // a bot: looks fine to it, makes nothing
    const weak = passcodeProblem(b.passcode);
    if (weak) return err(400, 'weak_passcode', weak);
    const db = c.env.DB;
    // One email can be a vendor and a couple: an account with no wedding yet (a vendor's) gets one added,
    // once its own passcode is given here. An account that already has a wedding signs in instead.
    const existing = await db.prepare(`SELECT id, pass_hash FROM user WHERE email = ?`).bind(b.email).first<{ id: string; pass_hash: string | null }>();
    if (existing) {
      if (await db.prepare(`SELECT 1 FROM membership WHERE user_id = ?`).bind(existing.id).first()) return err(409, 'exists', 'There is already an account with that email. Sign in instead.');
      if (!(await verifyPasscode(b.passcode, existing.pass_hash)))
        return err(409, 'exists', 'There is already an account with that email (your vendor listing’s, perhaps). Use that account’s passcode here to add your wedding to it, or sign in.');
    }
    const tz = 'Australia/Sydney';
    // The wedding's address: "alex-and-sam", made unique. Two couples with the same names signing up at the
    // same moment can both pick the same one: the second save then fails, and tries the next free address.
    const base = `${slugPart(b.firstName)}-and-${slugPart(b.partnerName)}`;
    const { results: taken } = await db.prepare(`SELECT slug FROM wedding WHERE slug = ? OR slug LIKE ?`).bind(base, `${base}-%`).all<{ slug: string }>();
    const used = new Set(taken.map((r) => r.slug));
    for (let attempt = 0; ; attempt++) {
      let slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      const now = new Date().toISOString();
      const userId = existing?.id ?? crypto.randomUUID();
      const weddingId = crypto.randomUUID();
      // The wedding day at 3pm where they are (they set the real time in Setup).
      const startsAt = b.date ? zonedToUtc(`${b.date}T15:00`, tz).toISOString() : zonedToUtc(`${new Date().getUTCFullYear() + 1}-01-01T15:00`, tz).toISOString();
      const monogram = `${b.firstName.charAt(0).toUpperCase()}&${b.partnerName.charAt(0).toUpperCase()}`;
      // Private from the start: their pages open only with each guest's own link.
      // The person signing up is the main account: the plan and billing are theirs (partners join as owners).
      // The Accommodation section starts switched off: it was written for camping at a country venue, and
      // most couples won't need it (Setup → Sections switches it back on).
      // Their own email address from the start (alex-and-sam@<INBOX_DOMAIN>), when the site has a domain for it.
      const domain = inboxDomain(c.env);
      const inbox = domain && (await addressFree(db, `${slug}@${domain}`, weddingId)) ? { inbox: { address: `${slug}@${domain}` } } : {};
      // Optional tools start switched off (Settings → What you're using): the admin starts simple.
      const content = JSON.stringify({ private: true, tools: ALL_TOOLS_OFF, planChosen: b.plan, planChosenAt: now, mainAccount: userId, invitation: { hidden: { '08 Accommodation': true }, dressPalette: false }, ...inbox, ...(b.guests ? { expectedGuests: b.guests } : {}), ...(b.date ? {} : { dateToBeSet: true }), ...(cleanRef(b.ref) ? { ref: cleanRef(b.ref) } : {}) });
      const stmts: D1PreparedStatement[] = [
        ...(existing
          ? []
          : [
              db.prepare(`INSERT INTO user (id, email, name, pass_hash, first_name, marketing_opt_in, marketing_opt_in_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
                userId, b.email, b.firstName, await hashPasscode(b.passcode), b.firstName, b.marketing ? 1 : 0, now, now, now,
              ),
            ]),
        // Staging only (no texts, emails or payments there): every feature, to try it all.
        db.prepare(`INSERT INTO wedding (id, slug, name1, name2, monogram, timezone, content, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '${c.env.STAGING === '1' ? 'complete' : 'free'}', ?, ?)`).bind(
          weddingId, slug, b.firstName, b.partnerName, monogram, tz, content, now, now,
        ),
        db.prepare(`INSERT INTO membership (wedding_id, user_id, role) VALUES (?, ?, 'owner')`).bind(weddingId, userId),
        db.prepare(`INSERT INTO event (id, wedding_id, key, name, pending_label, starts_at, sort) VALUES (?, ?, 'wedding', 'The wedding', 'the wedding', ?, 0)`).bind(crypto.randomUUID(), weddingId, startsAt),
        db.prepare(`INSERT INTO consent_log (id, user_id, kind, granted, source, at) VALUES (?, ?, 'marketing', ?, 'signup', ?)`).bind(crypto.randomUUID(), userId, b.marketing ? 1 : 0, now),
        db.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, ?, 'account.signup', ?, ?, ?)`).bind(crypto.randomUUID(), weddingId, userId, weddingId, JSON.stringify({ plan: b.plan, ...(cleanRef(b.ref) ? { ref: cleanRef(b.ref) } : {}) }), now),
        // The usual texts (save the date to the thank-you), all switched off until the couple turns each on.
        ...starterStatements(db, weddingId, { key: 'wedding', name: 'The wedding' }, { startsAt, tz, rsvpClose: '', dateSet: !!b.date }, new Date(now)),
        // Came through a vendor's link: that vendor sees them among their couples (the couple can end it).
        ...(cleanRef(b.ref)
          ? [db.prepare(`INSERT OR IGNORE INTO vendor_couple (listing_id, wedding_id, source, status, created_at) SELECT l.id, ?, 'link', 'active', ? FROM vendor_listing l WHERE l.slug = ? AND l.hidden = 0`).bind(weddingId, now, cleanRef(b.ref))]
          : []),
      ];
      try {
        await db.batch(stmts);
      } catch {
        // Two sign-ups with the same email at once: the second is told to sign in. Otherwise the address was
        // taken in the meantime (or the database was busy): the next free address, a few times.
        // Or it saved and only the answer was lost: then it's theirs, and they're signed in.
        if (!(await afterCommit(() => madeIt(db, weddingId)))) {
          const nowExists = await afterCommit(() => db.prepare(`SELECT 1 FROM user WHERE email = ?`).bind(b.email).first());
          if (nowExists && !existing) return err(409, 'exists', 'There is already an account with that email. Sign in instead.');
          used.add(slug);
          if (attempt < 4) continue;
          return c.json({ error: { code: 'busy', message: 'We couldn’t finish setting up your wedding just then. Please try again.' } }, 503);
        }
      }
      const me = await signIn(c, { id: userId, email: b.email });
      return c.json({ ...me, weddingId });
    }
  });

  return app;
}

/**
 * Plans from inside the admin. A couple asks to upgrade (Account → Settings → Your plan): it's noted, and
 * the platform owner sends a payment link. The platform owner (a super admin) sets the plan once paid.
 */
export function planRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('/w/:wid/plan/*', jsonWritesOnly);
  app.use('/super/*', jsonWritesOnly);
  app.use('/w/:wid/privacy', jsonWritesOnly);
  app.post('/w/:wid/plan/request', requireUser, requireMember('owner'), async (c) => {
    if (c.get('user').id !== (await mainAccountOf(c.env.DB, c.req.param('wid')))) {
      return c.json({ error: { code: 'main_account', message: 'Only the main account (payments) can change the plan. Ask them, or see Settings → Who can sign in.' } }, 403);
    }
    const b = z.object({ plan: z.enum(['basic', 'essentials', 'complete', 'event']) }).strict().safeParse(await readJson(c.req.raw));
    if (!b.success) return c.json({ error: { code: 'invalid', message: 'Choose a plan.' } }, 400);
    const at = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE wedding SET content = json_set(content, '$.planRequested', ?, '$.planRequestedAt', ?) WHERE id = ? AND json_valid(content)`).bind(b.data.plan, at, c.req.param('wid')),
      c.env.DB.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, ?, 'plan.request', ?, ?, ?)`).bind(crypto.randomUUID(), c.req.param('wid'), c.get('user').id, c.req.param('wid'), JSON.stringify({ plan: b.data.plan }), at),
    ]);
    return c.json({ ok: true, requested: b.data.plan });
  });

  /** Private (pages only with a guest's own link) or not. */
  app.put('/w/:wid/privacy', requireUser, requireMember('owner'), async (c) => {
    const b = z.object({ private: z.boolean() }).strict().safeParse(await readJson(c.req.raw));
    if (!b.success) return c.json({ error: { code: 'invalid', message: 'On or off?' } }, 400);
    await c.env.DB.prepare(`UPDATE wedding SET content = json_set(content, '$.private', json(?)) WHERE id = ? AND json_valid(content)`).bind(b.data.private ? 'true' : 'false', c.req.param('wid')).run();
    return c.json({ ok: true, private: b.data.private });
  });

  /** Super admins only: set a wedding's plan (after payment), by its address. */
  app.put('/super/plan', requireUser, async (c) => {
    if (!c.get('user').superAdmin) return c.json({ error: { code: 'forbidden', message: 'Not allowed.' } }, 403);
    const b = z.object({ slug: z.string().max(80), plan: z.enum(PLANS).optional(), extraEvents: z.number().int().min(0).max(20).optional() }).strict().safeParse(await readJson(c.req.raw));
    if (!b.success || (b.data.plan === undefined && b.data.extraEvents === undefined)) return c.json({ error: { code: 'invalid', message: 'A wedding address and a plan (or extra events), please.' } }, 400);
    const r = await c.env.DB.prepare(
      `UPDATE wedding SET plan = COALESCE(?1, plan),
              content = json_remove(CASE WHEN ?2 IS NULL THEN content ELSE json_set(content, '$.extraEvents', ?2) END, '$.planRequested', '$.planRequestedAt'),
              updated_at = ?3
        WHERE slug = ?4 AND deleted_at IS NULL AND json_valid(content)`,
    )
      .bind(b.data.plan ?? null, b.data.extraEvents ?? null, new Date().toISOString(), b.data.slug)
      .run();
    if (!r.meta.changes) return c.json({ error: { code: 'not_found', message: 'No wedding at that address.' } }, 404);
    return c.json({ ok: true });
  });
  return app;
}
