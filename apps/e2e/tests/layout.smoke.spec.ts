import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Release-gate layout checks for the public pages, on a 390px phone (smoke-phone, resized) and a computer
 * (smoke-desktop): a clean console (no errors at all, and no refused /api requests such as a signed-out
 * 401), nothing scrolling sideways, every header link reachable (a menu on the phone), the sample's
 * banner never cut off, the scroll hint never over the content, and Add to calendar on the sample.
 */
const PAGES = ['/', '/demo', '/vendors', '/vendors/join'];

async function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text().slice(0, 300)}`);
  });
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) problems.push(`${r.status()} from ${new URL(r.url()).pathname}`);
  });
  return problems;
}
const phone = (name: string) => name === 'smoke-phone' || name === 'smoke-390';
async function sideways(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}
/** Elements in the header that stick out past the screen's edge. */
async function offscreen(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('header a, header button')]
      .filter((el) => getComputedStyle(el).display !== 'none' && (el as HTMLElement).offsetParent !== null)
      .map((el) => ({ text: (el.textContent ?? '').trim(), r: el.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && (x.r.right > window.innerWidth + 1 || x.r.left < -1))
      .map((x) => x.text),
  );
}

test.beforeEach(async ({ page }, info) => {
  if (phone(info.project.name)) await page.setViewportSize({ width: 390, height: 844 });
});

for (const path of PAGES) {
  test(`${path}: a clean console, nothing sideways, the header all on screen`, async ({ page }) => {
    const problems = await watch(page);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    if (path === '/demo') {
      await page.getByRole('button', { name: 'Open invitation' }).click();
      await expect(page.getByRole('button', { name: 'Add to calendar' }).first()).toBeAttached({ timeout: 20_000 });
    }
    expect(await sideways(page), 'scrolls sideways').toBeLessThanOrEqual(1);
    expect(await offscreen(page), 'header items off the screen').toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('front page header: every link reachable, through a menu on a phone', async ({ page }, info) => {
  const problems = await watch(page);
  await page.goto('/');
  const header = page.locator('header').first();
  if (!phone(info.project.name)) {
    for (const name of ['Pricing', 'Sign in', 'Get started']) await expect(header.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(header.getByRole('link', { name: 'Vendor directory' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
  } else {
    // send-15: the header is the logo; Menu is in the bar along the bottom (with Start your wedding).
    await expect(header.getByRole('button', { name: 'Menu' })).toHaveCount(0);
    await expect(header.getByRole('link', { name: 'Get started', exact: true })).toBeHidden();
    const menu = page.getByRole('region', { name: 'Start your wedding' }).getByRole('button', { name: 'Menu' });
    await expect(menu).toBeVisible();
    expect((await menu.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await menu.click();
    const sheet = page.getByRole('dialog', { name: 'Menu' });
    await expect(sheet).toBeVisible();
    for (const name of ['Pricing', 'Sign in', 'Get started']) await expect(sheet.getByRole('link', { name, exact: true })).toBeVisible();
    // Focus is inside and stays inside; Escape closes it and puts focus back on Menu.
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(menu).toBeFocused();
    // Choosing a link closes it and goes there.
    await menu.click();
    await sheet.getByRole('link', { name: 'Pricing' }).click();
    await expect(page).toHaveURL(/#pricing$/);
    await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('vendor pages: every header link is an easy tap (44px or more)', async ({ page }) => {
  await page.goto('/vendors');
  const links = page.locator('header a');
  await expect(links.first()).toBeVisible();
  for (const l of await links.all()) if (await l.isVisible()) expect((await l.boundingBox())!.height, (await l.textContent()) ?? '').toBeGreaterThanOrEqual(43.5);
});

test('/pricing goes to the pricing on the front page, not "not found"', async ({ page }) => {
  await page.goto('/pricing');
  await expect(page).toHaveURL(/\/#pricing$/);
  await expect(page.locator('#pricing')).toBeAttached();
});

test('the sample: its banner is never cut off, the scroll hint never covers the page, and Add to calendar works', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/demo');
  const note = page.locator('[data-sample-banner] span').first();
  await expect(note).toContainText('A sample. Replies aren’t saved.');
  const cut = await note.evaluate((el) => ({ clipped: el.scrollWidth > el.clientWidth + 1, ellipsis: getComputedStyle(el).textOverflow === 'ellipsis' }));
  expect(cut).toEqual({ clipped: false, ellipsis: false });

  await page.getByRole('button', { name: 'Open invitation' }).click();
  const add = page.getByRole('button', { name: 'Add to calendar' }).first();
  await add.scrollIntoViewIfNeeded({ timeout: 20_000 });
  // The time, in the wedding's own timezone.
  await expect(page.locator('[data-add-to-calendar] p').first()).toContainText(/AEDT \(Sydney time\)/);
  await add.click();
  const list = page.getByRole('list', { name: /to your calendar/ }).first();
  await expect(list.getByRole('link', { name: 'Google Calendar' })).toHaveAttribute('href', /calendar\.google\.com\/calendar\/render\?.*dates=20270320T030000Z%2F20270320T090000Z.*ctz=Australia%2FSydney/);
  await expect(list.getByRole('link', { name: 'Apple Calendar' })).toHaveAttribute('href', /^data:text\/calendar/);
  await expect(list.getByRole('link', { name: 'Outlook.com' })).toHaveAttribute('href', /^https:\/\/outlook\.live\.com\/calendar\/.*startdt=2027-03-20T14%3A00%3A00%2B11%3A00/);
  await expect(list.getByRole('link', { name: 'Office 365' })).toHaveAttribute('href', /^https:\/\/outlook\.office\.com\//);
  const download = list.getByRole('link', { name: 'Download .ics' });
  await expect(download).toHaveAttribute('download', /\.ics$/);
  const ics = decodeURIComponent((await download.getAttribute('href'))!.replace(/^data:text\/calendar;charset=utf-8,/, ''));
  expect(ics).toContain('DTSTART;TZID=Australia/Sydney:20270320T140000');
  for (const l of await list.getByRole('link').all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);

  // Scrolled all the way down: no floating hint over the FAQ.
  await page.locator('#inv-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(700);
  const cue = await page.locator('#inv-cue').evaluate((el) => ({ op: getComputedStyle(el).opacity, pe: getComputedStyle(el).pointerEvents }));
  expect(cue).toEqual({ op: '0', pe: 'none' });
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

// OneDrive isn't switched on yet, so no page a visitor can reach claims it (Google Drive and Dropbox are live).
test('visitor pages only promise the photo storage that works', async ({ page }) => {
  for (const path of ['/', '/try', '/privacy', '/terms', '/vendors']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const text = await page.evaluate(() => document.documentElement.innerHTML);
    expect(text, path).not.toMatch(/one\s?drive/i);
  }
  await page.goto('/');
  await expect(page.getByText('Guests’ photos to your own Google Drive or Dropbox').first()).toBeAttached();
});

test('the sample night-before forecast reads "0% rain", never "0%% rain"', async ({ page }) => {
  await page.goto('/demo/tomorrow');
  await expect(page.getByText(/^\d+% rain$/).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/%%/)).toHaveCount(0);
});

test('the sample photo page names the couple in the browser tab (it was blank)', async ({ page }) => {
  await page.goto('/demo/photos');
  await expect(page).toHaveTitle(/ & .+ · photos$/, { timeout: 20_000 });
});

test('the sample vendor account: See your page and Sign out are easy taps (44px or more)', async ({ page }, info) => {
  await page.goto('/vendors/me?sample=1');
  // On a phone they're in More (the tab bar's last tab; send-11, Job 28).
  if (phone(info.project.name)) await page.getByRole('navigation', { name: 'Quick menu' }).getByRole('button', { name: /^More/ }).click();
  for (const el of [page.getByRole('link', { name: 'See your page' }), page.getByRole('button', { name: 'Sign out' })]) {
    await expect(el).toBeVisible({ timeout: 20_000 });
    expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  }
});

test('a guest’s invitation never downloads the sample app or the planner’s form rules (about 23 KB it didn’t need)', async ({ page }) => {
  const scripts: string[] = [];
  page.on('response', (r) => {
    if (/\.js(\?|$)/.test(r.url())) scripts.push(new URL(r.url()).pathname);
  });
  await page.goto('/demo');
  await expect(page.getByText('Not you?').first()).toBeAttached({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.filter((s) => /\/(planner|demo)-[^/]*\.js$/.test(s))).toEqual([]);
});

test('the sample app still answers in the browser (its answers load when it opens)', async ({ page }) => {
  const problems = await watch(page);
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  await page.goto('/admin/demo/wedding/guests');
  await expect(page.getByText('Priya Nair').first()).toBeVisible({ timeout: 20_000 });
  expect(problems).toEqual([]);
});

test('the sample app: Help opens Help (it used to land back on the overview)', async ({ page }) => {
  const problems = await watch(page);
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  await page.goto('/admin/demo/wedding/overview');
  // The sample has the new menu (send-19): Help is in More on a phone and on a computer.
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }).click();
  await page.getByRole('link', { name: 'Help', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Help', level: 1 })).toBeVisible({ timeout: 20_000 });
  expect(new URL(page.url()).pathname).toBe('/admin/demo/account/help');
  expect(problems).toEqual([]);
});

test('front page questions: each whole row opens its answer (44px or more), not just the words', async ({ page }) => {
  await page.goto('/');
  const q = page.locator('summary', { hasText: 'Is it a subscription?' });
  await q.scrollIntoViewIfNeeded();
  expect((await q.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await q.click({ position: { x: 4, y: 4 } });
  await expect(page.getByText('Nothing renews', { exact: false }).first()).toBeVisible();
});

test('front page header: the logo (home) is a 44px tap, as on /for-vendors and /try (it was 40px)', async ({ page }) => {
  await page.goto('/');
  const logo = page.locator('header').getByRole('link', { name: 'The Yes List' }).first();
  expect((await logo.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
});

test('front page sign-up: "Already have one? Sign in" is a 44px tap, tall and wide (it was 42px wide on a phone)', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('form').getByRole('link', { name: 'Sign in', exact: true });
  await link.scrollIntoViewIfNeeded();
  const box = (await link.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(43.5);
  expect(box.width).toBeGreaterThanOrEqual(43.5);
});

test('the sample seating PDF: Save as PDF is a 44px tap (it was 37px tall)', async ({ page }) => {
  await page.goto('/demo/seating-pdf');
  const save = page.getByRole('button', { name: 'Save as PDF' });
  await expect(save).toBeVisible({ timeout: 20_000 });
  expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
});

test('the sample vendor account: no card runs past the edge of the screen (Needs you and Coming up were cut off on a phone)', async ({ page }) => {
  await page.goto('/vendors/me?sample=1');
  await expect(page.getByRole('region', { name: 'Next 3 things' })).toBeVisible({ timeout: 20_000 });
  const past = await page.evaluate(() =>
    [...document.querySelectorAll('main section')]
      .map((el) => ({ label: el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 30), r: el.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && x.r.right > window.innerWidth + 1)
      .map((x) => `${x.label}: ${Math.round(x.r.right)}px`),
  );
  expect(past).toEqual([]);
});

test('the sample message board: a tap just above or below Reply still hits it (a 44px target)', async ({ page }) => {
  await page.goto('/demo/board');
  const reply = page.getByRole('button', { name: 'Reply', exact: true }).first();
  await expect(reply).toBeVisible({ timeout: 20_000 });
  await reply.scrollIntoViewIfNeeded();
  const hits = await reply.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    return [r.top - 8, r.bottom + 8].map((y) => document.elementFromPoint(x, y)?.closest('button') === el);
  });
  expect(hits).toEqual([true, true]);
});

test('the sample message board: each heart is a 44px tap, however few likes it has (a single-digit heart was 43.6px wide)', async ({ page }) => {
  await page.goto('/demo/board');
  const hearts = page.locator('button[aria-pressed]');
  await expect(hearts.first()).toBeVisible({ timeout: 20_000 });
  for (const h of await hearts.all()) {
    await h.scrollIntoViewIfNeeded();
    const t = await h.evaluate((el) => {
      const before = getComputedStyle(el, '::before');
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2;
      return { w: parseFloat(before.width), h: parseFloat(before.height), left: document.elementFromPoint(r.left - 4, y)?.closest('button') === el, right: document.elementFromPoint(r.right + 7, y)?.closest('button') === el };
    });
    expect(t.w, 'tap width').toBeGreaterThanOrEqual(44);
    expect(t.h, 'tap height').toBeGreaterThanOrEqual(44);
    expect([t.left, t.right]).toEqual([true, true]);
  }
});

test('the sample app: Overview’s Guest list, Everyone, Add them and Set it up, and Seating’s The rules are 44px taps (were 43.5px)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  // The tap area: the button itself, or its invisible edge (::before) when that's bigger.
  const tap = (l: Locator) => l.evaluate((el) => Math.max(el.getBoundingClientRect().height, parseFloat(getComputedStyle(el, '::before').height) || 0));
  await page.goto('/admin/demo/wedding/overview');
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  // Each shows only when the sample has something for it (replies in, a role or the day still to set up).
  for (const name of ['Guest list', 'Everyone', 'Add them', 'Set it up']) {
    const b = page.getByRole('button', { name, exact: true });
    if (await b.count()) expect(await tap(b.first()), name).toBeGreaterThanOrEqual(44);
  }
  await page.goto('/admin/demo/wedding/seating');
  const rules = page.getByRole('button', { name: /^The rules \(/ });
  await page.waitForLoadState('networkidle');
  if (await rules.count()) expect(await tap(rules.first()), 'The rules').toBeGreaterThanOrEqual(44);
});

test('the sample app overview: at most three next things, each a 44px button', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  await page.goto('/admin/demo/wedding/overview');
  const next = page.getByRole('region', { name: 'Next 3 things' });
  await expect(next).toBeVisible({ timeout: 20_000 });
  const buttons = await next.getByRole('button').all();
  expect(buttons.length).toBeLessThanOrEqual(3);
  for (const b of buttons) {
    await b.scrollIntoViewIfNeeded();
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  }
});

test('the vendor account wears their look: five places down the side on a computer, along the bottom on a phone', async ({ page }, info) => {
  const problems = await watch(page);
  await page.goto('/vendors/me?sample=1');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeAttached();
  if (!phone(info.project.name)) {
    const side = page.getByRole('navigation', { name: 'Your vendor account' });
    await expect(side).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Quick menu' })).toBeHidden();
    await expect(side.getByRole('button')).toHaveCount(5);
    await side.getByRole('button', { name: 'Your listing' }).click();
  } else {
    // send-11, Job 28: the couple's tab bar: Overview, Couples, Enquiries, Calendar, More; no menu button at the top.
    const bar = page.getByRole('navigation', { name: 'Quick menu' });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button')).toHaveCount(5);
    for (const [i, name] of [/^Overview/, /^Couples/, /^Enquiries/, /^Calendar/, /^More/].entries()) await expect(bar.getByRole('button').nth(i)).toHaveAccessibleName(name);
    for (const b of await bar.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await expect(page.getByRole('button', { name: 'Open the menu' })).toHaveCount(0);
    // More opens the account sheet from the bottom (Escape closes it); Your listing is in it.
    await bar.getByRole('button', { name: /^More/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Your vendor account' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await bar.getByRole('button', { name: /^More/ }).click();
    await sheet.getByRole('button', { name: /^Your listing/ }).click();
  }
  // Your look sits inside Your listing.
  await page.getByRole('navigation', { name: 'Your listing' }).getByRole('button', { name: 'Your look' }).click();
  await expect(page).toHaveURL(/tab=look/);
  await expect(page.getByRole('heading', { name: 'Your look', level: 1 })).toBeVisible();
  // A colour set shows straight away; Save keeps it; hiding a place takes it out of the menu.
  await page.getByRole('radio', { name: 'Ocean' }).click();
  await expect(page.getByRole('radio', { name: 'Ocean' })).toHaveAttribute('aria-checked', 'true');
  const proposals = page.getByRole('listitem').filter({ hasText: 'Proposals' }).getByRole('button', { name: 'In the menu' });
  await proposals.click();
  await page.getByRole('button', { name: 'Save your look' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
  if (!phone(info.project.name)) await expect(page.getByRole('navigation', { name: 'Your vendor account' }).getByRole('button', { name: 'Proposals' })).toHaveCount(0);
  expect(await sideways(page), 'scrolls sideways').toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('Sentinel retest: vendor links, /try and the demo bar are 44px taps; the sample shows no [placeholders]', async ({ page }, info) => {
  const tall = async (loc: ReturnType<Page['locator']>, what: string) => {
    await loc.scrollIntoViewIfNeeded();
    expect((await loc.boundingBox())!.height, what).toBeGreaterThanOrEqual(43.5);
  };
  // The sales page links no vendor pages (send-10); /vendors/join is still its own page.
  await page.goto('/');
  await expect(page.locator('footer').last().getByRole('link', { name: /List your business/ })).toHaveCount(0);
  await page.goto('/vendors/join');
  await tall(page.locator('summary', { hasText: 'Also travel to' }), 'Also travel to');
  await page.locator('summary', { hasText: 'Also travel to' }).click();
  await tall(page.locator('details label').first(), 'a region checkbox');
  await tall(page.getByRole('button', { name: '+ Add a package' }), '+ Add a package');
  // /try: the stale error clears once the name is in; every link a 44px tap; Terms is there.
  await page.goto('/try');
  await page.getByRole('button', { name: 'Start my free trial' }).click();
  await expect(page.getByRole('alert')).toHaveText('Please add your first name.');
  await page.getByLabel('Your first name').fill('Harriet');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await tall(page.getByRole('link', { name: 'The Yes List' }).first(), '/try wordmark');
  await tall(page.getByRole('link', { name: 'Privacy' }), '/try Privacy');
  await tall(page.getByRole('link', { name: 'Terms' }), '/try Terms');
  // The sample app's bar.
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  await page.goto('/admin/demo/wedding/overview');
  const bar = page.getByRole('region', { name: 'Sample wedding' });
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await tall(bar.getByRole('link', { name: 'Back to The Yes List' }), 'demo Back');
  for (const r of await bar.getByRole('radio').all()) await tall(r, 'plan pill');
  await tall(bar.getByRole('link', { name: /Start/ }), 'Start yours');
  if (phone(info.project.name)) {
    await expect(bar.getByText('Sample, nothing is sent')).toBeVisible();
    // Home's Next 3 things (the quick actions' place): every button fits the screen.
    for (const b of await page.getByRole('region', { name: 'Next 3 things' }).getByRole('button').all()) {
      const box = (await b.boundingBox())!;
      expect(box.x + box.width, 'a Next 3 things button fits').toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  }
  // No [placeholder] in what a guest reads on the sample invitation.
  await page.goto('/demo');
  await expect(page.getByRole('button', { name: 'Open invitation' })).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => document.body.innerText.includes('['))).toBe(false);
});

test('VS-02: on the sample, the bar and Music never cover the card, the reply or the timeline; the invitation never widens', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/demo');
  // The bar's taps are 44px.
  for (const link of await page.locator('[data-sample-banner] a, [data-sample-banner] button').all()) {
    expect((await link.boundingBox())!.height, (await link.textContent()) ?? '').toBeGreaterThanOrEqual(44);
  }
  // The closed envelope's seal area is below the bar.
  const bar = (await page.locator('[data-sample-banner]').boundingBox())!;
  const frame = (await page.locator('.yl-sample').boundingBox())!;
  expect(frame.y, 'the invitation starts below the bar').toBeGreaterThanOrEqual(bar.y + bar.height - 1);
  await page.getByRole('button', { name: 'Open invitation' }).click();
  await expect(page.getByRole('button', { name: 'Add to calendar' }).first()).toBeAttached({ timeout: 20_000 });
  // The opening has finished and settled (the faded envelope is taken out).
  await expect(page.locator('.yl-sample[data-opened]')).toBeAttached({ timeout: 20_000 });
  await page.waitForTimeout(800);
  const covered = async (sel: string) => {
    const el = page.locator(sel).first();
    await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    return el.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const t = { top: Math.max(r.top, 0), bottom: Math.min(r.bottom, window.innerHeight) };
      return [...document.querySelectorAll('[data-sample-banner], button, #inv-cue')]
        .filter((c) => !c.closest('#inv-scroll') && !c.closest('[data-sample-banner] *'))
        .filter((c) => {
          const s = getComputedStyle(c);
          return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0 && (c.matches('[data-sample-banner], #inv-cue') || /music/i.test(`${c.textContent} ${c.getAttribute('aria-label')}`));
        })
        .filter((c) => {
          const b = c.getBoundingClientRect();
          return b.width > 0 && b.top < t.bottom && b.bottom > t.top && b.left < r.right && b.right > r.left;
        })
        .map((c) => (c.getAttribute('aria-label') || c.textContent || c.tagName).trim().slice(0, 30));
    });
  };
  expect(await covered('#inv-scroll [data-add-to-calendar]'), 'Add to calendar').toEqual([]);
  expect(await covered('#inv-scroll >> text=/can.t make it/i'), 'the decline reply').toEqual([]);
  expect(await covered('#inv-scroll section[data-screen-label="03 Timeline"] h2, #inv-scroll section[data-screen-label="03 Timeline"] div'), 'the timeline').toEqual([]);
  const wide = await page.evaluate(() => {
    const r = document.querySelector('[aria-label="Open invitation"]')!;
    return [r.scrollWidth, r.clientWidth, document.documentElement.scrollWidth, document.documentElement.clientWidth];
  });
  expect(wide[0], 'the open invitation never widens').toBe(wide[1]);
  expect(wide[2], 'the page never widens').toBe(wide[3]);
  expect(problems).toEqual([]);
});

test('VS-03: the live invitation is in the first screen of the front page, on a phone too', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/');
  const frame = page.getByTitle(/^Sample invitation for/);
  await expect(frame).toBeAttached({ timeout: 20_000 });
  // The phone's screen (the envelope's flaps and seal are in its top half) starts inside the first screen,
  // with at least its top 40% showing.
  const screenBox = (await frame.locator('xpath=..').boundingBox())!;
  const fold = page.viewportSize()!.height;
  expect(screenBox.y + screenBox.height * 0.4, 'the envelope is above the fold').toBeLessThanOrEqual(fold);
  for (const name of ['Start your wedding', 'Book a free trial']) {
    expect((await page.getByRole('link', { name }).first().boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
  }
  expect(await sideways(page), 'scrolls sideways').toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('VS-04: the designs are 3:4 portraits with ink names, the filter chips are 44px, nothing sideways', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/designs');
  const chips = page.getByRole('group', { name: 'Moods' }).getByRole('button');
  for (const chip of await chips.all()) expect((await chip.boundingBox())!.height, (await chip.textContent()) ?? '').toBeGreaterThanOrEqual(44);
  expect((await page.getByRole('link', { name: '← Home' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const tiles = page.getByRole('radiogroup', { name: 'Designs' }).getByRole('radio');
  expect(await tiles.count()).toBeGreaterThan(20);
  for (const tile of (await tiles.all()).slice(0, 6)) {
    const art = (await tile.locator('span').first().boundingBox())!;
    expect(Math.abs(art.width / art.height - 0.75), 'a 3:4 portrait').toBeLessThan(0.03);
    const name = tile.locator('span').nth(-2);
    expect(await name.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(51, 64, 47)');
  }
  expect(await sideways(page), 'scrolls sideways').toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('the sample app on a phone: Seating’s About this stage, The rules and Stage, Preview as, the meal boxes and Help’s Send are 44px taps', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone only');
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  const tall = (el: Element) => {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 30);
    const y = r.top + r.height / 2;
    return [y - 21, y + 21].map((yy) => {
      const hit = document.elementFromPoint(x, yy);
      return !!hit && (hit === el || el.contains(hit));
    });
  };
  const high = async (l: Locator) => (await l.boundingBox())!.height;
  // Meals: the set menu's boxes and each guest's menu (were 36 to 42px).
  await page.goto('/admin/demo/wedding/dietary');
  const entree = page.getByRole('textbox', { name: 'Set menu: Entrée' });
  await expect(entree).toBeVisible({ timeout: 20_000 });
  expect(await high(entree)).toBeGreaterThanOrEqual(43.5);
  for (const m of (await page.getByRole('combobox', { name: /^Menu for / }).all()).slice(0, 3)) expect(await high(m)).toBeGreaterThanOrEqual(43.5);
  // Help: Send (was 41px).
  await page.goto('/admin/demo/account/help');
  const send = page.getByRole('button', { name: 'Send', exact: true }).first();
  await expect(send).toBeVisible({ timeout: 20_000 });
  expect(await high(send)).toBeGreaterThanOrEqual(43.5);
  // Seating (with the sample's stage and rules): About this stage and The rules were 20px, Stage 36px.
  await page.goto('/admin/demo/wedding/seating');
  await page.waitForLoadState('networkidle');
  const about = page.locator('summary', { hasText: 'About this stage' });
  if (await about.count()) {
    expect(await about.evaluate(tall)).toEqual([true, true]);
    await about.click();
    expect(await high(page.getByRole('combobox', { name: 'Stage' }))).toBeGreaterThanOrEqual(43.5);
  }
  const rules = page.getByRole('button', { name: /^The rules \(/ });
  if (await rules.count()) expect(await rules.evaluate(tall)).toEqual([true, true]);
  // Invitation pages: Preview as (was 40px).
  await page.goto('/admin/demo/wedding/pages');
  await page.waitForLoadState('networkidle');
  const as = page.locator('select', { has: page.locator('option', { hasText: 'Someone without their link' }) });
  if (await as.count()) expect(await high(as.first())).toBeGreaterThanOrEqual(43.5);
});

test('the sample app on a phone: Seating’s Not seated names, Seat together and the group filter are 44px taps', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone only');
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  await page.goto('/admin/demo/wedding/seating');
  await page.waitForLoadState('networkidle');
  // Each name still to seat and Seat together were 40px; the group filter 36px.
  const heading = page.getByRole('heading', { name: 'Not seated' });
  if (!(await heading.count())) return;
  const list = heading.locator('xpath=../..');
  const names = list.locator('button.rounded-full');
  for (const b of (await names.all()).slice(0, 4)) expect((await b.boundingBox())!.height, (await b.textContent()) ?? '').toBeGreaterThanOrEqual(43.5);
  for (const b of (await list.getByRole('button', { name: 'Seat together' }).all()).slice(0, 2)) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  const groups = page.getByRole('combobox', { name: 'Show group' });
  if (await groups.count()) expect((await groups.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
});

test('the sample app on a phone: Help, Preview, Group by side and the dietary + chips are 44px taps', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone only');
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  // A tap 21px above or below the middle (a 44px finger) still lands on it.
  // (In the middle of the screen: the sample's bar along the bottom would cover it otherwise.)
  const tall = (el: Element) => {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return [y - 21, y + 21].map((yy) => {
      const hit = document.elementFromPoint(x, yy);
      return !!hit && (hit === el || el.contains(hit));
    });
  };
  await page.goto('/admin/demo/wedding/guests');
  const targets = [
    page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }),
    page.getByRole('link', { name: /^Preview .+’s invitation$/ }).first(),
    page.getByRole('button', { name: /^Group(ed)? by side/ }).first(),
  ];
  for (const t of targets) {
    await expect(t).toBeVisible({ timeout: 20_000 });
    expect(await t.evaluate(tall), await t.evaluate((el) => el.textContent ?? '')).toEqual([true, true]);
  }
  await page.goto('/admin/demo/wedding/dietary');
  const chip = page.getByRole('button', { name: /^\+ (Vegetarian|Vegan|Gluten free|Dairy free)$/ }).first();
  await expect(chip).toBeVisible({ timeout: 20_000 });
  expect(await chip.evaluate(tall)).toEqual([true, true]);
  // The guest row's pills (Guest list · Meals & allergies · Seating); the new menu has no ← Home (send-19).
  await expect(page.locator('a:visible', { hasText: /←\s*Home/ })).toHaveCount(0);
  for (const t of [page.getByRole('navigation', { name: 'Guest planning' }).getByRole('link', { name: 'Seating' })]) {
    await expect(t).toBeVisible();
    expect(await t.evaluate(tall), await t.evaluate((el) => el.textContent ?? '')).toEqual([true, true]);
  }
  // The overview's figures say all of it: "guests · 23 invitations said yes" is never cut off.
  await page.goto('/admin/demo/wedding/overview');
  const figures = page.getByRole('region', { name: 'Replies at a glance' }).getByRole('button');
  await expect(figures.first()).toBeVisible({ timeout: 20_000 });
  for (const f of await figures.all()) {
    const cut = await f.evaluate((el) => [...el.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).overflow === 'hidden'));
    expect(cut, (await f.textContent()) ?? '').toBe(false);
  }
});

test('the guest photo page on a phone: every frame and look chip is a 44px tap', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone only');
  const tall = (el: Element) => {
    el.scrollIntoView({ block: 'nearest', inline: 'center' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return [y - 21, y + 21].map((yy) => {
      const hit = document.elementFromPoint(x, yy);
      return !!hit && (hit === el || el.contains(hit));
    });
  };
  await page.goto('/demo/photos');
  // The sample starts at step 2 (a name is already there); a fresh guest page asks for a name first.
  const name = page.locator('form input').first();
  const filters = page.getByRole('radiogroup', { name: 'Filter' });
  await expect(filters.or(name).first()).toBeVisible({ timeout: 20_000 });
  if (await name.isVisible()) {
    await name.fill('Ava');
    await name.press('Enter');
  }
  for (const group of ['Filter', 'Look']) {
    const chips = page.getByRole('radiogroup', { name: group }).getByRole('radio');
    await expect(chips.first()).toBeVisible({ timeout: 20_000 });
    for (const chip of await chips.all()) expect(await chip.evaluate(tall), `${group}: ${await chip.textContent()}`).toEqual([true, true]);
  }
  expect(await sideways(page), 'scrolls sideways').toBeLessThanOrEqual(1);
});

test('Sentinel residuals: footer Home and Terms and the /try Terms are 44x44 at 375, 390 and 1440; the sample FAQ names who to contact', async ({ page }) => {
  for (const width of [375, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, name, where] of [
      ['/', 'Terms', 'footer'],
      ['/terms', 'Home', 'footer'],
      ['/terms', 'Terms', 'footer'],
      ['/try', 'Terms', 'form'],
    ] as const) {
      await page.goto(path);
      const link = page.locator(where).getByRole('link', { name, exact: true }).first();
      await link.scrollIntoViewIfNeeded();
      const box = (await link.boundingBox())!;
      expect(box.width, `${path} ${name} width at ${width}`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${path} ${name} height at ${width}`).toBeGreaterThanOrEqual(44);
    }
  }
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Open invitation' }).click();
  await expect(page.locator('#inv-scroll').getByText('Call or text Harriet & Theo on', { exact: false }).first()).toBeAttached({ timeout: 20_000 });
});

test('Sentinel phase 1: the closed sample is no wider than the screen, and the /try newsletter choice is a 44px tap', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByRole('button', { name: 'Open invitation' })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const closed = await page.evaluate(() => {
    const r = document.querySelector('[aria-label="Open invitation"]')!;
    return [r.scrollWidth, r.clientWidth];
  });
  expect(closed[0], 'the closed invitation never widens').toBe(closed[1]);
  await page.goto('/try');
  const news = page.locator('form label').filter({ has: page.locator('input[type="checkbox"]') }).first();
  expect((await news.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('Simplify Job 1: a signed-in couple sees five menu items (Home, Guests, Invitation, Plan, Settings), nothing sideways', async ({ page }, info) => {
  const n = Date.now() % 1_000_000;
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.77.${n % 250}.${(n >> 8) % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `menu-${n}@example.com`, passcode: 'menu-passcode-1', date: '2027-03-20', guests: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
  const wid = ((await res.json()) as { weddingId: string }).weddingId;
  for (const width of phone(info.project.name) ? [375, 390] : [1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/admin/${wid}`);
    // Home is the wedding's own overview.
    await expect(page).toHaveURL(new RegExp(`/admin/${wid}/wedding/overview`), { timeout: 20_000 });
    if (phone(info.project.name)) {
      // send-11, Job 26: the tab bar (Home, Guests, Invitation, Plan, More); Settings & Account is in More.
      const bar = page.getByRole('navigation', { name: 'Admin' });
      await expect(bar.getByRole('button')).toHaveCount(5);
      for (const [i, name] of [/^Home/, /^Guests/, /^Invitation/, /^Plan/, /^More/].entries()) await expect(bar.getByRole('button').nth(i)).toHaveAccessibleName(name);
      await bar.getByRole('button', { name: /^More/ }).click();
      const more = page.getByRole('dialog', { name: 'More' });
      await expect(more.getByRole('button', { name: 'Settings & Account' })).toBeVisible();
      // A new wedding starts with its optional tools off: none of them in More.
      for (const name of ['Texts', 'Photos', 'Wedding party']) await expect(more.getByRole('button', { name, exact: true })).toHaveCount(0);
      await more.getByRole('button', { name: 'Close' }).click();
    } else {
      const nav = page.getByRole('navigation', { name: 'Admin' });
      await expect(nav.locator(':scope > div > a:first-child')).toHaveCount(5);
      for (const name of [/^Home/, /^Guests/, /^Invitation/, /^Plan/, /^Settings/]) await expect(nav.getByRole('link', { name }).first()).toBeVisible();
      // A new wedding starts with its optional tools off: none of them in the menu.
      for (const name of ['Texts', 'Photos', 'Wedding party']) await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);
    }
    await expect(page.getByText('RSVP admin')).toHaveCount(0);
    expect(await sideways(page), `sideways at ${width}`).toBeLessThanOrEqual(1);
  }
});

test('sales page previews (send-10): no vendor links, A$87 only, Harriet & Theo, one phone style, the hero closed and uncovered', async ({ page }) => {
  for (const path of ['/', '/try']) {
    await page.goto(path);
    // The page drawn first (an empty page would pass every "not" below).
    await expect(path === '/' ? page.getByRole('heading', { level: 1 }) : page.getByRole('form', { name: 'Book your free trial' })).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    expect((await page.locator('body').innerText()).length, `${path}: drawn`).toBeGreaterThan(200);
    // The partners page's own link (send-17, Job 23) is the one exception: no directory or join links.
    expect(await page.locator('a[href*="vendor"]:not([href="/for-vendors"])').count(), `${path}: vendor links`).toBe(0);
    const text = await page.locator('body').innerText();
    expect(text, `${path}: vendor wording`).not.toMatch(/Vendor directory|List your business/);
    expect(text, `${path}: the sample guests' names`).not.toMatch(/Emma/);
    expect(text, `${path}: old prices`).not.toMatch(/From \$|\$50\b|\$88|\$98|\$39/);
  }
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  expect(await page.locator('body').innerText()).toContain('A$87');
  // The hero: the sample in sales mode, still closed (Tap to open, the couple's names) after a wait.
  const hero = page.locator('iframe[title^="Sample invitation"]').first();
  await expect(hero).toHaveAttribute('src', '/demo?embed=1&sales=1');
  await page.waitForTimeout(4500);
  const inside = page.frameLocator('iframe[title^="Sample invitation"]').first();
  await expect(inside.getByText(/Tap to open/i).first()).toBeVisible();
  // The envelope's own names (the opened card's hidden text also has them).
  await expect(inside.locator('text="Harriet & Theo" >> visible=true').first()).toBeVisible();
  // Nothing over the hero's phone: every point of it belongs to it.
  const frame = page.locator('[data-phone-frame]').first();
  // In the middle of the screen (a phone's bar along the bottom is the screen's edge, like the browser's own).
  await frame.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  const covered = await frame.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pts = [[0.5, 0.5], [0.15, 0.1], [0.85, 0.1], [0.15, 0.9], [0.85, 0.9], [0.5, 0.95]];
    return pts.filter(([x, y]) => {
      const hit = document.elementFromPoint(r.left + r.width * x!, r.top + r.height * y!);
      return !hit || !el.contains(hit);
    }).length;
  });
  expect(covered, 'points of the hero phone covered').toBe(0);
  // One preview style: every phone on the page has the same shadow and the same width.
  const looks = await page.locator('[data-phone-frame]').evaluateAll((els) =>
    els.filter((e) => (e as HTMLElement).offsetParent).map((e) => ({ shadow: getComputedStyle(e).boxShadow, w: Math.round(e.getBoundingClientRect().width) })),
  );
  expect(looks.length).toBeGreaterThanOrEqual(3);
  expect(new Set(looks.map((l) => l.shadow)).size).toBe(1);
  expect(new Set(looks.map((l) => l.w)).size).toBe(1);
  // /try: the date in day / month / year.
  await page.goto('/try');
  const date = page.getByPlaceholder('dd/mm/yyyy');
  await expect(date).toBeVisible();
  await expect(page.getByText(/Day \/ month \/ year/)).toBeVisible();
});

test('send-10b: the sample couple admin opens without booking a trial, and never asks the server who is signed in', async ({ page }) => {
  const refused: string[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() === 401) refused.push(r.url());
  });
  await page.goto('/admin/demo/wedding/overview');
  await expect(page.getByRole('region', { name: 'Next 3 things' })).toBeVisible({ timeout: 20_000 });
  expect(page.url()).toContain('/admin/demo/');
  expect(refused).toEqual([]);
});

test('send-10b: on a phone the price line and Start your wedding are in the first screen', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phones only');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  const h = page.viewportSize()!.height;
  for (const [what, loc] of [
    ['Start your wedding', page.getByRole('link', { name: 'Start your wedding' }).first()],
    ['A$87, paid once', page.getByText(/A\$87, paid once/).first()],
    ['texts line', page.getByText(/Texts to guests are extra/).first()],
  ] as const) {
    const b = (await loc.boundingBox())!;
    expect(b.y + b.height, `${what} above the fold`).toBeLessThanOrEqual(h);
  }
});

test('send-10b: the sample vendor on a phone: Next 3 things and All enquiries clear of the tab bar; the stage chips wrap', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phones only');
  await page.goto('/vendors/me?sample=1');
  const next = page.getByRole('region', { name: 'Next 3 things' });
  await expect(next).toBeVisible({ timeout: 20_000 });
  const bar = page.getByRole('navigation', { name: 'Quick menu' });
  const barTop = (await bar.boundingBox())!.y;
  // In the first screen, above the bar: every one of the three and "All enquiries".
  for (const b of await next.getByRole('button').all()) {
    const r = (await b.boundingBox())!;
    expect(r.y + r.height, `${await b.textContent()} above the tab bar`).toBeLessThanOrEqual(barTop + 0.5);
  }
  // The bottom of the page ends clear of the bar.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const lastBottom = await page.evaluate(() => {
    const els = [...document.querySelectorAll('main > *')];
    return Math.max(...els.map((e) => e.getBoundingClientRect().bottom));
  });
  expect(lastBottom).toBeLessThanOrEqual((await bar.boundingBox())!.y + 0.5);
  // Enquiries: the stage chips wrap, none cut off ("Quoted" was).
  await bar.getByRole('button', { name: /Enquiries/ }).click();
  const chips = page.getByRole('tablist', { name: 'Show enquiries' }).getByRole('tab');
  await expect(chips.first()).toBeVisible();
  const vw = page.viewportSize()!.width;
  for (const c of await chips.all()) {
    const fits = await c.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    const r = (await c.boundingBox())!;
    expect(fits && r.x >= 0 && r.x + r.width <= vw, `${await c.textContent()} whole on screen`).toBe(true);
  }
});

test('the sample app on a phone: the guest filters, Filters and Help’s buttons are 44px taps (same look)', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone only');
  await page.addInitScript(() => localStorage.setItem('yl.trial', '1'));
  const tall = (el: Element) => {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return [y - 21, y + 21].map((yy) => {
      const hit = document.elementFromPoint(x, yy);
      return !!hit && (hit === el || el.contains(hit));
    });
  };
  const check = async (t: import('@playwright/test').Locator) => {
    await expect(t).toBeVisible({ timeout: 20_000 });
    expect(await t.evaluate(tall), (await t.textContent())?.trim() ?? '').toEqual([true, true]);
  };
  await page.goto('/admin/demo/wedding/guests');
  await check(page.getByRole('button', { name: /^Still to reply/ }).first());
  await check(page.getByRole('button', { name: /^Filters/ }).first());
  expect(await sideways(page), 'scrolls sideways').toBeLessThanOrEqual(1);
  await page.goto('/admin/demo/account/help');
  await check(page.getByRole('button', { name: /^Watch:/ }).first());
  await check(page.getByRole('radio', { name: 'An idea' }));
  // The vendor sample: the couples' filter chips and Recommend us's buttons.
  await page.goto('/vendors/me?sample=1&tab=couples');
  await check(page.getByRole('button', { name: /^Booked you/ }));
  await page.goto('/vendors/me?sample=1&tab=recommend');
  await check(page.getByRole('button', { name: 'Copy your link' }));
  // 1 December: Recommend us's "The message" (21px), the calendar's month arrows (40px), Couples' search and
  // invite boxes and Send an invitation (40 to 43px), and the × on Your listing's venue chips (36px).
  await check(page.locator('summary', { hasText: 'The message' }));
  await page.goto('/vendors/me?sample=1&tab=calendar');
  await check(page.getByRole('button', { name: 'Previous month' }));
  await check(page.getByRole('button', { name: 'Next month' }));
  // 6 December: each day of the month was 40px wide on a phone; now 44px wide (and 54px tall).
  const days = page.getByRole('button', { name: /^\w{3} \d{1,2} \w+ \d{4}/ });
  await expect(days.first()).toBeVisible();
  for (const d of (await days.all()).slice(0, 7)) {
    const r = (await d.boundingBox())!;
    expect(Math.min(r.width, r.height), (await d.getAttribute('aria-label')) ?? '').toBeGreaterThanOrEqual(43.5);
  }
  await page.goto('/vendors/me?sample=1&tab=couples');
  await check(page.getByRole('searchbox', { name: 'Find a couple' }));
  const send = page.getByRole('button', { name: 'Send an invitation' });
  if (await send.count()) await check(send);
  await page.goto('/vendors/me?sample=1&tab=listing');
  const off = page.getByRole('button', { name: /^Take .+ off$/ }).first();
  if (await off.count()) await check(off);
  // 5 December: a long venue name squeezed the chip's × to 29px wide; every × is 44px wide too (36px and its 4px edge).
  for (const b of await page.getByRole('button', { name: /^Take .+ off$/ }).all()) {
    await b.scrollIntoViewIfNeeded();
    const wide = await b.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2;
      const x = r.left + r.width / 2;
      return [x - 21, x + 21].map((xx) => {
        const hit = document.elementFromPoint(xx, y);
        return !!hit && (hit === el || el.contains(hit));
      });
    });
    expect(wide, (await b.getAttribute('aria-label')) ?? '').toEqual([true, true]);
  }
});

test('send-11, Jobs 26 and 27: a couple with two events: one menu (the tab bar on a phone, the sidebar on a computer), one event switcher, nothing under the bar', async ({ page }, info) => {
  const problems = await watch(page);
  const n = Date.now() % 1_000_000;
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.78.${n % 250}.${(n >> 8) % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `tabs-${n}@example.com`, passcode: 'tabs-passcode-1', date: '2027-03-20', guests: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
  const wid = ((await res.json()) as { weddingId: string }).weddingId;
  // A second event on the same account ("+ Create new event").
  const another = await page.request.post('/api/a/signup/another', { data: { name1: 'Harriet', name2: 'Theo', event: 'Engagement party', date: '2026-12-12' } });
  expect(another.status(), await another.text()).toBe(200);
  const wid2 = ((await another.json()) as { weddingId: string }).weddingId;
  await page.goto(`/admin/${wid}`);
  await expect(page).toHaveURL(new RegExp(`/admin/${wid}/wedding/overview`), { timeout: 20_000 });
  const vh = page.viewportSize()!.height;
  // Exactly one menu on each size of screen.
  await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(1);
  if (!phone(info.project.name)) {
    await expect(page.locator('[data-tab-bar]')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: /^Settings/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Event: / })).toHaveCount(1);
    await expect(page.getByRole('combobox', { name: 'Event' })).toHaveCount(0);
    expect(problems).toEqual([]);
    return;
  }
  const bar = page.getByRole('navigation', { name: 'Admin' });
  const box = (await bar.boundingBox())!;
  expect(Math.round(box.height), 'the bar is 56px (no safe area here)').toBe(56);
  expect(Math.round(box.y + box.height)).toBe(vh);
  for (const b of await bar.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('button', { name: /^Menu/ })).toHaveCount(0);
  await expect(page.locator('header').getByRole('link', { name: 'Help' })).toHaveCount(0);
  // More rises from the bottom, with the one event switcher: both events listed; one tap switches.
  await bar.getByRole('button', { name: /^More/ }).click();
  const more = page.getByRole('dialog', { name: 'More' });
  await expect(more).toBeVisible();
  const sheet = (await more.boundingBox())!;
  expect(Math.round(sheet.y + sheet.height)).toBe(vh);
  await expect(page.getByRole('button', { name: /^Event: / })).toHaveCount(1);
  await more.getByRole('button', { name: /^Event: / }).click();
  const list = page.getByRole('dialog', { name: 'Your events' });
  await expect(list.getByRole('button', { name: /Engagement party/ })).toBeVisible();
  await list.getByRole('button', { name: /Engagement party/ }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/${wid2}/`), { timeout: 20_000 });
  // After switching: still one menu, and More's switcher is the only event control.
  await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(1);
  await expect(page.getByRole('combobox', { name: 'Event' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }).click();
  await expect(page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: /^Event: / })).toHaveCount(1);
  await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Close' }).click();
  // Guests: Add guest in the bar above the tabs; the page ends clear of both.
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^Guests/ }).click();
  const add = page.locator('[data-phone-actions]').getByRole('button', { name: 'Add guest' });
  await expect(add).toBeVisible({ timeout: 20_000 });
  const actions = (await page.locator('[data-phone-actions]').boundingBox())!;
  const barTop = (await page.getByRole('navigation', { name: 'Admin' }).boundingBox())!.y;
  expect(actions.y + actions.height).toBeLessThanOrEqual(barTop + 0.5);
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const lastBottom = await page.evaluate(() => Math.max(...[...document.querySelectorAll('main > *')].map((e) => e.getBoundingClientRect().bottom)));
  expect(lastBottom, 'the page ends above the action bar').toBeLessThanOrEqual(actions.y + 0.5);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('send-11 / send-15: the front page on a phone: one bar along the bottom (Menu and Start your wedding), the menu rises from the bottom, the bar steps aside at the sign-up form', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phones only');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  const vh = page.viewportSize()!.height;
  const bar = page.getByRole('region', { name: 'Start your wedding' });
  await expect(bar).toBeVisible();
  const b = (await bar.boundingBox())!;
  expect(Math.round(b.y + b.height)).toBe(vh);
  for (const el of [bar.getByRole('link', { name: 'Start your wedding' }), bar.getByRole('button', { name: 'Menu' })]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Nothing else along the top: the header has no menu and no Get started.
  await expect(page.locator('header').first().getByRole('link', { name: 'Get started', exact: true })).toBeHidden();
  // The sign-up form itself on screen: the bar steps aside.
  await page.locator('#start').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(bar).toHaveCount(0);
  // The menu: a sheet up from the bottom.
  await page.evaluate(() => window.scrollTo(0, 0));
  await bar.getByRole('button', { name: 'Menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  const m = (await menu.boundingBox())!;
  expect(Math.round(m.y + m.height)).toBe(vh);
});

test('send-12, Job 14: joining as Venues asks for the address and capacity, never travel regions; nothing sideways, 44px fields', async ({ page }) => {
  const problems = await watch(page);
  await page.goto('/vendors/join');
  const what = page.getByRole('combobox', { name: 'What you do' });
  await expect(what).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Also travel to/)).toBeVisible();
  await what.selectOption('venue');
  await expect(page.getByText(/^Also travel to/)).toBeHidden();
  for (const name of ['Street address', 'Suburb or town', 'Ceremony guests (optional)', 'Reception guests (optional)', 'Hire from ($, optional)', 'ABN (optional, never shown)']) {
    const f = page.getByLabel(name, { exact: true });
    await expect(f).toBeVisible();
    expect((await f.boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
  }
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('send-12: the phone menus all change at 760px; between 760 and 1024 the computer menus show (nothing stranded)', async ({ page }, info) => {
  test.skip(phone(info.project.name), 'resizes a computer window');
  const problems = await watch(page);
  for (const width of [759, 760, 1023, 1024]) {
    const wide = width >= 760;
    await page.setViewportSize({ width, height: 900 });
    // The vendor: the tab bar under 760, the sidebar from 760.
    await page.goto('/vendors/me?sample=1');
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeAttached({ timeout: 20_000 });
    const side = page.getByRole('navigation', { name: 'Your vendor account' });
    const bar = page.getByRole('navigation', { name: 'Quick menu' });
    await expect(wide ? side : bar, `vendor menu at ${width}`).toBeVisible();
    await expect(wide ? bar : side, `vendor second menu at ${width}`).toBeHidden();
    expect(await sideways(page), `vendor sideways at ${width}`).toBeLessThanOrEqual(1);
    // The front page: Menu (a bottom sheet) and the Start bar under 760; the header's links from 760.
    await page.goto('/');
    const header = page.locator('header').first();
    // The page's Start: the header's Get started from 760, the bar's Start your wedding under it (send-15).
    await expect(wide ? header.getByRole('link', { name: 'Get started', exact: true }) : page.getByRole('region', { name: 'Start your wedding' }).getByRole('link', { name: 'Start your wedding' })).toBeVisible({ timeout: 20_000 });
    const menu = page.getByRole('region', { name: 'Start your wedding' }).getByRole('button', { name: 'Menu' });
    const pricing = header.getByRole('link', { name: 'Pricing', exact: true });
    await expect(wide ? pricing : menu, `front menu at ${width}`).toBeVisible();
    await expect(wide ? menu : pricing, `front second menu at ${width}`).toBeHidden();
    // Halfway down (the hero gone, the sign-up form not yet on screen: the Start bar steps aside there).
    await page.locator('section[aria-labelledby="paper-or-phone"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const sticky = page.getByRole('region', { name: 'Start your wedding' });
    if (wide) await expect(sticky).toBeHidden();
    else await expect(sticky).toBeVisible();
    expect(await sideways(page), `front sideways at ${width}`).toBeLessThanOrEqual(1);
  }
  expect(problems).toEqual([]);
});

test('send-15 (1): Settings opens in the sample (More on a phone, the sidebar on a computer, the address): it never lands back on Home', async ({ page }, info) => {
  const problems = await watch(page);
  await page.goto('/admin/demo/wedding/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({ timeout: 20_000 });
  expect(new URL(page.url()).pathname).toBe('/admin/demo/account/settings');
  await page.goto('/admin/demo/wedding/overview');
  if (phone(info.project.name)) {
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }).click();
    await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Settings & Account' }).click();
  } else {
    // The sample has the new menu (send-19): Settings is in More's panel on a computer too.
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }).click();
    await page.locator('[data-more-panel]').getByRole('button', { name: 'Settings & Account' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({ timeout: 20_000 });
  expect(new URL(page.url()).pathname).toBe('/admin/demo/account/settings');
  expect(problems).toEqual([]);
});

test('send-15 (2): on a phone the sample bar sits at the top of the page, in its flow, never over Next 3 things', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phones only');
  await page.goto('/admin/demo/wedding/overview');
  const demo = page.getByRole('region', { name: 'Sample wedding' });
  await expect(demo).toBeVisible({ timeout: 20_000 });
  expect(await demo.evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
  const first = page.getByRole('region', { name: 'Next 3 things' }).getByRole('button').first();
  await first.scrollIntoViewIfNeeded();
  const covered = await first.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !(hit && (hit === el || el.contains(hit)));
  });
  expect(covered, 'the first of Next 3 things is under something').toBe(false);
  for (const b of await demo.getByRole('link').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('send-15 (3): /try on a phone: one bar along the bottom (Menu and Book your free trial) that steps aside at the form', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phones only');
  const problems = await watch(page);
  await page.goto('/try');
  await expect(page.getByRole('form', { name: 'Book your free trial' })).toBeVisible({ timeout: 20_000 });
  const vh = page.viewportSize()!.height;
  const bar = page.getByRole('region', { name: 'Book your free trial' });
  await expect(bar).toBeVisible();
  expect(Math.round((await bar.boundingBox())!.y + (await bar.boundingBox())!.height)).toBe(vh);
  for (const el of [bar.getByRole('link', { name: 'Book your free trial' }), bar.getByRole('button', { name: 'Menu' })]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await bar.getByRole('button', { name: 'Menu' }).click();
  const sheet = page.getByRole('dialog', { name: 'Menu' });
  await expect(sheet.getByRole('link', { name: 'Start your wedding' })).toBeVisible();
  expect(Math.round((await sheet.boundingBox())!.y + (await sheet.boundingBox())!.height)).toBe(vh);
  await page.keyboard.press('Escape');
  await page.getByRole('form', { name: 'Book your free trial' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(bar).toHaveCount(0);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('send-15 (4): on a phone nothing stays under the bars (Invitation Extras, the vendor Coming up, the guest filters); the guest tabs and filters are 44px', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phones only');
  /** Scrolled into view as a phone does (scroll padding keeps it above the bars): fully above the topmost bottom bar. */
  const clear = async (loc: ReturnType<typeof page.locator>, what: string) => {
    await expect(loc).toBeVisible({ timeout: 20_000 });
    await loc.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(250);
    const r = (await loc.boundingBox())!;
    const top = await page.evaluate(() => Math.min(...[...document.querySelectorAll('[data-tab-bar], [data-phone-actions]')].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0).map((b) => b.top)));
    expect(r.y + r.height, `${what} clear of the bars`).toBeLessThanOrEqual(top + 0.5);
  };
  await page.goto('/admin/demo/wedding/pages');
  await clear(page.getByRole('button', { name: /^\d?\s*Extras/ }).first(), 'Invitation Extras');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const lastPage = await page.evaluate(() => Math.max(...[...document.querySelectorAll('main > *')].map((e) => e.getBoundingClientRect().bottom)));
  const actionsTop = (await page.locator('[data-phone-actions]').boundingBox())!.y;
  expect(lastPage, 'the Invitation page ends above the Preview bar').toBeLessThanOrEqual(actionsTop + 0.5);
  await page.goto('/admin/demo/wedding/guests');
  const chips = page.getByRole('button', { name: /^Still to reply/ });
  await clear(chips, 'Guest filter chips');
  expect((await chips.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for (const t of await page.getByRole('navigation', { name: 'Guest planning' }).getByRole('link').all()) expect((await t.boundingBox())!.height, (await t.textContent()) ?? '').toBeGreaterThanOrEqual(44);
  await page.goto('/vendors/me?sample=1');
  const coming = page.getByRole('region', { name: 'Coming up' }).getByRole('button');
  await expect(coming.first()).toBeVisible({ timeout: 20_000 });
  await clear(coming.nth(1), 'the vendor Coming up second row');
});

test('send-18: add a guest, then Add another guest (cleared, same group, first name focused), then Done: back to the list, no duplicates, nothing under the bars', async ({ page }, info) => {
  const problems = await watch(page);
  const n = Date.now() % 1_000_000;
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.79.${n % 250}.${(n >> 8) % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `guests-${n}@example.com`, passcode: 'guests-passcode-1', date: '2027-03-20', guests: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
  const wid = ((await res.json()) as { weddingId: string }).weddingId;
  await page.goto(`/admin/${wid}/wedding/guests`);
  await page.getByRole('button', { name: 'Add guest' }).first().click();
  const sheet = page.getByRole('dialog', { name: /^Guest: / });
  const first = sheet.getByLabel("Main contact's first name");
  await expect(first).toBeFocused({ timeout: 20_000 });
  // Phones: the first screen is names, mobile, email and seats; the rest is folded, closed for a new guest.
  const more = sheet.locator('details', { hasText: 'More details' });
  if (phone(info.project.name)) {
    await expect(more).toHaveCount(1);
    expect(await more.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
    await more.locator('summary').click();
  }
  await sheet.getByLabel('Group (for seating)').fill('Uni friends');
  await first.fill('Ava');
  await sheet.getByLabel("Main contact's last name").fill('Lee');
  await sheet.getByLabel("Main contact's last name").press('Tab');
  const another = sheet.getByRole('button', { name: 'Add another guest' });
  await expect(another).toBeVisible({ timeout: 20_000 });
  // The two buttons: 44px, on top (no bar or note over them), inside the screen.
  const vh = page.viewportSize()!.height;
  for (const b of [another, sheet.getByRole('button', { name: 'Done', exact: true })]) {
    const box = (await b.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y + box.height).toBeLessThanOrEqual(vh + 0.5);
    expect(await b.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === el || el.contains(hit));
    })).toBe(true);
  }
  await another.click();
  // A clean sheet for the next guest: no name, the first name focused, the same group.
  await expect(sheet.getByRole('heading', { name: 'New guest' })).toBeVisible({ timeout: 20_000 });
  await expect(sheet.getByLabel("Main contact's first name")).toHaveValue('');
  await expect(sheet.getByLabel("Main contact's first name")).toBeFocused();
  if (phone(info.project.name)) await sheet.locator('details', { hasText: 'More details' }).locator('summary').click();
  await expect(sheet.getByLabel('Group (for seating)')).toHaveValue('Uni friends');
  await sheet.getByLabel("Main contact's first name").fill('Ben');
  await sheet.getByLabel("Main contact's first name").press('Tab');
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/admin/${wid}/wedding/guests`));
  expect(new URL(page.url()).searchParams.get('g')).toBeNull();
  // Two guests, no blank or doubled one.
  await expect.poll(async () => ((await (await page.request.get(`/api/a/w/${wid}/guests`)).json()) as { guests: { people: { name: string }[] }[] }).guests.map((g) => g.people[0]?.name ?? '').sort(), { timeout: 15_000 }).toEqual(['Ava Lee', 'Ben']);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('send-17: /for-vendors (partnersPage on): eight sections, Join free and Claim your venue, framed lazy WebP shots, no directory; the front page links to it once in the footer', async ({ page }, info) => {
  const problems = await watch(page);
  await page.goto('/for-vendors');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveTitle('For venues & vendors · The Yes List');
  for (const name of [/venue portfolio/i, /Quote requests/i, /Enquiries, kept simple/i, /Specials, free/i, /How it works/i, /Questions/i, /Ready when you are/i]) await expect(page.getByRole('heading', { name })).toBeAttached();
  const join = page.getByRole('link', { name: 'Join free' }).locator('visible=true').first();
  await expect(join).toHaveAttribute('href', '/vendors/join');
  expect((await join.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const claim = page.getByRole('link', { name: 'Claim your venue' }).first();
  await expect(claim).toHaveAttribute('href', '/vendors/join?intent=claim');
  expect((await claim.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.locator('a[href="/vendors"]').count()).toBe(0);
  const imgs = page.locator('[data-app-preview] img');
  expect(await imgs.count()).toBeGreaterThanOrEqual(6);
  expect(await imgs.first().getAttribute('loading')).toBe('eager');
  for (const img of (await imgs.all()).slice(1)) expect(await img.getAttribute('loading')).toBe('lazy');
  // Every shot loads.
  for (const img of await imgs.all()) {
    // The computer's Enquiries shot is hidden on a phone (and the phone one on a computer): only the shown ones load.
    if (!(await img.isVisible())) continue;
    await img.scrollIntoViewIfNeeded().catch(() => undefined);
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0), { timeout: 15_000 }).toBe(true);
  }
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  // Claim your venue: Venues chosen on the join form.
  await page.goto('/vendors/join?intent=claim');
  await expect(page.getByRole('combobox', { name: 'What you do' })).toHaveValue('venue', { timeout: 20_000 });
  await expect(page.getByText(/Claiming your venue\?/)).toBeVisible();
  // The front page: the link in the header on a computer, in the menu on a phone, once in the footer.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  if (phone(info.project.name)) {
    await expect(page.locator('header').first().getByRole('link', { name: 'For venues & vendors' })).toBeHidden();
    await page.getByRole('region', { name: 'Start your wedding' }).getByRole('button', { name: 'Menu' }).click();
    const item = page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'For venues & vendors' });
    await expect(item).toBeVisible();
    expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
  } else {
    await expect(page.locator('header').first().getByRole('link', { name: 'For venues & vendors' })).toBeVisible();
  }
  await expect(page.locator('footer').getByRole('link', { name: 'For venues & vendors' })).toHaveCount(1);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('send-19 (Jobs 48 to 51, the sample has the new menu): one bar on a phone, a 168px sidebar and a 960px column on a computer; Seating shows the plan first; the Home banner photo', async ({ page }, info) => {
  const problems = await watch(page);
  const mob = phone(info.project.name);
  await page.goto('/admin/demo');
  await expect(page.locator('[data-home-banner]')).toBeVisible({ timeout: 20_000 });
  const vw = page.viewportSize()!.width;
  // No ← Home, no floating Ask chip, no Feedback button floating; one Ask control (an icon named Ask).
  await expect(page.getByRole('link', { name: '← Home' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /✦\s*Ask/ })).toHaveCount(0);
  const askBox = (await page.getByRole('button', { name: 'Ask', exact: true }).boundingBox())!;
  expect(Math.round(askBox.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(askBox.height)).toBeGreaterThanOrEqual(44);
  // The banner: the sample's photo under the scrim, its names in script, the pencil (Change photo).
  const banner = page.locator('[data-home-banner="photo"]');
  await expect(banner).toBeVisible();
  const bb = (await banner.boundingBox())!;
  await expect(banner.getByRole('heading', { level: 1 })).toContainText('Harriet');
  const pencil = banner.getByRole('button', { name: 'Change photo' });
  if (mob) {
    // 52px title bar (no safe area here) with the 44px seal and Ask; the five tabs; the banner 20px in, 300 tall.
    const title = (await page.locator('[data-title-bar]').boundingBox())!;
    expect(Math.round(title.height)).toBe(52);
    await expect(page.locator('[data-page-title]')).toHaveText('Home');
    expect(Math.round(bb.x)).toBe(20);
    expect(Math.round(bb.width)).toBe(vw - 40);
    expect(Math.round(bb.height)).toBe(300);
    await expect(pencil).toBeVisible();
    const pb = (await pencil.boundingBox())!;
    expect(Math.round(pb.width)).toBe(44);
    // More: the names, Ask, Settings & Account, Help, Sign out; no event switch (one event).
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: /^More/ }).click();
    const more = page.getByRole('dialog', { name: 'More' });
    await expect(more.getByText('Harriet & Theo')).toBeVisible();
    for (const name of ['Ask', 'Settings & Account', 'Sign out']) await expect(more.getByRole('button', { name, exact: true })).toBeVisible();
    await expect(more.getByRole('link', { name: 'Help' })).toBeVisible();
    await expect(more.getByRole('button', { name: /^Event: / })).toHaveCount(0);
    await more.getByRole('button', { name: 'Close' }).click();
    // The title bar slides away as the page scrolls down and comes back up.
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.waitForTimeout(150);
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(async () => Math.round((await page.locator('[data-title-bar]').boundingBox())!.y)).toBeLessThan(-40);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect.poll(async () => Math.round((await page.locator('[data-title-bar]').boundingBox())!.y)).toBe(0);
  } else {
    // A 168px sidebar with five items; a 960px column centred beside it; the banner 960 × 220.
    const side = (await page.locator('[data-slim-sidebar]').boundingBox())!;
    expect(Math.round(side.width)).toBe(168);
    const nav = page.getByRole('navigation', { name: 'Admin' });
    await expect(nav.getByRole('link')).toHaveCount(4);
    await expect(nav.getByRole('button', { name: /^More/ })).toHaveCount(1);
    await expect(nav.getByRole('link', { name: /^Settings/ })).toHaveCount(0);
    for (const a of [...(await nav.getByRole('link').all()), nav.getByRole('button', { name: /^More/ })]) expect((await a.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(Math.round(bb.width)).toBe(Math.min(960, vw - 168 - 48));
    expect(Math.round(bb.height)).toBe(220);
    const gutter = (vw - 168 - bb.width) / 2;
    expect(Math.abs(bb.x - 168 - gutter)).toBeLessThanOrEqual(1);
    const row = (await page.locator('[data-title-row]').boundingBox())!;
    expect(Math.round(row.height)).toBe(48);
    // The pencil shows on hover.
    await banner.hover();
    await expect(pencil).toHaveCSS('opacity', '1');
    // More: a panel beside the sidebar.
    await nav.getByRole('button', { name: /^More/ }).click();
    const panel = page.locator('[data-more-panel]');
    await expect(panel).toBeVisible();
    expect(Math.round((await panel.boundingBox())!.x)).toBeGreaterThanOrEqual(168);
    for (const name of ['Ask', 'Settings & Account', 'Sign out']) await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  // The plain banner: ivory, plum names, Add a photo (44px).
  await page.evaluate(() => sessionStorage.setItem('yl.sample.banner', 'plain'));
  await page.goto('/admin/demo');
  const plain = page.locator('[data-home-banner="ivory"]');
  await expect(plain).toBeVisible({ timeout: 20_000 });
  const addPhoto = plain.getByRole('button', { name: 'Add a photo' });
  expect((await addPhoto.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  await page.evaluate(() => sessionStorage.removeItem('yl.sample.banner'));
  // Seating: the guest row (44px segments), then the status, Auto-seat and Plan options; the plan on the first screen.
  await page.goto('/admin/demo/wedding/seating');
  const row = page.getByRole('navigation', { name: 'Guest planning' });
  await expect(row).toBeVisible({ timeout: 20_000 });
  for (const l of await row.getByRole('link').all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  if (mob) await expect(page.locator('[data-page-title]')).toHaveText('Seating');
  await expect(page.getByRole('button', { name: /^Versions/ })).toHaveCount(0);
  const options = page.getByRole('button', { name: 'Plan options' });
  await expect(options).toBeVisible();
  const ob = (await options.boundingBox())!;
  expect(Math.round(ob.width)).toBe(44);
  await expect(page.getByRole('button', { name: /Auto-seat|Fill gaps/ }).first()).toBeVisible();
  const vh = page.viewportSize()!.height;
  const planTop = await page.evaluate(() => document.querySelector('.seating-page .overflow-auto')?.getBoundingClientRect().top ?? 9999);
  expect(planTop, 'the floor plan starts on the first screen').toBeLessThan(vh - 120);
  await options.click();
  const sheet = page.getByRole('dialog', { name: 'Plan options' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: /^Publish|^Published/ })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Versions' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

/** send-21: scrolled to the end, the page's last item ends above every bar fixed along the bottom (0 when none). */
async function endsClearOfBars(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const bars = [...document.querySelectorAll<HTMLElement>('[data-tab-bar], [data-phone-actions], [data-bottom-bar], [role="region"]')].filter((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.position === 'fixed' && cs.display !== 'none' && r.height > 0 && r.bottom >= window.innerHeight - 2;
    });
    const top = Math.min(window.innerHeight, ...bars.map((b) => b.getBoundingClientRect().top));
    // The page's own parts (main's children that are drawn in the flow), at their lowest.
    const parts = [...document.querySelectorAll('main > *')].filter((k) => {
      const cs = getComputedStyle(k);
      return k.getBoundingClientRect().height > 0 && cs.position !== 'fixed' && cs.position !== 'absolute';
    });
    const bottom = Math.max(0, ...parts.map((k) => k.getBoundingClientRect().bottom));
    return { bottom: Math.round(bottom), barTop: Math.round(top), clear: bottom <= top + 0.5 };
  });
}

test('send-21: every page ends clear of the bars along the bottom; the guest chips wrap; the new-guest sheet shows Done from the start with the RSVP folded; /try and the claim link', async ({ page }, info) => {
  const problems = await watch(page);
  const mob = phone(info.project.name);
  for (const path of ['/admin/demo', '/admin/demo/wedding/pages', '/admin/demo/wedding/guests', '/admin/demo/wedding/seating', '/vendors/me?sample=1', '/try']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1200);
    const r = await endsClearOfBars(page);
    expect(r.clear, `${path}: the last item (bottom ${r.bottom}) ends above the bars (top ${r.barTop})`).toBe(true);
  }
  // Guests: the quick filters wrap; none is cut off at the right.
  await page.goto('/admin/demo/wedding/guests');
  const chips = page.locator('[data-guest-filters] button');
  await expect(chips.first()).toBeVisible({ timeout: 20_000 });
  const vw = page.viewportSize()!.width;
  for (const c of await chips.all()) {
    const b = (await c.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, 'a filter chip is cut off').toBeLessThanOrEqual(vw + 0.5);
  }
  // A new guest: Done shows straight away; on a phone the RSVP block is under More details.
  const add = mob ? page.locator('[data-phone-actions]').getByRole('button', { name: 'Add guest' }) : page.getByRole('button', { name: 'Add guest' }).first();
  await add.click();
  const footer = page.locator('[data-new-guest-actions]');
  await expect(footer.getByRole('button', { name: 'Done' })).toBeVisible({ timeout: 10_000 });
  await expect(footer.getByRole('button', { name: 'Add another guest' })).toBeDisabled();
  if (mob) await expect(page.getByRole('dialog').getByText('RSVP', { exact: true })).toBeHidden();
  // /try: on a phone the header is the logo (no Back); the bar steps aside at the form's fields.
  await page.goto('/try');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
  if (mob) {
    await expect(page.getByRole('link', { name: '← Back' })).toBeHidden();
    await page.getByRole('checkbox').first().scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const c = document.querySelector('#trial input[type="checkbox"]') as HTMLElement;
      const r = c.getBoundingClientRect();
      window.scrollBy(0, r.top - (window.innerHeight - 40));
    });
    await page.waitForTimeout(400);
    await expect(page.getByRole('region', { name: 'Book your free trial' })).toHaveCount(0);
  }
  // The claim link chooses Venues.
  await page.goto('/vendors/join?intent=claim');
  await expect(page.getByRole('combobox', { name: 'What you do' })).toHaveValue('venue', { timeout: 20_000 });
  expect(problems).toEqual([]);
});

test('Family friend (Forge, 14 Dec): a guest category on the guest sheet and in the guest list’s filter; the filter finds them', async ({ page }, info) => {
  const problems = await watch(page);
  const n = Date.now() % 1_000_000;
  const res = await page.request.post('/api/a/signup', {
    headers: { 'CF-Connecting-IP': `10.81.${n % 250}.${(n >> 8) % 250}` },
    data: { firstName: 'Harriet', partnerName: 'Theo', email: `ff-${n}@example.com`, passcode: 'ff-passcode-123', date: '2027-03-20', guests: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
  const wid = ((await res.json()) as { weddingId: string }).weddingId;
  await page.goto(`/admin/${wid}/wedding/guests`);
  await page.getByRole('button', { name: 'Add guest' }).first().click();
  const sheet = page.getByRole('dialog', { name: /^Guest: / });
  const first = sheet.getByLabel("Main contact's first name");
  await expect(first).toBeFocused({ timeout: 20_000 });
  await first.fill('Fran');
  await first.press('Tab');
  const how = sheet.getByRole('combobox', { name: 'How they know you' });
  // Phones: the field is folded under More details (closed for a new guest).
  const more = sheet.locator('details', { hasText: 'More details' }).first();
  if ((await more.count()) && !(await more.evaluate((el) => (el as HTMLDetailsElement).open))) await more.locator('summary').first().click();
  await expect(how.locator('option', { hasText: 'Family friend' })).toHaveCount(1);
  await how.selectOption('family_friend');
  await expect(how).toHaveValue('family_friend');
  await page.waitForTimeout(800);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden({ timeout: 10_000 });
  if (phone(info.project.name)) await page.getByRole('button', { name: /^Filters/ }).click();
  const filter = page.getByLabel('Knows you as');
  await expect(filter.locator('option', { hasText: 'Family friend' })).toHaveCount(1);
  await filter.selectOption('family_friend');
  await expect(page.getByText('Fran', { exact: false }).first()).toBeVisible();
  expect(await sideways(page)).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test('Sentinel 9 Dec (a): /admin/join with no link, or a made-up one, says the link has expired, not "Not found"', async ({ page }) => {
  for (const path of ['/admin/join', '/admin/join?t=not-a-real-token']) {
    await page.goto(path);
    await expect(page.getByRole('alert')).toHaveText('This invitation has expired or was already used. Ask for a new link.', { timeout: 20_000 });
    await expect(page.getByText('Not found', { exact: true })).toHaveCount(0);
  }
});

test('Sentinel 9 Dec (b): on a phone, the sample Settings page’s Try the seating plan clears the bars along the bottom', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone only (375 and 390)');
  await page.goto('/admin/demo/account/settings');
  const btn = page.getByRole('link', { name: 'Try the seating plan' });
  await expect(btn).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  const b = (await btn.boundingBox())!;
  const barTop = await page.evaluate(() => Math.min(window.innerHeight, ...[...document.querySelectorAll('[data-tab-bar], [data-phone-actions]')].filter((e) => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect().top)));
  expect(b.y + b.height, 'the button ends above the tab bar').toBeLessThanOrEqual(barTop + 0.5);
  expect(b.height).toBeGreaterThanOrEqual(43.5);
});
