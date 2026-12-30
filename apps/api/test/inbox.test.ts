import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { receiveEmail } from '../src/routes/inbox';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/** The event's email address: emails are kept, sorted (guest, vendor, other), and a vendor's quote is filed. */
describe('inbox', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  let cookie = '';
  let wid = '';
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}) => app.request(`/api/a/w/${wid}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie, ...init.headers } }, env, ctx);
  const mail = (raw: string, to = 'hello@ourwedding.example') => {
    const bytes = new TextEncoder().encode(raw.replace(/\n/g, '\r\n'));
    return receiveEmail({ from: 'x@example.com', to, raw: new Blob([bytes]).stream(), headers: new Headers() }, env);
  };

  beforeEach(async () => {
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000' };
    const res = await app.request('/api/a/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }, env, ctx);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    wid = ((await res.json()) as { weddings: { id: string }[] }).weddings[0]!.id;
  });
  afterEach(() => t.dispose());

  it('keeps emails to the event address only, sorts them, and files a vendor quote under that vendor', async () => {
    // Nothing is set up yet: dropped.
    expect((await mail('From: a@b.com\nSubject: Hi\n\nHello')).stored).toBe(false);
    expect((await call('/inbox/settings/address', { method: 'PUT', body: JSON.stringify({ address: 'Hello@OurWedding.example' }) })).status).toBe(200);
    await call('/planner/doc/vendors', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [{ id: 'v1', name: 'Valley Blooms', category: 'Florist', email: 'sales@valleyblooms.com.au' }] }) });

    const pdf = btoa('%PDF-1.4 a small quote');
    const quote = await mail(
      `From: Jess <jess@valleyblooms.com.au>
Subject: Your florals quote
Message-ID: <q1@valleyblooms>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="b"

--b
Content-Type: text/plain

Hi! Our quote is attached.
--b
Content-Type: application/pdf; name="quote.pdf"
Content-Disposition: attachment; filename="quote.pdf"
Content-Transfer-Encoding: base64

${pdf}
--b--
`,
    );
    expect(quote.stored).toBe(true);
    await mail('From: Ella Thompson <ella@gmail.com>\nSubject: Parking?\n\nIs there parking?');
    await mail('From: Someone <who@example.org>\nSubject: Hello\n\nRandom');
    // The same email again (same Message-ID) is kept once.
    expect((await mail('From: Jess <jess@valleyblooms.com.au>\nSubject: Your florals quote\nMessage-ID: <q1@valleyblooms>\n\nAgain')).stored).toBe(false);

    type List = { address: string; emails: { subject: string; kind: string; vendor: string | null; guest: string | null; filed: string; files: { name: string }[] }[] };
    const list = (await (await call('/inbox')).json()) as List;
    expect(list.address).toBe('hello@ourwedding.example');
    const by = (s: string) => list.emails.find((e) => e.subject === s)!;
    expect(by('Your florals quote')).toMatchObject({ kind: 'vendor', vendor: 'Valley Blooms', filed: 'Valley Blooms' });
    expect(by('Your florals quote').files.map((f) => f.name)).toEqual(['quote.pdf']);
    expect(by('Parking?')).toMatchObject({ kind: 'guest', guest: 'Ella Thompson' });
    expect(by('Hello').kind).toBe('other');
    const vendors = (await (await call('/planner/doc/vendors')).json()) as { data: { list: { status: string; quotes: { fileName: string; notes: string }[] }[] } };
    expect(vendors.data.list[0]!.quotes[0]).toMatchObject({ fileName: 'quote.pdf', notes: 'From email: Your florals quote' });
    expect(vendors.data.list[0]!.status).toBe('quoted');
  });

  it('a guest writing from the email on their invitation is them, even when a vendor shares their email’s domain (stress step 12q)', async () => {
    await call('/inbox/settings/address', { method: 'PUT', body: JSON.stringify({ address: 'hello@ourwedding.example' }) });
    await call('/planner/doc/vendors', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ list: [{ id: 'v1', name: 'Valley Blooms', category: 'Florist', email: 'blooms@workplace.example' }] }) });
    const inv = await t.db.prepare(`SELECT id FROM invitation WHERE wedding_id = ? AND deleted_at IS NULL LIMIT 1`).bind(wid).first<{ id: string }>();
    await t.db.prepare(`UPDATE invitation SET email = 'sam@workplace.example' WHERE id = ?`).bind(inv!.id).run();
    await mail('From: Sam <sam@workplace.example>\nSubject: Parking?\n\nIs there parking?');
    // Someone else at the vendor's domain is still the vendor; an internet provider's address isn't a domain match.
    await mail('From: Jo <jo@workplace.example>\nSubject: Flowers\n\nHello from the shop');
    await call('/planner/doc/vendors', { method: 'PUT', headers: { 'If-Match': '1' }, body: JSON.stringify({ list: [{ id: 'v1', name: 'Valley Blooms', category: 'Florist', email: 'blooms@iinet.net.au' }] }) });
    await mail('From: Kim <kim@iinet.net.au>\nSubject: Hi there\n\nHello');
    type List = { emails: { subject: string; kind: string; invitationId: string | null; vendor: string | null }[] };
    const list = (await (await call('/inbox')).json()) as List;
    const by = (s: string) => list.emails.find((e) => e.subject === s)!;
    expect(by('Parking?')).toMatchObject({ kind: 'guest', invitationId: inv!.id, vendor: null });
    expect(by('Flowers')).toMatchObject({ kind: 'vendor', vendor: 'Valley Blooms' });
    expect(by('Hi there').kind).toBe('other');
  });

  it('insights: replies per event (adding up), groups, and what guests are doing', async () => {
    const r = await call('/insights');
    expect(r.status).toBe(200);
    const d = (await r.json()) as { events: { key: string; invited: number; yes: number; no: number; awaiting: number }[]; groups: { invited: number }[]; guests: { photos: number } };
    expect(d.events.map((e) => e.key)).toEqual(['wedding', '30th']);
    for (const e of d.events) expect(e.yes + e.no + e.awaiting).toBe(e.invited);
    expect(d.events[0]!.invited).toBeGreaterThan(0);
    expect(d.guests.photos).toBe(0);
  });

  it('the plan as a private calendar: off until switched on, then every due date; a new link retires the old', async () => {
    expect(((await (await call('/planner-calendar')).json()) as { url: string }).url).toBe('');
    await call('/planner/doc/checklist', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ tasks: [{ id: 't1', text: 'Book the florist', before: 200 }] }) });
    await call('/planner/doc/budget', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify({ total: 30000, lines: [{ category: 'Cake', item: 'Cake', quote: 900, paid: 200, due: '2027-10-01' }] }) });
    const { url } = (await (await call('/planner-calendar', { method: 'PUT', body: JSON.stringify({ on: true }) })).json()) as { url: string };
    expect(url).toMatch(/\/api\/cal\/[^/]+\/[A-Za-z0-9_-]{20,}\.ics$/);
    const feed = await app.request(url.replace('https://example.com', ''), {}, env, ctx);
    expect(feed.status).toBe(200);
    const ics = await feed.text();
    expect(ics).toContain('SUMMARY:Book the florist');
    expect(ics).toContain('SUMMARY:Pay Cake (balance) ($700)');
    expect(ics).toContain('TRIGGER:-P2DT15H');
    expect(ics).toContain('DTSTART;VALUE=DATE:20271001');
    const again = (await (await call('/planner-calendar', { method: 'PUT', body: JSON.stringify({ on: true }) })).json()) as { url: string };
    expect((await app.request(url.replace('https://example.com', ''), {}, env, ctx)).status).toBe(404);
    expect((await app.request(again.url.replace('https://example.com', ''), {}, env, ctx)).status).toBe(200);
  });

  it('the coordinator link: off until made, then the day for them (suppliers, party, log); a wrong key sees nothing', async () => {
    expect(((await (await call('/coordinator')).json()) as { on: boolean }).on).toBe(false);
    const made = (await (await call('/coordinator', { method: 'PUT', body: JSON.stringify({ on: true, name: 'Jo' }) })).json()) as { url: string };
    const k = new URL(made.url).searchParams.get('k')!;
    const page = (key: string) => app.request(`/api/p/sophie-and-nicholas/coordinator?k=${key}`, {}, env, ctx);
    const d = (await (await page(k)).json()) as { name: string; couple: string; log: unknown[] };
    expect(d.name).toBe('Jo');
    expect(d.log).toEqual([]);
    expect((await page('x'.repeat(24))).status).toBe(404);
    const add = await app.request('/api/p/sophie-and-nicholas/coordinator', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k, action: 'add', text: 'Florist late' }) }, env, ctx);
    const { log } = (await add.json()) as { log: { id: string; text: string; done: boolean }[] };
    expect(log[0]).toMatchObject({ text: 'Florist late', done: false });
    const done = (await (await app.request('/api/p/sophie-and-nicholas/coordinator', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k, action: 'done', id: log[0]!.id }) }, env, ctx)).json()) as { log: { done: boolean }[] };
    expect(done.log[0]!.done).toBe(true);
    await call('/coordinator', { method: 'PUT', body: JSON.stringify({ on: false }) });
    expect((await page(k)).status).toBe(404);
  });

  it('a helper’s own task list: their tasks only, they mark them doing or done, and the totals follow', async () => {
    const k = 'k'.repeat(24);
    const list = {
      helpers: [{ id: 'mum', name: 'Mum', key: k }],
      tasks: [
        { id: 't1', text: 'Order the cake', before: 30, helper: 'mum' },
        { id: 't2', text: 'Book the band', before: 300, owner: 'p1' },
      ],
    };
    expect((await call('/planner/doc/checklist', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify(list) })).status).toBe(200);
    const page = (key: string) => app.request(`/api/p/sophie-and-nicholas/tasks?k=${key}`, {}, env, ctx);
    expect((await page('x'.repeat(24))).status).toBe(404);
    const mine = (await (await page(k)).json()) as { name: string; tasks: { id: string; text: string; status: string; due: string }[] };
    expect(mine.name).toBe('Mum');
    expect(mine.tasks.map((t) => [t.text, t.status])).toEqual([['Order the cake', 'todo']]);
    expect(mine.tasks[0]!.due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const mark = (id: string, status: string) => app.request('/api/p/sophie-and-nicholas/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k, id, status }) }, env, ctx);
    const after = (await (await mark('t1', 'doing')).json()) as { tasks: { status: string }[] };
    expect(after.tasks[0]!.status).toBe('doing');
    expect((await mark('t2', 'done')).status).toBe(404); // not theirs
    const ins = (await (await call('/insights')).json()) as { tasks: { total: number; byStatus: { todo: number; doing: number }; byPerson: { name: string; doing: number }[]; donePerWeek: unknown[] } };
    expect(ins.tasks.total).toBe(2);
    expect(ins.tasks.byStatus).toMatchObject({ todo: 1, doing: 1 });
    expect(ins.tasks.byPerson.find((p) => p.name === 'Mum')).toMatchObject({ doing: 1 });
    expect(ins.tasks.donePerWeek).toHaveLength(12);
  });

  it('day-checklist things handed to a helper: on their page and in their calendar, and they tick them', async () => {
    const k = 'd'.repeat(24);
    const list = { helpers: [{ id: 'jess', name: 'Jess Lee', key: k }], tasks: [{ id: 't1', text: 'Collect the cake', before: 1, helper: 'jess' }] };
    expect((await call('/planner/doc/checklist', { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify(list) })).status).toBe(200);
    const ev = ((await (await call('/overview')).json()) as { events: { key: string }[] }).events[0]!.key;
    const day = {
      p1: [{ text: 'Pick up the rings', time: '10:30am', phase: 'morning', id: 'r1', helper: 'jess' }],
      p2: [],
      both: [{ text: 'Thank the venue', phase: 'after' }, { text: 'Not hers', phase: 'eve', id: 'x1', helper: 'someone-else' }],
    };
    expect((await call(`/planner/doc/day-checklist/${ev}`, { method: 'PUT', headers: { 'If-Match': '0' }, body: JSON.stringify(day) })).status).toBe(200);
    const page = (await (await app.request(`/api/p/sophie-and-nicholas/tasks?k=${k}`, {}, env, ctx)).json()) as { day: { id: string; text: string; time: string; date: string; done: boolean }[]; calendar: string };
    expect(page.day.map((x) => [x.id, x.text, x.time, x.done])).toEqual([['r1', 'Pick up the rings', '10:30am', false]]);
    expect(page.day[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(page.calendar).toMatch(new RegExp(`/api/p/sophie-and-nicholas/tasks/cal/${k}\\.ics$`));

    // Their calendar: the job (all day, reminder the day before) and the rings at 10:30.
    const cal = await app.request(`/api/p/sophie-and-nicholas/tasks/cal/${k}.ics`, {}, env, ctx);
    expect(cal.status).toBe(200);
    const ics = await cal.text();
    expect(ics).toContain('SUMMARY:Collect the cake');
    expect(ics).toContain('SUMMARY:Pick up the rings');
    expect(ics).toMatch(/UID:help-day-[^\r\n]+-r1@wedding-platform\r\nDTSTAMP:\d{8}T\d{6}Z\r\nDTSTART:\d{8}T\d{6}Z/);
    expect(ics).not.toContain('Not hers');
    expect((await app.request(`/api/p/sophie-and-nicholas/tasks/cal/${'z'.repeat(24)}.ics`, {}, env, ctx)).status).toBe(404);

    // They tick it; someone else's isn't theirs to tick.
    const tick = (id: string, done: boolean) => app.request('/api/p/sophie-and-nicholas/tasks/day', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k, event: ev, id, done }) }, env, ctx);
    const after = (await (await tick('r1', true)).json()) as { day: { done: boolean }[] };
    expect(after.day[0]!.done).toBe(true);
    expect((await tick('x1', true)).status).toBe(404);
    const doc = (await (await call(`/planner/doc/day-checklist/${ev}`)).json()) as { data: { p1: { done: boolean }[]; both: { done: boolean }[] } };
    expect(doc.data.p1[0]!.done).toBe(true);
    expect(doc.data.both.map((x) => x.done)).toEqual([false, false]);
    // Done things leave the calendar.
    expect(await (await app.request(`/api/p/sophie-and-nicholas/tasks/cal/${k}.ics`, {}, env, ctx)).text()).not.toContain('Pick up the rings');
  });
});
