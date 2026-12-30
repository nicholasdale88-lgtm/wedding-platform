import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRICE_CENTS } from '@wp/shared';
import type { Env } from '../src/env';
import { createApp } from '../src/index';
import { applyPurchase } from '../src/routes/billing';
import { testD1 } from './support/d1';

/**
 * send-22: vendors' partner codes (10% off the plan for that vendor's couples, checked at checkout, behind the
 * partnerCodes flag) and the sales page's vendor waitlist (kept, nothing sent).
 */
describe('partner codes and the vendor waitlist', () => {
  let t: Awaited<ReturnType<typeof testD1>>;
  let env: Env;
  const app = createApp();
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}, cookie = '') => app.request(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...init.headers } }, env, ctx);
  const post = (path: string, body: unknown, cookie = '', headers: Record<string, string> = {}) => call(path, { method: 'POST', body: JSON.stringify(body), headers }, cookie);
  let ip = 0;
  const signup = async (firstName: string, email: string) => {
    const res = await post('/a/signup', { firstName, partnerName: 'Sam', email, passcode: 'long-enough-1', date: '2027-03-14', plan: 'free', marketing: false, website: '' }, '', { 'CF-Connecting-IP': `3.3.3.${++ip}` });
    expect(res.status).toBe(200);
    return { cookie: (res.headers.get('set-cookie') ?? '').split(';')[0]!, wid: ((await res.json()) as { weddingId: string }).weddingId };
  };
  const sent: string[] = [];

  beforeEach(async () => {
    t = await testD1();
    env = { DB: t.db, PUBLIC_BASE_URL: 'https://example.com', SESSION_SECRET: 'test-secret-for-sessions-000000', SUPER_ADMINS: 'boss@example.com', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'whsec_1' } as Env;
    sent.length = 0;
    vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
      sent.push(`${String(u)} ${String(init?.body ?? '')}`);
      return new Response(JSON.stringify({ id: `cs_${sent.length}`, url: `https://checkout.stripe.com/c/${sent.length}` }), { status: 200 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    t.dispose();
  });

  /** A vendor joins, the company approves them, and their partner code is read from the company's list. */
  async function vendorWithCode(boss: string) {
    const joined = await post('/directory/join', { name: 'Bloom & Co', category: 'florist', region: 'sydney', contactName: 'Bea', email: 'bea@bloom.example', passcode: 'long-enough-9', phone: '', website: '', instagram: '', about: '', priceFrom: 0, photos: [], regions: [], company: '' }, '', { 'CF-Connecting-IP': '9.9.9.9' });
    expect(joined.status).toBe(200);
    const { listings } = (await (await call('/a/company/listings', {}, boss)).json()) as { listings: { id: string; code: string }[] };
    expect(listings).toHaveLength(1);
    expect((await call(`/a/company/listings/${listings[0]!.id}`, { method: 'PUT', body: JSON.stringify({ approve: true }) }, boss)).status).toBe(200);
    expect(listings[0]!.code).toMatch(/^[A-Z0-9-]+$/);
    return { id: listings[0]!.id, code: listings[0]!.code };
  }
  const partnerCodes = (on: boolean, boss: string) => call('/a/company/settings', { method: 'PUT', body: JSON.stringify({ partnerCodes: on }) }, boss);
  const promo = (wid: string, code: string, cookie: string, what = 'complete') => post(`/a/w/${wid}/plan/promo`, { what, code }, cookie);

  it('a vendor’s code takes 10% off the plan, checked at checkout; off by default, a bad code, a reused code, an add-on and a finished listing are refused at full price', async () => {
    const boss = await signup('Boss', 'boss@example.com');
    const v = await vendorWithCode(boss.cookie);
    const a = await signup('Alex', 'alex@example.com');
    sent.length = 0; // only what happens from here
    const full = PRICE_CENTS.complete;
    const ten = Math.round(full / 10);

    // Off by default: the vendor's code is refused like any unknown code, and the site says partner codes are off.
    expect(((await (await call('/site')).json()) as { partnerCodes: boolean }).partnerCodes).toBe(false);
    const off = await promo(a.wid, v.code, a.cookie);
    expect(off.status).toBe(400);
    expect(((await off.json()) as { error: { message: string } }).error.message).toMatch(/isn’t right/);

    expect((await partnerCodes(true, boss.cookie)).status).toBe(200);
    expect(((await (await call('/site')).json()) as { partnerCodes: boolean }).partnerCodes).toBe(true);
    // 10% off A$87, worked out on the server.
    expect(await (await promo(a.wid, v.code, a.cookie)).json()).toEqual({ cents: full - ten, off: ten, code: v.code });
    // Lower case and spaces are fine: it's the same code.
    expect(((await (await promo(a.wid, ` ${v.code.toLowerCase()} `, a.cookie)).json()) as { cents: number }).cents).toBe(full - ten);
    // A bad code: a clear error, nothing taken off.
    const bad = await promo(a.wid, 'NOT-A-CODE', a.cookie);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { message: string } }).error.message).toBe('That code isn’t right. Check it and try again.');
    const badCheckout = await post(`/a/w/${a.wid}/plan/checkout`, { what: 'complete', code: 'NOT-A-CODE' }, a.cookie);
    expect(badCheckout.status).toBe(400);
    expect(sent).toHaveLength(0); // no card page opened for a bad code
    // Only for the plan, not another event.
    expect(((await (await promo(a.wid, v.code, a.cookie, 'event')).json()) as { error: { message: string } }).error.message).toBe('That code is for the plan only.');

    // Checkout: the card page is opened for the discounted price, with the code noted.
    const co = await post(`/a/w/${a.wid}/plan/checkout`, { what: 'complete', code: v.code }, a.cookie);
    expect(co.status).toBe(200);
    const form = new URLSearchParams(sent[0]!.split(' ').slice(1).join(' '));
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe(String(full - ten));
    expect(form.get('metadata[promo]')).toBe(v.code);
    // Paid (as the webhook does): the same couple using the code again is refused, clearly.
    await applyPurchase(t.db, a.wid, 'complete', 'cs_paid_1', { amount: full - ten, currency: 'aud', promo: v.code });
    const again = await promo(a.wid, v.code, a.cookie);
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: { message: string } }).error.message).toBe('Your wedding is already paid for.');
    expect((await post(`/a/w/${a.wid}/plan/checkout`, { what: 'complete', code: v.code }, a.cookie)).status).toBe(409);
    // The vendor's other couples can still use it (one code per vendor, for all their couples), and it's counted.
    const b = await signup('Blair', 'blair@example.com');
    expect(((await (await promo(b.wid, v.code, b.cookie)).json()) as { cents: number }).cents).toBe(full - ten);
    const { listings } = (await (await call('/a/company/listings', {}, boss.cookie)).json()) as { listings: { code: string; codeUses: number }[] };
    expect(listings[0]!.codeUses).toBe(1);

    // The vendor's listing hidden: their code has finished, at full price.
    expect((await call(`/a/company/listings/${v.id}`, { method: 'PUT', body: JSON.stringify({ hidden: true }) }, boss.cookie)).status).toBe(200);
    expect(((await (await promo(b.wid, v.code, b.cookie)).json()) as { error: { message: string } }).error.message).toBe('That code has finished.');
    // Switched off again: refused like an unknown code.
    await call(`/a/company/listings/${v.id}`, { method: 'PUT', body: JSON.stringify({ hidden: false }) }, boss.cookie);
    await partnerCodes(false, boss.cookie);
    expect(((await (await promo(b.wid, v.code, b.cookie)).json()) as { error: { message: string } }).error.message).toMatch(/isn’t right/);
    // Vendors never pay: nothing in any of this charged a vendor (the only card page was the couple's).
    expect(sent.filter((s) => s.includes('api.stripe.com'))).toHaveLength(1);
  });

  it('the vendor waitlist: kept in the database, nothing sent; the same email again updates it; robots, bad emails and floods refused', async () => {
    const boss = await signup('Boss', 'boss@example.com');
    const couple = await signup('Alex', 'alex@example.com');
    sent.length = 0;
    const join = (b: Record<string, unknown>, from = '7.7.7.7') => post('/site/vendor-waitlist', { business: 'Wildflower Studio', email: 'Hello@Wildflower.example', category: 'florist', website: '', ...b }, '', { 'CF-Connecting-IP': from });
    expect((await join({})).status).toBe(200);
    expect((await join({ business: 'Wildflower Studio Co', category: 'hire' })).status).toBe(200); // the same email: updated
    expect((await join({ email: 'not-an-email' })).status).toBe(400);
    expect((await join({ category: 'astronaut' })).status).toBe(400);
    expect((await join({ business: 'X' })).status).toBe(400);
    expect((await join({ email: 'robot@spam.example', website: 'spam.example' })).status).toBe(200); // thanked, not kept
    const rows = (await t.db.prepare(`SELECT business, email, category FROM vendor_waitlist`).all()).results;
    expect(rows).toEqual([{ business: 'Wildflower Studio Co', email: 'hello@wildflower.example', category: 'hire' }]);
    // Nothing was sent to anyone (no email, no text): no outside request at all.
    expect(sent).toHaveLength(0);
    // A few an hour from one network.
    for (let i = 0; i < 4; i++) await join({ email: `v${i}@flood.example` }, '8.8.8.8');
    expect((await join({ email: 'v9@flood.example' }, '8.8.8.8')).status).toBe(200);
    expect((await join({ email: 'v10@flood.example' }, '8.8.8.8')).status).toBe(429);
    // The company sees the list; couples can't.
    expect((await call('/a/company/vendor-waitlist', {}, couple.cookie)).status).toBe(403);
    const list = (await (await call('/a/company/vendor-waitlist', {}, boss.cookie)).json()) as { list: { business: string; email: string }[] };
    expect(list.list.map((x) => x.email)).toContain('hello@wildflower.example');
    expect(list.list).toHaveLength(6);
  });
});
