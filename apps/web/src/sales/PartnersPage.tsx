import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { GuestNotFound } from '../guest/GuestMessage';
import { loadSite } from '../lib/site';
import { AppPreview } from './AppPreview';
import { Wordmark } from './Art';
import { BRAND } from './brand';
import { PHONE_BAR_PAD, PhoneStartBar } from './PhoneStartBar';

/**
 * /for-vendors (send-17, build-specs-03 Jobs 22): the "For venues & vendors" sales page. Behind the platform's
 * partnersPage flag: off, it is the not-found page. Free forever, no lead fees, no paid ranking; Join free and
 * Claim your venue. Never a vendor directory or list here: one framed shot per feature, from the real app.
 * Every word below is placeholder copy for Echo (one object, so it can be swapped without restyling).
 */

// Echo: placeholder (every string in COPY).
const COPY = {
  title: 'For venues & vendors · The Yes List',
  description: 'List your wedding business free on The Yes List. No lead fees, no paid ranking. Venue portfolios, quote requests, a simple enquiry pipeline, and specials.',
  hero: {
    eyebrow: 'For venues & vendors',
    heading: 'Couples planning their wedding, asking you directly.',
    body: 'Free forever. No lead fees. No paid ranking. Couples find you by the venues you work at and ask for a quote from their plan.',
    join: 'Join free',
    claim: 'Claim your venue',
    claimNote: 'Already listed? Join with your venue’s email or website and we’ll match you to your page.',
  },
  portfolio: {
    heading: 'Your venue portfolio',
    body: 'Add the venues you’ve worked at and the ones you’d be happy to work at. Couples planning there see you first, even if you’re further away.',
  },
  request: {
    heading: 'Quote requests, straight to you',
    body: 'Couples ask for a quote, a call back or a first consult with their date, numbers and venue filled in. It lands in your Enquiries and your inbox, and your replies thread in the app.',
  },
  enquiries: {
    heading: 'Enquiries, kept simple',
    body: 'Every request by stage: New enquiry, Quote sent, Follow up, Booked, Deposit paid, Balance paid or Lost. Follow-up reminders and private notes. You pay nothing, and we take no payments.',
  },
  specials: {
    heading: 'Specials, free',
    body: 'Post a midweek rate or something extra included, with the dates it runs and your terms. It shows on your card while it runs and stops by itself after. No was-prices, no countdowns.',
  },
  how: {
    heading: 'How it works',
    steps: ['Join free: your page, your photos, your packages.', 'Tag the venues you work at, or claim your own venue.', 'Couples request a quote; you manage it in Enquiries.'],
  },
  faq: {
    heading: 'Questions',
    items: [
      ['Is it really free?', 'Yes. Listing, enquiries, specials and expos are free. There are no lead fees and no paid placement.'],
      ['How do couples find me?', 'By what you do, where you work, and the venues you’ve worked at or would like to work at.'],
      ['Do you take payments?', 'No. Quotes and deposits in Enquiries are your record only; couples pay you directly.'],
      ['Can I pay to be shown first?', 'No. Nobody can pay to rank higher or buy a badge.'],
      ['My venue is already listed. What do I do?', 'Join as a venue with your venue’s email or website, and we’ll match you to your existing page.'],
    ],
  },
  final: { heading: 'Ready when you are', body: 'It takes a few minutes to join, and it stays free.' },
  forCouples: 'For couples',
  signIn: 'Sign in',
} as const;

const INK = '#33402f';
const SOFT = '#5b6a52';
const IVORY = '#f6f0e2';
const CARD = '#fbf8f0';
const LINE = '#e2d7bc';
const ACCENT = '#5d6b47';
const GOLD = '#b9a07a';
const serif = "'Cormorant Garamond', Georgia, serif";
const sans = "'DM Sans Variable', 'DM Sans', system-ui, sans-serif";
const JOIN = '/vendors/join';
const CLAIM = '/vendors/join?intent=claim';
const pill = 'inline-flex items-center justify-center min-h-[44px] px-6 rounded-full no-underline text-[15px] font-semibold';

/** The product shots (public/sales/partners/), each in the one frame. */
const SHOTS = {
  hero: { src: '/sales/partners/hero.webp', width: 560, height: 1212, alt: 'A vendor’s Overview: Next 3 things, upcoming weddings and new enquiries' },
  portfolio: { src: '/sales/partners/portfolio.webp', width: 560, height: 1212, alt: 'Venues you’ve worked at and venues you’d like to work at, on a vendor’s listing' },
  request: { src: '/sales/partners/request.webp', width: 560, height: 1212, alt: 'A quote request from Harriet & Theo with their date, venue and what they’d like, and the reply thread' },
  enquiries: { src: '/sales/partners/enquiries.webp', width: 560, height: 1212, alt: 'Enquiries grouped by stage on a phone, each group with its count' },
  enquiriesDesktop: { src: '/sales/partners/enquiries-desktop.webp', width: 1280, height: 800, alt: 'Enquiries in columns by stage on a computer' },
  specials: { src: '/sales/partners/specials.webp', width: 560, height: 1212, alt: 'A special on a vendor’s listing: what’s included, the dates it runs and the terms' },
} as const;

/** Title, description and social tags for this page only (put back when leaving). */
function useMeta() {
  useEffect(() => {
    const before = document.title;
    document.title = COPY.title;
    const tags: [string, string, string][] = [
      ['name', 'description', COPY.description],
      ['property', 'og:title', COPY.title],
      ['property', 'og:description', COPY.description],
      ['property', 'og:url', `${window.location.origin}/for-vendors`],
    ];
    const was = tags.map(([attr, key, value]) => {
      let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      const made = !el;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      const old = el.getAttribute('content');
      el.setAttribute('content', value);
      return { el, old, made };
    });
    return () => {
      document.title = before;
      for (const w of was) {
        if (w.made) w.el.remove();
        else if (w.old !== null) w.el.setAttribute('content', w.old);
      }
    };
  }, []);
}

/** /for-vendors: the page when the flag is on, else the not-found page. */
export function PartnersRoute() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void loadSite().then((s) => live && setOn(!!s?.partnersPage));
    return () => {
      live = false;
    };
  }, []);
  if (on === null) return <div aria-busy="true" className="min-h-screen" style={{ background: IVORY }} />;
  return on ? <PartnersPage /> : <GuestNotFound />;
}

function Section({ id, heading, body, children, flip = false }: { id: string; heading: string; body: string; children: ReactNode; flip?: boolean }) {
  return (
    <section aria-labelledby={id} className="px-4 py-14 md:py-20">
      <div className={`max-w-[1100px] mx-auto grid gap-8 md:gap-12 items-center md:grid-cols-2 ${flip ? 'md:[&>*:first-child]:order-2' : ''}`}>
        <div className="flex flex-col gap-3 min-w-0">
          <h2 id={id} className="m-0 text-[clamp(30px,4.5vw,44px)] leading-[1.08] font-normal" style={{ fontFamily: serif, color: INK }}>
            {heading}
          </h2>
          <p className="m-0 text-[17px] leading-[1.6]" style={{ color: SOFT }}>
            {body}
          </p>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

function Ctas({ center = false }: { center?: boolean }) {
  return (
    <div className={`flex flex-wrap gap-3 ${center ? 'justify-center' : ''}`}>
      <Link to={JOIN} className={pill} style={{ background: INK, color: '#fbf8f2' }}>
        {COPY.hero.join}
      </Link>
      <Link to={CLAIM} className={`${pill} border bg-white`} style={{ borderColor: INK, color: INK }}>
        {COPY.hero.claim}
      </Link>
    </div>
  );
}

export function PartnersPage() {
  useMeta();
  return (
    <div className={`min-h-screen ${PHONE_BAR_PAD}`} style={{ background: IVORY, color: INK, fontFamily: sans }}>
      <header className="max-w-[1100px] mx-auto px-4 py-5 flex justify-between items-center gap-3">
        <Link to="/" aria-label={BRAND} className="no-underline inline-flex items-center min-h-[44px]">
          <Wordmark size={22} />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-5 text-[15px]">
          <Link to="/" className="no-underline hidden min-[760px]:inline-flex items-center min-h-[44px]" style={{ color: INK }}>
            {COPY.forCouples}
          </Link>
          <Link to="/admin" className="no-underline hidden min-[760px]:inline-flex items-center min-h-[44px]" style={{ color: INK }}>
            {COPY.signIn}
          </Link>
          <Link to={JOIN} className={`${pill} hidden min-[760px]:inline-flex !px-5 !text-[14px]`} style={{ background: INK, color: '#fbf8f2' }}>
            {COPY.hero.join}
          </Link>
        </nav>
      </header>

      <main>
        <section aria-labelledby="partners-hero" className="px-4 pt-6 pb-14 md:pt-12 md:pb-20">
          <div className="max-w-[1100px] mx-auto grid gap-10 md:grid-cols-[1.1fr_1fr] items-center">
            <div className="flex flex-col gap-5 min-w-0">
              <span className="text-[12px] font-semibold tracking-[.26em] uppercase" style={{ color: GOLD }}>
                {COPY.hero.eyebrow}
              </span>
              <h1 id="partners-hero" className="m-0 text-[clamp(38px,6vw,62px)] leading-[1.04] font-normal" style={{ fontFamily: serif }}>
                {COPY.hero.heading}
              </h1>
              <p className="m-0 text-[18px] leading-[1.6]" style={{ color: SOFT }}>
                {COPY.hero.body}
              </p>
              <Ctas />
              <p className="m-0 text-[14px]" style={{ color: SOFT }}>
                {COPY.hero.claimNote}
              </p>
            </div>
            <AppPreview kind="phone" {...SHOTS.hero} priority />
          </div>
        </section>

        <div style={{ background: CARD, borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
          <Section id="partners-portfolio" heading={COPY.portfolio.heading} body={COPY.portfolio.body} flip>
            <AppPreview kind="phone" {...SHOTS.portfolio} />
          </Section>
        </div>
        <Section id="partners-request" heading={COPY.request.heading} body={COPY.request.body}>
          <AppPreview kind="phone" {...SHOTS.request} />
        </Section>
        <div style={{ background: CARD, borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
          <Section id="partners-enquiries" heading={COPY.enquiries.heading} body={COPY.enquiries.body} flip>
            <div className="md:hidden">
              <AppPreview kind="phone" {...SHOTS.enquiries} />
            </div>
            <div className="hidden md:block">
              <AppPreview kind="desktop" {...SHOTS.enquiriesDesktop} />
            </div>
          </Section>
        </div>
        <Section id="partners-specials" heading={COPY.specials.heading} body={COPY.specials.body}>
          <AppPreview kind="phone" {...SHOTS.specials} />
        </Section>

        <section aria-labelledby="partners-how" className="px-4 py-14 md:py-20" style={{ background: CARD, borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
          <div className="max-w-[1000px] mx-auto flex flex-col gap-8">
            <h2 id="partners-how" className="m-0 text-center text-[clamp(30px,4.5vw,44px)] font-normal" style={{ fontFamily: serif }}>
              {COPY.how.heading}
            </h2>
            <ol className="m-0 p-0 list-none grid gap-4 md:grid-cols-3">
              {COPY.how.steps.map((t, i) => (
                <li key={t} className="flex flex-col gap-3 p-5 rounded-[20px] bg-white border" style={{ borderColor: LINE }}>
                  <span className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-semibold" style={{ background: ACCENT, color: '#fbf8f2' }}>
                    {i + 1}
                  </span>
                  <span className="text-[16px] leading-[1.5]">{t}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="partners-faq" className="px-4 py-14 md:py-20">
          <div className="max-w-[760px] mx-auto flex flex-col gap-4">
            <h2 id="partners-faq" className="m-0 text-center text-[clamp(30px,4.5vw,44px)] font-normal" style={{ fontFamily: serif }}>
              {COPY.faq.heading}
            </h2>
            {COPY.faq.items.map(([q, a]) => (
              <details key={q} className="rounded-[16px] border bg-white" style={{ borderColor: LINE }}>
                <summary className="cursor-pointer min-h-[52px] flex items-center px-5 text-[17px] font-medium">{q}</summary>
                <p className="m-0 px-5 pb-5 text-[16px] leading-[1.6]" style={{ color: SOFT }}>
                  {a}
                </p>
              </details>
            ))}
          </div>
        </section>

        <section aria-labelledby="partners-final" className="px-4 py-16 md:py-24 text-center" style={{ background: CARD, borderTop: `1px solid ${LINE}` }}>
          <div className="max-w-[640px] mx-auto flex flex-col items-center gap-4">
            <h2 id="partners-final" className="m-0 text-[clamp(32px,5vw,48px)] font-normal" style={{ fontFamily: serif }}>
              {COPY.final.heading}
            </h2>
            <p className="m-0 text-[17px]" style={{ color: SOFT }}>
              {COPY.final.body}
            </p>
            <Ctas center />
          </div>
        </section>
      </main>

      <footer className="py-8 px-4 flex flex-wrap justify-center gap-x-6 gap-y-0 items-center text-[13px]" style={{ color: SOFT }}>
        <span>
          © {new Date().getFullYear()} {BRAND}. Australian owned and operated.
        </span>
        {(
          [
            ['/', COPY.forCouples],
            ['/admin', COPY.signIn],
            ['/privacy', 'Privacy'],
            ['/terms', 'Terms'],
            ['/contact', 'Contact'],
          ] as const
        ).map(([to, label]) => (
          <Link key={to} to={to} className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
            {label}
          </Link>
        ))}
      </footer>
      <PhoneStartBar
        cta={{ label: COPY.hero.join, href: JOIN }}
        formId="partners-none"
        ink={INK}
        paper="#fbf8f2"
        title={<Wordmark size={18} />}
        menu={[
          { label: COPY.forCouples, to: '/' },
          { label: COPY.signIn, to: '/admin' },
          { label: COPY.hero.claim, to: CLAIM },
          { label: COPY.hero.join, to: JOIN, primary: true },
        ]}
      />
    </div>
  );
}
