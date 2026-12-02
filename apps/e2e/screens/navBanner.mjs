/* global process, console, document, window, sessionStorage */
// Screenshots for send-19 (build-specs-07 Jobs 48 to 51) at 375, 390 and 1280, from the sample wedding (which has
// the new menu and the Home banner): Home with the photo and plain, Guest list, Seating's first screen and Plan
// options, More, and Settings' Home banner photo row.
// Run by the Screens workflow for screens/navbanner-<label> branches:
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/nav-banner-01 node screens/navBanner.mjs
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
for (const [w, opts] of SIZES) {
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const page = await ctx.newPage();
  const mob = w < 760;
  await step('home', async () => {
    await page.goto('/admin/demo');
    await settle(page, 2500);
    await shot(page, 'home-photo', w);
    if (!mob) {
      await page.locator('[data-home-banner]').hover();
      await page.waitForTimeout(300);
      await shot(page, 'home-photo-hover', w);
    }
  });
  await step('home plain', async () => {
    await page.evaluate(() => sessionStorage.setItem('yl.sample.banner', 'plain'));
    await page.goto('/admin/demo');
    await settle(page, 2000);
    await shot(page, 'home-plain', w);
    await page.evaluate(() => sessionStorage.removeItem('yl.sample.banner'));
  });
  await step('guests', async () => {
    await page.goto('/admin/demo/wedding/guests');
    await settle(page, 2000);
    await shot(page, 'guests', w);
  });
  await step('seating', async () => {
    await page.goto('/admin/demo/wedding/seating');
    await settle(page, 2500);
    await shot(page, 'seating', w);
    await page.getByRole('button', { name: 'Plan options' }).click();
    await page.waitForTimeout(500);
    await shot(page, 'seating-plan-options', w);
    await page.keyboard.press('Escape');
  });
  await step('more', async () => {
    await page.goto('/admin/demo');
    await settle(page, 1500);
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }).click();
    await page.waitForTimeout(500);
    await shot(page, 'more', w);
  });
  await step('settings', async () => {
    await page.goto('/admin/demo/account/settings');
    await settle(page, 2000);
    await page.evaluate(() => document.querySelector('section[aria-label="Home banner photo"]')?.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(400);
    await shot(page, 'settings-banner-row', w);
  });
  if (mob) {
    await step('scrolled', async () => {
      await page.goto('/admin/demo');
      await settle(page, 1500);
      await page.evaluate(() => window.scrollTo(0, 500));
      await page.waitForTimeout(150);
      await page.evaluate(() => window.scrollTo(0, 800));
      await page.waitForTimeout(500);
      await shot(page, 'home-scrolled-title-hidden', w);
    });
  }
  await ctx.close();
}
await browser.close();
console.log('done');
