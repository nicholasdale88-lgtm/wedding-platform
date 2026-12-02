/* global process, console, document, window, PerformanceObserver */
// gfx-01 (the painted themes): screenshots at 390 and 1280 of /designs and of each painted design's sample
// invitation closed, mid-opening and open, a less-motion pass, and LCP of one flagship on a throttled phone.
// Run by the Screens workflow for screens/gfx-<label> branches:
//   BASE=http://localhost:5173 LABEL=after OUT=../../docs/screens/gfx-01 node screens/gfx01.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const LABEL = process.env.LABEL ?? 'shot';
const OUT = process.env.OUT ?? 'screens-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const SIZES = [
  [390, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'no-preference' }],
  [1280, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' }],
];
const THEMES = [
  ['vineyard', 'Hunter Valley Vineyard Sunset'],
  ['arch', 'Botanical Ivory Arch'],
  ['coastal', 'Coastal Garden'],
  ['natives', 'Native Florals'],
  ['outback', 'Outback Red Earth'],
];
const shot = (page, name, w) => page.screenshot({ path: join(OUT, `${LABEL}-${name}-${w}.png`) });
const settle = async (page, ms = 2000) => {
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
const metrics = { label: LABEL, at: new Date().toISOString(), lcp: {}, overflow: {} };
const tap = async (page) => {
  const open = page.locator('[aria-label="Open invitation"]').first();
  if (await open.count()) await open.click({ timeout: 5000 }).catch(() => page.mouse.click(195, 420));
  else await page.mouse.click(195, 420);
};

for (const [w, opts] of SIZES) {
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const page = await ctx.newPage();
  await step('designs', async () => {
    await page.goto('/designs');
    await settle(page, 2500);
    const first = page.getByText('Hunter Valley Vineyard Sunset').first();
    await first.scrollIntoViewIfNeeded().catch(() => undefined);
    await page.evaluate(() => window.scrollBy(0, -120));
    await page.waitForTimeout(800);
    await shot(page, 'designs', w);
  });
  for (const [key, name] of THEMES) {
    await step(key, async () => {
      await page.goto(`/demo?theme=${encodeURIComponent(name)}`);
      await settle(page, 2500);
      await shot(page, `${key}-closed`, w);
      metrics.overflow[`${key}-${w}`] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      await tap(page);
      await page.waitForTimeout(1300);
      await shot(page, `${key}-opening`, w);
      await page.waitForTimeout(3600);
      await shot(page, `${key}-open`, w);
    });
  }
  await ctx.close();
  // Less motion: the poster, then a plain fade (no drift, no particles).
  const still = await browser.newContext({ ...opts, baseURL: BASE, reducedMotion: 'reduce' });
  const sp = await still.newPage();
  await step('reduced', async () => {
    await sp.goto(`/demo?theme=${encodeURIComponent('Botanical Ivory Arch')}`);
    await settle(sp, 2000);
    await shot(sp, 'arch-reduced-closed', w);
    await tap(sp);
    await sp.waitForTimeout(500);
    await shot(sp, 'arch-reduced-fading', w);
    metrics.reducedRequests = await sp.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\/themes\//.test(n)).map((n) => n.replace(/^https?:\/\/[^/]+/, '')));
  });
  await still.close();
}

// LCP on a mid-range phone (4x slower CPU, 1.6 Mbps, 150 ms), the median of three loads, for one flagship.
for (const [name, path] of [['arch', `/demo?theme=${encodeURIComponent('Botanical Ivory Arch')}`], ['home', '/']]) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext(SIZES[0][1]);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      window.__lcp = 0;
      window.__lcpEl = '';
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          window.__lcp = e.startTime;
          window.__lcpEl = `${e.element?.tagName ?? ''} ${(e.url || e.element?.textContent || '').trim().slice(0, 60)}`;
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 90_000 });
    await page.waitForTimeout(4000);
    runs.push(await page.evaluate(() => ({ ms: Math.round(window.__lcp), el: window.__lcpEl, themes: performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\/themes\//.test(n)).map((n) => n.replace(/^https?:\/\/[^/]+/, '')) })));
    await ctx.close();
  }
  runs.sort((a, b) => a.ms - b.ms);
  metrics.lcp[name] = { median: runs[1].ms, element: runs[1].el, runs: runs.map((r) => r.ms), firstPaintThemeFiles: runs[1].themes };
}
await browser.close();
writeFileSync(join(OUT, `${LABEL}-metrics.json`), JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
console.log('done');
