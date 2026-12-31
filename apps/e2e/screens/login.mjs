/* global process, console, document, window, getComputedStyle */
// login-01 (Nick, 31 Dec: "Login needs to match sales page"): every sign-in and join screen at 375, 390 and 1280,
// signed out, with what's sideways and any tap under 44px. Run by the Screens workflow (screens/login-<label>):
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/login-01 node screens/login.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.OUT ?? 'screens-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const phone = (w, h) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const SIZES = [
  [375, phone(375, 812)],
  [390, phone(390, 844)],
  [1280, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }],
];
const SCREENS = [
  ['signin', '/admin', null],
  ['forgot', '/admin', async (p) => p.getByRole('button', { name: 'Forgot your passcode?' }).click()],
  ['join-expired', '/admin/join?t=not-a-real-link-000000000000', null],
  ['reset', '/admin/reset?t=not-a-real-link', null],
  ['vendor-signin', '/vendors/me', null],
  ['vendor-join', '/vendors/join', null],
];
const metrics = { label: LABEL, at: new Date().toISOString(), sideways: {}, smallTaps: {} };
for (const [w, opts] of SIZES) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  for (const [name, path, act] of SCREENS) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    if (act) await act(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(OUT, `${LABEL}-${name}-${w}.png`), fullPage: true });
    const key = `${name}-${w}`;
    metrics.sideways[key] = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    metrics.smallTaps[key] = await page.evaluate(() =>
      [...document.querySelectorAll('a, button, input:not([type=hidden]):not([tabindex="-1"]), select')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (e.type === 'checkbox' ? false : r.height < 44);
        })
        .map((e) => `${(e.textContent || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.tagName).trim().slice(0, 40)} ${Math.round(e.getBoundingClientRect().height)}px`),
    );
  }
  await ctx.close();
}
writeFileSync(join(OUT, `${LABEL}-metrics.json`), JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics));
await browser.close();
