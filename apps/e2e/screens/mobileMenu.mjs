/* global process, console, document, window */
// Before/after screenshots of the phone menu batch (send-11, Jobs 26 to 28), at 375, 390 and 1280: the couple's
// admin (a throwaway couple with two events on the account, signed up on the local API), its menu and More,
// the event switcher, Guests and the Invitation page with their main actions, the bottom of a long page; the
// sample vendor's account and its More; the front page, its menu and the Start bar. Every step is optional, so
// the same script photographs the code before the change too.
// Run by the Screens workflow for screens/mobmenu-<label> branches:
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/mobile-menu-01 node screens/mobileMenu.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const LABEL = process.env.LABEL ?? 'shot';
const OUT = process.env.OUT ?? 'screens-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const ALL_SIZES = [
  [375, { viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }],
  [390, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }],
  [760, { viewport: { width: 760, height: 1024 }, deviceScaleFactor: 1, hasTouch: true }],
  [1024, { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1, hasTouch: true }],
  [1280, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }],
];
// WIDTHS=375,390,760,1024 PARTS=vendor,sales (send-12: the vendor's and front page's menus moved to 760px).
const WIDTHS = (process.env.WIDTHS ?? '375,390,1280').split(',').map(Number);
const SIZES = ALL_SIZES.filter(([w]) => WIDTHS.includes(w));
const PARTS = (process.env.PARTS ?? 'couple,vendor,sales').split(',');
const shot = (page, name, w) => page.screenshot({ path: join(OUT, `${LABEL}-${name}-${w}.png`) });
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
};
/** Clicks the first visible match, if there is one; says so if not (the "before" code has no such thing). */
const tap = async (page, loc, what) => {
  const el = loc.locator('visible=true').first();
  if (!(await el.count())) {
    console.log(`no ${what}`);
    return false;
  }
  await el.click().catch((e) => console.log(`${what}: ${e.message.split('\n')[0]}`));
  await page.waitForTimeout(700);
  return true;
};
const step = async (what, fn) => {
  try {
    await fn();
  } catch (e) {
    console.log(`${what}: ${String(e.message ?? e).split('\n')[0]}`);
  }
};
let n = 0;

for (const [w, opts] of SIZES) {
  const phone = w < 760;
  if (PARTS.includes('couple')) {
  // The couple: two events on the account.
  n += 1;
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const page = await ctx.newPage();
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.11.${n}.${Date.now() % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `menu-shots-${Date.now()}-${n}@example.com`, passcode: 'screens-pass-123', date: '2027-03-20', guests: 80 },
  });
  if (res.status() !== 200) throw new Error(`signup ${res.status()} ${await res.text()}`);
  const wid = (await res.json()).weddingId;
  const two = await page.request.post('/api/a/signup/another', { data: { name1: 'Harriet', name2: 'Theo', event: 'Engagement party', date: '2026-12-12' } });
  if (two.status() !== 200) console.log(`second event: ${two.status()}`);
  await page.goto(`/admin/${wid}`);
  await settle(page);
  await shot(page, 'admin-home', w);
  if (phone) {
    // The menu: More (after) or the top menu (before).
    await step('menu', async () => {
      if (await tap(page, page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }), 'More')) await shot(page, 'admin-more', w);
      else if (await tap(page, page.getByRole('button', { name: /^Menu/ }), 'Menu')) await shot(page, 'admin-more', w);
      if (await tap(page, page.getByRole('button', { name: /^Event: |^The wedding/ }), 'the event switcher')) await shot(page, 'admin-events', w);
      await page.keyboard.press('Escape');
    });
  }
  // The other event, chosen from the switcher: still one menu.
  await step('switch', async () => {
    await page.goto(`/admin/${wid}`);
    await settle(page, 800);
    if (phone) {
      const more = page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ });
      if (!(await tap(page, more, 'More'))) await tap(page, page.getByRole('button', { name: /^Menu/ }), 'Menu');
    }
    if (await tap(page, page.getByRole('button', { name: /^Event: |^The wedding/ }), 'the event switcher')) {
      await tap(page, page.getByRole('dialog', { name: 'Your events' }).getByRole('button', { name: /Engagement party/ }), 'the second event');
      await settle(page);
      await shot(page, 'admin-second-event', w);
      if (phone && (await tap(page, page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }), 'More'))) {
        await shot(page, 'admin-second-event-more', w);
        await page.keyboard.press('Escape');
      }
    }
  });
  for (const [name, path] of [
    ['admin-guests', `/admin/${wid}/wedding/guests`],
    ['admin-invitation', `/admin/${wid}/wedding/pages`],
    ['admin-settings', `/admin/${wid}/account/settings`],
  ]) {
    await page.goto(path);
    await settle(page);
    await shot(page, name, w);
    if (phone && name !== 'admin-guests') {
      // The bottom of a long page: it ends above the bars.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(600);
      await shot(page, `${name}-bottom`, w);
    }
  }
  await ctx.close();
  }

  // The sample vendor.
  if (PARTS.includes('vendor')) {
  const ven = await browser.newContext({ ...opts, baseURL: BASE });
  const v = await ven.newPage();
  await v.goto('/vendors/me?sample=1');
  await settle(v, 2500);
  await shot(v, 'vendor-overview', w);
  if (phone) {
    await step('vendor more', async () => {
      if ((await tap(v, v.getByRole('navigation', { name: 'Quick menu' }).getByRole('button', { name: /^More/ }), 'vendor More')) || (await tap(v, v.getByRole('button', { name: 'Open the menu' }), 'vendor menu'))) await shot(v, 'vendor-more', w);
    });
  }
  await ven.close();
  }

  // The front page.
  if (PARTS.includes('sales')) {
  const pub = await browser.newContext({ ...opts, baseURL: BASE });
  const p = await pub.newPage();
  await p.goto('/');
  await settle(p);
  await shot(p, 'sales-home', w);
  await p.evaluate(() => document.getElementById('pricing')?.scrollIntoView({ block: 'start' }));
  await p.waitForTimeout(900);
  await shot(p, 'sales-scrolled', w);
  if (phone) {
    await step('sales menu', async () => {
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.waitForTimeout(400);
      if (await tap(p, p.locator('header').first().getByRole('button', { name: 'Menu' }), 'sales Menu')) await shot(p, 'sales-menu', w);
    });
  }
  await pub.close();
  }
}
await browser.close();
console.log('done');
