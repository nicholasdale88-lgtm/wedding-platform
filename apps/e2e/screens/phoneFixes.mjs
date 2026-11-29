/* global process, console, document, window */
// Before/after screenshots for send-15 (fixes to the phone menu from Sentinel's retest), at 375, 390 and 1280:
// the sample's Settings, the sample's Home (its bar and Next 3 things), the front page and /try (the bar along
// the bottom, the menu), the Invitation page's Extras, the guest list's tabs and filters, the vendor's Coming up.
// Run by the Screens workflow for screens/phonefix-<label> branches:
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/phone-fixes-01 node screens/phoneFixes.mjs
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
const go = async (page, path, name, w, then) => {
  try {
    await page.goto(path);
    await settle(page);
    if (then) await then();
    await shot(page, name, w);
  } catch (e) {
    console.log(`${name} at ${w}: ${String(e.message ?? e).split('\n')[0]}`);
  }
};
/** Scroll an element into view as a phone would (its end above the bars). */
const toEnd = (page, sel) => page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'end' }), sel);

for (const [w, opts] of SIZES) {
  const phone = w < 760;
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const page = await ctx.newPage();
  await go(page, '/admin/demo/account/settings', 'sample-settings', w);
  await go(page, '/admin/demo/wedding/overview', 'sample-home', w);
  await go(page, '/admin/demo/wedding/pages', 'sample-invitation-extras', w, async () => {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Extras/.test(b.textContent ?? ''))?.scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(400);
  });
  await go(page, '/admin/demo/wedding/guests', 'sample-guests', w);
  await go(page, '/vendors/me?sample=1', 'vendor-coming-up', w, async () => {
    await toEnd(page, 'section[aria-label="Coming up"]');
    await page.waitForTimeout(400);
  });
  await go(page, '/', 'sales-top', w);
  if (phone) {
    await go(page, '/', 'sales-menu', w, async () => {
      await page.getByRole('button', { name: 'Menu' }).first().click();
      await page.waitForTimeout(600);
    });
  }
  await go(page, '/try', 'try-top', w);
  if (phone) {
    await go(page, '/try', 'try-menu', w, async () => {
      await page.getByRole('button', { name: 'Menu' }).first().click();
      await page.waitForTimeout(600);
    });
  }
  await ctx.close();
}
await browser.close();
console.log('done');
