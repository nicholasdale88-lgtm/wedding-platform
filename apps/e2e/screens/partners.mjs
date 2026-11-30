/* global process, console, document */
// The partners page's product shots (send-17, Job 22), photographed from the sample vendor account
// (/vendors/me?sample=1): its Overview, Venues you work at, a quote request with its thread, Enquiries by stage
// (a phone) and in columns (a computer), and a special. Phone shots at 390 by 844 (2x), the desktop one at 1280.
// Run by the Screens workflow for screens/partners-<label> branches:
//   BASE=http://localhost:5173 OUT=../../docs/screens/partners-src node screens/partners.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'screens-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
};
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    console.log(`${name}: ${String(e.message ?? e).split('\n')[0]}`);
  }
};

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, baseURL: BASE });
const p = await phone.newPage();
await step('hero', async () => {
  await p.goto('/vendors/me?sample=1');
  await settle(p, 2500);
  await p.screenshot({ path: join(OUT, 'hero.png') });
});
await step('portfolio', async () => {
  await p.goto('/vendors/me?sample=1&tab=listing');
  await settle(p, 2000);
  await p.evaluate(() => document.querySelector('section[aria-label="Venues you work at"]')?.scrollIntoView({ block: 'start' }));
  await p.waitForTimeout(700);
  await p.screenshot({ path: join(OUT, 'portfolio.png') });
});
await step('specials', async () => {
  await p.evaluate(() => document.querySelector('section[aria-label="Specials"]')?.scrollIntoView({ block: 'start' }));
  await p.waitForTimeout(700);
  await p.screenshot({ path: join(OUT, 'specials.png') });
});
await step('enquiries', async () => {
  await p.goto('/vendors/me?sample=1&tab=enquiries');
  await settle(p, 2000);
  await p.evaluate(() => document.querySelector('section[aria-label="Enquiries"]')?.scrollIntoView({ block: 'start' }));
  await p.waitForTimeout(600);
  await p.screenshot({ path: join(OUT, 'enquiries.png') });
});
await step('request', async () => {
  await p.goto('/vendors/me?sample=1&tab=enquiries&lead=e0');
  await settle(p, 2000);
  await p.getByRole('button', { name: /Reply in the app/ }).first().click().catch(() => undefined);
  await p.waitForTimeout(700);
  await p.evaluate(() => document.getElementById('lead-e0')?.scrollIntoView({ block: 'start' }));
  await p.waitForTimeout(600);
  await p.screenshot({ path: join(OUT, 'request.png') });
});
await phone.close();

const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, baseURL: BASE });
const d = await desk.newPage();
await step('enquiries-desktop', async () => {
  await d.goto('/vendors/me?sample=1&tab=enquiries');
  await settle(d, 2000);
  await d.getByRole('tab', { name: /^All/ }).click().catch(() => undefined);
  await d.waitForTimeout(600);
  await d.evaluate(() => document.querySelector('section[aria-label="Enquiries"]')?.scrollIntoView({ block: 'start' }));
  await d.waitForTimeout(600);
  await d.screenshot({ path: join(OUT, 'enquiries-desktop.png') });
});
await desk.close();
await browser.close();
console.log('done');
