import { fireEvent, render, screen, within } from '@testing-library/react';
import { SAMPLE_INVITE } from '../src/sales/sample';
import { MUSIC_BOX } from '../src/guest/musicBox';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSite } from '../src/lib/site';
import { PLAN_PRICE_AUD } from '@wp/shared';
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

  it('leads with the couple, one line and what The Yes List is; then the ten-step walkthrough; the filled button goes to /start', () => {
    const { container } = page();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your wedding, your people, all in one beautiful link.');
    // Nick, 1 Jan: what it is, in one line, above the fold.
    expect(container.querySelector('[data-what-it-is]')).toHaveTextContent('The Yes List is one place to plan your wedding: invitations and RSVPs, your guest list, seating, budget and planner.');
    expect(screen.getByText('Invitations · RSVPs · Seating')).toBeInTheDocument();
    // Every photo says what it is (nobody shown is a customer).
    expect(screen.getAllByText('Illustrative image, AI-generated')).toHaveLength(2);
    expect(screen.getByRole('img', { name: /A couple at a valley lookout/ })).toHaveAttribute('src', '/marketing/sales-hero-1280.webp');
    // The couple's button, in the price card, and again in the last call to start (sales-02).
    const start = screen.getAllByRole('link', { name: 'Start your wedding' });
    expect(start).toHaveLength(2);
    for (const s of start) expect(s).toHaveAttribute('href', '/start');
    // The walkthrough: ten numbered steps of a couple's journey, in order.
    const how = container.querySelector('#how-it-works') as HTMLElement;
    const titles = within(how).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual([
      'Step 1: Create your wedding',
      'Step 2: Design and send your invitations',
      'Step 3: Guests RSVP',
      'Step 4: Manage the guest list',
      'Step 5: Plan the seating',
      'Step 6: Money and budget',
      'Step 7: Your vendors',
      'Step 8: Planner and checklists',
      'Step 9: Signs and cards for the day',
      'Step 10: After the wedding',
    ]);
    // Each step with a picture has the sample's real screen on a phone and on a computer; the three the sample can't show say so.
    const steps = [...how.querySelectorAll<HTMLElement>('li[data-step]')];
    expect(steps).toHaveLength(10);
    for (const st of steps) {
      const imgs = [...st.querySelectorAll('img')];
      if (['6', '7', '8'].includes(st.dataset.step!)) {
        expect(imgs).toHaveLength(0);
        expect(st.textContent).toContain('The sample doesn’t have this one to try');
        continue;
      }
      expect(st.querySelector('[data-phone-frame]')).not.toBeNull();
      expect(st.querySelector('[data-screen-frame]')).not.toBeNull();
      for (const img of st.querySelectorAll('[data-phone-frame] img, [data-screen-frame] img')) {
        expect(img.getAttribute('src')).toMatch(/^\/marketing\/(journey|sales)-[a-z-]+-(390|640)\.webp$/);
        expect(img.getAttribute('srcset')).toMatch(/ (780|1280)w$/);
        expect(img.getAttribute('width')).toBeTruthy();
        expect(img.getAttribute('height')).toBeTruthy();
        expect(img).toHaveAttribute('loading', 'lazy');
        expect(img.parentElement!.querySelector('source[type="image/avif"]')).not.toBeNull();
      }
    }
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

  it('sales-03: while card payments are off on the live site, the price card says so calmly (no error); once on, nothing', async () => {
    for (const payments of [false, true]) {
      resetSite();
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ social: {}, supportEmail: '', banner: null, madeWith: true, gst: false, payments }), { status: 200, headers: { 'content-type': 'application/json' } }));
      const { container, unmount } = page();
      const card = container.querySelector('#pricing') as HTMLElement;
      // The button always starts a wedding (free to set up), never a checkout.
      expect(within(card).getByRole('link', { name: 'Start your wedding' })).toHaveAttribute('href', '/start');
      if (!payments) {
        expect(await within(card).findByRole('status')).toHaveTextContent('Payments aren’t switched on yet. You can start your wedding and set everything up now, and pay once they are.');
      } else {
        await new Promise((r) => setTimeout(r, 20));
        expect(within(card).queryByRole('status')).toBeNull();
      }
      expect(within(card).queryAllByRole('alert')).toHaveLength(0);
      unmount();
      vi.unstubAllGlobals();
    }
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

  it('Sentinel, 1 Jan: every walkthrough and guest picture can be opened full size (readable on a phone), and closed again', () => {
    const { container } = page();
    const how = container.querySelector('#how-it-works') as HTMLElement;
    // Each pictured step: the phone's screen (shown on a phone) and the computer's (shown on a computer).
    const buttons = within(how).getAllByRole('button', { name: /^Enlarge: / });
    expect(buttons).toHaveLength(14);
    const guests = buttons.filter((b) => b.getAttribute('aria-label') === 'Enlarge: Manage the guest list');
    expect(guests).toHaveLength(2);
    fireEvent.click(guests[1]!);
    expect(how.querySelector('dialog[open] img')).toHaveAttribute('src', '/marketing/journey-guests-1280.webp');
    fireEvent.click(within(how.querySelector('dialog[open]') as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(how.querySelector('dialog[open]')).toBeNull();
    fireEvent.click(guests[0]!);
    expect(how.querySelector('dialog[open] img')).toHaveAttribute('src', '/marketing/journey-guests-780.webp');
    const strip = container.querySelector('#guests') as HTMLElement;
    const views = within(strip).getAllByRole('button', { name: /^Enlarge: / });
    expect(views.map((b) => b.getAttribute('aria-label'))).toEqual(['Enlarge: Their own invitation', 'Enlarge: A reply in a minute', 'Enlarge: The night before']);
    fireEvent.click(views[2]!);
    expect(strip.querySelector('dialog[open] img')).toHaveAttribute('src', '/marketing/tour-guide-780.webp');
  });

  it('sales-03: the walkthrough’s words, for guests, what’s included beside the sample, vendors, questions with privacy, and a last call', () => {
    const { container } = page();
    const how = container.querySelector('#how-it-works') as HTMLElement;
    // Sentinel, sales-02: save the dates are ticked off as each one arrives.
    expect(how.textContent).toContain('tick off each invitation as each one arrives.');
    // Only what's live: no plus-ones, no photo uploads, no texting claimed in the walkthrough.
    expect(how.textContent).not.toMatch(/plus-one|plus one|\+1|upload|photo wall|by text\b/i);
    // For guests: no app, no account, their own link.
    const strip = container.querySelector('#guests') as HTMLElement;
    expect(within(strip).getByRole('heading', { level: 2 })).toHaveTextContent('Nothing to download, nothing to sign up to.');
    expect(within(strip).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Their own invitation', 'A reply in a minute', 'The night before']);
    // What's included: the sample beside your wedding; 12 months; no new price wording.
    const inc = container.querySelector('#included') as HTMLElement;
    expect(within(inc).getByRole('columnheader', { name: 'The sample' })).toBeInTheDocument();
    expect(inc.textContent).toContain('For 12 months after your wedding');
    expect(inc.textContent).not.toMatch(/Yours to keep/);
    // "Everything in it", with texting coming soon said right under it (Sentinel and Nick, 1 Jan).
    expect(within(inc).getByRole('heading', { level: 2 }).textContent).toBe('One payment, everything in it.');
    expect(within(inc).getByRole('heading', { level: 2 }).nextElementSibling!.textContent).toMatch(/^Texting your guests is coming soon\. Until then, send invitations from your own phone or by email, free\./);
    // Sentinel, 1 Jan: vendors pay nothing; their couples get the 10% off. The waitlist: coming soon.
    const band = container.querySelector('#vendors') as HTMLElement;
    expect(band.textContent).toContain('Your couples get 10% off with your partner code. You pay nothing.');
    expect(document.body.textContent).not.toMatch(/(vendors|you) get 10% off/i);
    expect(band.textContent).toMatch(/Coming soon/);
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
    // No stock: every photo is our own (the AI-made two say so), the rest are real captures of the sample.
    for (const img of container.querySelectorAll('img')) expect(img.getAttribute('src') ?? '').toMatch(/^(\/marketing\/(sales|journey|tour)-|data:)/);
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
