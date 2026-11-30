/* global process, console, document */
// Screenshots for send-16 (the venue launch: build-specs-02 Jobs 17 to 21 and 24), at 375, 390 and 1280. The
// vendor's side from the sample vendor account (Enquiries by stage, a lead with its request and thread, Your
// listing's venues, specials and expos), and the couple's side from a throwaway couple (Plan → Vendors: Find
// vendors, Suggest a vendor; Settings → Wedding expos).
// Run by the Screens workflow for screens/venues2-<label> branches:
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/venue-launch-02 node screens/venueLaunch.mjs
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
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
};
const step = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    console.log(`${what}: ${String(e.message ?? e).split('\n')[0]}`);
  }
};
const to = (page, sel) => page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel);
let n = 0;
for (const [w, opts] of SIZES) {
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const page = await ctx.newPage();
  await step('vendor enquiries', async () => {
    await page.goto('/vendors/me?sample=1&tab=enquiries');
    await settle(page, 2000);
    await to(page, 'section[aria-label="Enquiries"]');
    await page.waitForTimeout(500);
    await shot(page, 'vendor-enquiries', w);
  });
  await step('vendor lead', async () => {
    await page.goto('/vendors/me?sample=1&tab=enquiries&lead=e0');
    await settle(page, 2000);
    await page.getByRole('button', { name: /Reply in the app/ }).first().click();
    await page.waitForTimeout(600);
    await to(page, '#lead-e0');
    await page.waitForTimeout(500);
    await shot(page, 'vendor-lead', w);
  });
  for (const [name, sel] of [
    ['vendor-venues', 'section[aria-label="Venues you work at"]'],
    ['vendor-specials', 'section[aria-label="Specials"]'],
    ['vendor-expos', 'section[aria-label="Expos you’re attending"]'],
  ]) {
    await step(name, async () => {
      if (!page.url().includes('tab=listing')) {
        await page.goto('/vendors/me?sample=1&tab=listing');
        await settle(page, 2000);
      }
      await to(page, sel);
      await page.waitForTimeout(500);
      await shot(page, name, w);
    });
  }
  // A couple.
  n += 1;
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.13.${n}.${Date.now() % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `venues-${Date.now()}-${n}@example.com`, passcode: 'screens-pass-123', date: '2027-03-20', guests: 80 },
  });
  const wid = (await res.json()).weddingId;
  await step('couple finder', async () => {
    await page.goto(`/admin/${wid}/wedding/planner?view=vendors`);
    await settle(page, 2000);
    await page.getByRole('button', { name: 'Find vendors near your venue' }).click();
    await page.getByLabel('What you need').selectOption('florist');
    await settle(page, 1500);
    await to(page, 'section[aria-label="Find vendors"]');
    await page.waitForTimeout(500);
    await shot(page, 'couple-find-vendors', w);
  });
  await step('couple suggest', async () => {
    await page.goto(`/admin/${wid}/wedding/planner?view=vendors&suggest=1&category=florist`);
    await settle(page, 2000);
    await shot(page, 'couple-suggest', w);
  });
  await step('couple expos', async () => {
    await page.goto(`/admin/${wid}/account/settings`);
    await settle(page, 2000);
    await to(page, 'section[aria-label="Wedding expos"]');
    await page.waitForTimeout(500);
    await shot(page, 'couple-expo-settings', w);
  });
  await ctx.close();
}
await browser.close();
console.log('done');
