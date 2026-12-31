import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import texts from '../../../seed/texts.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/** Admin → Guest pages: read and edit everything guests see. */
describe('guest pages API', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let cookie = '';
  let wid = '';
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (init: RequestInit = {}) => app.request(`/api/a/w/${wid}/pages`, { ...init, headers: { 'content-type': 'application/json', cookie, ...init.headers } }, env, ctx);
  const put = (body: unknown, version: number) => call({ method: 'PUT', body: JSON.stringify(body), headers: { 'If-Match': String(version) } });
  type Pages = { version: number; theme: string; events: { key: string }[]; invitation: Record<string, unknown>; guides: Record<string, { style: string; runsheet?: unknown[]; date?: string }>; texts: Record<string, string>; samples: { token: string; label: string; invited: string[] }[] };

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027'), texts });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    const res = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }, env, ctx);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    wid = ((await res.json()) as { weddings: { id: string }[] }).weddings[0]!.id;
  });
  afterEach(() => t.dispose());

  it('reads every page: invitation, a guide per event, every word, and guests to preview as', async () => {
    const p = (await (await call()).json()) as Pages;
    expect(p.events.map((e) => e.key)).toEqual(['wedding', '30th']);
    expect(p.guides.wedding!.style).toBe('reception');
    expect(p.guides['30th']!.style).toBe('dayout');
    expect(p.invitation).toMatchObject({ seal: 'Sandstone' });
    expect(Object.keys(p.texts).length).toBe(Object.keys(texts).length);
    expect(p.samples.length).toBe(22);
    expect(p.samples.find((s) => s.label.startsWith('Margaret Bloor'))!.invited).toEqual(expect.arrayContaining(['wedding', '30th']));
  });

  it('saves wording, guide and theme together; the guest pages show it straight away', async () => {
    const p = (await (await call()).json()) as Pages;
    const key = Object.keys(p.texts).find((k) => k.startsWith('inv.'))!;
    const guide = { ...p.guides.wedding!, date: 'Friday 19 November 2027' };
    const res = await put({ texts: { [key]: 'Our new words' }, guides: { wedding: guide }, theme: 'Bridgerton Blush', invitation: { rsvpBy: 'Reply by 1 July' } }, p.version);
    expect(res.status).toBe(200);
    const saved = (await res.json()) as Pages;
    expect(saved.version).toBe(p.version + 1);
    expect(saved.texts[key]).toBe('Our new words');
    expect(saved.theme).toBe('Bridgerton Blush');
    expect(saved.invitation).toMatchObject({ rsvpBy: 'Reply by 1 July', seal: 'Sandstone' }); // other settings kept

    const guest = (await (await app.request('/api/p/sophie-and-nicholas/invite', {}, env, ctx)).json()) as { texts: Record<string, string>; content: { rsvpBy: string }; wedding: { theme: string } };
    expect(guest.texts[key]).toBe('Our new words');
    expect(guest.content.rsvpBy).toBe('Reply by 1 July');
    expect(guest.wedding.theme).toBe('Bridgerton Blush');
  });

  it('two people editing: the second save is refused, not silently overwritten', async () => {
    const p = (await (await call()).json()) as Pages;
    expect((await put({ theme: 'Cream & Sage' }, p.version)).status).toBe(200);
    expect((await put({ theme: 'Bridgerton Blush' }, p.version)).status).toBe(409);
    expect((await call({ method: 'PUT', body: '{}' })).status).toBe(428);
  });

  it('the page’s own retry after a busy moment: the same save again is answered as saved, not "Updated elsewhere"', async () => {
    const p = (await (await call()).json()) as Pages;
    const body = { theme: 'Cream & Sage', invitation: { rsvpClose: '2027-01-15' }, names: { name1: 'Harriet', name2: 'Jean-Luc', monogram: '' } };
    expect((await put(body, p.version)).status).toBe(200);
    // The retry (same version as the first try): the save already stands.
    const again = await put(body, p.version);
    expect(again.status).toBe(200);
    expect(((await again.json()) as Pages).version).toBe(p.version + 1);
    // Anything different on the old version is still refused, and so is the same save two versions on.
    expect((await put({ ...body, theme: 'Forest Green' }, p.version)).status).toBe(409);
    expect((await put({ theme: 'Forest Green' }, p.version + 1)).status).toBe(200);
    expect((await put(body, p.version)).status).toBe(409);
  });

  it('busy just after the save went through: answered as saved (once), not a 503 and then "Updated elsewhere"', async () => {
    const p = (await (await call()).json()) as Pages;
    const real = env.DB;
    let tripped = false;
    // The database runs the save, then reports busy (as D1 sometimes does).
    // Methods keep their own object (D1's classes use private fields).
    const own = <T extends object>(o: T, k: PropertyKey) => {
      const v = Reflect.get(o, k) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(o) : v;
    };
    const trip = (bound: D1PreparedStatement) =>
      new Proxy(bound, {
        get: (b, k) =>
          k === 'run'
            ? async () => {
                await b.run();
                tripped = true;
                throw new Error('D1_ERROR: database is busy');
              }
            : own(b, k),
      });
    env = {
      ...env,
      DB: new Proxy(real, {
        get: (target, prop) =>
          prop !== 'prepare'
            ? own(target, prop)
            : (sql: string) => {
                const st = target.prepare(sql);
                if (tripped || !sql.startsWith('UPDATE wedding SET content')) return st;
                return new Proxy(st, { get: (s, k) => (k === 'bind' ? (...args: unknown[]) => trip(s.bind(...args)) : own(s, k)) });
              },
      }),
    };
    const res = await put({ theme: 'Forest Green' }, p.version);
    expect(tripped).toBe(true);
    expect(res.status).toBe(200);
    const saved = (await res.json()) as Pages;
    expect(saved.theme).toBe('Forest Green');
    expect(saved.version).toBe(p.version + 1);
    env = { ...env, DB: real };
    expect(((await (await call()).json()) as Pages).version).toBe(p.version + 1); // saved once, not twice
  });

  it('refuses bad input: unknown events, non-guest wording keys, broken guides', async () => {
    const p = (await (await call()).json()) as Pages;
    expect((await put({ guides: { brunch: { style: 'reception' } } }, p.version)).status).toBe(400);
    expect((await put({ texts: { 'admin.secret': 'x' } }, p.version)).status).toBe(400);
    // Sent as raw text: a JS object literal can't even hold a "__proto__" key.
    const raw = await call({ method: 'PUT', body: '{"texts":{"__proto__":"x"}}', headers: { 'If-Match': String(p.version) } });
    expect(raw.status).toBe(400);
    expect((await put({ guides: { wedding: { style: 'reception', runsheet: 'nope' } } }, p.version)).status).toBe(400);
    expect((await put({ texts: { 'inv.x': 'y'.repeat(5000) } }, p.version)).status).toBe(400);
    expect((await put({ nope: 1 }, p.version)).status).toBe(400);
  });

  it('needs a session and a writer role; viewers can look but not save', async () => {
    const saved = cookie;
    cookie = '';
    expect((await call()).status).toBe(401);
    cookie = saved;
    await t.db.prepare(`UPDATE membership SET role = 'viewer'`).run();
    const p = (await (await call()).json()) as Pages;
    expect((await put({ theme: 'Cream & Sage' }, p.version)).status).toBe(403);
  });

  // Iris's Job 54: the quick menu, the first guest extra.
  const guestInvite = async () => (await (await app.request('/api/p/sophie-and-nicholas/invite', {}, env, ctx)).json()) as { content: Record<string, unknown> };
  const stored = async () => JSON.parse((await t.db.prepare(`SELECT json_extract(content, '$.invitation') AS i FROM wedding WHERE id = ?`).bind(wid).first<{ i: string }>())!.i) as Record<string, unknown>;

  it('guest extras (Job 54): off unless exactly true; switched off, kept for the couple and left out for guests', async () => {
    let p = (await (await call()).json()) as Pages & { inviteExtrasAllowed: boolean };
    expect(p.inviteExtrasAllowed).toBe(true);
    expect(p.invitation.quickMenu).toBeUndefined();
    expect((await guestInvite()).content.quickMenu).toBeUndefined();
    // Only a boolean, and nothing else in it.
    expect((await put({ invitation: { quickMenu: { enabled: 'yes' } } }, p.version)).status).toBe(400);
    expect((await put({ invitation: { quickMenu: { enabled: true, links: [] } } }, p.version)).status).toBe(400);
    const on = await put({ invitation: { quickMenu: { enabled: true } } }, p.version);
    expect(on.status).toBe(200);
    p = (await on.json()) as typeof p;
    expect(p.invitation).toMatchObject({ quickMenu: { enabled: true }, seal: 'Sandstone' });
    expect((await guestInvite()).content.quickMenu).toEqual({ enabled: true });
    const off = await put({ invitation: { quickMenu: { enabled: false } } }, p.version);
    expect(((await off.json()) as Pages).invitation.quickMenu).toEqual({ enabled: false });
    expect((await guestInvite()).content).not.toHaveProperty('quickMenu');
  });

  for (const [how, set] of [
    ['its slug', (e: Env) => ({ ...e, PROTECTED_INVITE_SLUGS: 'other-wedding, sophie-and-nicholas' })],
    ['its wedding id', (e: Env) => ({ ...e, PROTECTED_INVITE_WEDDING_IDS: wid })],
  ] as const) {
    it(`the owner's own invitation (by ${how}) never gets them: none in its editor, a save switching one on refused, none to guests`, async () => {
      // Even one already in its record (stored before) is treated as off, and the record isn't rewritten.
      await t.db.prepare(`UPDATE wedding SET content = json_set(content, '$.invitation.quickMenu', json('{"enabled":true}')) WHERE id = ?`).bind(wid).run();
      env = set(env);
      const p = (await (await call()).json()) as Pages & { inviteExtrasAllowed: boolean };
      expect(p.inviteExtrasAllowed).toBe(false);
      expect(p.invitation).not.toHaveProperty('quickMenu');
      expect((await put({ invitation: { quickMenu: { enabled: true } } }, p.version)).status).toBe(403);
      // Other changes still save; nothing about the extras is written.
      const ok = await put({ invitation: { rsvpBy: 'Reply by 1 July', quickMenu: { enabled: false } } }, p.version);
      expect(ok.status).toBe(200);
      expect(await stored()).toMatchObject({ rsvpBy: 'Reply by 1 July', quickMenu: { enabled: true } });
      expect((await guestInvite()).content).not.toHaveProperty('quickMenu');
    });
  }
});
