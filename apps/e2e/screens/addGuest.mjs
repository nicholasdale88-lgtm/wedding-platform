/* global process, console, document */
// Screenshots for send-18 (adding guests), at 375, 390 and 1280: a new guest's sheet (first screen), the sheet
// once saved (Add another guest, Done), the next guest's clean sheet, and a guest already on the list (More
// details open). A throwaway couple is signed up on the local API.
// Run by the Screens workflow for screens/addguest-<label> branches:
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/add-guest-01 node screens/addGuest.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const LABEL = process.env.LABEL ?? 'shot';
const OUT = process.env.OUT ?? 'screens-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const SIZES = [
  [375, { viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }],
  [390, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }],
  [1280, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }],
];
const shot = (page, name, w) => page.screenshot({ path: join(OUT, `${LABEL}-${name}-${w}.png`) });
const settle = async (page, ms = 1200) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
};
let n = 0;
for (const [w, opts] of SIZES) {
  n += 1;
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const page = await ctx.newPage();
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.12.${n}.${Date.now() % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `add-guest-${Date.now()}-${n}@example.com`, passcode: 'screens-pass-123', date: '2027-03-20', guests: 80 },
  });
  const wid = (await res.json()).weddingId;
  try {
    await page.goto(`/admin/${wid}/wedding/guests`);
    await settle(page);
    await page.getByRole('button', { name: 'Add guest' }).first().click();
    await settle(page, 900);
    await shot(page, 'new-guest', w);
    const sheet = page.getByRole('dialog', { name: /^Guest: / });
    await sheet.getByLabel("Main contact's first name").fill('Ava');
    await sheet.getByLabel("Main contact's last name").fill('Lee');
    await sheet.getByLabel("Main contact's last name").press('Tab');
    await sheet.getByRole('button', { name: 'Add another guest' }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
    await shot(page, 'saved', w);
    await sheet.getByRole('button', { name: 'Add another guest' }).click();
    await settle(page, 900);
    await shot(page, 'another', w);
    await sheet.getByLabel("Main contact's first name").fill('Ben');
    await sheet.getByLabel("Main contact's first name").press('Tab');
    await page.waitForTimeout(500);
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await settle(page, 900);
    await shot(page, 'list', w);
    await page.getByText('Ava Lee').first().click();
    await settle(page, 900);
    await shot(page, 'existing', w);
  } catch (e) {
    console.log(`${w}: ${String(e.message ?? e).split('\n')[0]}`);
  }
  await ctx.close();
}
await browser.close();
console.log('done');
