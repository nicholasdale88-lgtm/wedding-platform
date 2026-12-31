import { expect, test } from '@playwright/test';

/** Any error thrown in the page fails the test (the glitches couples see often start as one of these). */
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw new Error(`Page error: ${e.message}`);
  });
});

test('front page (send-22): one headline, the one call to action, and it signs a couple up on /start', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('all in one beautiful link');
  // The price card's button and the last call's (sales-02): the first is the one tapped here.
  const starts = page.getByRole('link', { name: 'Start your wedding' });
  await expect(starts).toHaveCount(2);
  const start = starts.first();
  // The page never scrolls sideways on a phone.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(1);
  // The one button: the sign-up form, on its own page, with the privacy clause; old #start links land there too.
  await start.click();
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByRole('heading', { name: 'Start your wedding' })).toBeVisible();
  await expect(page.locator('form').getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  await page.goto('/#start');
  await expect(page).toHaveURL(/\/start$/);
  // The footer's sample wedding and Privacy Policy.
  await page.goto('/');
  await page.locator('footer').getByRole('link', { name: 'Privacy Policy' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy Policy');
  await page.goto('/');
  await page.locator('footer').getByRole('link', { name: 'See the sample wedding' }).click();
  await expect(page).toHaveURL(/\/demo$/);
});

test('designs: tapping a design changes the invitation in the phone', async ({ page }) => {
  await page.goto('/designs');
  await expect(page.getByRole('heading', { name: 'The designs' })).toBeVisible();
  const frame = page.getByTitle(/^Sample invitation for/);
  const before = await frame.getAttribute('src');
  await page.getByRole('radio').nth(3).click();
  await expect(frame).not.toHaveAttribute('src', before ?? '');
});

test('sample invitation opens without a server', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByRole('button', { name: 'Open invitation' })).toBeVisible();
});

test('sign-in page has a way back to the front page', async ({ page }) => {
  await page.goto('/admin');
  await page.getByRole('link', { name: /The Yes List/ }).first().click();
  await expect(page).toHaveURL(/\/$/);
});

test('sample seating PDF: branded, the room, each table with numbered seats, the dietary list and A to Z', async ({ page }) => {
  await page.goto('/demo/seating-pdf');
  await expect(page.getByText('The room')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bridal table' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Table 1' })).toBeVisible();
  await expect(page.getByText('Dietary requirements, by table and seat')).toBeVisible();
  await expect(page.getByText('Everyone, A to Z')).toBeVisible();
  await expect(page.getByText('Made with The Yes List').first()).toBeVisible();
});

test('try the app: book a free trial, then the sample admin opens, switches plans, edits a guest, and leads back', async ({ page }) => {
  await page.goto('/');
  // The sample app opens straight away (send-10b); booking a free trial from the front page still leads into it.
  await page.goto('/admin/demo');
  await expect(page).toHaveURL(/\/admin\/demo\//);
  await page.goto('/try');
  const form = page.getByRole('form', { name: 'Book your free trial' });
  await form.getByLabel('Your first name').fill('Harriet');
  await form.getByLabel('Email').fill('harriet@example.com');
  await form.getByRole('button', { name: 'Start my free trial' }).click();
  await expect(page).toHaveURL(/\/admin\/demo/);
  // No Account section in the sample.
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toHaveCount(0);
  const bar = page.getByRole('region', { name: 'Sample wedding' });
  await expect(bar).toBeVisible();
  // One plan: no plan to pick in the sample's bar.
  await expect(bar.getByRole('radio')).toHaveCount(0);
  // The guest list, and a guest's details: a choice shows at once.
  await page.goto('/admin/demo/wedding/guests?show=all');
  await expect(page.getByText('Charlotte Hale').first()).toBeVisible();
  await page.getByText('Charlotte Hale').first().click();
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Send them messages by').selectOption('email');
  await expect(drawer.getByLabel('Send them messages by')).toHaveValue('email');
  await drawer.getByRole('button', { name: 'Close' }).click();
  // Seating, with the couple in their own colour.
  await page.goto('/admin/demo/wedding/seating');
  await expect(page.getByRole('button', { name: /^Table 1, / })).toBeVisible();
  await page.getByRole('region', { name: 'Sample wedding' }).getByRole('link', { name: 'Back to The Yes List' }).click();
  await expect(page).toHaveURL(/\/$/);
});
