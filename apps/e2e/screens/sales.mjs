/* global process, console, document, window, PerformanceObserver */
// send-22: the sales page at 375, 390 and 1280 (the whole page, and the vendor waitlist open on a phone), and its
// speed on a throttled mid-range phone (Lighthouse's mobile: 4x slower CPU, 1.6 Mbps, 150 ms; median of three):
// LCP, and layout shift while loading and scrolling. Run by the Screens workflow (screens/sales-<label>):
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/sales-01 node screens/sales.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SALES_HERO_HEAD, SALES_HERO_PRELOAD, SALES_HERO_ROOT } from '../../web/poster.js';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.OUT ?? 'screens-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const metrics = { label: LABEL, at: new Date().toISOString(), lcp: {}, cls: {}, sideways: {}, smallTaps: {} };
const phone = (w, h) => ({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const SIZES = [
  [375, phone(375, 812)],
  [390, phone(390, 844)],
  [1280, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }],
];

/** What the live site's middleware adds to /'s HTML (vite preview doesn't run Pages Functions). */
async function likeTheLiveSite(ctx) {
  await ctx.route(`${BASE}/`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('</head>', `${SALES_HERO_PRELOAD}${SALES_HERO_HEAD}</head>`).replace('<div id="root">', `${SALES_HERO_ROOT}<div id="root">`) });
  });
}

for (const [w, opts] of SIZES) {
  const ctx = await browser.newContext(opts);
  await likeTheLiveSite(ctx);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  // Scroll the whole page once so every lazy photo has loaded, then back to the top.
  for (let y = 0, tall = await page.evaluate(() => document.scrollingElement.scrollHeight); y < tall; y += 400) {
    await page.evaluate((d) => window.scrollBy(0, d), 400);
    await page.waitForTimeout(150);
  }
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `${LABEL}-sales-${w}.png`), fullPage: true });
  metrics.sideways[w] = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  metrics.smallTaps[w] = await page.evaluate(() =>
    [...document.querySelectorAll('a[href], button')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ t: (el.textContent ?? '').trim().slice(0, 30), r: el.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && (x.r.height < 43.5 || x.r.width < 43.5))
      .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
  );
  if (w === 390) {
    await page.getByRole('button', { name: 'Join the vendor waitlist' }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, `${LABEL}-sales-waitlist-${w}.png`) });
  }
  await ctx.close();
}

// Speed on a mid-range phone at 390: LCP and layout shift (loading, then scrolling to the foot), the median of three.
const runs = [];
for (let i = 0; i < 3; i++) {
  const ctx = await browser.newContext({ ...phone(390, 844), deviceScaleFactor: 1 });
  await likeTheLiveSite(ctx);
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__lcp = 0;
    window.__lcpEl = '';
    window.__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        window.__lcp = e.startTime;
        window.__lcpEl = `${e.element?.tagName ?? ''} ${(e.url || e.element?.textContent || '').trim().slice(0, 60)}`;
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    window.__shifts = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (e.hadRecentInput) continue;
        window.__cls += e.value;
        // What moved, for the record: each source's element and its box before and after.
        const box = (r) => `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
        window.__shifts.push({
          at: Math.round(e.startTime),
          value: Math.round(e.value * 1000) / 1000,
          scrollY: Math.round(window.scrollY),
          sources: (e.sources ?? []).map((x) => `${x.node?.nodeName ?? '?'}.${String(x.node?.className ?? '').slice(0, 50)} ${box(x.previousRect)} -> ${box(x.currentRect)}`),
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(`${BASE}/`, { waitUntil: 'load', timeout: 90_000 });
  await page.waitForTimeout(4000);
  const lcp = await page.evaluate(() => ({ ms: Math.round(window.__lcp), el: window.__lcpEl }));
  for (let y = 0, tall = await page.evaluate(() => document.scrollingElement.scrollHeight); y < tall; y += 400) {
    await page.evaluate((d) => window.scrollBy(0, d), 400);
    await page.waitForTimeout(250);
  }
  runs.push({ ...lcp, cls: await page.evaluate(() => Math.round(window.__cls * 1000) / 1000), shifts: await page.evaluate(() => window.__shifts) });
  await ctx.close();
}
runs.sort((a, b) => a.ms - b.ms);
metrics.lcp.home = { median: runs[1].ms, element: runs[1].el, runs: runs.map((r) => r.ms) };
metrics.cls.home = { max: Math.max(...runs.map((r) => r.cls)), runs: runs.map((r) => r.cls), shifts: runs[runs.length - 1].shifts };

await browser.close();
writeFileSync(join(OUT, `${LABEL}-metrics.json`), JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
