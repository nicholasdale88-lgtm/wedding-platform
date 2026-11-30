import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * A couple's admin, tapped through like a phone: sign up (a throwaway local account), add a guest, change
 * their options, the wedding party, a reply, and the seating plan. Every choice must show at once (no
 * snapping back), and nothing may throw.
 */
const API_DIR = fileURLToPath(new URL('../../api', import.meta.url));
let wid = '';
let n = 0;

async function signUp(page: Page) {
  n += 1;
  const email = `e2e-${Date.now()}-${n}@example.com`;
  const res = await page.request.post('/api/a/signup', {
    // Its own network address each time (sign-ups are limited per network).
    headers: { 'CF-Connecting-IP': `10.0.${n}.${Date.now() % 250}` },
    data: { firstName: 'Olivia', partnerName: 'James', email, passcode: 'e2e-passcode-123', date: '2027-03-20', guests: 80 },
  });
  expect(res.status(), await res.text()).toBe(200);
  wid = ((await res.json()) as { weddingId: string }).weddingId;
  // Seating is on Essentials: give this throwaway wedding that plan in the local database.
  execSync(`pnpm exec wrangler d1 execute DB --local --command "UPDATE wedding SET plan = 'essentials' WHERE id = '${wid}'"`, { cwd: API_DIR, stdio: 'pipe' });
  // A new wedding starts with the optional tools off (Settings → What you’re using): these tests use them.
  const tools = await page.request.put(`/api/a/w/${wid}/tools`, { data: { photos: true, party: true, seating: true, extraEvent: true, nightBefore: true, thankYou: true } });
  expect(tools.status(), await tools.text()).toBe(200);
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw new Error(`Page error: ${e.message}`);
  });
  await signUp(page);
});

async function addGuest(page: Page, name: string) {
  await page.goto(`/admin/${wid}/wedding/guests?show=all`);
  await page.getByRole('button', { name: 'Add guest' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  // First and last names, in their own boxes.
  const [first, ...rest] = name.split(' ');
  await drawer.getByLabel("Main contact's first name").fill(first!);
  const last = drawer.getByLabel("Main contact's last name");
  await last.fill(rest.join(' '));
  await last.blur();
  await expect(drawer.getByRole('heading', { level: 2 })).toHaveText(name);
  return drawer;
}

/** A phone folds a new guest's details after the first screen under "More details" (send-18): open it. */
async function moreDetails(drawer: Locator) {
  const more = drawer.locator('details', { hasText: 'More details' }).first();
  if ((await more.count()) && !(await more.evaluate((el) => (el as HTMLDetailsElement).open))) await more.locator('summary').first().click();
}

test('add a guest: details open at once, and every choice shows the moment it is made', async ({ page }) => {
  const drawer = await addGuest(page, 'Charlotte Hale');
  await moreDetails(drawer);

  const sendBy = drawer.getByLabel('Send them messages by');
  await sendBy.selectOption('email');
  await expect(sendBy).toHaveValue('email'); // straight away, not after the save

  const delivery = drawer.getByLabel('Invitation by');
  await delivery.selectOption({ index: 1 });
  await expect(drawer.getByLabel('Postal address')).toBeVisible();

  // A reply, recorded by the couple: pressed at once.
  const declined = drawer.getByRole('button', { name: 'Declined' }).first();
  await declined.click();
  await expect(declined).toHaveAttribute('aria-pressed', 'true');

  // A second person: they can be ticked as a child (the main contact can't).
  await drawer.getByRole('button', { name: '+ Add person' }).click();
  const second = drawer.getByLabel('Guest name');
  await second.fill('Tom Hale');
  await second.blur();
  await expect(drawer.getByLabel(/is a child/)).toHaveCount(1);

  // Sharing a last name, it's said once; and their own invitation is a tap away.
  await expect(drawer.getByRole('heading', { level: 2 })).toHaveText('Charlotte & Tom Hale');
  await expect(drawer.getByRole('link', { name: /Preview their invitation/ })).toHaveAttribute('href', /preview=1/);
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Charlotte Hale')).toBeVisible();
  await expect(page.getByText('with Tom', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Preview Charlotte & Tom Hale’s invitation/ }).first()).toHaveAttribute('href', /preview=1/);

  // Search answers every key.
  const search = page.getByLabel('Search name or mobile');
  await search.pressSequentially('charl');
  await expect(search).toHaveValue('charl');
  await expect(page.getByText('Charlotte Hale')).toBeVisible();
});

test('a guest left blank is not kept in the list', async ({ page }) => {
  await page.goto(`/admin/${wid}/wedding/guests?show=all`);
  await page.getByRole('button', { name: 'Add guest' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Your guest list/);
});

test('wedding party: choosing a role sticks straight away, and their page can be sent once their email is in', async ({ page }) => {
  const drawer = await addGuest(page, 'Priya Nair');
  await moreDetails(drawer);
  await drawer.locator('summary', { hasText: 'Wedding party' }).click();
  const role = drawer.getByLabel("Priya Nair's wedding party role");
  await expect(role).toBeEnabled();
  await role.selectOption('Bridesmaid');
  await expect(role).toHaveValue('Bridesmaid'); // never snaps back
  await expect(page.getByRole('status')).toContainText('is in the wedding party');
  await drawer.getByLabel("Priya Nair's email, for the wedding party").fill('priya@example.com');
  await drawer.getByRole('button', { name: 'Send their page' }).click();
  await expect(role).toHaveValue('Bridesmaid');
});

test('seating: the couple are there to seat without being guests', async ({ page }) => {
  await page.goto(`/admin/${wid}/wedding/seating`);
  await expect(page.getByText('Olivia').first()).toBeVisible();
  await expect(page.getByText('James').first()).toBeVisible();
});

test('seating: Move tables drags a table (and never opens it); in Change seat allocation a tap opens it; changes save themselves', async ({ page }) => {
  await page.goto(`/admin/${wid}/wedding/seating`);
  await page.getByRole('button', { name: 'Reconfigure room layout' }).click();
  await page.getByRole('tab', { name: 'Move tables' }).click();
  await page.getByRole('button', { name: '+ Add tables' }).click();
  const plan = page.getByRole('application', { name: 'Floor plan' });
  const box = (await plan.boundingBox())!;
  await plan.click({ position: { x: box.width * 0.3, y: box.height * 0.4 } });
  // Phones get a Done button floating at the bottom; computers the one in the toolbar.
  await page.getByRole('button', { name: /^Done adding/ }).last().click();
  const table = page.getByRole('button', { name: /^Table 1, / });
  await expect(table).toBeVisible();
  // In the middle of the screen, clear of anything floating (the Feedback button, the bottom bar).
  await table.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  // Wait for the plan to settle (the floating Done button goes, the page may shift) before putting a finger on it.
  let before = (await table.boundingBox())!;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(100);
    const now = (await table.boundingBox())!;
    if (Math.abs(now.x - before.x) < 0.5 && Math.abs(now.y - before.y) < 0.5) break;
    before = now;
  }
  // Drag it across the room: a real finger (touch events) on the phone, the mouse on a computer.
  const x0 = before.x + before.width / 2;
  const y0 = before.y + before.height / 2;
  // The finger lands on the table itself, not on something over it (says what's in the way if not).
  const under = await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x!, y!);
    return el?.closest('[data-table-id]') ? 'the table' : `${el?.tagName ?? 'nothing'} ${(el as HTMLElement | null)?.className?.toString().slice(0, 80) ?? ''} "${el?.textContent?.trim().slice(0, 40) ?? ''}"`;
  }, [x0, y0]);
  expect(under).toBe('the table');
  const dx = box.width * 0.3;
  if (test.info().project.name === 'iphone') {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await touch('touchStart', x0, y0);
    for (let k = 1; k <= 12; k++) await touch('touchMove', x0 + (dx * k) / 12, y0 + (10 * k) / 12);
    await touch('touchEnd', x0 + dx, y0 + 10);
  } else {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + dx, y0 + 10, { steps: 12 });
    await page.mouse.up();
  }
  await expect.poll(async () => (await table.boundingBox())!.x - before.x).toBeGreaterThan(box.width * 0.15);
  await expect(page.getByRole('dialog', { name: /seat by seat/ })).toHaveCount(0); // moving never opens it
  // It saves itself.
  await expect(page.getByRole('button', { name: 'Saved ✓' })).toBeVisible({ timeout: 15_000 });
  // Seat guests: a tap opens the table.
  await page.getByRole('tab', { name: 'Change seat allocation' }).click();
  await table.click();
  await expect(page.getByRole('dialog', { name: /seat by seat/ })).toBeVisible();
});

test('a guest opens their own invitation, says yes, and the couple sees it', async ({ page, browser }) => {
  // The couple adds a guest (through the same API the admin uses).
  const added = await page.request.post(`/api/a/w/${wid}/guests`, { data: {} });
  expect(added.status()).toBe(201);
  const d = (await added.json()) as { guest: { id: string; version: number }; link: string };
  const named = await page.request.patch(`/api/a/w/${wid}/guests/${d.guest.id}`, { headers: { 'If-Match': String(d.guest.version) }, data: { people: ['Robin Hart'] } });
  expect(named.status()).toBe(200);
  // The guest, on their own phone (no couple's sign-in), opens their link.
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const g = await guest.newPage();
  g.on('pageerror', (e) => {
    throw new Error(`Guest page error: ${e.message}`);
  });
  await g.goto(new URL(d.link).pathname + new URL(d.link).search);
  await g.getByRole('button', { name: 'Open invitation' }).click();
  await g.getByText("Yes, I'll be there").first().click();
  await g.getByText('Send RSVP').click();
  await expect(g.getByText(/We have your reply/)).toBeVisible();
  await guest.close();
  // The couple's guest list shows the yes.
  await page.goto(`/admin/${wid}/wedding/guests?show=all`);
  await expect(page.getByText('Robin Hart').first()).toBeVisible();
  await expect(page.getByText('Attending').first()).toBeVisible();
});

test('a band or DJ opens their own page: the song list, their live calendar link, and they confirm the details', async ({ page, browser }) => {
  // The couple books a DJ and picks a song (the same API the admin uses).
  const booked = await page.request.put(`/api/a/w/${wid}/planner/doc/vendors`, { headers: { 'If-Match': '0' }, data: { list: [{ id: 'dj', name: 'Night Owl DJs', category: 'DJ', status: 'booked', arrival: '5pm' }] } });
  expect(booked.status(), await booked.text()).toBe(200);
  expect((await page.request.post(`/api/a/w/${wid}/songs`, { data: { title: 'Our First Dance', artist: 'The Band', status: 'must' } })).status()).toBe(200);
  const { url } = (await (await page.request.get(`/api/a/w/${wid}/planner/vendors/dj/hub`)).json()) as { url: string };
  // The DJ, on their own phone (no sign-in), opens the link.
  const vendor = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const v = await vendor.newPage();
  v.on('pageerror', (e) => {
    throw new Error(`Vendor page error: ${e.message}`);
  });
  await v.goto(new URL(url).pathname + new URL(url).search);
  await expect(v.getByRole('heading', { level: 1 })).toContainText('wedding');
  const songs = v.getByRole('region', { name: 'Songs' });
  await expect(songs.getByText('Our First Dance')).toBeVisible();
  await expect(v.getByRole('link', { name: 'Add to my calendar' })).toHaveAttribute('href', /^webcal:.*\/day\.ics$/);
  // The live spreadsheet link answers.
  const sheet = await v.request.get(new URL(url).pathname.replace(/\/w\/([^/]+)\/vendor$/, '/api/p/$1/vendor') + `/${new URL(url).searchParams.get('v')}/${new URL(url).searchParams.get('k')}/songs.csv`);
  expect(sheet.status()).toBe(200);
  // Confirm, with a note: thanked at once.
  await v.getByLabel('Note for the couple (optional)').fill('Need a power point by the dance floor');
  await v.getByRole('button', { name: 'Confirm the details' }).click();
  await expect(v.getByText(/Thank you. The couple can see/)).toBeVisible();
  await expect(v.getByText(/You confirmed these details on/)).toBeVisible();
  // On the day: running late in two taps, then checked in; the couple's planner shows it.
  await v.getByRole('button', { name: 'Running late' }).click();
  await v.getByRole('button', { name: '20 min' }).click();
  await expect(v.getByText(/running about 20 min late/)).toBeVisible();
  await v.getByRole('button', { name: 'I’m here' }).click();
  await expect(v.getByText(/You checked in at/)).toBeVisible();
  const after = (await (await page.request.get(`/api/a/w/${wid}/planner/doc/vendors`)).json()) as { data: { list: { day?: { state: string } }[] } };
  expect(after.data.list[0]!.day?.state).toBe('here');
  await vendor.close();
});

test('vendor meals on the day: plus and minus, and typing a new number never snaps back to 0', async ({ page }) => {
  const booked = await page.request.put(`/api/a/w/${wid}/planner/doc/vendors`, { headers: { 'If-Match': '0' }, data: { list: [{ id: 'cat', name: 'Feast Co', category: 'Caterer', status: 'booked' }] } });
  expect(booked.status(), await booked.text()).toBe(200);
  await page.goto(`/admin/${wid}/wedding/planner?view=vendors`);
  await page.getByRole('button', { name: /Lock in/ }).first().click();
  const meals = page.getByLabel('Meals for Feast Co’s team');
  await expect(meals).toHaveValue('0');
  await page.getByRole('button', { name: 'One more meal for Feast Co' }).click();
  await page.getByRole('button', { name: 'One more meal for Feast Co' }).click();
  await expect(meals).toHaveValue('2');
  // Clear it and type a new number: it stays empty while typing, then saves.
  await meals.fill('');
  await expect(meals).toHaveValue('');
  await meals.fill('6');
  await meals.press('Enter');
  await expect(meals).toHaveValue('6');
  await expect(page.getByText(/Vendor meals on the day: 6 meals/)).toBeVisible();
  // Kept after a reload.
  await page.reload();
  await page.getByRole('button', { name: /Lock in/ }).first().click();
  await expect(page.getByLabel('Meals for Feast Co’s team')).toHaveValue('6');
});

test('a booked supplier is never "still to book": the celebrant filed under music clears Celebrant and ticks its checklist item', async ({ page }) => {
  const cl = (await (await page.request.get(`/api/a/w/${wid}/planner/doc/checklist`)).json()) as { version: number; data: Record<string, unknown> };
  const saved = await page.request.put(`/api/a/w/${wid}/planner/doc/checklist`, { headers: { 'If-Match': String(cl.version) }, data: { ...cl.data, tasks: [{ id: 'c1', text: 'Book the celebrant', before: 400 }] } });
  expect(saved.status(), await saved.text()).toBe(200);
  const booked = await page.request.put(`/api/a/w/${wid}/planner/doc/vendors`, { headers: { 'If-Match': '0' }, data: { list: [{ id: 'mbtb', name: 'Married by the Beard', category: 'Ceremony music', status: 'booked' }] } });
  expect(booked.status(), await booked.text()).toBe(200);
  await page.goto(`/admin/${wid}/wedding/planner`);
  const still = page.getByRole('region', { name: 'Still to book' });
  await expect(still).toBeVisible({ timeout: 15_000 });
  await expect(still).not.toContainText('Celebrant');
  // The checklist has it done.
  const after = (await (await page.request.get(`/api/a/w/${wid}/planner/doc/checklist`)).json()) as { data: { tasks: { id: string; done: boolean }[] } };
  expect(after.data.tasks.find((t) => t.id === 'c1')!.done).toBe(true);
});
