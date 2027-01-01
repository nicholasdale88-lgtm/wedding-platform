import { fireEvent, render, screen, within } from '@testing-library/react';
import { SAMPLE_INVITE } from '../src/sales/sample';
import { MUSIC_BOX } from '../src/guest/musicBox';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSite } from '../src/lib/site';
import { PLAN_PRICE_AUD } from '@wp/shared';
import { CLOSED_STILL } from '../src/sales/PhoneFrame';
import { SalesPage } from '../src/sales/SalesPage';
import { DemoPage } from '../src/sales/Demo';

const page = () =>
  render(
    <MemoryRouter>
      <SalesPage />
    </MemoryRouter>,
  );

describe('front page (send-22: sales-concept-v4 with v5’s vendor band)', () => {
  beforeEach(() => {
    resetSite();
    vi.unstubAllGlobals();
  });

  it('leads with the couple and one line, then the real invitation and three steps; the filled button goes to /start', () => {
    const { container } = page();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your wedding, your people, all in one beautiful link.');
    expect(screen.getByText('Invitations · RSVPs · Seating')).toBeInTheDocument();
    // Every photo says what it is (nobody shown is a customer).
    expect(screen.getAllByText('Illustrative image, AI-generated')).toHaveLength(2);
    expect(screen.getByRole('img', { name: /A couple at a valley lookout/ })).toHaveAttribute('src', '/marketing/sales-hero-1280.webp');
    // The couple's button, in the price card, and again in the last call to start (sales-02).
    const start = screen.getAllByRole('link', { name: 'Start your wedding' });
    expect(start).toHaveLength(2);
    for (const s of start) expect(s).toHaveAttribute('href', '/start');
    // The invitation, whole, and the three steps: real captures of the live sample, in fixed frames.
    expect(screen.getByRole('heading', { name: 'Sealed for every guest.' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /^The sample invitation, opened/ })[0]).toHaveAttribute('src', '/marketing/sales-invite-open-390.webp');
    for (const line of ['Each guest gets their own invite.', 'They RSVP on their phone.', 'Replies land on your list.']) expect(screen.getAllByText(line).length).toBeGreaterThanOrEqual(1);
    for (const still of screen.getAllByRole('img', { name: /^The sample invitation, closed/ })) expect(still).toHaveAttribute('src', CLOSED_STILL);
    expect(container.querySelectorAll('[data-phone-frame]').length).toBeGreaterThanOrEqual(4);
    // Below the hero, everything loads lazily; the hero doesn't.
    for (const img of container.querySelectorAll('img')) if (!/sales-hero/.test(img.getAttribute('src') ?? '') && !img.getAttribute('src')?.startsWith('data:')) expect(img).toHaveAttribute('loading', 'lazy');
    // The sample guests' names are never on the sales page.
    expect(container.textContent).not.toMatch(/Emma/);
  });

  it('one price, the app’s own: A$87 once, access for 12 months, texting coming soon (no bought texts promised yet); no was-price, countdown or urgency', () => {
    const { container } = page();
    expect(PLAN_PRICE_AUD).toBe('A$87');
    const card = container.querySelector('#pricing')!;
    expect(within(card as HTMLElement).getByRole('heading', { name: 'A$87 once' })).toBeInTheDocument();
    expect(card.textContent).toContain('Invitations, guest list and seating, in one payment.');
    // Nick, 1 Jan: no bought texts promised until text credits are live.
    expect(card.textContent).toContain('Texting your guests is coming soon. Until then, send invitations from your own phone or by email, free.');
    expect(container.textContent).not.toMatch(/charged at cost|texts at cost|rate before you buy/i);
    expect(card.textContent).toContain('Access for 12 months after your wedding.');
    expect(card.textContent).toContain('Australian dollars, no GST charged.');
    const text = container.textContent ?? '';
    expect(text.match(/A\$87/g)).toHaveLength(1);
    expect(text).not.toMatch(/\$88|\$98|\$50\b|\$39|From \$|was \$|save \$|\d+% off the plan|free plan|start free|texts? (are )?included/i);
    expect(text).not.toMatch(/hurry|limited time|today only|ends (soon|in)|only \d+ left|countdown|don’t miss|last chance/i);
    // The privacy clause, beside the button.
    expect(within(card as HTMLElement).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    expect(card.textContent).toMatch(/never sold, never used for advertising/);
  });

  it('the header: For vendors (to the vendor band) and Sign in; the footer: the sample wedding, Privacy Policy, Terms, Contact', () => {
    const { container } = page();
    const header = container.querySelector('header')!;
    expect(within(header).getByRole('link', { name: 'For vendors' })).toHaveAttribute('href', '#vendors');
    expect(within(header).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/admin');
    const footer = container.querySelector('footer')!;
    expect(within(footer).getByRole('link', { name: 'See the sample wedding' })).toHaveAttribute('href', '/demo');
    expect(within(footer).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    expect(within(footer).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(within(footer).getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact');
    expect(footer.textContent).toContain('Australian owned.');
  });

  it('the vendor band is a waitlist (coming soon): its button opens a small form that is kept, sends nothing, and says so', async () => {
    const posted: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('vendor-waitlist')) posted.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(String(url).includes('vendor-waitlist') ? { ok: true } : { social: {}, supportEmail: '', banner: null, madeWith: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const { container } = page();
    const band = container.querySelector('#vendors') as HTMLElement;
    expect(within(band).getByRole('heading', { name: /Get found by couples/ })).toBeInTheDocument();
    expect(within(band).getAllByText('Coming soon')).toHaveLength(2); // the band, and “Win more bookings”
    expect(within(band).getByText('Illustrative, vendor side coming soon')).toBeInTheDocument();
    expect(within(band).getByRole('img', { name: /Illustrative example/ })).toBeInTheDocument();
    // No couple price in the vendor band.
    expect(band.textContent).not.toMatch(/A\$87/);
    fireEvent.click(within(band).getByRole('button', { name: 'Join the vendor waitlist' }));
    const dialog = screen.getByRole('dialog', { name: 'Vendor accounts are coming soon' });
    expect(within(dialog).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    expect(dialog.textContent).toMatch(/Nothing is sent to you automatically/);
    fireEvent.change(within(dialog).getByLabelText('Business name'), { target: { value: 'Wildflower Studio' } });
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'hello@wildflower.example' } });
    fireEvent.change(within(dialog).getByLabelText('What you do'), { target: { value: 'florist' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Join the waitlist' }));
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Thanks, you’re on the list.');
    expect(posted).toEqual([{ url: '/api/site/vendor-waitlist', body: { business: 'Wildflower Studio', email: 'hello@wildflower.example', category: 'florist', website: '' } }]);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Sentinel, 1 Jan: every tour picture can be opened full size (readable on a phone), and closed again', () => {
    const { container } = page();
    const tour = container.querySelector('#tour') as HTMLElement;
    const buttons = within(tour).getAllByRole('button', { name: /^Enlarge: / });
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Enlarge: The guest list', 'Enlarge: The seating plan', 'Enlarge: Your invitation, as you make it', 'Enlarge: Their own invitation', 'Enlarge: A reply in a minute', 'Enlarge: The night before']);
    fireEvent.click(buttons[0]!);
    const big = tour.querySelector('dialog[open] img')!;
    expect(big).toHaveAttribute('src', '/marketing/tour-guests-1280.webp');
    fireEvent.click(within(tour.querySelector('dialog[open]') as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(tour.querySelector('dialog[open]')).toBeNull();
    fireEvent.click(buttons[5]!);
    expect(tour.querySelector('dialog[open] img')).toHaveAttribute('src', '/marketing/tour-guide-780.webp');
  });

  it('sales-02: how it works, the tour (couples, guests, vendors coming soon), what’s included beside the sample, questions with privacy, and a last call', () => {
    const { container } = page();
    const how = container.querySelector('#how-it-works') as HTMLElement;
    expect(within(how).getAllByRole('listitem')).toHaveLength(6);
    const tour = container.querySelector('#tour') as HTMLElement;
    const titles = within(tour).getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    for (const t of ['Invitations', 'RSVPs', 'Guest list', 'Save the date', 'Seating', 'Money', 'Planner', 'Signs and cards', 'Private vows', 'Their own invitation', 'A reply in a minute', 'The night before', 'Enquiries', 'Itemised quotes', 'Video calls', 'Your profile’s look']) expect(titles).toContain(t);
    // Vendors: marked coming soon, to the waitlist.
    const vendors = within(tour).getByRole('heading', { name: 'For wedding vendors' }).parentElement!;
    expect(vendors.textContent).toMatch(/Coming soon/i);
    expect(within(tour).getByRole('link', { name: /join the waitlist/ })).toHaveAttribute('href', '#vendors');
    // Real captures of the sample, sized (no jump), lazy.
    for (const img of tour.querySelectorAll('img')) {
      expect(img.getAttribute('src')).toMatch(/^\/marketing\/(tour|sales)-[a-z-]+-(390|640)\.webp$/);
      expect(img).toHaveAttribute('loading', 'lazy');
      expect(img.getAttribute('width')).toBeTruthy();
    }
    // What's included: the sample beside your wedding; 12 months; no new price wording.
    const inc = container.querySelector('#included') as HTMLElement;
    expect(within(inc).getByRole('columnheader', { name: 'The sample' })).toBeInTheDocument();
    expect(inc.textContent).toContain('For 12 months after your wedding');
    expect(inc.textContent).not.toMatch(/Yours to keep/);
    // "Everything in it", with texting coming soon said right under it (Sentinel and Nick, 1 Jan).
    expect(within(inc).getByRole('heading', { level: 2 }).textContent).toBe('One payment, everything in it.');
    expect(within(inc).getByRole('heading', { level: 2 }).nextElementSibling!.textContent).toMatch(/^Texting your guests is coming soon\. Until then, send invitations from your own phone or by email, free\./);
    // Sentinel, 1 Jan: vendors pay nothing; their couples get the 10% off.
    expect(document.body.textContent).toContain('Your couples get 10% off with your partner code. You pay nothing.');
    expect(document.body.textContent).not.toMatch(/(vendors|you) get 10% off/i);
    expect(document.body.textContent).toContain('tick off each invitation as each one arrives.');
    // Questions: privacy in plain words, linking to /privacy.
    const q = container.querySelector('#questions') as HTMLElement;
    expect(within(q).getByText('Is our information private?')).toBeInTheDocument();
    expect(within(q).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    // The last call: start, or look at the sample first.
    const last = screen.getByRole('heading', { name: 'Your guests are waiting to say yes.' }).closest('section')!;
    expect(within(last).getByRole('link', { name: 'Start your wedding' })).toHaveAttribute('href', '/start');
    expect(within(last).getByRole('link', { name: 'See the sample wedding' })).toHaveAttribute('href', '/demo');
    // Nothing invented: no reviews, ratings, stats or testimonials; no assistant that isn't on; no photo uploads claimed.
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/\breviews?\b|testimonial|★|\d[\d,]* couples|trusted by|\brated\b|5 stars/i);
    expect(text).not.toMatch(/assistant|AI planner/i);
    expect(text).not.toMatch(/ABN|62\s?989/);
  });

  it('the header’s words sit on the plum fade held at .78 under the header, on a phone and a computer (4.5:1 over the sky; DESIGN_DEVIATIONS H1)', () => {
    const { container } = page();
    const tops = [...container.querySelectorAll<HTMLElement>('section[aria-labelledby="hero-line"] [data-header-veil]')];
    expect(tops).toHaveLength(2);
    for (const v of tops) expect(v.dataset.headerVeil).toBe('linear-gradient(180deg, rgba(46,29,40,.78) 0px, rgba(46,29,40,.78) 72px, rgba(46,29,40,0) 140px)');
  });

  it('the privacy summary: what, why, where, who, never sold, how long, how to ask, and a prominent link to /privacy; no ABN', () => {
    const { container } = page();
    const sec = container.querySelector('#privacy') as HTMLElement;
    expect(within(sec).getByRole('heading', { level: 2 })).toHaveTextContent('Your wedding, kept private.');
    const titles = within(sec).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(['What we collect, and why', 'Where it’s kept', 'Who can see it', 'Never sold', 'How long we keep it', 'Seeing, fixing or deleting it']);
    const text = sec.textContent ?? '';
    for (const who of ['Couples:', 'Guests:', 'Vendors:']) expect(text).toContain(who);
    // Where: Cloudflare, and not "Australia only" (the database's region isn't pinned).
    expect(text).toContain('Cloudflare');
    expect(text).toContain('in Australia and overseas, including the United States');
    expect(text).not.toMatch(/only in Australia|Australia only|never leaves Australia/i);
    expect(text).toContain('Private vows stay private to the partner who wrote them.');
    expect(text).toContain('We never sell your information');
    expect(text).toMatch(/never share it for marketing or advertising/);
    expect(text).toContain('until 12 months after the wedding');
    expect(text).toContain('we delete it within 90 days');
    // Access, correction and deletion: by hand, on request, for now (no button claimed yet).
    expect(text).toContain('For now we do this by hand when you ask');
    expect(within(sec).getByRole('link', { name: 'Contact page' })).toHaveAttribute('href', '/contact');
    expect(within(sec).getByRole('link', { name: 'Read our full Privacy Policy' })).toHaveAttribute('href', '/privacy');
    expect(container.textContent).not.toMatch(/ABN|62\s?989/);
  });
});

describe('sample invitation (/demo)', () => {
  beforeEach(() => localStorage.clear());

  it('is the real guest invitation with made-up names and venue, and needs no server', async () => {
    render(
      <MemoryRouter initialEntries={['/demo']}>
        <DemoPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Dear Harriet & Theo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open invitation' })).toBeInTheDocument();
    expect(screen.getAllByText('Larkwood Estate').length).toBeGreaterThan(0);
    expect(screen.queryByText('[Ceremony venue]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Make your own' })).toHaveAttribute('href', '/#start');
  });

  it('answers the usual questions, shows where dietary needs go, and plays our own music', async () => {
    render(
      <MemoryRouter initialEntries={['/demo']}>
        <DemoPage />
      </MemoryRouter>,
    );
    await screen.findByText('Dear Harriet & Theo');
    // The questions section is on, with the couple's own answers (no placeholders).
    expect(screen.getByText('Can I tell you about my dietary needs?')).toBeInTheDocument();
    expect(screen.getByText('What should I wear?')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\[your mobile\]|\[the venue/);
    // A dietary need already noted, so the reply shows where it goes.
    expect(SAMPLE_INVITE.invitation!.people.find((p) => p.name === 'Theo')!.diet).toBe('Vegetarian');
    // Our own music, never someone else's recording.
    expect(SAMPLE_INVITE.content.audioUrl).toBe(MUSIC_BOX);
  });

  it('never shows a [placeholder]: every one in the starting wording has a Harriet & Theo value (YL-016)', async () => {
    // The wording itself: the invitation, the night-before guide and the photo page.
    for (const [k, v] of Object.entries(SAMPLE_INVITE.texts)) expect(v, k).not.toMatch(/\[|\]/);
    const { sampleGuide, samplePhotos } = await import('../src/sales/sampleGuide');
    for (const [k, v] of Object.entries({ ...sampleGuide().texts, ...samplePhotos().texts })) expect(v, k).not.toMatch(/\[|\]/);
    // And what a guest reads on the page.
    render(
      <MemoryRouter initialEntries={['/demo']}>
        <DemoPage />
      </MemoryRouter>,
    );
    await screen.findByText('Dear Harriet & Theo');
    expect(document.body.textContent).not.toContain('[');
  });
});
