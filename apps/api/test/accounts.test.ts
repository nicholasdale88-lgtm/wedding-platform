import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { testD1 } from './support/d1';

/** Customer accounts: your own details (CRM-ready, consent logged), changing email, and inviting people to run the wedding. */
describe('customer accounts', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}, cookie?: string) =>
    app.request(path, { ...init, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '1.1.1.1', ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = async (email: string, passcode: string) => cookieOf(await call('/api/a/auth/login', { method: 'POST', body: JSON.stringify({ email, passcode }) }));
  const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

  beforeEach(async () => {
    t = await testD1();
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-session-secret-0123456789' };
    const now = new Date().toISOString();
    await t.db.batch([
      t.db.prepare(`INSERT INTO user (id, email, pass_hash, created_at) VALUES ('u1', 'owner@example.com', ?, ?)`).bind(await hashPasscode('valley-2027'), now),
      t.db.prepare(`INSERT INTO user (id, email, pass_hash, created_at) VALUES ('u2', 'other@example.com', ?, ?)`).bind(await hashPasscode('other-pass-1'), now),
      t.db.prepare(`INSERT INTO wedding (id, slug, name1, name2, created_at, updated_at) VALUES ('w1', 'a-and-b', 'Alex Smith', 'Blair Jones', ?, ?)`).bind(now, now),
      t.db.prepare(`INSERT INTO membership (wedding_id, user_id, role) VALUES ('w1', 'u1', 'owner')`),
    ]);
  });
  afterEach(() => t.dispose());

  it('signing in records when; your details save, the mobile is normalised, and marketing consent is logged with a time', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    const first = (await (await call('/api/a/me/profile', {}, owner)).json()) as { profile: { id: string; lastLoginAt: string | null; marketing: { optIn: boolean } } };
    expect(first.profile).toMatchObject({ id: 'u1', marketing: { optIn: false } });
    expect(first.profile.lastLoginAt).toBeTruthy();

    const res = await call('/api/a/me/profile', json('PUT', { firstName: 'Alex', lastName: 'Smith', mobile: '0412 345 678', state: 'NSW', postcode: '2250', heardFrom: 'Instagram', marketingOptIn: true }), owner);
    expect(res.status).toBe(200);
    const { profile } = (await res.json()) as { profile: Record<string, unknown> & { marketing: { optIn: boolean; at: string } } };
    expect(profile).toMatchObject({ firstName: 'Alex', lastName: 'Smith', mobile: '+61412345678', state: 'NSW', postcode: '2250', heardFrom: 'Instagram' });
    expect(profile.marketing.optIn).toBe(true);
    expect(profile.marketing.at).toBeTruthy();
    const log = await t.db.prepare(`SELECT kind, granted, source FROM consent_log WHERE user_id = 'u1'`).all();
    expect(log.results).toEqual([{ kind: 'marketing', granted: 1, source: 'profile' }]);

    // Saving again without changing the choice adds nothing to the log.
    await call('/api/a/me/profile', json('PUT', { firstName: 'Alexandra' }), owner);
    expect((await t.db.prepare(`SELECT COUNT(*) AS n FROM consent_log`).first<{ n: number }>())!.n).toBe(1);

    expect((await call('/api/a/me/profile', json('PUT', { postcode: '22' }), owner)).status).toBe(400);
    expect((await call('/api/a/me/profile', json('PUT', { mobile: '12' }), owner)).status).toBe(400);
    expect((await call('/api/a/me/profile', json('PUT', { isAdmin: true }), owner)).status).toBe(400); // only known fields
    expect((await call('/api/a/me/profile', {})).status).toBe(401);
  });

  it('changing email needs your passcode and an address no one else has', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    expect((await call('/api/a/me/email', json('POST', { email: 'new@example.com', passcode: 'wrong' }), owner)).status).toBe(400);
    expect((await call('/api/a/me/email', json('POST', { email: 'other@example.com', passcode: 'valley-2027' }), owner)).status).toBe(409);
    expect((await call('/api/a/me/email', json('POST', { email: 'New@Example.com', passcode: 'valley-2027' }), owner)).status).toBe(200);
    expect((await call('/api/a/auth/login', json('POST', { email: 'new@example.com', passcode: 'valley-2027' }))).status).toBe(200);
  });

  it('an owner invites their partner: a one-time link sets up their account and adds them to the wedding', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    expect((await call('/api/a/w/w1/members/invite', json('POST', { email: 'partner@example.com', role: 'owner', relation: 'aunt' }), owner)).status).toBe(400);
    const inv = await call('/api/a/w/w1/members/invite', json('POST', { email: 'partner@example.com', role: 'owner', relation: 'partner' }), owner);
    expect(inv.status).toBe(200);
    const { link } = (await inv.json()) as { link: string };
    expect(link).toMatch(/^https:\/\/example\.com\/admin\/join\?t=[A-Za-z0-9_-]{43}$/);
    const token = new URL(link).searchParams.get('t')!;
    // Only a hash is stored.
    expect(JSON.stringify((await t.db.prepare(`SELECT * FROM member_invite`).all()).results)).not.toContain(token);

    expect(await (await call(`/api/a/invite/${token}`)).json()).toEqual({ email: 'partner@example.com', role: 'owner', couple: 'Alex & Blair', hasAccount: false });
    expect((await call(`/api/a/invite/${token}`, json('POST', { passcode: 'short', firstName: 'Sam' }))).status).toBe(400);
    const accepted = await call(`/api/a/invite/${token}`, json('POST', { passcode: 'partner-pass-1', firstName: 'Sam', lastName: 'Lee', marketingOptIn: false }));
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({ user: { email: 'partner@example.com' }, weddings: [{ id: 'w1', role: 'owner' }] });
    expect(cookieOf(accepted)).toMatch(/^wp_session=/);
    // Who they are carries over from the invitation, and can be changed.
    const people = (await (await call('/api/a/w/w1/members', {}, owner)).json()) as { members: { email: string; id: string; relation: string }[] };
    const sam = people.members.find((m) => m.email === 'partner@example.com')!;
    expect(sam.relation).toBe('partner');
    expect((await call(`/api/a/w/w1/members/${sam.id}`, json('PATCH', { relation: 'planner' }), owner)).status).toBe(200);
    // Once only.
    expect((await call(`/api/a/invite/${token}`, json('POST', { passcode: 'partner-pass-1', firstName: 'Sam' }))).status).toBe(410);

    const list = (await (await call('/api/a/w/w1/members', {}, owner)).json()) as { members: { email: string; name: string; role: string }[]; invites: unknown[] };
    expect(list.members).toEqual([
      expect.objectContaining({ email: 'owner@example.com', role: 'owner' }),
      expect.objectContaining({ email: 'partner@example.com', name: 'Sam Lee', role: 'owner' }),
    ]);
    expect(list.invites).toEqual([]);
  });

  it('someone who already has an account joins with their own passcode', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    const { link } = (await (await call('/api/a/w/w1/members/invite', json('POST', { email: 'other@example.com', role: 'viewer' }), owner)).json()) as { link: string };
    const token = new URL(link).searchParams.get('t')!;
    expect(await (await call(`/api/a/invite/${token}`)).json()).toMatchObject({ hasAccount: true });
    expect((await call(`/api/a/invite/${token}`, json('POST', { passcode: 'not-theirs-1' }))).status).toBe(400);
    expect((await call(`/api/a/invite/${token}`, json('POST', { passcode: 'other-pass-1' }))).status).toBe(200);
    const viewer = await login('other@example.com', 'other-pass-1');
    // Viewers see who's who but not emails, invitations or sign-in times, and can't invite.
    const seen = (await (await call('/api/a/w/w1/members', {}, viewer)).json()) as { members: { email: string; lastLoginAt: string | null }[]; invites: unknown[] };
    expect(seen.members.find((m) => m.email === 'owner@example.com')).toBeUndefined();
    expect(seen.invites).toEqual([]);
    expect((await call('/api/a/w/w1/members/invite', json('POST', { email: 'x@example.com', role: 'owner' }), viewer)).status).toBe(403);
    expect((await call('/api/a/w/w1/members/u1', json('PATCH', { role: 'viewer' }), viewer)).status).toBe(403);
  });

  it('a wedding always keeps an owner; owners change roles and remove people; anyone can leave', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    expect((await call('/api/a/w/w1/members/u1', json('PATCH', { role: 'editor' }), owner)).status).toBe(409);
    expect((await call('/api/a/w/w1/members/u1', { method: 'DELETE' }, owner)).status).toBe(409);
    await t.db.prepare(`INSERT INTO membership (wedding_id, user_id, role) VALUES ('w1', 'u2', 'editor')`).run();
    expect((await call('/api/a/w/w1/members/u2', json('PATCH', { role: 'viewer' }), owner)).status).toBe(200);
    const other = await login('other@example.com', 'other-pass-1');
    expect((await call('/api/a/w/w1/members/u1', { method: 'DELETE' }, other)).status).toBe(403);
    expect((await call('/api/a/w/w1/members/u2', { method: 'DELETE' }, other)).status).toBe(200); // leaving
    expect((await call('/api/a/w/w1/members', {}, other)).status).toBe(404);
  });

  it('two owners stepping down at the same moment still leave the wedding an owner', async () => {
    await t.db.prepare(`INSERT INTO membership (wedding_id, user_id, role) VALUES ('w1', 'u2', 'owner')`).run();
    const owner = await login('owner@example.com', 'valley-2027');
    const other = await login('other@example.com', 'other-pass-1');
    // Each change to a membership waits until both have passed their checks, as when they arrive together.
    const db = t.db;
    const waiting: (() => void)[] = [];
    const together = () => new Promise<void>((go) => (waiting.push(go), waiting.length === 2 && waiting.forEach((f) => f())));
    env = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          const st = db.prepare(sql);
          if (!/^(UPDATE|DELETE FROM) membership/.test(sql)) return st;
          return { bind: (...a: unknown[]) => ({ run: async () => (await together(), st.bind(...a).run()) }) };
        },
        batch: (s: D1PreparedStatement[]) => db.batch(s),
      } as unknown as D1Database,
    };
    // The main account steps down to editor while the other owner leaves.
    const [a, b] = await Promise.all([call('/api/a/w/w1/members/u1', json('PATCH', { role: 'editor' }), owner), call('/api/a/w/w1/members/u2', { method: 'DELETE' }, other)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await db.prepare(`SELECT COUNT(*) AS n FROM membership WHERE wedding_id = 'w1' AND role = 'owner'`).first<{ n: number }>())!.n).toBe(1);
  });

  it('the main account steps down and the partner makes them an owner again (stress run seed 20270102, wedding 159); no one else can take it from them', async () => {
    await t.db.prepare(`UPDATE wedding SET content = json_object('mainAccount', 'u1') WHERE id = 'w1'`).run(); // as sign-up sets it
    const owner = await login('owner@example.com', 'valley-2027');
    const { link } = (await (await call('/api/a/w/w1/members/invite', json('POST', { email: 'partner@example.com', role: 'owner' }), owner)).json()) as { link: string };
    const partner = cookieOf(await call(`/api/a/invite/${new URL(link).searchParams.get('t')!}`, json('POST', { passcode: 'partner-pass-1', firstName: 'Sam' })));
    const { main } = (await (await call('/api/a/w/w1/members', {}, partner)).json()) as { main: string };
    const set = (role: string, cookie: string) => call(`/api/a/w/w1/members/${main}`, json('PATCH', { role }), cookie);
    expect((await set('editor', partner)).status).toBe(403);
    expect((await set('editor', owner)).status).toBe(200);
    expect((await set('owner', partner)).status).toBe(200);
    const list = (await (await call('/api/a/w/w1/members', {}, owner)).json()) as { you: { role: string; main: boolean } };
    expect(list.you).toMatchObject({ role: 'owner', main: true });
  });

  it('a join that fails part-way (the database busy) leaves the link working for the retry', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    const { link } = (await (await call('/api/a/w/w1/members/invite', json('POST', { email: 'planner@example.com', role: 'editor', relation: 'planner' }), owner)).json()) as { link: string };
    const token = new URL(link).searchParams.get('t')!;
    const db = t.db;
    let fail = true;
    // The batch that adds them to the wedding fails once, as when the database is busy.
    const joins = new WeakSet<object>();
    env = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          const st = db.prepare(sql);
          if (!sql.startsWith('INSERT INTO membership')) return st;
          return { bind: (...a: unknown[]) => { const b = st.bind(...a); joins.add(b); return b; } };
        },
        batch: async (s: D1PreparedStatement[]) => {
          if (fail && s.some((x) => joins.has(x))) {
            fail = false;
            throw new Error('D1_ERROR: database is locked');
          }
          return db.batch(s);
        },
      } as unknown as D1Database,
    };
    const first = await call(`/api/a/invite/${token}`, json('POST', { passcode: 'planner-pass-1', firstName: 'Robin' }));
    expect(first.status).toBeGreaterThanOrEqual(500);
    const again = await call(`/api/a/invite/${token}`, json('POST', { passcode: 'planner-pass-1', firstName: 'Robin' }));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ user: { email: 'planner@example.com' }, weddings: [{ id: 'w1', role: 'editor' }] });
    // ...and once joined, it's used.
    expect((await call(`/api/a/invite/${token}`, json('POST', { passcode: 'planner-pass-1', firstName: 'Robin' }))).status).toBe(410);
  });

  it('the main account (the first owner) keeps the plan and billing; a partner owner does everything else', async () => {
    const owner = await login('owner@example.com', 'valley-2027');
    const { link } = (await (await call('/api/a/w/w1/members/invite', json('POST', { email: 'partner@example.com', role: 'owner' }), owner)).json()) as { link: string };
    const token = new URL(link).searchParams.get('t')!;
    const joined = await call(`/api/a/invite/${token}`, json('POST', { passcode: 'partner-pass-1', firstName: 'Sam' }));
    expect(joined.status).toBe(200);
    const partner = cookieOf(joined); // their own sign-in
    const list = (await (await call('/api/a/w/w1/members', {}, partner)).json()) as { main: string; you: { main: boolean } };
    expect(list.main).toBe('u1');
    expect(list.you.main).toBe(false);
    // The partner can't remove or demote the main account, or change the plan.
    expect((await call('/api/a/w/w1/members/u1', { method: 'DELETE' }, partner)).status).toBe(403);
    expect((await call('/api/a/w/w1/members/u1', json('PATCH', { role: 'viewer' }), partner)).status).toBe(403);
    expect((await call('/api/a/w/w1/plan/request', json('POST', { plan: 'complete' }), partner)).status).toBe(403);
    // ...but can invite and manage everyone else.
    expect((await call('/api/a/w/w1/members/invite', json('POST', { email: 'planner@example.com', role: 'editor' }), partner)).status).toBe(200);
    // The main account can.
    expect((await call('/api/a/w/w1/plan/request', json('POST', { plan: 'complete' }), owner)).status).toBe(200);
  });

  it('a stranger or a made-up link learns nothing', async () => {
    expect((await call('/api/a/invite/not-a-real-token-at-all-000')).status).toBe(410);
    expect((await call('/api/a/w/w1/members')).status).toBe(401);
    const other = await login('other@example.com', 'other-pass-1');
    expect((await call('/api/a/w/w1/members', {}, other)).status).toBe(404);
  });
});
