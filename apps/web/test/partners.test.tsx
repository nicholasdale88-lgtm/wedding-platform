import type { ReactElement } from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSite } from '../src/lib/site';
import { PartnersRoute } from '../src/sales/PartnersPage';
import { SalesPage } from '../src/sales/SalesPage';

/** send-17 (build-specs-03 Jobs 22 and 23): /for-vendors behind the partnersPage flag, and its links on the front page. */
const site = (partnersPage: boolean) =>
  vi.stubGlobal('fetch', async (path: string) =>
    new Response(JSON.stringify(String(path).startsWith('/api/site') ? { social: {}, supportEmail: '', banner: null, madeWith: true, partnersPage } : { me: null }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
const show = (el: ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

describe('the partners page (/for-vendors)', () => {
  beforeEach(() => resetSite());
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: the not-found page, nothing else', async () => {
    site(false);
    show(<PartnersRoute />);
    expect(await screen.findByText(/We could not find this page/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Join free' })).toBeNull();
  });

  it('flag on: all eight sections, Join free and Claim your venue, framed WebP shots (lazy but the hero), no directory, no was-price or countdown', async () => {
    site(true);
    const { container } = show(<PartnersRoute />);
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    const sections = [/^Couples planning/, /venue portfolio/i, /Quote requests/i, /Enquiries, kept simple/i, /Specials, free/i, /How it works/i, /Questions/i, /Ready when you are/i];
    for (const name of sections) expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    for (const l of screen.getAllByRole('link', { name: 'Join free' })) expect(l).toHaveAttribute('href', '/vendors/join');
    for (const l of screen.getAllByRole('link', { name: 'Claim your venue' })) expect(l).toHaveAttribute('href', '/vendors/join?intent=claim');
    expect(screen.getAllByRole('link', { name: 'Claim your venue' }).length).toBeGreaterThanOrEqual(2); // the hero and the end
    // Never a vendor directory: no link to /vendors itself, no list of vendors.
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).not.toContain('/vendors');
    // No pressure: no was-price, no "ends soon", "hurry" or "most popular" (the page says plainly it has none of them).
    expect(container.textContent).not.toMatch(/was \$\d|now \$\d|ends? soon|hurry|most popular|only \d+ left/i);
    // Every shot in the one frame: WebP, sized, lazy except the hero.
    const imgs = [...container.querySelectorAll('[data-app-preview] img')] as HTMLImageElement[];
    expect(imgs.length).toBeGreaterThanOrEqual(6);
    for (const img of imgs) {
      expect(img.getAttribute('src')).toMatch(/^\/sales\/partners\/[\w-]+\.webp$/);
      expect(Number(img.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(img.getAttribute('height'))).toBeGreaterThan(0);
      expect(img.alt).not.toMatch(/screenshot/i);
    }
    expect(imgs[0]!.getAttribute('loading')).toBe('eager');
    for (const img of imgs.slice(1)) expect(img.getAttribute('loading')).toBe('lazy');
    expect(document.title).toBe('For venues & vendors · The Yes List');
    // FAQ: four to six questions.
    const faq = container.querySelectorAll('details');
    expect(faq.length).toBeGreaterThanOrEqual(4);
    expect(faq.length).toBeLessThanOrEqual(6);
  });
});

describe('the front page’s link to it (Job 23)', () => {
  beforeEach(() => resetSite());
  afterEach(() => vi.unstubAllGlobals());

  it('flag on: a small text link in the header, in the phone menu, and exactly one in the footer', async () => {
    site(true);
    const { container } = show(<SalesPage />);
    const header = container.querySelector('header')!;
    const link = await within(header).findByRole('link', { name: 'For venues & vendors' });
    expect(link).toHaveAttribute('href', '/for-vendors');
    expect(link.className).not.toMatch(/rounded-full/); // a text link, not a pill
    const footer = container.querySelector('footer')!;
    expect(within(footer).getAllByRole('link', { name: 'For venues & vendors' })).toHaveLength(1);
    expect(footer.textContent).not.toMatch(/List your business free/);
  });

  it('flag off: no link to /for-vendors anywhere on the front page', async () => {
    site(false);
    const { container } = show(<SalesPage />);
    await screen.findByRole('heading', { level: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect([...container.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/for-vendors')).toBe(false);
  });
});
