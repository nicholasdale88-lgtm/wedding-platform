import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import seedSql from '../migrations/0061_venues_seed.sql?raw';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { sendEmail } from '../src/lib/email';
import { emailHashOf, keyOf, webKeyOf } from '../src/lib/venues';
import { buildSeed } from '../src/seed/build';
import { expireSpecials, sydneyToday } from '../src/lib/specials';
import { runExpoDigests } from '../src/routes/expos';
import { testD1 } from './support/d1';

/**
 * send-12 (build-specs-02 Jobs 10 and 14): the venue seed (unclaimed, idempotent), the shared venue list and the
 * vendor tag picker, venues joining (a basic claim instead of a duplicate), the company hiding a venue, and the
 * remove-me list (never emailed, listings hidden).
 */
describe('venues', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}, cookie = '', ip = '1.1.1.1') =>
    app.request(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip, ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
  const json = <T>(r: Response) => r.json() as Promise<T>;
  const base = { regions: [], contactName: 'Jo', phone: '', website: '', instagram: '', about: '', priceFrom: 0, photos: [], passcode: 'long-enough-1', company: '' };
  let ip = 0;
  /** A vendor joins and is approved (as the company portal's Approve does). */
  const join = async (f: Record<string, unknown>) => {
    const res = await call('/directory/join', { method: 'POST', body: JSON.stringify({ ...base, ...f }) }, '', `9.0.${++ip}.1`);
    if (res.status === 200) {
      await t.db.prepare(`UPDATE vendor_listing SET approved_at = '2026-11-30T00:00:00.000Z' WHERE email = ?`).bind(f.email).run();
    }
    return res;
  };
  const owner = async () => cookieOf(await call('/a/auth/login', { method: 'POST', body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }, '', '8.0.0.9'));
  const applySeed = async () => {
    for (const stmt of seedSql.split(/;\n/).map((x) => x.replace(/^--[^\n]*\n?/gm, '').trim()).filter(Boolean)) await t.db.prepare(stmt).run();
  };
  const count = async (where = '1') => (await t.db.prepare(`SELECT COUNT(*) AS n FROM venues WHERE ${where}`).first<{ n: number }>())!.n;
  /** A seeded-like unclaimed venue (as the seed writes them). */
  const seedOne = async (v: { id: string; name: string; suburb?: string; state: string; region?: string; email?: string; website?: string }) =>
    t.db
      .prepare(
        `INSERT INTO venues (id, name, name_key, suburb, suburb_key, state, region, website, web_key, email_hash, visibility, slug, source, source_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'public', ?, 'seed:test', '2026-11-30', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z')`,
      )
      .bind(v.id, v.name, keyOf(v.name), v.suburb ?? '', keyOf(v.suburb), v.state, v.region ?? '', v.website ?? '', webKeyOf(v.website), await emailHashOf(v.email), v.id)
      .run();

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', SUPER_ADMINS: 'owner@example.com' };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    return t.dispose();
  });

  it('the seed: 1,599 unclaimed public venues from 1,603 rows, no email addresses, each with a source and date; run again it adds nothing', async () => {
    expect(seedSql).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // hashes only, never an address
    await applySeed();
    expect(await count()).toBe(1599);
    expect(await count(`listing_id IS NULL AND visibility = 'public' AND hidden_at IS NULL`)).toBe(1599);
    expect(await count(`source NOT LIKE 'seed:%' OR source_date <> '2026-11-30' OR source_url = ''`)).toBe(0);
    expect(await count(`email_hash <> ''`)).toBe(363);
    // The same venue listed twice in the research (Collits' Inn, with and without its suburb) is one row.
    expect(await count(`name_key = 'collits inn'`)).toBe(1);
    await applySeed();
    expect(await count()).toBe(1599);
  });

  it('the shared list: "Larkwood Estate, Lovedale" added twice is one row; search ignores case and never shows a private or hidden venue', async () => {
    const res = await join({ name: 'Wildflower Studio', category: 'florist', region: 'hunter-valley', email: 'jess@wildflower.example' });
    expect(res.status).toBe(200);
    const vendor = cookieOf(res);
    const add = (body: Record<string, unknown>) => call('/a/vendor/venues', { method: 'POST', body: JSON.stringify(body) }, vendor);
    expect((await add({ name: 'Larkwood Estate', suburb: 'Lovedale', region: 'hunter-valley' })).status).toBe(200);
    expect((await add({ name: 'larkwood  estate', suburb: 'LOVEDALE', list: 'worked' })).status).toBe(200);
    expect(await count(`name_key = 'larkwood estate'`)).toBe(1);
    const mine = await json<{ worked: { name: string }[]; interests: unknown[] }>(await call('/a/vendor/venues', {}, vendor));
    expect(mine.worked.map((v) => v.name)).toEqual(['Larkwood Estate']);
    // A couple's private venue (Job 12) and a hidden one never show in search.
    await t.db
      .prepare(`INSERT INTO venues (id, name, name_key, suburb, suburb_key, state, visibility, wedding_id, created_at, updated_at) VALUES ('p1', 'Larkwood Back Paddock', 'larkwood back paddock', 'Lovedale', 'lovedale', 'NSW', 'private', 'w1', '2026-11-30', '2026-11-30')`)
      .run();
    await seedOne({ id: 'h1', name: 'Larkwood Hall', suburb: 'Lovedale', state: 'NSW' });
    await t.db.prepare(`UPDATE venues SET hidden_at = '2026-11-30' WHERE id = 'h1'`).run();
    const hits = await json<{ results: { name: string }[] }>(await call('/directory/venues?q=LARKWOOD'));
    expect(hits.results.map((h) => h.name)).toEqual(['Larkwood Estate']);
    // On the worked-at list, it can't also be on the would-like-to list; worked-at takes it off that list.
    const id = (await json<{ results: { id: string }[] }>(await call('/directory/venues?q=larkwood'))).results[0]!.id;
    expect((await add({ venueId: id, list: 'interest' })).status).toBe(409);
  });

  it('a venue joins as Venues: it claims its unclaimed seeded row (by email), no second row, no travel regions; a florist who tagged it shows on its page', async () => {
    await seedOne({ id: 'vs_larkwood', name: 'Larkwood Estate', suburb: 'Lovedale', state: 'NSW', region: 'hunter-valley', email: 'Events@Larkwood.example' });
    // A florist tags it first (it's in the shared list, unclaimed).
    const florist = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'hunter-valley', email: 'jess@wildflower.example' }));
    expect((await call('/a/vendor/venues', { method: 'POST', body: JSON.stringify({ venueId: 'vs_larkwood' }) }, florist)).status).toBe(200);
    const res = await join({ name: 'Larkwood', category: 'venue', region: 'hunter-valley', regions: ['sydney'], suburb: 'Lovedale', address: '1 Wine Country Dr', capacityReception: 180, email: 'events@larkwood.example' });
    expect(res.status).toBe(200);
    const body = await json<{ slug: string; venue: { id: string; matched: string } }>(res);
    expect(body.venue).toMatchObject({ id: 'vs_larkwood', matched: 'email' });
    expect(await count()).toBe(1);
    const l = await t.db.prepare(`SELECT id, regions, capacity_reception, suburb FROM vendor_listing WHERE slug = ?`).bind(body.slug).first<{ id: string; regions: string; capacity_reception: number; suburb: string }>();
    expect(l).toMatchObject({ regions: '[]', capacity_reception: 180, suburb: 'Lovedale' });
    expect((await t.db.prepare(`SELECT listing_id, claimed_by FROM venues WHERE id = 'vs_larkwood'`).first())).toEqual({ listing_id: l!.id, claimed_by: 'email' });
    const page = await json<{ workedHere: { name: string }[]; happyHere: unknown[]; capacityReception: number }>(await call(`/directory/v/${body.slug}`));
    expect(page.workedHere.map((v) => v.name)).toEqual(['Wildflower Studio']);
    expect(page.happyHere).toEqual([]);
    expect(page.capacityReception).toBe(180);
    // Claimed: the next venue that matches it by name doesn't get it.
    const again = await join({ name: 'Larkwood Estate', category: 'venue', region: 'hunter-valley', suburb: 'Lovedale', email: 'someone@else.example' });
    expect(again.status).toBe(409);
    expect(await count()).toBe(1);
  });

  it('a basic claim by name in the same state (the seed has no suburb), by ABN, by website; a venue with no match makes its own row', async () => {
    await seedOne({ id: 'vs_abbey', name: 'The Abbey', state: 'NSW' });
    await seedOne({ id: 'vs_web', name: 'Bayview House', suburb: 'Mosman', state: 'NSW', website: 'https://www.bayview.example/weddings' });
    await seedOne({ id: 'vs_vic', name: 'Riverbend', suburb: 'Warrandyte', state: 'VIC' });
    const by = async (f: Record<string, unknown>) => (await json<{ venue?: { id: string; matched: string } }>(await join({ category: 'venue', ...f }))).venue;
    expect(await by({ name: 'Abbey', region: 'sydney', suburb: 'Annandale', email: 'a@abbey.example' })).toMatchObject({ id: 'vs_abbey', matched: 'name' });
    expect(await by({ name: 'Bayview Weddings', region: 'sydney', website: 'https://bayview.example', email: 'b@bayview.example' })).toMatchObject({ id: 'vs_web', matched: 'website' });
    // Riverbend in another state isn't this one: a new row.
    const nsw = await by({ name: 'Riverbend', region: 'south-coast', suburb: 'Moruya', email: 'r@riverbend.example', abn: '51 824 753 556' });
    expect(nsw?.id).not.toBe('vs_vic');
    expect(nsw?.matched).toBe('created');
    expect(await count()).toBe(4);
    expect((await t.db.prepare(`SELECT abn FROM venues WHERE id = ?`).bind(nsw!.id).first<{ abn: string }>())!.abn).toBe('51824753556');
  });

  it('the company hides a venue (and shows it again: never deleted); the remove-me list hides its venues and listings and they are never emailed', async () => {
    await seedOne({ id: 'vs_one', name: 'Gunners Barracks', suburb: 'Mosman', state: 'NSW', email: 'events@gunners.example' });
    const boss = await owner();
    const hide = (hidden: boolean) => call('/a/company/venues/vs_one', { method: 'PUT', body: JSON.stringify({ hidden, reason: 'Closed' }) }, boss);
    expect((await hide(true)).status).toBe(200);
    expect((await json<{ results: unknown[] }>(await call('/directory/venues?q=gunners'))).results).toHaveLength(0);
    const list = await json<{ counts: { total: number; hidden: number } }>(await call('/a/company/venues?show=hidden', {}, boss));
    expect(list.counts).toMatchObject({ total: 1, hidden: 1 });
    expect((await hide(false)).status).toBe(200);
    expect((await json<{ results: unknown[] }>(await call('/directory/venues?q=gunners'))).results).toHaveLength(1);
    // Not the company: no.
    const florist = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'sydney', email: 'jess@wildflower.example' }));
    expect((await call('/a/company/venues/vs_one', { method: 'PUT', body: JSON.stringify({ hidden: true }) }, florist)).status).toBeGreaterThanOrEqual(401);
    // Remove me: the venue (matched by its hashed email) and the listing are hidden; nothing is emailed to them.
    for (const email of ['EVENTS@gunners.example', 'jess@wildflower.example']) {
      const r = await call('/a/company/suppression', { method: 'POST', body: JSON.stringify({ email }) }, boss);
      expect(r.status).toBe(200);
    }
    expect(await count(`hidden_at IS NOT NULL`)).toBe(1);
    expect((await t.db.prepare(`SELECT hidden FROM vendor_listing WHERE email = 'jess@wildflower.example'`).first<{ hidden: number }>())!.hidden).toBe(1);
    expect((await json<{ entries: { email: string }[] }>(await call('/a/company/suppression', {}, boss))).entries.map((e) => e.email).sort()).toEqual(['events@gunners.example', 'jess@wildflower.example']);
    const sent = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', sent);
    const mailEnv = { ...env, RESEND_API_KEY: 're_test', EMAIL_FROM: 'The Yes List <hello@example.com>' } as Env;
    expect(await sendEmail(mailEnv, { to: 'Jess@Wildflower.example', subject: 'Hi', text: 'Hi', html: '<p>Hi</p>' })).toBe(false);
    expect(sent).not.toHaveBeenCalled();
    expect(await sendEmail(mailEnv, { to: 'someone@else.example', subject: 'Hi', text: 'Hi', html: '<p>Hi</p>' })).toBe(true);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('venue portfolios switched off: the picker and its APIs are hidden; the rows stay', async () => {
    await seedOne({ id: 'vs_one', name: 'Gunners Barracks', suburb: 'Mosman', state: 'NSW' });
    await t.db.prepare(`INSERT OR REPLACE INTO platform_setting (key, value, updated_at) VALUES ('site', '{"venuePortfolio":false}', '2026-11-30')`).run();
    expect((await call('/directory/venues?q=gunners')).status).toBe(404);
    const florist = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'sydney', email: 'jess@wildflower.example' }));
    expect((await call('/a/vendor/venues', {}, florist)).status).toBe(404);
    expect(await count()).toBe(1);
  });

  it('Job 17: on Plan → Vendors, who has worked at their venue, then who is happy to work there (never hidden by distance), then the rest by distance', async () => {
    // Their venue (the seed's: The Lookout, Glenworth Valley) is in the shared list.
    await seedOne({ id: 'vs_lookout', name: 'The Lookout', suburb: 'Glenworth Valley', state: 'NSW', region: 'central-coast' });
    const tag = async (cookie: string, list: 'worked' | 'interest') => expect((await call('/a/vendor/venues', { method: 'POST', body: JSON.stringify({ venueId: 'vs_lookout', list }) }, cookie)).status).toBe(200);
    const a = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    const b = cookieOf(await join({ name: 'Far Petals', category: 'florist', region: 'perth', email: 'far@petals.example' }));
    await join({ name: 'Near Blooms', category: 'florist', region: 'central-coast', email: 'near@blooms.example' });
    await tag(a, 'worked');
    await tag(b, 'interest');
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    type Hit = { name: string; km: number };
    const search = async () => json<{ worked: Hit[]; happy: Hit[]; listed: Hit[] }>(await call(`/a/w/${wid}/planner/vendors/search?category=florist&km=25&map=0`, {}, boss));
    const r = await search();
    expect(r.worked.map((h) => h.name)).toEqual(['Wildflower Studio']);
    expect(r.happy.map((h) => h.name)).toEqual(['Far Petals']);
    expect(r.happy[0]!.km).toBeGreaterThan(1000); // far away, still shown
    expect(r.listed.map((h) => h.name)).toEqual(['Near Blooms']); // neither of the tagged ones twice
    // Far Petals then works there: up into the first group, off "happy to".
    await tag(b, 'worked');
    const again = await search();
    expect(again.worked.map((h) => h.name).sort()).toEqual(['Far Petals', 'Wildflower Studio']);
    expect(again.happy).toEqual([]);
  });

  it('Job 18: a couple asks a listed vendor from their plan (prefilled), it lands in Enquiries with a link by email, both reply in the app; a fourth request that day is refused, a double tap is one', async () => {
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    const pre = await json<{ couple: string; date: string; guests: number; venue: string; includes: Record<string, string[]> }>(await call(`/a/w/${wid}/requests/prefill`, {}, boss));
    expect(pre.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(pre.venue).toBe('The Lookout, Glenworth Valley');
    expect(pre.includes.florist).toContain('Bridal bouquet');
    const sent = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', sent);
    env = { ...env, RESEND_API_KEY: 're_test', EMAIL_FROM: 'The Yes List <hello@example.com>' } as Env;
    const ask = (message: string) =>
      call(`/a/w/${wid}/requests`, { method: 'POST', body: JSON.stringify({ slug: 'wildflower-studio', kind: 'quote', date: pre.date, guests: pre.guests, venue: pre.venue, includes: ['Bridal bouquet'], message }) }, boss);
    const first = await ask('Garden-style, please.');
    expect(first.status).toBe(200);
    const { id } = await json<{ id: string }>(first);
    // A second tap: the same request, not a second one.
    expect((await json<{ id: string }>(await ask('Garden-style, please.'))).id).toBe(id);
    // The vendor's business email: a short summary and a button to that lead.
    const mail = JSON.stringify((sent.mock.calls as unknown as [string, RequestInit][]).map(([, init]) => init?.body ?? ''));
    expect(mail).toContain(`/vendors/me?tab=enquiries&lead=${id}`);
    // In Enquiries: a quote request from the couple's plan, with their venue and what they'd like.
    const mine = await json<{ enquiries: { id: string; kind: string; venue: string; includes: string[]; couple: boolean; stage: string }[] }>(await call('/a/vendor', {}, jess));
    expect(mine.enquiries).toHaveLength(1);
    expect(mine.enquiries[0]).toMatchObject({ id, kind: 'quote', venue: 'The Lookout, Glenworth Valley', includes: ['Bridal bouquet'], couple: true, stage: 'new' });
    // They reply in the app; the couple sees it and answers.
    expect((await call(`/a/vendor/enquiries/${id}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Free that day! Sending a quote.' }) }, jess)).status).toBe(200);
    const theirs = await json<{ requests: { id: string; vendor: string; thread: { from: string; body: string }[] }[] }>(await call(`/a/w/${wid}/requests`, {}, boss));
    expect(theirs.requests[0]).toMatchObject({ id, vendor: 'Wildflower Studio', thread: [{ from: 'vendor', body: 'Free that day! Sending a quote.' }] });
    expect((await call(`/a/w/${wid}/requests/${id}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Wonderful, thank you.' }) }, boss)).status).toBe(200);
    const thread = await json<{ thread: { from: string }[] }>(await call(`/a/vendor/enquiries/${id}/messages`, {}, jess));
    expect(thread.thread.map((m) => m.from)).toEqual(['vendor', 'couple']);
    // On their plan, asked.
    const plan = await json<{ data: { list: { name: string; status: string; dirId: string }[] } }>(await call(`/a/w/${wid}/planner/doc/vendors`, {}, boss));
    expect(plan.data.list.find((v) => v.name === 'Wildflower Studio')).toMatchObject({ status: 'requested' });
    // Three a day to the same vendor; a fourth is refused plainly.
    expect((await ask('Also a call back?')).status).toBe(200);
    expect((await ask('And a consult?')).status).toBe(200);
    const fourth = await ask('One more thing.');
    expect(fourth.status).toBe(429);
    expect((await json<{ error: { message: string } }>(fourth)).error.message).toMatch(/three requests today/);
    // Not their wedding: no.
    expect((await call(`/a/w/${wid}/requests`, {}, jess)).status).toBe(404);
  });

  it("Job 19: the lead's stages, quote, deposit and follow-up; Booked marks the vendor booked on the couple's plan (and tells them), Lost reverses it; nothing is charged", async () => {
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    const { id } = await json<{ id: string }>(await call(`/a/w/${wid}/requests`, { method: 'POST', body: JSON.stringify({ slug: 'wildflower-studio', kind: 'quote', message: 'Garden style' }) }, boss));
    const lead = async () => (await json<{ enquiries: { id: string; stage: string; quoteAmount: number; depositAmount: number; followUpOn: string }[] }>(await call('/a/vendor', {}, jess))).enquiries.find((e) => e.id === id)!;
    expect((await lead()).stage).toBe('new');
    const put = (b: Record<string, unknown>) => call(`/a/vendor/enquiries/${id}`, { method: 'PUT', body: JSON.stringify(b) }, jess);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect((await put({ stage: 'quoted', quoteAmount: 4200, depositAmount: 800, followUpOn: tomorrow })).status).toBe(200);
    expect(await lead()).toMatchObject({ stage: 'quoted', quoteAmount: 4200, depositAmount: 800, followUpOn: tomorrow });
    expect((await put({ stage: 'replied' })).status).toBe(400); // the old stage name is gone
    const plan = async () => (await json<{ data: { list: { dirId: string; status: string; quote: number; deposit: number }[] } }>(await call(`/a/w/${wid}/planner/doc/vendors`, {}, boss))).data.list.find((v) => v.dirId.startsWith('v:'))!;
    expect((await plan()).status).toBe('requested');
    // Booked: booked on their plan, with the quote and deposit; a note in their thread.
    expect((await put({ stage: 'booked' })).status).toBe(200);
    expect(await plan()).toMatchObject({ status: 'booked', quote: 4200, deposit: 800 });
    const thread = async () => (await json<{ requests: { thread: { body: string }[] }[] }>(await call(`/a/w/${wid}/requests`, {}, boss))).requests[0]!.thread.map((m) => m.body);
    expect((await thread()).at(-1)).toMatch(/has you down as booked/);
    // Deposit paid is still booked (no second note); Lost reverses it.
    expect((await put({ stage: 'deposit' })).status).toBe(200);
    expect((await thread()).length).toBe(1);
    expect((await put({ stage: 'lost' })).status).toBe(200);
    expect((await plan()).status).toBe('quoted');
    expect((await thread()).at(-1)).toMatch(/no longer has you down as booked/);
    // A visitor's enquiry (no wedding) only moves the vendor's pipeline.
    expect((await call('/directory/v/wildflower-studio/enquire', { method: 'POST', body: JSON.stringify({ name: 'Ava', email: 'ava@example.com', phone: '', message: 'Free in May?', company: '' }) }, '', '7.7.7.7')).status).toBe(200);
    const visitor = (await json<{ enquiries: { id: string; name: string }[] }>(await call('/a/vendor', {}, jess))).enquiries.find((e) => e.name === 'Ava')!;
    expect((await call(`/a/vendor/enquiries/${visitor.id}`, { method: 'PUT', body: JSON.stringify({ stage: 'booked' }) }, jess)).status).toBe(200);
  });

  it('Job 20: specials are free and plain (no was-price or hurry), three at most, a Special tag for couples, Request this offer attaches it; past its end it hides (query and cron), every change audited', async () => {
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    const today = sydneyToday();
    const inDays = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const add = (over: Record<string, unknown> = {}) =>
      call('/a/vendor/specials', { method: 'POST', body: JSON.stringify({ title: 'Midweek flowers at Larkwood', inclusions: 'Bouquet, buttonholes and two arrangements', validFrom: today, validTo: inDays(30), applies: { midweek: true }, terms: 'Weddings Monday to Thursday.', ...over }) }, jess);
    // ACCC-safe: no was-price, no hurry.
    expect((await add({ title: 'Was $900 now $600' })).status).toBe(400);
    expect((await add({ inclusions: 'Hurry, only 3 left!' })).status).toBe(400);
    const first = await json<{ special: { id: string; status: string } }>(await add());
    expect(first.special.status).toBe('live');
    // The couple's finder: a Special tag on Wildflower's card.
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    const card = async () => (await json<{ listed: { name: string; special: { id: string; title: string } | null }[] }>(await call(`/a/w/${wid}/planner/vendors/search?category=florist&km=100&map=0`, {}, boss))).listed[0]!;
    expect((await card()).special).toEqual({ id: first.special.id, title: 'Midweek flowers at Larkwood' });
    // Request this offer: the lead carries it.
    expect((await call(`/a/w/${wid}/requests`, { method: 'POST', body: JSON.stringify({ slug: 'wildflower-studio', kind: 'quote', message: 'About the midweek special', specialId: first.special.id }) }, boss)).status).toBe(200);
    expect((await json<{ enquiries: { special: string }[] }>(await call('/a/vendor', {}, jess))).enquiries[0]!.special).toBe('Midweek flowers at Larkwood');
    // Three showing at once; a fourth is refused; one starting later is fine.
    expect((await add({ title: 'Off-peak arbour' })).status).toBe(200);
    expect((await add({ title: 'Winter posies' })).status).toBe(200);
    expect((await add({ title: 'A fourth one' })).status).toBe(400);
    expect((await add({ title: 'Next season', validFrom: inDays(60), validTo: inDays(90) })).status).toBe(200);
    // Editing the title writes a new audit row; the old ones stay.
    expect((await call(`/a/vendor/specials/${first.special.id}`, { method: 'PUT', body: JSON.stringify({ title: 'Midweek flowers', inclusions: '', validFrom: today, validTo: inDays(30), applies: {}, terms: '' }) }, jess)).status).toBe(200);
    const audit = (await t.db.prepare(`SELECT action FROM vendor_special_audit WHERE special_id = ? ORDER BY at`).bind(first.special.id).all<{ action: string }>()).results.map((r) => r.action);
    expect(audit).toEqual(['created', 'edited']);
    // Past its last day: the query hides it at once (no cron yet), then the cron marks it expired and audits it.
    await t.db.prepare(`UPDATE vendor_specials SET valid_from = ?, valid_to = ? WHERE listing_id IN (SELECT id FROM vendor_listing WHERE slug = 'wildflower-studio')`).bind(inDays(-40), inDays(-1)).run();
    expect((await card()).special).toBeNull();
    expect((await json<{ specials?: unknown[] }>(await call('/directory/v/wildflower-studio'))).specials).toEqual([]);
    expect((await expireSpecials(t.db)).expired).toBe(4);
    expect((await t.db.prepare(`SELECT COUNT(*) AS n FROM vendor_special_audit WHERE action = 'expired'`).first<{ n: number }>())!.n).toBe(4);
    // The request about it is still there.
    expect((await json<{ enquiries: unknown[] }>(await call('/a/vendor', {}, jess))).enquiries).toHaveLength(1);
  });

  it("Job 21: a vendor lists an expo (one row for everyone) with a stand; their couple nearby sees it on Home and the vendor's page; the weekly email is opt-in and at most once a week; after the day it's gone", async () => {
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    const other = cookieOf(await join({ name: 'Petal Co', category: 'florist', region: 'central-coast', email: 'petal@co.example' }));
    const soon = new Date(Date.parse(`${sydneyToday()}T12:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);
    const expo = { name: 'Central Coast Wedding Expo', date: soon, venue: 'Mingara', address: 'Mingara Dr, Tumbi Umbi', region: 'central-coast', link: '', stand: '42' };
    expect((await call('/a/vendor/expos', { method: 'POST', body: JSON.stringify(expo) }, jess)).status).toBe(200);
    // Another vendor adding the same expo gets the same row.
    expect((await call('/a/vendor/expos', { method: 'POST', body: JSON.stringify({ ...expo, name: 'central coast wedding expo', stand: '7' }) }, other)).status).toBe(200);
    expect((await t.db.prepare(`SELECT COUNT(*) AS n FROM expos`).first<{ n: number }>())!.n).toBe(1);
    // Their page: Find us at, with the stand.
    const page = await json<{ expos: { name: string; stand: string }[] }>(await call('/directory/v/wildflower-studio'));
    expect(page.expos).toEqual([expect.objectContaining({ name: 'Central Coast Wedding Expo', stand: '42' })]);
    // Harriet & Theo: Wildflower is their vendor (asked for a quote); in-app on by default.
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    const alerts = async () => json<{ alerts: { vendor: string; expo: { name: string } }[]; inApp: boolean }>(await call(`/a/w/${wid}/expos/alerts`, {}, boss));
    expect((await alerts()).alerts).toEqual([]); // not their vendor yet
    await call(`/a/w/${wid}/requests`, { method: 'POST', body: JSON.stringify({ slug: 'wildflower-studio', kind: 'quote', message: 'Hi' }) }, boss);
    expect((await alerts()).alerts.map((a) => `${a.vendor} at ${a.expo.name}`)).toEqual(['Wildflower Studio at Central Coast Wedding Expo']);
    // In-app off: none on Home. Email on: one digest, and not again the same week.
    const prefs = (p: Record<string, unknown>) => call(`/a/w/${wid}/expos/prefs`, { method: 'PUT', body: JSON.stringify({ homeSuburb: '', homeRegion: '', radiusKm: 50, inApp: true, email: false, ...p }) }, boss);
    expect((await prefs({ inApp: false })).status).toBe(200);
    expect((await alerts()).alerts).toEqual([]);
    expect((await prefs({ inApp: true, email: true })).status).toBe(200);
    const sent = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', sent);
    const mailEnv = { ...env, RESEND_API_KEY: 're_test', EMAIL_FROM: 'The Yes List <hello@example.com>' } as Env;
    expect((await runExpoDigests(mailEnv)).sent).toBeGreaterThan(0);
    expect((await runExpoDigests(mailEnv)).sent).toBe(0);
    expect((await runExpoDigests(mailEnv, new Date(Date.now() + 3 * 86_400_000))).sent).toBe(0); // still the same week
    // After the day: off their page and out of alerts.
    await t.db.prepare(`UPDATE expos SET date = ?`).bind('2020-01-01').run();
    expect((await json<{ expos: unknown[] }>(await call('/directory/v/wildflower-studio'))).expos).toEqual([]);
    expect((await alerts()).alerts).toEqual([]);
  });

  it('Job 24: a suggestion is internal (never emailed), one row per business with sightings, a listed one is offered instead; a recommend needs Booked, shows as a count from 1, and goes on withdraw or Lost', async () => {
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    const sent = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', sent);
    env = { ...env, RESEND_API_KEY: 're_test', EMAIL_FROM: 'The Yes List <hello@example.com>' } as Env;
    const suggest = (w: string, cookie: string, b: Record<string, unknown>) => call(`/a/w/${w}/vendor-recs/suggestions`, { method: 'POST', body: JSON.stringify({ category: 'florist', website: '', email: '', note: '', company: '', ...b }) }, cookie);
    expect(await json(await suggest(wid, boss, { name: 'Bloom Co', website: 'https://bloomco.com.au', note: 'Gorgeous natives' }))).toMatchObject({ filed: true });
    // Another couple suggests the same business by its website: a sighting, not a second row.
    const other = await call('/a/signup', { method: 'POST', body: JSON.stringify({ firstName: 'Ava', partnerName: 'Sam', email: 'ava@couple.example', passcode: 'long-enough-1', date: '2027-05-01', plan: 'essentials', marketing: false, website: '' }) }, '', '6.6.6.6');
    expect(other.status).toBe(200);
    const ava = cookieOf(other);
    const wid2 = ((await other.json()) as { weddingId: string }).weddingId;
    expect(await json(await suggest(wid2, ava, { name: 'Bloom Company', website: 'bloomco.com.au', note: 'Best in town' }))).toMatchObject({ filed: true });
    expect((await t.db.prepare(`SELECT COUNT(*) AS n FROM vendor_suggestions`).first<{ n: number }>())!.n).toBe(1);
    // A listing that already exists is offered instead.
    await t.db.prepare(`UPDATE vendor_listing SET approved_at = '2026-11-30' WHERE email = 'jess@wildflower.example'`).run();
    expect(await json(await suggest(wid, boss, { name: 'Wildflower Studio' }))).toMatchObject({ listed: { slug: 'wildflower-studio' } });
    expect(sent).not.toHaveBeenCalled(); // nothing to Bloom, nothing to anyone
    const list = await json<{ suggestions: { name: string; sightings: number; notes: string }[] }>(await call('/a/company/suggestions', {}, await owner()));
    expect(list.suggestions).toEqual([expect.objectContaining({ name: 'Bloom Co', sightings: 2 })]);
    expect(list.suggestions[0]!.notes).toContain('Best in town');
    // Recommend: not until Jess has them down as booked.
    const rec = () => call(`/a/w/${wid}/vendor-recs/recommends`, { method: 'POST', body: JSON.stringify({ slug: 'wildflower-studio', note: 'She was wonderful' }) }, boss);
    expect((await rec()).status).toBe(403);
    const count = async () => (await json<{ recommends?: number }>(await call('/directory/v/wildflower-studio'))).recommends;
    expect(await count()).toBe(0);
    const { id } = await json<{ id: string }>(await call(`/a/w/${wid}/requests`, { method: 'POST', body: JSON.stringify({ slug: 'wildflower-studio', kind: 'quote', message: 'Hi' }) }, boss));
    const stage = (s: string) => call(`/a/vendor/enquiries/${id}`, { method: 'PUT', body: JSON.stringify({ stage: s }) }, jess);
    await stage('booked');
    expect((await rec()).status).toBe(200);
    expect(await count()).toBe(1);
    // The note is never public.
    expect(JSON.stringify(await json(await call('/directory/v/wildflower-studio')))).not.toContain('She was wonderful');
    // Withdrawn: hidden again. Recommended again, then Lost: withdrawn by itself.
    expect((await call(`/a/w/${wid}/vendor-recs/recommends/wildflower-studio`, { method: 'DELETE' }, boss)).status).toBe(200);
    expect(await count()).toBe(0);
    expect((await rec()).status).toBe(200);
    await stage('lost');
    expect(await count()).toBe(0);
  });

  it('Job 12 (minimum): a couple adds their own venue (name, address, pin) or chooses one from the list; only they see it; the finder measures from it when the event has no pin', async () => {
    await seedOne({ id: 'vs_lookout', name: 'The Lookout', suburb: 'Glenworth Valley', state: 'NSW', region: 'central-coast' });
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'central-coast', email: 'jess@wildflower.example' }));
    await join({ name: 'Near Blooms', category: 'florist', region: 'central-coast', email: 'near@blooms.example' });
    expect((await call('/a/vendor/venues', { method: 'POST', body: JSON.stringify({ venueId: 'vs_lookout', list: 'worked' }) }, jess)).status).toBe(200);
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    // No pin on any event, and no venue name to match by.
    await t.db.prepare(`UPDATE wedding SET guide = '{}' WHERE id = ?`).bind(wid).run();
    await t.db.prepare(`UPDATE event SET venue = '' WHERE wedding_id = ?`).bind(wid).run();
    const search = () => call(`/a/w/${wid}/planner/vendors/search?category=florist&km=50&map=0`, {}, boss);
    const none = await search();
    expect(none.status).toBe(400);
    expect((await json<{ error: { code: string } }>(none)).error.code).toBe('no_venue');
    expect((await json<{ venue: null }>(await call(`/a/w/${wid}/own-venue`, {}, boss))).venue).toBeNull();
    // Added by hand: a backyard (its address stays with them), pinned near Gosford.
    const put = (b: Record<string, unknown>) => call(`/a/w/${wid}/own-venue`, { method: 'PUT', body: JSON.stringify(b) }, boss);
    expect((await put({ name: 'Mum’s place', address: '1 Example Road', lat: -33.42 })).status).toBe(400); // half a pin
    const own = await json<{ venue: { name: string; lat: number; approx: boolean; listedId: string } }>(await put({ name: 'Mum’s place', address: '1 Example Road', lat: -33.42, lon: 151.34 }));
    expect(own.venue).toMatchObject({ name: 'Mum’s place', lat: -33.42, approx: false, listedId: '' });
    expect(await count(`visibility = 'private' AND wedding_id = '${wid}' AND slug IS NULL`)).toBe(1);
    const near = await json<{ worked: { name: string }[]; listed: { name: string }[] }>(await search());
    expect(near.worked).toEqual([]);
    expect(near.listed.map((h) => h.name).sort()).toEqual(['Near Blooms', 'Wildflower Studio']);
    // Never in the shared list or anyone's search.
    expect(JSON.stringify(await json(await call('/directory/venues?q=mum')))).not.toContain('Mum');
    expect(JSON.stringify(await json(await call(`/a/w/${wid}/own-venue/search?q=mum`, {}, boss)))).not.toContain('Mum');
    // Chosen from the list instead: one row still (updated), the area's centre as an approximate pin, and the
    // vendors who've worked at that venue come first.
    const hits = await json<{ venues: { id: string; name: string }[] }>(await call(`/a/w/${wid}/own-venue/search?q=lookout`, {}, boss));
    expect(hits.venues.map((v) => v.id)).toEqual(['vs_lookout']);
    const listed = await json<{ venue: { name: string; approx: boolean; listedId: string } }>(await put({ listedId: 'vs_lookout' }));
    expect(listed.venue).toMatchObject({ name: 'The Lookout', approx: true, listedId: 'vs_lookout' });
    expect(await count(`visibility = 'private'`)).toBe(1);
    const at = await json<{ worked: { name: string }[]; venue: { approx: boolean } }>(await search());
    expect(at.worked.map((h) => h.name)).toEqual(['Wildflower Studio']);
    expect(at.venue.approx).toBe(true);
    // They can take it away again.
    expect((await call(`/a/w/${wid}/own-venue`, { method: 'DELETE' }, boss)).status).toBe(200);
    expect(await count(`visibility = 'private'`)).toBe(0);
    expect((await search()).status).toBe(400);
  });

  it('Job 12: two first saves of their own venue at the same moment (a double tap, two tabs) leave one venue, the later one kept', async () => {
    const boss = await owner();
    const wid = ((await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!).id;
    const put = (name: string) => call(`/a/w/${wid}/own-venue`, { method: 'PUT', body: JSON.stringify({ name, address: '', lat: null, lon: null }) }, boss);
    const rs = await Promise.all(['Gran’s farm', 'The back paddock', 'Uncle’s shed', 'The old hall'].map(put));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await count(`visibility = 'private' AND wedding_id = '${wid}'`)).toBe(1);
    const got = await json<{ venue: { name: string } }>(await call(`/a/w/${wid}/own-venue`, {}, boss));
    expect(['Gran’s farm', 'The back paddock', 'Uncle’s shed', 'The old hall']).toContain(got.venue.name);
    // A later save changes that same row.
    expect((await put('The old hall')).status).toBe(200);
    expect(await count(`visibility = 'private' AND wedding_id = '${wid}'`)).toBe(1);
    expect((await json<{ venue: { name: string } }>(await call(`/a/w/${wid}/own-venue`, {}, boss))).venue.name).toBe('The old hall');
  });

  it('venue photos (send-19): a vendor adds up to six photos to a venue they have worked at (R2); the venue page shows them with their name; off the list, they go', async () => {
    const store = new Map<string, { bytes: Uint8Array; type: string }>();
    const MEDIA = {
      put: async (key: string, bytes: Uint8Array, o: { httpMetadata: { contentType: string } }) => void store.set(key, { bytes, type: o.httpMetadata.contentType }),
      get: async (key: string) => (store.has(key) ? { body: store.get(key)!.bytes, httpMetadata: { contentType: store.get(key)!.type } } : null),
      delete: async (key: string) => void store.delete(key),
    } as unknown as R2Bucket;
    // The venue has joined (its own page), and a florist has worked there.
    const venue = cookieOf(await join({ name: 'Larkwood Estate', category: 'venue', region: 'hunter-valley', email: 'hello@larkwood.example', suburb: 'Lovedale', address: '1 Example Rd' }));
    expect(venue).toBeTruthy();
    const vid = (await t.db.prepare(`SELECT id FROM venues WHERE name_key = ?`).bind(keyOf('Larkwood Estate')).first<{ id: string }>())!.id;
    const jess = cookieOf(await join({ name: 'Wildflower Studio', category: 'florist', region: 'hunter-valley', email: 'jess@wildflower.example' }));
    // A tiny real WebP header (RIFF....WEBP) is enough for the check; the browser sends the shrunk photo.
    const webp = btoa(String.fromCharCode(...new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBPVP8 ' + 'x'.repeat(200))));
    const add = () => call(`/a/vendor/venues/${vid}/photos`, { method: 'POST', body: JSON.stringify({ type: 'image/webp', data: webp, width: 1600, height: 1200 }) }, jess);
    // Storage off: closed, plainly.
    expect((await add()).status).toBe(503);
    env = { ...env, MEDIA };
    // Not on their worked-at list yet.
    expect((await add()).status).toBe(404);
    expect((await call('/a/vendor/venues', { method: 'POST', body: JSON.stringify({ venueId: vid, list: 'worked' }) }, jess)).status).toBe(200);
    // Not the image it says it is.
    const fake = await call(`/a/vendor/venues/${vid}/photos`, { method: 'POST', body: JSON.stringify({ type: 'image/png', data: webp, width: 1600, height: 1200 }) }, jess);
    expect(fake.status).toBe(400);
    for (let i = 0; i < 6; i++) expect((await add()).status).toBe(200);
    const seventh = await add();
    expect(seventh.status).toBe(400);
    expect(store.size).toBe(6);
    const mine = await json<{ worked: { id: string; photos: { id: string; url: string }[] }[]; photosOpen: boolean }>(await call('/a/vendor/venues', {}, jess));
    expect(mine.photosOpen).toBe(true);
    const photos = mine.worked.find((w) => w.id === vid)!.photos;
    expect(photos).toHaveLength(6);
    // The venue's page: Photos from this venue, by Wildflower Studio; each one serves with a safe type.
    const slug = (await t.db.prepare(`SELECT l.slug FROM vendor_listing l JOIN venues v ON v.listing_id = l.id WHERE v.id = ?`).bind(vid).first<{ slug: string }>())!.slug;
    const page = await json<{ venuePhotos: { url: string; by: string }[] }>(await call(`/directory/v/${slug}`));
    expect(page.venuePhotos).toHaveLength(6);
    expect(page.venuePhotos[0]!.by).toBe('Wildflower Studio');
    const img = await app.request(page.venuePhotos[0]!.url, {}, env, ctx);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
    // One removed; then the venue comes off their list and the rest go too.
    const less = await json<{ photos: unknown[] }>(await call(`/a/vendor/venues/${vid}/photos/${photos[0]!.id}`, { method: 'DELETE' }, jess));
    expect(less.photos).toHaveLength(5);
    expect(store.size).toBe(5);
    expect((await call(`/a/vendor/venues/${vid}?list=worked`, { method: 'DELETE' }, jess)).status).toBe(200);
    expect(store.size).toBe(0);
    expect((await json<{ venuePhotos: unknown[] }>(await call(`/directory/v/${slug}`))).venuePhotos).toEqual([]);
  });
});
