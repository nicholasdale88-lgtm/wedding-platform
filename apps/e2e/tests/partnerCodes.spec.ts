import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * send-22: a vendor's partner code, end to end against the local app. A vendor joins and is approved (in the
 * throwaway local database, as the company portal would), partner codes are switched on, and a couple types
 * codes on Settings → Plan & billing: a bad code is refused clearly at full price, the vendor's code takes 10% off,
 * and once the plan is paid the same code can't be used again. Then partner codes go back off: refused again.
 */
const API_DIR = fileURLToPath(new URL('../../api', import.meta.url));
const sql = (q: string) => execSync(`pnpm exec wrangler d1 execute DB --local --command "${q}"`, { cwd: API_DIR, stdio: 'pipe' });
const partnerCodes = (on: boolean) =>
  sql(
    `INSERT INTO platform_setting (key, value, updated_at) VALUES ('site', json_object('partnerCodes', json('${on}')), datetime('now')) ON CONFLICT (key) DO UPDATE SET value = json_set(CASE WHEN json_valid(value) THEN value ELSE '{}' END, '$.partnerCodes', json('${on}'))`,
  );
let n = 0;
const ip = () => `10.22.${++n}.${Date.now() % 250}`;

test.afterEach(() => partnerCodes(false));

test('a vendor’s partner code: a bad code and a reused code are refused, the vendor’s takes 10% off A$87', async ({ page, request }) => {
  const stamp = `${Date.now()}-${n}`;
  // The vendor joins (their own sign-in, not the couple's), and is approved.
  const vendorEmail = `e2e-partner-${stamp}@example.com`;
  const joined = await request.post('/api/directory/join', {
    headers: { 'CF-Connecting-IP': ip() },
    data: { name: `Partner Blooms ${stamp}`, category: 'florist', region: 'sydney', regions: [], contactName: 'Jess Lee', phone: '0400 000 000', website: '', instagram: '', about: '', priceFrom: 0, photos: [], email: vendorEmail, passcode: 'e2e-passcode-123', company: '' },
  });
  expect(joined.status(), await joined.text()).toBe(200);
  sql(`UPDATE vendor_listing SET approved_at = created_at WHERE lower(email) = '${vendorEmail}'`);
  // Off by default: the vendor isn't handed a code.
  expect(((await (await request.get('/api/a/vendor')).json()) as { partner: unknown }).partner).toBeNull();
  partnerCodes(true);
  const mine = (await (await request.get('/api/a/vendor')).json()) as { partner: { code: string; percentOff: number } | null };
  expect(mine.partner?.percentOff).toBe(10);
  const code = mine.partner!.code;

  // A couple, on Settings → Plan & billing.
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': ip() },
    data: { firstName: 'Olivia', partnerName: 'James', email: `e2e-couple-${stamp}@example.com`, passcode: 'e2e-passcode-123', date: '2027-03-20', guests: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
  const wid = ((await res.json()) as { weddingId: string }).weddingId;
  await page.goto(`/admin/${wid}/settings?view=plan`);
  const card = page.getByRole('region', { name: 'Upgrade' }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByRole('button', { name: 'Have a promo code?' }).click();
  const box = card.getByLabel('Promo code');
  // A bad code: a clear error, nothing off.
  await box.fill('NOT-A-CODE');
  await card.getByRole('button', { name: 'Apply' }).click();
  await expect(card.getByRole('alert')).toHaveText('That code isn’t right. Check it and try again.');
  // The vendor's code: 10% off A$87 ($8.70), worked out by the server.
  await box.fill(code);
  await card.getByRole('button', { name: 'Apply' }).click();
  await expect(card.getByText(`Code ${code}: $8.70 off.`)).toBeVisible();

  // Paid (as the card payment's webhook records it): the same code again is refused, clearly.
  sql(
    `UPDATE wedding SET plan = 'complete' WHERE id = '${wid}'; INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES ('e2e-${stamp}', '${wid}', NULL, 'plan.paid', 'cs_e2e_${stamp}', json_object('what', 'complete', 'amount', 7830, 'currency', 'aud', 'promo', '${code}'), datetime('now'))`,
  );
  const again = await page.request.post(`/api/a/w/${wid}/plan/promo`, { data: { what: 'complete', code } });
  expect(again.status()).toBe(400);
  expect(((await again.json()) as { error: { message: string } }).error.message).toBe('Your wedding is already paid for.');

  // Partner codes off again: a new couple's try with the same code is refused like any unknown code.
  partnerCodes(false);
  const res2 = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': ip() },
    data: { firstName: 'Ava', partnerName: 'Noah', email: `e2e-couple2-${stamp}@example.com`, passcode: 'e2e-passcode-123', date: '2027-04-20', guests: 60 },
  });
  const wid2 = ((await res2.json()) as { weddingId: string }).weddingId;
  const off = await page.request.post(`/api/a/w/${wid2}/plan/promo`, { data: { what: 'complete', code } });
  expect(((await off.json()) as { error: { message: string } }).error.message).toBe('That code isn’t right. Check it and try again.');
});
