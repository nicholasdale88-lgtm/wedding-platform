import { INV_SCOPES } from '@wp/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import texts from '../../../seed/texts.json';
import dynamicTexts from '../../../seed/texts.dynamic.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { sessionId } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { D1SmsStore } from '../src/db/smsStore';
import { publishSeating, testD1 } from './support/d1';
import { FakeProvider } from './support/fakes';

/** M2: the guest pages' API on the real seed. */
describe('guest API', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const get = (path: string) => app.request(`/api/p/sophie-and-nicholas${path}`, {}, env, ctx);
  const post = (path: string, body: unknown, ip = '9.9.9.9') =>
    app.request(`/api/p/sophie-and-nicholas${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }, env, ctx);
  const tokenOf = async (name: string) =>
    (await t.db.prepare(`SELECT i.token FROM invitation i JOIN person p ON p.invitation_id = i.id AND p.idx = 0 WHERE p.name = ?`).bind(name).first<{ token: string }>())!.token;
  type Payload = { events: { key: string }[]; texts: Record<string, string>; invitation: { invited: string[]; rsvp: Record<string, { attending: boolean; count: number; answers: Record<string, string> }>; people: { name: string }[] } | null; content: Record<string, unknown> };

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'o@example.com', ownerPassHash: 'x', texts: { ...texts, ...dynamicTexts } });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com' };
  });
  afterEach(() => t.dispose());

  it('without a link: both events, every word, no invitation', async () => {
    const p = (await (await get('/invite')).json()) as Payload;
    expect(p.events.map((e) => e.key)).toEqual(['wedding', '30th']);
    expect(p.invitation).toBeNull();
    expect(Object.keys(p.texts).length).toBe(Object.keys({ ...texts, ...dynamicTexts }).filter((k) => k.startsWith('inv.')).length);
    expect(Object.keys(p.texts).some((k) => k.startsWith('gd.'))).toBe(false); // only this page's words
    expect(p.content).toMatchObject({ rsvpBy: 'Kindly reply by 18 August 2027', seal: 'Sandstone' });
  });

  it('after replies close, a reply can no longer be changed online (guests are asked to email); a first late reply still counts', async () => {
    await t.db.prepare(`UPDATE wedding SET content = json_set(content, '$.invitation.rsvpClose', '2020-01-01', '$.invitation.rsvpEmail', 'us@example.com')`).run();
    const ella = await tokenOf('Ella Thompson'); // wedding only
    await t.db.prepare(`DELETE FROM rsvp WHERE invitation_id = (SELECT id FROM invitation WHERE token = ?)`).bind(ella).run();
    expect((await post('/rsvp', { token: ella, events: { wedding: { attending: true } } })).status).toBe(200); // first reply, late
    const again = await post('/rsvp', { token: ella, events: { wedding: { attending: false } } });
    expect(again.status).toBe(403);
    expect(((await again.json()) as { error: { message: string } }).error.message).toContain('us@example.com');
  });

  it('the save the date: names, the first event and the guest’s first name; opening it is not opening the invitation', async () => {
    const tok = await tokenOf('Ella Thompson');
    await t.db.prepare(`UPDATE invitation SET opened_at = NULL WHERE token = ?`).bind(tok).run();
    const r = (await (await get(`/save-the-date?g=${tok}`)).json()) as { guest: string; event: { key: string } | null; wedding: { name1: string } };
    expect(r.guest).toBe('Ella');
    expect(r.event!.key).toBe('wedding');
    const opened = await t.db.prepare(`SELECT opened_at FROM invitation WHERE token = ?`).bind(tok).first<{ opened_at: string | null }>();
    expect(opened!.opened_at).toBeNull();
  });

  it('the thank-you page: their words for everyone with a link; the photo buttons only once the couple says they are ready', async () => {
    const tok = await tokenOf('Ella Thompson');
    const set = (thanks: unknown, shared: boolean) =>
      t.db.prepare(`UPDATE wedding SET content = json_set(json_set(COALESCE(content, '{}'), '$.invitation.thanks', json(?)), '$.albumShared', json(?))`).bind(JSON.stringify(thanks), shared ? 'true' : 'false').run();
    await set({ heading: 'Thank you', message: 'What a day.', ready: false, gallery: 'https://example.com/gallery' }, true);
    type T = { guest: string; message: string; album: boolean; gallery: string; addPhotos: boolean };
    let r = (await (await get(`/thanks?g=${tok}`)).json()) as T;
    expect(r).toMatchObject({ guest: 'Ella', message: 'What a day.', album: false, gallery: '', addPhotos: true });
    await set({ heading: 'Thank you', message: 'What a day.', ready: true, gallery: 'https://example.com/gallery' }, true);
    r = (await (await get(`/thanks?g=${tok}`)).json()) as T;
    expect(r).toMatchObject({ album: true, gallery: 'https://example.com/gallery' });
  });

  it('a guest not invited to the 30th never receives its event or its wording (docs/09 §J)', async () => {
    const res = await get(`/invite?g=${await tokenOf('Ella Thompson')}`); // wedding only
    const p = (await res.json()) as Payload;
    expect(p.events.map((e) => e.key)).toEqual(['wedding']);
    expect(p.invitation!.invited).toEqual(['wedding']);
    const secondEventKeys = Object.entries(INV_SCOPES).filter(([, s]) => /bSecDisp|bFaqDisp|rideDisp|bDisp/.test(s)).map(([k]) => k);
    expect(secondEventKeys.length).toBeGreaterThan(20);
    for (const k of secondEventKeys) expect(p.texts[k]).toBeUndefined();
    expect(JSON.stringify(p)).not.toMatch(/horse riding|Horse Riding/i);
  });

  it('a guest invited to both gets everything, with their own reply', async () => {
    const p = (await (await get(`/invite?g=${await tokenOf('Margaret Bloor')}`)).json()) as Payload;
    expect(p.events.map((e) => e.key)).toEqual(['wedding', '30th']);
    expect(p.invitation!.people.map((x) => x.name)).toEqual(['Margaret Bloor', 'Peter Bloor']);
    expect(p.invitation!.rsvp['30th']).toMatchObject({ attending: true, answers: { ride: 'No, not riding' } });
  });

  it('opening the link records "opened" once; preview never does', async () => {
    const tok = await tokenOf('Ivy Scott');
    await get(`/invite?g=${tok}&preview=1`);
    const opened = () => t.db.prepare(`SELECT opened_at FROM invitation WHERE token = ?`).bind(tok).first<{ opened_at: string | null }>();
    expect((await opened())!.opened_at).toBeNull();
    await get(`/invite?g=${tok}`);
    const firstOpen = (await opened())!.opened_at;
    expect(firstOpen).not.toBeNull();
    await get(`/invite?g=${tok}`);
    expect((await opened())!.opened_at).toBe(firstOpen);
  });

  it("custom lists for the second event never reach a guest who isn't invited to it", async () => {
    const lists = { '11 FAQ#1': [{ q: 'Parking?', a: ['Yes'] }], '11 FAQ#5': [{ q: 'Second event question', a: ['Only for them'] }] };
    await t.db.prepare(`UPDATE wedding SET content = json_set(content, '$.invitation.lists', json(?))`).bind(JSON.stringify(lists)).run();
    const ella = (await (await get(`/invite?g=${await tokenOf('Ella Thompson')}`)).json()) as Payload; // wedding only
    expect(Object.keys((ella.content as { lists: object }).lists)).toEqual(['11 FAQ#1']);
    const both = (await (await get(`/invite?g=${await tokenOf('Margaret Bloor')}`)).json()) as Payload;
    expect(Object.keys((both.content as { lists: object }).lists).sort()).toEqual(['11 FAQ#1', '11 FAQ#5']);
  });

  it('a bad link still shows the invitation (with the name lookup)', async () => {
    const p = (await (await get('/invite?g=not-a-real-token-at-all')).json()) as Payload;
    expect(p.invitation).toBeNull();
    expect(p.events).toHaveLength(2);
  });

  it('finds an invitation by any name on it, ignoring case and spaces, without revealing its link', async () => {
    const res = await post('/find', { name: '  olivia   CHEN ' });
    expect(res.status).toBe(200);
    const body = await res.text();
    // A name is not a secret: finding one never returns the guest's link (it is texted to their mobile).
    expect(body).not.toMatch(/token|invitation|people/);
    expect(JSON.parse(body)).toMatchObject({ found: true });
    expect((await post('/find', { name: 'Nobody Here' })).status).toBe(404);
  });

  it('two guests with one name: each is texted their own link, never the other’s (nightly 2 January 2027)', async () => {
    const provider = new FakeProvider();
    const texting = createApp((e) => ({ store: new D1SmsStore(e.DB, e.PUBLIC_BASE_URL), provider, now: () => new Date(), uuid: () => crypto.randomUUID() }));
    const find = (name: string, ip: string) =>
      texting.request('/api/p/sophie-and-nicholas/find', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ name }) }, env, ctx);
    await t.db.prepare(`UPDATE wedding SET sms_sender = '+61400000999', sms_paused = 0`).run();
    const ella = await tokenOf('Ella Thompson');
    const other = await tokenOf('Margaret Bloor');
    await t.db.batch([
      t.db.prepare(`UPDATE invitation SET phone = '+61400000001', sms_optout = 0 WHERE token = ?`).bind(ella),
      t.db.prepare(`UPDATE invitation SET phone = '+61400000002', sms_optout = 0 WHERE token = ?`).bind(other),
      t.db.prepare(`UPDATE person SET name = 'Ella Thompson' WHERE idx = 0 AND invitation_id = (SELECT id FROM invitation WHERE token = ?)`).bind(other),
    ]);
    const res = await find('ella thompson', '9.9.1.1');
    expect(await res.json()).toEqual({ found: true, texted: true });
    const got = Object.fromEntries(provider.delivered.map((m) => [m.to, m.message]));
    expect(Object.keys(got).sort()).toEqual(['+61400000001', '+61400000002']);
    expect(got['+61400000001']).toContain(ella);
    expect(got['+61400000002']).toContain(other);
    // One of them replied STOP: only the other is texted.
    provider.delivered.length = 0;
    await t.db.prepare(`UPDATE invitation SET sms_optout = 1 WHERE token = ?`).bind(other).run();
    expect(await (await find('Ella Thompson', '9.9.1.2')).json()).toEqual({ found: true, texted: true });
    expect(provider.delivered.map((m) => m.to)).toEqual(['+61400000001']);
  });

  it('name lookups are rate limited', async () => {
    for (let i = 0; i < 10; i++) await post('/find', { name: 'x' }, '7.7.7.7');
    expect((await post('/find', { name: 'x' }, '7.7.7.7')).status).toBe(429);
  });

  it('RSVP: saves per event, clamps numbers, ignores events not invited to, attaches dietary', async () => {
    const tok = await tokenOf('Ella Thompson'); // wedding only, 1 seat
    const res = await post('/rsvp', { token: tok, events: { wedding: { attending: true }, '30th': { attending: true } }, count: 9, diet: 'Coeliac', message: 'Yay' });
    expect(res.status).toBe(200);
    const { invitation } = (await res.json()) as { invitation: { rsvp: Record<string, { attending: boolean; count: number }> } };
    expect(invitation.rsvp).toEqual({ wedding: { attending: true, count: 1, answers: {} } });
    const via = await t.db.prepare(`SELECT via FROM rsvp r JOIN invitation i ON i.id = r.invitation_id WHERE i.token = ?`).bind(tok).first<{ via: string }>();
    expect(via!.via).toBe('invitation');
  });

  it("a dietary note for two people reaches each person's own place card", async () => {
    const tok = await tokenOf('Margaret Bloor'); // Margaret and Peter
    await post('/rsvp', { token: tok, events: { wedding: { attending: true } }, diet: 'Margaret vegetarian, Peter coeliac' });
    const rows = await t.db.prepare(`SELECT p.name, p.diet FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.token = ? ORDER BY p.idx`).bind(tok).all();
    expect(rows.results).toEqual([
      { name: 'Margaret Bloor', diet: 'Vegetarian' },
      { name: 'Peter Bloor', diet: 'Coeliac' },
    ]);
    const guide = (await (await get(`/guide?g=${tok}&event=wedding`)).json()) as { guest: { people: { name: string; diet: string }[] } };
    expect(guide.guest.people.map((p) => p.diet)).toEqual(['Vegetarian', 'Coeliac']);
    // Editing the reply later shows the same split and keeps it.
    const again = (await (await get(`/invite?g=${tok}&preview=1`)).json()) as Payload;
    expect(again.invitation!.people.map((p) => (p as { diet?: string }).diet)).toEqual(['Vegetarian', 'Coeliac']);
  });

  it('declining everything clears dietary notes and meals; declining one of two keeps them', async () => {
    const tok = await tokenOf('Margaret Bloor'); // invited to both
    const diets = async () => (await t.db.prepare(`SELECT p.diet, p.meal_main FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.token = ? ORDER BY p.idx`).bind(tok).all()).results;
    await post('/rsvp', { token: tok, events: { wedding: { attending: true }, '30th': { attending: true } }, diet: 'Margaret vegetarian' });
    await t.db.prepare(`UPDATE person SET meal_main = 'Risotto' WHERE name = 'Margaret Bloor'`).run();
    await post('/rsvp', { token: tok, events: { wedding: { attending: false }, '30th': { attending: true } } });
    expect((await diets())[0]).toEqual({ diet: 'Vegetarian', meal_main: 'Risotto' }); // still coming to the 30th
    await post('/rsvp', { token: tok, events: { wedding: { attending: false }, '30th': { attending: false } } });
    expect(await diets()).toEqual([{ diet: '', meal_main: '' }, { diet: '', meal_main: '' }]); // not coming to anything
  });

  it('changing a reply moves the reply time (thank-you); repeating the same answer does not', async () => {
    const tok = await tokenOf('Ivy Scott');
    const at = () => t.db.prepare(`SELECT r.updated_at FROM rsvp r JOIN invitation i ON i.id = r.invitation_id JOIN event e ON e.id = r.event_id WHERE i.token = ? AND e.key = 'wedding'`).bind(tok).first<{ updated_at: string }>();
    await post('/rsvp', { token: tok, events: { wedding: { attending: true }, '30th': { attending: false } } });
    const first = (await at())!.updated_at;
    await new Promise((r) => setTimeout(r, 5));
    await post('/rsvp', { token: tok, events: { wedding: { attending: true }, '30th': { attending: false } }, message: 'Note added' });
    expect((await at())!.updated_at).toBe(first);
    await new Promise((r) => setTimeout(r, 5));
    await post('/rsvp', { token: tok, events: { wedding: { attending: false }, '30th': { attending: false } } });
    expect((await at())!.updated_at).not.toBe(first);
  });

  it('rejects an unknown token and malformed bodies', async () => {
    expect((await post('/rsvp', { token: 'a'.repeat(22), events: { wedding: { attending: true } } })).status).toBe(404);
    expect((await post('/rsvp', { token: 'short', events: {} })).status).toBe(400);
    expect((await post('/rsvp', { nope: 1 })).status).toBe(400);
  });

  type Guide = {
    event: { key: string };
    guide: { style: string; faq?: unknown[]; bring?: string[] };
    texts: Record<string, string>;
    guest: { people: { name: string; tableId: string | null }[]; answers: Record<string, string> };
    seating: { tables: { id: string }[] } | null;
    mates: Record<string, string[]>;
    photoUrl: string;
    weather: unknown;
  };

  it('night-before guide: needs their own link, and only for an event they are invited to', async () => {
    expect((await get('/guide')).status).toBe(404);
    expect((await get(`/guide?g=${'a'.repeat(22)}`)).status).toBe(404);
    const ella = await tokenOf('Ella Thompson'); // wedding only
    expect((await get(`/guide?g=${ella}&event=30th`)).status).toBe(404);
    const p = (await (await get(`/guide?g=${ella}`)).json()) as Guide;
    expect(p.event.key).toBe('wedding');
    expect(p.guide.style).toBe('reception');
    expect(p.guide.faq!.length).toBeGreaterThan(3);
    expect(Object.keys(p.texts).length).toBeGreaterThan(30);
    expect(Object.keys(p.texts).every((k) => k.startsWith('gd.'))).toBe(true);
    expect(p.photoUrl).toBe(`https://example.com/w/sophie-and-nicholas/photos/wedding?g=${ella}`); // the wedding's own album
    expect(p.weather).toBeNull(); // more than two weeks out: no forecast, never a made-up one
  });

  it('a shared preview link opens the night-before page with a stand-in guest, only while sharing is on', async () => {
    const code = 'Zx8_secret-preview-code-1';
    expect((await get(`/guide?preview=1&event=wedding&share=${code}`)).status).toBe(404); // sharing off
    await t.db.prepare(`UPDATE wedding SET content = json_set(content, '$.previewShare', ?)`).bind(code).run();
    const ok = await get(`/guide?preview=1&event=30th&share=${code}`);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { guest: { people: { name: string }[] } }).guest.people[0]!.name).toBe('Your guest');
    expect((await get(`/guide?preview=1&event=wedding&share=wrong-code-wrong-code-1`)).status).toBe(404);
    expect((await get(`/guide?event=wedding&share=${code}`)).status).toBe(404); // only as a preview
  });

  it('night-before guide preview: the signed-in couple sees every guide with a stand-in guest; nobody else does', async () => {
    const secret = 'test-secret-for-sessions-000000';
    env.SESSION_SECRET = secret;
    const owner = (await t.db.prepare(`SELECT user_id FROM membership LIMIT 1`).first<{ user_id: string }>())!.user_id;
    await t.db
      .prepare(`INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)`)
      .bind(await sessionId('couple-session', secret), owner, '2099-01-01T00:00:00.000Z')
      .run();
    const as = (path: string, cookie: string) => app.request(`/api/p/sophie-and-nicholas${path}`, { headers: { cookie } }, env, ctx);
    expect((await get('/guide?preview=1&event=wedding')).status).toBe(404); // signed out
    expect((await as('/guide?preview=1&event=wedding', 'wp_session=someone-else')).status).toBe(404);
    expect((await as('/guide?event=wedding', 'wp_session=couple-session')).status).toBe(404); // only when previewing
    for (const [event, style] of [['wedding', 'reception'], ['30th', 'dayout']] as const) {
      const p = (await (await as(`/guide?preview=1&event=${event}`, 'wp_session=couple-session')).json()) as Guide & { guest: { people: { name: string }[] } };
      expect(p.event.key).toBe(event);
      expect(p.guide.style).toBe(style);
      expect(p.guest.people.map((x) => x.name)).toEqual(['Your guest']);
    }
  });

  it('guide seating: their tables, and names of only their own table mates', async () => {
    const before = (await (await get(`/guide?g=${await tokenOf('Margaret Bloor')}&event=wedding`)).json()) as Guide;
    expect(before.seating).toBeNull(); // nothing for guests until the couple publishes
    await publishSeating(t.db);
    const p = (await (await get(`/guide?g=${await tokenOf('Margaret Bloor')}&event=wedding`)).json()) as Guide;
    const mine = new Set(p.guest.people.map((x) => x.tableId).filter(Boolean));
    expect(p.seating!.tables.length).toBeGreaterThan(1);
    for (const id of Object.keys(p.mates)) expect(mine.has(id)).toBe(true);
    const all = Object.values(p.mates).flat();
    expect(all).not.toContain('Margaret Bloor');
    expect(all).not.toContain('Peter Bloor');
  });

  it('the 30th guide is the day-out design, with their own answer', async () => {
    const p = (await (await get(`/guide?g=${await tokenOf('Margaret Bloor')}&event=30th`)).json()) as Guide;
    expect(p.guide.style).toBe('dayout');
    expect(p.guide.bring!.length).toBeGreaterThan(3);
    expect(p.guest.answers).toEqual({ ride: 'No, not riding' });
    expect(Object.keys(p.texts).every((k) => k.startsWith('g30.'))).toBe(true);
  });

  describe('photos', () => {
    const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
    const put = (tok: string, body: BodyInit, byHeader = '') =>
      app.request(`/api/p/sophie-and-nicholas/photos?g=${tok}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg', 'X-Photo-By': byHeader }, body }, env, ctx);
    let saved: Map<string, { bytes: number; type?: string }>;
    beforeEach(() => {
      saved = new Map();
      env.MEDIA = {
        put: async (k: string, v: Uint8Array, o?: { httpMetadata?: { contentType?: string } }) => void saved.set(k, { bytes: v.byteLength, type: o?.httpMetadata?.contentType }),
      } as unknown as R2Bucket;
    });

    it('page info: their name, and closed without storage or a link', async () => {
      const tok = await tokenOf('Ivy Scott');
      expect(await (await get(`/photos?g=${tok}`)).json()).toMatchObject({ name: 'Ivy Scott', linked: true, open: true });
      expect(await (await get('/photos')).json()).toMatchObject({ name: '', open: false });
      delete env.MEDIA;
      expect(await (await get(`/photos?g=${tok}`)).json()).toMatchObject({ open: false });
      expect((await put(tok, JPEG)).status).toBe(503);
    });

    it('stores a real photo privately, under that wedding, with who sent it', async () => {
      const tok = await tokenOf('Ivy Scott');
      const res = await put(tok, JPEG, encodeURIComponent('Ivy S ✨'));
      expect(res.status).toBe(200);
      const [key, obj] = [...saved.entries()][0]!;
      expect(key).toMatch(/^w\/[^/]+\/photos\/[0-9a-f]{40}\.jpg$/); // named by its content: the same photo twice is kept once
      expect(obj).toEqual({ bytes: JPEG.byteLength, type: 'image/jpeg' });
      const row = await t.db.prepare(`SELECT kind, uploaded_by, bytes FROM media`).first();
      expect(row).toEqual({ kind: 'photo', uploaded_by: 'Ivy S ✨', bytes: JPEG.byteLength });
    });

    it('refuses anything that is not a photo, whatever it claims, and needs a real link', async () => {
      const tok = await tokenOf('Ivy Scott');
      expect((await put(tok, new TextEncoder().encode('<script>alert(1)</script>'))).status).toBe(415);
      expect((await put(tok, new Uint8Array([0x4d, 0x5a, 0x90, 0]))).status).toBe(415); // a Windows program
      expect((await put('a'.repeat(22), JPEG)).status).toBe(404);
      expect((await put(tok, JPEG, '%E0%A4%A')).status).toBe(200); // garbled name: photo kept, name dropped
      expect(saved.size).toBe(1);
    });
  });

  it('an unknown wedding is a friendly 404', async () => {
    const res = await app.request('/api/p/no-such-wedding/invite', {}, env, ctx);
    expect(res.status).toBe(404);
  });
});
