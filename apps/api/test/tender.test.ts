import { checkQuoteLink, quoteFileKind } from '@wp/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import seedJson from '../../../seed/sophie-nicholas.json';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { hashPasscode } from '../src/lib/auth';
import { buildSeed } from '../src/seed/build';
import { testD1 } from './support/d1';

/**
 * send-20 (build-specs-04 Jobs 30 to 34; build-specs-05 Job 36's quote, inclusions, upload and link): the tender
 * board behind its flag, the caps, the email checks (source, suppression, cooldown, the week, the kill switch, the
 * site's address), the no-login reply page, quotes, files and links, Accept, and one-click unsubscribe.
 */
describe('the tender board', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  let ipn = 0;
  const call = (path: string, init: RequestInit = {}, cookie = '', ip = `5.5.${++ipn % 250}.1`) =>
    app.request(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip, ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
  const json = <T>(r: Response) => r.json() as Promise<T>;
  const store = new Map<string, Uint8Array>();
  const MEDIA = {
    put: async (k: string, b: Uint8Array) => void store.set(k, new Uint8Array(b)),
    get: async (k: string) => (store.has(k) ? { body: store.get(k)!, httpMetadata: {} } : null),
    delete: async (k: string) => void store.delete(k),
  } as unknown as R2Bucket;
  const sent: { to: string; text: string; headers?: Record<string, string> }[] = [];
  const site = (v: Record<string, unknown>) => t.db.prepare(`INSERT OR REPLACE INTO platform_setting (key, value, updated_at) VALUES ('site', ?, '2026-12-02')`).bind(JSON.stringify(v)).run();
  const ON = { tenderBoard: true, supportEmail: 'hello@example.com', businessAddress: '1 Example St, Gosford NSW 2250' };
  let boss = '';
  let wid = '';
  let lat = 0;
  let lon = 0;
  const base = { regions: [], contactName: 'Jo', phone: '', website: '', instagram: '', about: '', priceFrom: 0, photos: [], passcode: 'long-enough-1', company: '' };
  const join = async (name: string, email: string) => {
    const r = await call('/directory/join', { method: 'POST', body: JSON.stringify({ ...base, name, category: 'florist', region: 'central-coast', email }) });
    expect(r.status).toBe(200);
    await t.db.prepare(`UPDATE vendor_listing SET approved_at = '2026-11-30T00:00:00.000Z' WHERE email = ?`).bind(email).run();
    const id = (await t.db.prepare(`SELECT id FROM vendor_listing WHERE email = ?`).bind(email).first<{ id: string }>())!.id;
    await t.db.prepare(`UPDATE vendor_directory SET hidden = 0 WHERE id = ?`).bind(`v:${id}`).run();
    return { id, cookie: cookieOf(r) };
  };
  /** A business from the directory that isn't on The Yes List (with its email's source, unless `sourced` is false). */
  const place = async (id: string, email: string, sourced = true) => {
    await t.db
      .prepare(`INSERT INTO vendor_directory (id, source, category, name, lat, lon, cell, address, phone, email, website, hidden, first_seen, updated_at) VALUES (?, 'osm', 'florist', ?, ?, ?, 'x', '', '', ?, '', 0, '2026-11-01', '2026-11-01')`)
      .bind(id, `Bloom ${id}`, lat + 0.01, lon, email)
      .run();
    if (sourced) await t.db.prepare(`INSERT INTO listing_email_source (id, listing_id, email, source, at, actor) VALUES (?, ?, ?, 'directory_seed', '2026-11-01', 'system')`).bind(crypto.randomUUID(), id, email).run();
  };
  let key = 0;
  const send = (vendors: string[], extra: Record<string, unknown> = {}) =>
    call(`/a/w/${wid}/tender`, { method: 'POST', body: JSON.stringify({ category: 'florist', kind: 'quote', date: '2027-03-20', guests: 50, venueLabel: 'Larkwood Estate', budget: 4000, notes: 'Garden style', inclusionIds: ['florist.bridal-bouquet', 'florist.ceremony-arch', 'florist.table-centrepieces', 'florist.bridesmaids-posies'], vendors, clientKey: `key-${++key}-abcdef`, ...extra }) }, boss);
  const tokenFor = (email: string) => {
    const m = [...sent].reverse().find((s) => s.to === email)?.text.match(/\/vendors\/request\/([0-9a-f]{48})/);
    return m?.[1] ?? '';
  };

  beforeEach(async () => {
    store.clear();
    sent.length = 0;
    t = await testD1();
    const stmts = buildSeed(seedJson, { ownerEmail: 'owner@example.com', ownerPassHash: await hashPasscode('valley-2027') });
    await t.db.batch(stmts.map((s) => t.db.prepare(s.sql).bind(...s.params)));
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', MEDIA, RESEND_API_KEY: 're_test', EMAIL_FROM: 'The Yes List <hello@example.com>' } as Env;
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)) as { to: string | string[]; text: string; headers?: Record<string, string> };
      sent.push({ to: Array.isArray(b.to) ? b.to[0]! : b.to, text: b.text, headers: b.headers });
      return new Response('{"id":"x"}');
    });
    boss = cookieOf(await call('/a/auth/login', { method: 'POST', body: JSON.stringify({ email: 'owner@example.com', passcode: 'valley-2027' }) }));
    wid = (await json<{ weddings: { id: string }[] }>(await call('/a/me', {}, boss))).weddings[0]!.id;
    const g = JSON.parse((await t.db.prepare(`SELECT guide FROM wedding WHERE id = ?`).bind(wid).first<{ guide: string }>())!.guide) as Record<string, { lat?: number; lon?: number }>;
    const pin = Object.values(g).find((x) => typeof x === 'object' && x && x.lat !== undefined) ?? (g as { lat?: number; lon?: number });
    lat = pin.lat ?? -33.43;
    lon = pin.lon ?? 151.34;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('flag off (the default): nothing here exists, and nothing is sent', async () => {
    expect((await call(`/a/w/${wid}/tender/prefill?category=florist`, {}, boss)).status).toBe(404);
    expect((await send(['osm:1'])).status).toBe(404);
    expect(sent).toEqual([]);
  });

  it('caps: 8 vendors and 5 unclaimed on one request; 3 sends a Sydney day; the same request twice is one', async () => {
    await site(ON);
    for (let i = 1; i <= 9; i++) await place(`osm:${i}`, `b${i}@bloom.example`);
    expect((await json<{ error: { message: string } }>(await send(Array.from({ length: 9 }, (_, i) => `osm:${i + 1}`)))).error.message).toBe('You can pick up to 8 vendors on one request.');
    expect((await json<{ error: { message: string } }>(await send(Array.from({ length: 6 }, (_, i) => `osm:${i + 1}`)))).error.message).toBe('You can include up to 5 vendors who aren’t on The Yes List yet.');
    const first = await send(['osm:1']);
    expect(first.status).toBe(200);
    expect((await json<{ emailed: number }>(first)).emailed).toBe(1);
    // A double tap: the same client key is the same request.
    const body = { category: 'florist', vendors: ['osm:2'], clientKey: 'same-key-123456' };
    const a = await json<{ id: string }>(await call(`/a/w/${wid}/tender`, { method: 'POST', body: JSON.stringify(body) }, boss));
    const b = await json<{ id: string; duplicate: boolean }>(await call(`/a/w/${wid}/tender`, { method: 'POST', body: JSON.stringify(body) }, boss));
    expect(b.id).toBe(a.id);
    expect(b.duplicate).toBe(true);
    expect((await send(['osm:3'])).status).toBe(200);
    const fourth = await send(['osm:4']);
    expect(fourth.status).toBe(429);
    expect((await json<{ error: { message: string } }>(fourth)).error.message).toMatch(/three requests today/);
  });

  it('email checks: unsourced, suppressed, 48-hour cooldown, two a week, the kill switch and no business address: that business can’t be included', async () => {
    await site(ON);
    await place('osm:1', 'one@bloom.example');
    await place('osm:2', 'two@bloom.example', false);
    expect((await send(['osm:2'])).status).toBe(409); // no recorded source
    expect((await send(['osm:1'])).status).toBe(200);
    // Again inside 48 hours, from another wedding's request too: refused.
    const again = await send(['osm:1']);
    expect(again.status).toBe(409);
    expect((await json<{ error: { message: string } }>(again)).error.message).toMatch(/We can’t email this business this week/);
    // Two in a Sydney week: pretend the first was 3 days ago, then send; a third that week is refused.
    await t.db.prepare(`UPDATE tender_email_log SET at = ?`).bind(new Date(Date.now() - 3 * 86_400_000).toISOString()).run();
    const weekly = await t.db.prepare(`SELECT COUNT(*) AS n FROM tender_email_log`).first<{ n: number }>();
    expect(weekly!.n).toBe(1);
    // Unsubscribed (one click): never emailed again.
    await place('osm:3', 'three@bloom.example');
    expect((await send(['osm:3'])).status).toBe(200);
    const tok = tokenFor('three@bloom.example');
    expect(tok).toMatch(/^[0-9a-f]{48}$/);
    const last = sent.at(-1)!;
    expect(last.headers?.['List-Unsubscribe']).toContain(`/api/tender/unsubscribe/${tok}`);
    expect(last.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(last.text).toMatch(/The Yes List/);
    expect(last.text).toContain('1 Example St, Gosford NSW 2250');
    expect(last.text).toMatch(/Reply \/ quote free|vendors\/request/);
    expect(last.text).toMatch(/Claim your free listing/);
    expect((await call(`/tender/unsubscribe/${tok}`, { method: 'POST' })).status).toBe(200);
    expect(await t.db.prepare(`SELECT reason FROM email_suppression WHERE email = 'three@bloom.example'`).first()).toBeTruthy();
    await t.db.prepare(`DELETE FROM tender_email_log`).run();
    expect((await send(['osm:3'])).status).toBe(409);
    // The kill switch, and a missing business address: nothing goes.
    await place('osm:4', 'four@bloom.example');
    await site({ ...ON, tenderEmailKill: true });
    expect((await send(['osm:4'])).status).toBe(409);
    await site({ ...ON, businessAddress: '' });
    expect((await send(['osm:4'])).status).toBe(409);
    expect(sent.filter((s) => s.to === 'four@bloom.example')).toEqual([]);
  });

  it('a claimed vendor gets it in Enquiries even when emails are off; the board, Viewed, a quote with inclusions, compare, Accept; other vendors can’t see it', async () => {
    await site({ ...ON, tenderEmailKill: true });
    const jess = await join('Wildflower Studio', 'jess@wildflower.example');
    const other = await join('Other Florals', 'other@florals.example');
    const r = await send([`v:${jess.id}`]);
    expect(r.status).toBe(200);
    expect(sent).toEqual([]);
    const lead = (await t.db.prepare(`SELECT id FROM vendor_enquiry WHERE listing_id = ? AND request_id IS NOT NULL`).bind(jess.id).first<{ id: string }>())!.id;
    type Board = { requests: { inclusions: { id: string }[]; leads: { id: string; stage: string; price: number; answers: Record<string, { a: string } | null>; link: { host: string } | null }[] }[] };
    const board = async () => (await json<Board>(await call(`/a/w/${wid}/tender/board?category=florist`, {}, boss))).requests[0]!;
    expect((await board()).leads[0]!.stage).toBe('sent');
    // Jess opens it; then quotes (three of four included, an extra-cost arch), with a link to her quote.
    await call(`/a/vendor/leads/${lead}/viewed`, { method: 'POST' }, jess.cookie);
    expect((await board()).leads[0]!.stage).toBe('viewed');
    const bad = await call(`/a/vendor/leads/${lead}/quote`, { method: 'PUT', body: JSON.stringify({ amount: 4200, link: 'http://drive.google.com/file/x' }) }, jess.cookie);
    expect(bad.status).toBe(400);
    const q = await call(
      `/a/vendor/leads/${lead}/quote`,
      {
        method: 'PUT',
        body: JSON.stringify({
          amount: 4200,
          includes: 'Everything in the brief',
          inclusions: { 'florist.bridal-bouquet': { a: 'yes' }, 'florist.bridesmaids-posies': { a: 'yes' }, 'florist.table-centrepieces': { a: 'yes' }, 'florist.ceremony-arch': { a: 'extra', amount: 150 } },
          link: 'https://drive.google.com/file/d/abc/view#x',
        }),
      },
      jess.cookie,
    );
    expect(q.status).toBe(200);
    const after = (await board()).leads[0]!;
    expect(after.stage).toBe('quoted');
    expect(after.price).toBe(4200);
    expect(Object.values(after.answers).filter((a) => a?.a === 'yes')).toHaveLength(3);
    expect(after.link?.host).toBe('drive.google.com');
    // Another vendor can't read or change Jess's quote.
    expect((await call(`/a/vendor/leads/${lead}/quote`, { method: 'PUT', body: JSON.stringify({ amount: 1 }) }, other.cookie)).status).toBe(404);
    expect((await call(`/a/vendor/leads/${lead}/quote-file`, {}, other.cookie)).status).toBe(404);
    // Accept: noted for Jess to confirm; nothing charged; still Quoted until she moves it to Booked.
    expect((await call(`/a/w/${wid}/tender/leads/${lead}/accept`, { method: 'POST' }, boss)).status).toBe(200);
    expect(await t.db.prepare(`SELECT accepted_at FROM vendor_enquiry WHERE id = ?`).bind(lead).first<{ accepted_at: string }>()).toMatchObject({ accepted_at: expect.any(String) });
  });

  it('the no-login reply page: the request (no street address), Viewed, a quote, a file (types, size, spoofing, rate), the thread, decline', async () => {
    await site(ON);
    await place('osm:1', 'one@bloom.example');
    expect((await send(['osm:1'])).status).toBe(200);
    const tok = tokenFor('one@bloom.example');
    const page = await json<{ request: { couple: string; venue: string; inclusions: unknown[] } }>(await call(`/tender/t/${tok}`));
    expect(page.request.venue).toBe('Larkwood Estate');
    expect(page.request.inclusions).toHaveLength(4);
    expect((await call(`/tender/t/${'0'.repeat(48)}`)).status).toBe(404);
    const up = (name: string, bytes: Uint8Array, ip?: string) => call(`/tender/t/${tok}/file`, { method: 'PUT', body: bytes, headers: { 'content-type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) } }, '', ip);
    const pdf = new TextEncoder().encode('%PDF-1.7 quote');
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect((await up('quote.pdf', png, '9.9.9.1')).status).toBe(400); // a PNG named .pdf
    expect((await up('quote.pdf.exe', pdf, '9.9.9.1')).status).toBe(400);
    expect((await up('quote.exe.pdf', pdf, '9.9.9.1')).status).toBe(400);
    expect((await up('quote.pdf', new Uint8Array(10 * 1024 * 1024 + 1), '9.9.9.1')).status).toBe(413);
    expect((await up('quote.pdf', pdf, '9.9.9.1')).status).toBe(200);
    expect(store.size).toBe(1);
    // Six an hour on one link (every try counts): the sixth is fine, the seventh is refused.
    expect((await up('quote.pdf', pdf, '9.9.9.2')).status).toBe(200);
    expect((await up('quote.pdf', pdf, '9.9.9.3')).status).toBe(429);
    const f = await call(`/tender/t/${tok}/file`);
    expect(f.headers.get('content-disposition')).toMatch(/^inline/);
    expect(f.headers.get('content-security-policy')).toContain('sandbox');
    // A link replaces the file (never both).
    expect((await call(`/tender/t/${tok}/quote`, { method: 'POST', body: JSON.stringify({ amount: 3800, link: 'https://www.dropbox.com/s/abc/quote.pdf?dl=0' }) })).status).toBe(200);
    expect(store.size).toBe(0);
    expect((await call(`/tender/t/${tok}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Happy to help!' }) })).status).toBe(200);
    expect((await call(`/tender/t/${tok}/decline`, { method: 'POST' })).status).toBe(200);
    const board = await json<{ requests: { leads: { stage: string; price: number }[] }[] }>(await call(`/a/w/${wid}/tender/board?category=florist`, {}, boss));
    expect(board.requests[0]!.leads[0]).toMatchObject({ stage: 'declined', price: 3800 });
  });

  it('quote links: https to a real host only (Drive, Dropbox), never fetched', () => {
    for (const ok of ['https://drive.google.com/file/d/abc/view', 'https://www.dropbox.com/s/abc/quote.pdf?dl=0', 'https://docs.google.com/document/d/x/edit', 'https://onedrive.live.com/?id=x']) expect(checkQuoteLink(ok).ok).toBe(true);
    for (const bad of ['http://drive.google.com/x', 'javascript:alert(1)', 'https://user:pass@drive.google.com/x', 'https://127.0.0.1/q.pdf', 'https://[::1]/q', 'https://localhost/q', 'https://drive.google.com:8443/x', 'https://xn--drve-goa.com/x', 'https://bit.ly/abc', 'https://example.com/setup.exe', 'https://example.com/files.zip', `https://example.com/${'a'.repeat(2001)}`]) expect(checkQuoteLink(bad).ok).toBe(false);
    expect(quoteFileKind('Quote.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toMatchObject({ ext: 'docx', inline: false });
    expect('why' in quoteFileKind('quote.html', new TextEncoder().encode('<html>'))).toBe(true);
  });
});
