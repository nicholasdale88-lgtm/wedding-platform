import { MEMBER_RELATIONS, toE164 } from '@wp/shared';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { getCookie } from 'hono/cookie';
import { hashPasscode, newSessionToken, passcodeProblem, SESSION_COOKIE, sessionId, verifyPasscode } from '../lib/auth';
import { buttonEmail, sendEmail } from '../lib/email';
import { allow } from '../lib/rateLimit';
import { readJson } from '../lib/security';
import { END_RESETS, jsonWritesOnly, requireMember, requireUser, signIn, superAdmins, type AdminEnv, type Role } from './auth';

/**
 * Customer accounts (Settings → Your details, People). The signed-in person's own details, kept the way a
 * CRM will want them (user.id is the stable customer id; every marketing choice is logged with its time),
 * and the people who run each wedding: owners invite a partner, planner or viewer by a link that sets
 * their passcode (or adds the wedding to an account they already have).
 */

type C = Context<AdminEnv>;
const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 410 | 429, code: string, message: string) => c.json({ error: { code, message } }, status);
const now = () => new Date().toISOString();
const INVITE_DAYS = 14;
/** SQL for a membership row (its wedding bound as ?n): it isn't an owner, or another owner stays. */
const keepsAnOwner = (n: number) => `(role != 'owner' OR (SELECT COUNT(*) FROM membership WHERE wedding_id = ?${n} AND role = 'owner') > 1)`;
const STATES = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA', 'Overseas'] as const;
const HEARD = ['Instagram', 'TikTok', 'Facebook', 'Google', 'A friend', 'Our venue', 'A wedding expo', 'Other'] as const;

const opt = (n: number) => z.string().trim().max(n);
const Profile = z
  .object({
    firstName: opt(60),
    lastName: opt(60),
    mobile: opt(30),
    state: z.union([z.literal(''), z.enum(STATES)]),
    postcode: z.string().trim().regex(/^(\d{4})?$/, 'Postcode is four digits.'),
    heardFrom: z.union([z.literal(''), z.enum(HEARD)]),
    marketingOptIn: z.boolean(),
  })
  .partial()
  .strict();

interface UserRow {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  mobile: string | null;
  state: string | null;
  postcode: string | null;
  heard_from: string | null;
  marketing_opt_in: number;
  marketing_opt_in_at: string | null;
  created_at: string;
  last_login_at: string | null;
}
const profileOf = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  firstName: u.first_name ?? '',
  lastName: u.last_name ?? '',
  mobile: u.mobile ?? '',
  state: u.state ?? '',
  postcode: u.postcode ?? '',
  heardFrom: u.heard_from ?? '',
  marketing: { optIn: !!u.marketing_opt_in, at: u.marketing_opt_in_at },
  createdAt: u.created_at,
  lastLoginAt: u.last_login_at,
});
const loadUser = (c: C, id: string) =>
  c.env.DB.prepare(
    `SELECT id, email, first_name, last_name, mobile, state, postcode, heard_from, marketing_opt_in, marketing_opt_in_at, created_at, last_login_at FROM user WHERE id = ?`,
  )
    .bind(id)
    .first<UserRow>();
const consent = (c: C, userId: string, granted: boolean, source: string) =>
  c.env.DB.prepare(`INSERT INTO consent_log (id, user_id, kind, granted, source, at) VALUES (?, ?, 'marketing', ?, ?, ?)`).bind(crypto.randomUUID(), userId, granted ? 1 : 0, source, now());
const inviteHash = (c: C, token: string) => sessionId(`invite:${token}`, c.env.SESSION_SECRET!);
const base = (c: C) => (c.env.PUBLIC_BASE_URL ?? new URL(c.req.url).origin).replace(/\/+$/, '');

/**
 * The wedding's main account: the person who signed up (content.mainAccount), or for older weddings the
 * first owner to join. Only they see and change the plan and billing, and no one else can remove them.
 */
export async function mainAccountOf(db: D1Database, weddingId: string): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT COALESCE(
         (SELECT m.user_id FROM membership m WHERE m.wedding_id = w.id AND m.user_id = json_extract(w.content, '$.mainAccount')),
         (SELECT m.user_id FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = w.id AND m.role = 'owner' ORDER BY u.created_at, u.id LIMIT 1)
       ) AS main FROM wedding w WHERE w.id = ? AND json_valid(w.content)`,
    )
    .bind(weddingId)
    .first<{ main: string | null }>();
  return row?.main ?? null;
}

/** /api/a/me/... and /api/a/invite/... */
export function accountRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly);

  app.get('/me/profile', requireUser, async (c) => {
    const u = await loadUser(c, c.get('user').id);
    return u ? c.json({ profile: profileOf(u), states: STATES, heardFrom: HEARD }) : err(c, 404, 'not_found', 'Account not found.');
  });

  app.put('/me/profile', requireUser, async (c) => {
    const body = Profile.safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', body.error.issues[0]?.message ?? 'Check your details.');
    const id = c.get('user').id;
    const cur = await loadUser(c, id);
    if (!cur) return err(c, 404, 'not_found', 'Account not found.');
    const d = body.data;
    let mobile = cur.mobile;
    if (d.mobile !== undefined) {
      mobile = d.mobile ? toE164(d.mobile) : null;
      if (d.mobile && !mobile) return err(c, 400, 'invalid', 'That mobile number doesn’t look right.');
    }
    const optInChanged = d.marketingOptIn !== undefined && d.marketingOptIn !== !!cur.marketing_opt_in;
    const stamp = now();
    const stmts = [
      c.env.DB.prepare(
        `UPDATE user SET first_name = ?, last_name = ?, name = ?, mobile = ?, state = ?, postcode = ?, heard_from = ?, marketing_opt_in = ?, marketing_opt_in_at = ?, updated_at = ? WHERE id = ?`,
      ).bind(
        d.firstName ?? cur.first_name,
        d.lastName ?? cur.last_name,
        [d.firstName ?? cur.first_name, d.lastName ?? cur.last_name].filter(Boolean).join(' ') || null,
        mobile,
        d.state === undefined ? cur.state : d.state || null,
        d.postcode === undefined ? cur.postcode : d.postcode || null,
        d.heardFrom === undefined ? cur.heard_from : d.heardFrom || null,
        (d.marketingOptIn ?? !!cur.marketing_opt_in) ? 1 : 0,
        optInChanged ? stamp : cur.marketing_opt_in_at,
        stamp,
        id,
      ),
    ];
    if (optInChanged) stmts.push(consent(c, id, d.marketingOptIn!, 'profile'));
    await c.env.DB.batch(stmts);
    return c.json({ profile: profileOf((await loadUser(c, id))!) });
  });

  /** Change your sign-in email: needs your passcode; the new address must not belong to another account. */
  app.post('/me/email', requireUser, async (c) => {
    const body = z.object({ email: z.string().trim().toLowerCase().email().max(200), passcode: z.string().min(1).max(200) }).strict().safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Enter the new email and your passcode.');
    const user = c.get('user');
    if (!(await allow(c.env.DB, `email:${user.id}`, 5, 15 * 60_000))) return err(c, 429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
    const row = await c.env.DB.prepare(`SELECT pass_hash FROM user WHERE id = ?`).bind(user.id).first<{ pass_hash: string | null }>();
    if (!(await verifyPasscode(body.data.passcode, row?.pass_hash ?? null))) return err(c, 400, 'bad_passcode', 'Your passcode is not right.');
    // The company's own sign-in is tied to its address (SUPER_ADMINS): it can't move, and no one can move onto it.
    if (superAdmins(c.env).has(user.email.toLowerCase())) return err(c, 403, 'company_account', 'The company account’s email is fixed. Change SUPER_ADMINS first.');
    const taken = superAdmins(c.env).has(body.data.email) || (await c.env.DB.prepare(`SELECT 1 FROM user WHERE email = ? AND id != ?`).bind(body.data.email, user.id).first());
    if (taken) return err(c, 409, 'taken', 'That email already has an account.');
    // M3: a new sign-in email signs out every other device (as a passcode change does). A "set a new passcode" link
    // already sent to the old address stops working too.
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(`UPDATE user SET email = ?, updated_at = ? WHERE id = ?`).bind(body.data.email, now(), user.id),
        c.env.DB.prepare(`DELETE FROM session WHERE user_id = ? AND id != ?`).bind(user.id, await sessionId(getCookie(c, SESSION_COOKIE) ?? '', c.env.SESSION_SECRET!)),
        c.env.DB.prepare(END_RESETS).bind(now(), user.id),
      ]);
    } catch (e) {
      // Two people taking the same address at the same moment: the second is told, as if it had been taken before.
      if (/UNIQUE/i.test(String(e))) return err(c, 409, 'taken', 'That email already has an account.');
      throw e;
    }
    return c.json({ ok: true, email: body.data.email });
  });

  /** An invite link: which wedding, as what, and whether that email already has an account (sign in) or not (set up). */
  app.get('/invite/:token', async (c) => {
    const ip = c.req.header('CF-Connecting-IP') ?? 'local';
    if (!(await allow(c.env.DB, `invite:ip:${ip}`, 60, 15 * 60_000))) return err(c, 429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
    if (!c.env.SESSION_SECRET) return err(c, 410, 'gone', 'This invitation has expired or was already used.');
    const inv = await openInvite(c, c.req.param('token'));
    if (!inv) return err(c, 410, 'gone', 'This invitation has expired or was already used. Ask for a new link.');
    const existing = await c.env.DB.prepare(`SELECT 1 FROM user WHERE email = ?`).bind(inv.email).first();
    return c.json({ email: inv.email, role: inv.role, couple: `${first(inv.name1)} & ${first(inv.name2)}`, hasAccount: !!existing });
  });

  /** Accept: a new account (names and a passcode) or an existing one (its passcode); then signed in. */
  app.post('/invite/:token', async (c) => {
    const ip = c.req.header('CF-Connecting-IP') ?? 'local';
    if (!(await allow(c.env.DB, `invite:ip:${ip}`, 60, 15 * 60_000))) return err(c, 429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
    if (!c.env.SESSION_SECRET) return err(c, 410, 'gone', 'This invitation has expired or was already used.');
    const body = z
      .object({ passcode: z.string().min(1).max(200), firstName: opt(60).optional(), lastName: opt(60).optional(), marketingOptIn: z.boolean().optional() })
      .strict()
      .safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Enter a passcode.');
    const inv = await openInvite(c, c.req.param('token'));
    if (!inv) return err(c, 410, 'gone', 'This invitation has expired or was already used. Ask for a new link.');
    let user = await c.env.DB.prepare(`SELECT id, email, pass_hash FROM user WHERE email = ?`).bind(inv.email).first<{ id: string; email: string; pass_hash: string | null }>();
    const stmts: D1PreparedStatement[] = [];
    const stamp = now();
    if (user) {
      if (!(await allow(c.env.DB, `invite:${inv.id}`, 10, 15 * 60_000))) return err(c, 429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
      if (!(await verifyPasscode(body.data.passcode, user.pass_hash))) return err(c, 400, 'bad_passcode', 'That passcode is not right for this email.');
    } else {
      const problem = passcodeProblem(body.data.passcode);
      if (problem) return err(c, 400, 'weak', problem);
      if (!body.data.firstName) return err(c, 400, 'invalid', 'Enter your first name.');
      user = { id: crypto.randomUUID(), email: inv.email, pass_hash: null };
      const optIn = !!body.data.marketingOptIn;
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO user (id, email, name, pass_hash, first_name, last_name, marketing_opt_in, marketing_opt_in_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(user.id, inv.email, [body.data.firstName, body.data.lastName].filter(Boolean).join(' '), await hashPasscode(body.data.passcode), body.data.firstName, body.data.lastName || null, optIn ? 1 : 0, stamp, stamp, stamp),
        consent(c, user.id, optIn, 'invite'),
      );
    }
    // Used once: claim it first, so two tabs can't both join.
    const claim = await c.env.DB.prepare(`UPDATE member_invite SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL`).bind(stamp, inv.id).run();
    if (!claim.meta.changes) return err(c, 410, 'gone', 'This invitation was already used.');
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO membership (wedding_id, user_id, role, relation) VALUES (?, ?, ?, ?) ON CONFLICT (wedding_id, user_id) DO UPDATE SET role = CASE WHEN membership.role = 'owner' THEN 'owner' ELSE excluded.role END, relation = CASE WHEN excluded.relation = '' THEN membership.relation ELSE excluded.relation END`,
      ).bind(inv.wedding_id, user.id, inv.role, inv.relation),
    );
    try {
      await c.env.DB.batch(stmts);
    } catch (e) {
      // Not joined after all (the database was busy, say): the link works again for the retry.
      await c.env.DB.prepare(`UPDATE member_invite SET accepted_at = NULL WHERE id = ? AND accepted_at = ?`).bind(inv.id, stamp).run().catch(() => undefined);
      // Their account was made a moment ago (joining two weddings at once): tried again, this one is added to it.
      if (/UNIQUE/i.test(String(e))) return c.json({ error: { code: 'busy', message: 'Busy for a moment. Please try again.' } }, 503, { 'Retry-After': '1' });
      throw e;
    }
    return c.json(await signIn(c, user));
  });

  return app;
}

const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;

async function openInvite(c: C, token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  return c.env.DB.prepare(
    `SELECT i.id, i.wedding_id, i.email, i.role, i.relation, w.name1, w.name2 FROM member_invite i JOIN wedding w ON w.id = i.wedding_id AND w.deleted_at IS NULL
      WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?`,
  )
    .bind(await inviteHash(c, token), now())
    .first<{ id: string; wedding_id: string; email: string; role: Role; relation: string; name1: string; name2: string }>();
}

/** /api/a/w/:wid/members: who runs this wedding, and (owners) inviting and managing them. */
export function memberRoutes() {
  const app = new Hono<AdminEnv>();
  app.use('*', jsonWritesOnly, requireUser, requireMember());
  const owner = requireMember('owner');
  const wid = (c: C) => c.req.param('wid')!;

  app.get('/', async (c) => {
    const { results: members } = await c.env.DB.prepare(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.name, u.last_login_at, m.role, m.relation FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, u.created_at`,
    )
      .bind(wid(c))
      .all<{ id: string; email: string; first_name: string | null; last_name: string | null; name: string | null; last_login_at: string | null; role: Role; relation: string }>();
    const self = c.get('user').id;
    const isOwner = c.get('role') === 'owner';
    const main = await mainAccountOf(c.env.DB, wid(c));
    const invites = isOwner
      ? (
          await c.env.DB.prepare(`SELECT id, email, role, relation, expires_at FROM member_invite WHERE wedding_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC`)
            .bind(wid(c), now())
            .all<{ id: string; email: string; role: Role; relation: string; expires_at: string }>()
        ).results.map((i) => ({ id: i.id, email: i.email, role: i.role, relation: i.relation, expiresAt: i.expires_at }))
      : [];
    return c.json({
      you: { id: self, role: c.get('role'), main: self === main },
      main,
      members: members.map((m) => ({
        id: m.id,
        // A viewer sees who's who, not everyone's email.
        email: isOwner || m.id === self ? m.email : '',
        name: [m.first_name, m.last_name].filter(Boolean).join(' ') || m.name || '',
        role: m.role,
        relation: m.relation,
        lastLoginAt: isOwner ? m.last_login_at : null,
      })),
      invites,
    });
  });

  app.post('/invite', owner, async (c) => {
    // Who they are to the couple (a planner, a celebrant, family…): every helper is someone.
    const body = z
      .object({ email: z.string().trim().toLowerCase().email().max(200), role: z.enum(['owner', 'editor', 'viewer']), relation: z.enum([...MEMBER_RELATIONS, '']).default('') })
      .strict()
      .safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Enter their email, who they are, and what they can do.');
    if (!c.env.SESSION_SECRET) return err(c, 400, 'invalid', 'Sign-in is not set up yet.');
    if (!(await allow(c.env.DB, `member-invite:${wid(c)}`, 30, 24 * 3_600_000))) return err(c, 429, 'slow_down', 'That’s a lot of invitations today. Try again tomorrow.');
    const already = await c.env.DB.prepare(`SELECT 1 FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = ? AND u.email = ?`).bind(wid(c), body.data.email).first();
    if (already) return err(c, 409, 'member', 'They can already sign in to this wedding.');
    const w = await c.env.DB.prepare(`SELECT name1, name2 FROM wedding WHERE id = ?`).bind(wid(c)).first<{ name1: string; name2: string }>();
    const token = newSessionToken();
    const expires = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
    await c.env.DB.batch([
      // One live invitation per email: a new link replaces the old one.
      c.env.DB.prepare(`DELETE FROM member_invite WHERE wedding_id = ? AND email = ? AND accepted_at IS NULL`).bind(wid(c), body.data.email),
      c.env.DB.prepare(`INSERT INTO member_invite (id, wedding_id, email, role, relation, token_hash, invited_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        crypto.randomUUID(),
        wid(c),
        body.data.email,
        body.data.role,
        body.data.relation,
        await inviteHash(c, token),
        c.get('user').id,
        expires,
        now(),
      ),
    ]);
    // The invitation goes straight to their inbox, from The Yes List: who asked, for whose wedding, and a Join button.
    const link = `${base(c)}/admin/join?t=${token}`;
    const couple = w ? [first(w.name1 ?? ''), first(w.name2 ?? '')].filter(Boolean).join(' & ') : '';
    const me = c.get('user') as { name?: string | null; email?: string | null };
    const who = (me.name ?? '').trim() || me.email || 'Someone';
    const can = body.data.role === 'viewer' ? 'see' : 'help run';
    const m = buttonEmail({
      brand: true,
      heading: couple ? `Join ${couple}’s wedding` : 'You’re invited to help plan a wedding',
      lines: [
        `${who} has invited you to ${can} ${couple ? `${couple}’s` : 'their'} wedding on The Yes List: the guest list, replies, seating and the plan, all in one place.`,
        `Tap Join to set your own password. It takes a minute, and the link works for ${INVITE_DAYS} days.`,
      ],
      button: 'Join',
      link,
      footer: 'Not expecting this? You can ignore it: nothing happens unless you tap Join.',
    });
    const emailed = await sendEmail(c.env, { to: body.data.email, subject: couple ? `${couple} invited you to The Yes List` : 'You’re invited to The Yes List', ...m });
    return c.json({ link, expiresAt: expires, emailed });
  });

  app.delete('/invites/:id', owner, async (c) => {
    await c.env.DB.prepare(`DELETE FROM member_invite WHERE id = ? AND wedding_id = ? AND accepted_at IS NULL`).bind(c.req.param('id'), wid(c)).run();
    return c.json({ ok: true });
  });

  /** Change what someone can do. A wedding always keeps at least one owner. */
  app.patch('/:uid', owner, async (c) => {
    const body = z
      .object({ role: z.enum(['owner', 'editor', 'viewer']).optional(), relation: z.enum(MEMBER_RELATIONS).optional() })
      .strict()
      .refine((v) => v.role !== undefined || v.relation !== undefined)
      .safeParse(await readJson(c.req.raw));
    if (!body.success) return err(c, 400, 'invalid', 'Choose what they can do.');
    const uid = c.req.param('uid');
    if (body.data.role === undefined) {
      const r = await c.env.DB.prepare(`UPDATE membership SET relation = ? WHERE wedding_id = ? AND user_id = ?`).bind(body.data.relation!, wid(c), uid).run();
      return r.meta.changes ? c.json({ ok: true }) : err(c, 404, 'not_found', 'They aren’t part of this wedding.');
    }
    // Nobody else can take the main account's ownership away; giving it back (they stepped down themselves) is fine,
    // or no one could look after the plan again.
    if (body.data.role !== 'owner' && uid === (await mainAccountOf(c.env.DB, wid(c))) && uid !== c.get('user').id) return err(c, 403, 'main_account', 'The main account (payments) stays an owner.');
    if (body.data.role !== 'owner' && (await lastOwner(c, uid))) return err(c, 409, 'last_owner', 'Someone else must be an owner first.');
    // The owner count is checked again in the same statement: two owners stepping down at the same moment
    // can't leave the wedding with none.
    const r = await c.env.DB.prepare(
      `UPDATE membership SET role = ?1, relation = COALESCE(?2, relation) WHERE wedding_id = ?3 AND user_id = ?4 AND (?1 = 'owner' OR ${keepsAnOwner(3)})`,
    )
      .bind(body.data.role, body.data.relation ?? null, wid(c), uid)
      .run();
    if (r.meta.changes) return c.json({ ok: true });
    return (await lastOwner(c, uid)) ? err(c, 409, 'last_owner', 'Someone else must be an owner first.') : err(c, 404, 'not_found', 'They aren’t part of this wedding.');
  });

  /** Remove someone (owners), or leave yourself. Never the last owner. */
  app.delete('/:uid', async (c) => {
    const uid = c.req.param('uid');
    if (uid !== c.get('user').id && c.get('role') !== 'owner') return err(c, 403, 'forbidden', "Your role can't do that.");
    if (uid !== c.get('user').id && uid === (await mainAccountOf(c.env.DB, wid(c)))) return err(c, 403, 'main_account', 'The main account (payments) can’t be removed.');
    if (await lastOwner(c, uid)) return err(c, 409, 'last_owner', 'Someone else must be an owner first.');
    const r = await c.env.DB.prepare(`DELETE FROM membership WHERE wedding_id = ?1 AND user_id = ?2 AND ${keepsAnOwner(1)}`).bind(wid(c), uid).run();
    if (r.meta.changes) return c.json({ ok: true });
    return (await lastOwner(c, uid)) ? err(c, 409, 'last_owner', 'Someone else must be an owner first.') : err(c, 404, 'not_found', 'They aren’t part of this wedding.');
  });

  async function lastOwner(c: C, uid: string) {
    const row = await c.env.DB.prepare(
      `SELECT (SELECT role FROM membership WHERE wedding_id = ?1 AND user_id = ?2) AS role, (SELECT COUNT(*) FROM membership WHERE wedding_id = ?1 AND role = 'owner') AS owners`,
    )
      .bind(wid(c), uid)
      .first<{ role: Role | null; owners: number }>();
    return row?.role === 'owner' && Number(row.owners) <= 1;
  }

  return app;
}

