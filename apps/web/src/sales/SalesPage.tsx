import '@fontsource/cormorant-garamond/300.css';
import '@fontsource/cormorant-garamond/300-italic.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { gstWords, PLAN_PRICE_AUD } from '@wp/shared';
import { rememberRef, useSite } from '../lib/site';
import { Wordmark } from './Art';
import { sealBadge } from './Stills';
import { CLOSED_STILL } from './PhoneFrame';
import { SAMPLE } from './sample';
import { VendorWaitlist } from './VendorWaitlist';
import { TOKENS } from './tokens';
import { BRAND } from './brand';

/**
 * The front page (/), send-22: the sales page as sales-concept-v4 (docs/specs/sales), with v5's vendor band.
 * Short on purpose (about 3.5 phone screens): the couple at full bleed with one line, the real invitation and
 * three steps, one price card with the one filled button, the vendors' plum band (a waitlist: vendor accounts
 * are coming soon) and the footer. Nothing floats, nothing moves by itself, no countdowns or urgency.
 * Only what's live is claimed. The price comes from the shared config, the same one checkout charges.
 * Photos: our own originals (gfx/sales-v3, AI-generated, labelled so), as AVIF and WebP; the hero is
 * preloaded (functions/_middleware.ts), everything below it loads lazily. The phones are real captures of
 * the live sample (tools/sales/capture_stills.py).
 */
export { BRAND } from './brand';

const INK = TOKENS.ink;
const PLUM = '#3d2634';
const PLUM_DEEP = '#2e1d28';
const WINE = '#7a3b4f';
const SOFT = TOKENS.muted;
const GOLD = TOKENS.gold;
const GOLD_INK = TOKENS.goldInk;
const GOLD_ON_PLUM = '#e2c48e';
const PAPER = TOKENS.paper;
const IVORY = TOKENS.paperBright;
const CREAM_TEXT = '#fbf1e8';
const serif = "'Cormorant Garamond', Georgia, serif";
/**
 * Bought texts (Nick, 1 Jan): the page promises texts at cost only once text credits are live (a card payment
 * needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET on the live API). Until then it says texting is coming soon.
 * Switch to true when they are, and the copy below swaps.
 */
const TEXTS_LIVE = false;
const TEXTS_SOON = 'Texting your guests is coming soon. Until then, send invitations from your own phone or by email, free.';
/** The plum along the top of the hero, under the header (see the hero). */
const HEADER_VEIL = 'linear-gradient(180deg, rgba(46,29,40,.78) 0px, rgba(46,29,40,.78) 72px, rgba(46,29,40,0) 140px)';
const sans = "'DM Sans Variable', 'DM Sans', system-ui, sans-serif";

/** "Illustrative image, AI-generated": on every photo (nobody shown is a customer). */
function AiCaption({ className = '' }: { className?: string }) {
  return (
    <span className={`absolute z-[2] px-[10px] py-[3px] rounded-full text-[12px] leading-[1.4] bg-[rgba(255,252,248,.9)] ${className}`} style={{ color: INK }}>
      Illustrative image, AI-generated
    </span>
  );
}

/** A tracked-caps label with a short gold rule before it (and after it, when centred). */
function Eyebrow({ children, on = 'paper', both = false }: { children: ReactNode; on?: 'paper' | 'plum'; both?: boolean }) {
  const rule = <span aria-hidden className="inline-block w-[28px] h-px flex-none" style={{ background: on === 'plum' ? GOLD_ON_PLUM : GOLD }} />;
  return (
    <span className="inline-flex items-center gap-3 text-[12px] font-semibold tracking-[.32em] uppercase" style={{ color: on === 'plum' ? GOLD_ON_PLUM : GOLD_INK }}>
      {rule}
      <span>{children}</span>
      {both && rule}
    </span>
  );
}

/** A phone frame at a fixed size around a real capture (never cropped, squashed or stretched). */
function Phone({ src, still, alt, w, sizes = w }: { src?: string; still?: string; alt: string; w: string; sizes?: string }) {
  return (
    <span className="relative block flex-none rounded-[14%/6.5%] p-[3.2%] bg-[#2a2028] shadow-[0_18px_40px_rgba(46,36,48,.16)]" style={{ width: w }} data-phone-frame>
      <span className="relative block overflow-hidden rounded-[11%/5.2%] bg-[#f6f0e2]" style={{ aspectRatio: '390 / 844' }}>
        {src ? (
          <picture>
            <source type="image/avif" srcSet={`/marketing/${src}-390.avif 390w, /marketing/${src}-780.avif 780w`} sizes={sizes} />
            <img
              src={`/marketing/${src}-390.webp`}
              srcSet={`/marketing/${src}-390.webp 390w, /marketing/${src}-780.webp 780w`}
              sizes={sizes}
              alt={alt}
              width={390}
              height={844}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 w-full h-full"
            />
          </picture>
        ) : (
          <img src={still} alt={alt} width={390} height={844} loading="lazy" decoding="async" className="absolute inset-0 w-full h-full" />
        )}
      </span>
    </span>
  );
}

const STEPS: { n: string; line: string; src?: string; still?: string; alt: string }[] = [
  { n: '1', line: 'Each guest gets their own invite.', still: CLOSED_STILL, alt: `The sample invitation, closed: a sealed envelope for ${SAMPLE.couple}` },
  { n: '2', line: 'They RSVP on their phone.', src: 'sales-step-rsvp', alt: 'The reply on the sample invitation: yes or sorry, a note, and Send RSVP' },
  { n: '3', line: 'Replies land on your list.', src: 'sales-step-list', alt: 'The sample couple’s guest list: 50 guests on 30 invitations, who’s coming and who’s still to reply' },
];

function Steps({ w, numeral, line, className }: { w: string; numeral: string; line: string; className: string }) {
  return (
    <ol className={`m-0 p-0 list-none grid grid-cols-3 w-full ${className}`}>
      {STEPS.map((s) => (
        <li key={s.n} className="flex flex-col items-center gap-2 sm:gap-3 text-center">
          <Phone src={s.src} still={s.still} alt={s.alt} w={w} />
          <span className={`italic leading-none ${numeral}`} style={{ fontFamily: serif, color: WINE }}>
            {s.n}
          </span>
          <span className={`leading-[1.3] ${line}`} style={{ fontFamily: serif, color: INK }}>
            {s.line}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The expanded front page (Forge, 31 Dec: "Also sales page needs to be expanded"), after the invitation and its three
 * steps: how it works, a tour of what's in it (for the two of you, for your guests, and for vendors, coming soon),
 * what the one payment includes beside the free-to-look sample, questions (privacy among them), and a last call to
 * start. Only what's live on main; real captures of the sample (Harriet & Theo, made-up guests), never stock.
 */
const HOW: { title: string; line: string }[] = [
  { title: 'Start your wedding', line: 'Your names, the date (or “to be set”) and about how many guests. Set everything up before you pay.' },
  { title: 'Make the invitation yours', line: 'Pick a design, then change the words, the colours, the seal and the photo.' },
  { title: 'Add your guests', line: 'Type them in, or bring in a spreadsheet or your phone’s contacts. Households stay together on one invitation.' },
  { title: 'Send each guest their link', line: 'From your own phone, by email, or by text. Each link opens only that guest’s invitation.' },
  { title: 'Watch the replies arrive', line: 'Who’s coming to each event, meals, dietary needs and messages, on one list.' },
  { title: 'Seat them, and plan the day', line: 'The seating plan, your budget, a checklist counted back from your date, and signs to print.' },
];

/**
 * Tap to enlarge (Sentinel, 1 Jan: the tour's pictures were too small to read at 375 and 390px): the picture is a
 * button that opens it full size in a dialog, scrollable both ways on a phone, with a 44px Close (Esc closes too).
 */
function Enlarge({ label, big, alt, wide, children }: { label: string; big: string; alt: string; wide: boolean; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const d = box.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Enlarge: ${label}`} className="group relative block w-full p-0 border-0 bg-transparent cursor-zoom-in text-left" data-enlarge>
        {children}
        <span aria-hidden className={`absolute ${wide ? 'right-2 bottom-2 px-3' : 'right-[6%] bottom-[4%] w-[30px] justify-center'} inline-flex items-center h-[30px] rounded-full text-[13px] font-semibold shadow-[0_4px_12px_rgba(46,36,48,.2)]`} style={{ background: INK, color: '#fbf1e8' }}>
          {wide ? (
            'Tap to enlarge'
          ) : (
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="M12.5 12.5L17 17M8.5 6v5M6 8.5h5" />
            </svg>
          )}
        </span>
      </button>
      <dialog
        ref={box}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        aria-label={label}
        className="m-0 p-0 w-screen h-[100dvh] max-w-none max-h-none border-0 bg-[rgba(30,24,28,.92)] backdrop:bg-transparent"
      >
        {open && (
          <div className="relative w-full h-full flex flex-col">
            <div className="flex-none flex items-center justify-between gap-3 px-4 py-2" style={{ color: '#fbf1e8' }}>
              <span className="text-[15px] leading-[1.4] min-w-0">{label}</span>
              <button type="button" onClick={() => setOpen(false)} className="flex-none min-h-[44px] min-w-[44px] px-4 rounded-full border-0 text-[15px] font-semibold cursor-pointer" style={{ background: '#fbf1e8', color: INK }}>
                Close
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto overscroll-contain px-4 pb-4">
              <img src={big} alt={alt} width={wide ? 1280 : 780} height={wide ? 800 : 1688} className={`block mx-auto h-auto rounded-[8px] ${wide ? 'w-[1280px] max-w-none sm:max-w-full' : 'w-[min(390px,100%)]'}`} />
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}

/** A capture of the sample couple's app on a computer (1280 × 800), in a plain frame. */
function Screen({ src, alt }: { src: string; alt: string }) {
  return (
    <span className="block w-full rounded-[12px] overflow-hidden border border-[#e5d6cb] bg-[#f6f0e2] shadow-[0_18px_40px_rgba(46,36,48,.12)]" data-screen-frame>
      <picture>
        <source type="image/avif" srcSet={`/marketing/${src}-640.avif 640w, /marketing/${src}-1280.avif 1280w`} sizes="(max-width: 767px) 92vw, 560px" />
        <img
          src={`/marketing/${src}-640.webp`}
          srcSet={`/marketing/${src}-640.webp 640w, /marketing/${src}-1280.webp 1280w`}
          sizes="(max-width: 767px) 92vw, 560px"
          alt={alt}
          width={1280}
          height={800}
          loading="lazy"
          decoding="async"
          className="block w-full h-auto"
        />
      </picture>
    </span>
  );
}

const COUPLE_FEATURES: { title: string; line: string }[] = [
  { title: 'Invitations', line: 'An opening envelope, sealed with your initials, in your design’s colours and words. One for each household.' },
  { title: 'RSVPs', line: 'Guests reply on their phone, for each event they’re invited to, with meals and dietary needs.' },
  { title: 'Guest list', line: 'Who’s coming, who’s still to reply and who’s missing a mobile or email, with seats and dietary needs beside them.' },
  { title: 'Save the date', line: 'Switch on save the date cards and tick off each invitation as each one arrives.' },
  { title: 'Seating', line: 'Tables in your room, guests dragged to their seats or auto-seated, and checks on who should sit together.' },
  { title: 'Money', line: 'Your budget, the totals first, then every line grouped by category.' },
  { title: 'Planner', line: 'A checklist counted back from your date, and your vendors and their quotes in one place.' },
  { title: 'Signs and cards', line: 'Welcome signs, table numbers, menus and place cards in your invitation’s colours, ready to print.' },
  { title: 'Private vows', line: 'Write your vows here. Mark them private and only you can read them, not even your partner.' },
];
const GUEST_VIEWS: { src: string; title: string; line: string; alt: string }[] = [
  { src: 'sales-invite-open', title: 'Their own invitation', line: 'Opened from their link, with their names on it.', alt: 'The sample invitation, opened: Dear Harriet & Theo, you are invited to celebrate the wedding of Harriet Lane and Theo Marsh, Saturday 20 March 2027, Hunter Valley' },
  { src: 'sales-step-rsvp', title: 'A reply in a minute', line: 'Yes or sorry for each event, meals and a note.', alt: 'The reply on the sample invitation: yes or sorry, a note, and Send RSVP' },
  { src: 'tour-guide', title: 'The night before', line: 'When to arrive, the times of the day, and their table.', alt: 'The sample night-before guide: Saturday 20 March 2027, arrive 1:30pm, vows 2pm, reception 5:30pm, table 3' },
];
const VENDOR_FEATURES: { title: string; line: string }[] = [
  { title: 'Enquiries', line: 'Quote requests from couples, with their date, guest count and venue.' },
  { title: 'Itemised quotes', line: 'A price broken into lines that add up to the total, with a deposit.' },
  { title: 'Video calls', line: 'Send a Google Meet, Microsoft Teams or Zoom link with a day and time.' },
  { title: 'Your profile’s look', line: 'Your colours, a cover photo and a layout for your public page.' },
];

function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="px-4 py-12 sm:px-[64px] sm:py-[72px]" style={{ background: IVORY }}>
      <div className="max-w-[1152px] mx-auto flex flex-col items-center gap-8 sm:gap-10">
        <div className="flex flex-col items-center gap-3 text-center max-w-[640px]">
          <Eyebrow both>How it works</Eyebrow>
          <h2 id="how-title" className="m-0 text-[34px] sm:text-[44px] leading-[1.1] font-light" style={{ fontFamily: serif, color: INK }}>
            From <em className="italic" style={{ color: WINE }}>yes</em> to the day, in six steps.
          </h2>
        </div>
        <ol className="m-0 p-0 list-none w-full grid gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
          {HOW.map((s, i) => (
            <li key={s.title} className="flex gap-4 items-start rounded-[16px] border px-5 py-5 min-w-0" style={{ background: PAPER, borderColor: '#ecdcd3' }}>
              <span aria-hidden className="flex-none w-[44px] h-[44px] rounded-full inline-flex items-center justify-center text-[22px] italic" style={{ fontFamily: serif, color: WINE, border: `1px solid ${GOLD}` }}>
                {i + 1}
              </span>
              <span className="flex flex-col gap-1 min-w-0">
                <h3 className="m-0 text-[22px] leading-[1.2] font-normal" style={{ fontFamily: serif, color: INK }}>
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </h3>
                <span className="text-[14.5px] leading-[1.6]" style={{ color: INK }}>
                  {s.line}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Tour() {
  const card = 'rounded-[16px] border px-5 py-5 flex flex-col gap-1 min-w-0';
  return (
    <section id="tour" aria-labelledby="tour-title" className="px-4 py-12 sm:px-[64px] sm:py-[72px]" style={{ background: PAPER }}>
      <div className="max-w-[1152px] mx-auto flex flex-col gap-12 sm:gap-16">
        <div className="flex flex-col items-center gap-3 text-center max-w-[680px] mx-auto">
          <Eyebrow both>What’s in it</Eyebrow>
          <h2 id="tour-title" className="m-0 text-[34px] sm:text-[44px] leading-[1.1] font-light" style={{ fontFamily: serif, color: INK }}>
            Everything for the wedding, <em className="italic" style={{ color: WINE }}>in one place.</em>
          </h2>
          <p className="m-0 text-[15px] leading-[1.6]" style={{ color: SOFT }}>
            Real screens from the sample wedding. Every name in them is made up.
          </p>
        </div>

        <div className="flex flex-col gap-6" aria-labelledby="tour-couple">
          <h3 id="tour-couple" className="m-0 text-[28px] sm:text-[32px] leading-[1.15] font-normal" style={{ fontFamily: serif, color: INK }}>
            For the two of you
          </h3>
          <div className="grid gap-5 md:grid-cols-3">
            <figure className="m-0 flex flex-col gap-2 min-w-0">
              <Enlarge label="The guest list" big="/marketing/tour-guests-1280.webp" alt="The sample couple’s guest list on a computer: 50 guests on 30 invitations, who’s attending and who’s still to reply" wide>
                <Screen src="tour-guests" alt="The sample couple’s guest list on a computer: 50 guests on 30 invitations, who’s attending and who’s still to reply" />
              </Enlarge>
              <figcaption className="text-[14px] leading-[1.5]" style={{ color: SOFT }}>The guest list</figcaption>
            </figure>
            <figure className="m-0 flex flex-col gap-2 min-w-0">
              <Enlarge label="The seating plan" big="/marketing/tour-seating-1280.webp" alt="The sample seating plan: 33 of 48 guests seated across seven round tables and a bridal table, with rules and checks beside it" wide>
                <Screen src="tour-seating" alt="The sample seating plan: 33 of 48 guests seated across seven round tables and a bridal table, with rules and checks beside it" />
              </Enlarge>
              <figcaption className="text-[14px] leading-[1.5]" style={{ color: SOFT }}>The seating plan</figcaption>
            </figure>
            <figure className="m-0 flex flex-col gap-2 min-w-0">
              <Enlarge label="Your invitation, as you make it" big="/marketing/tour-editor-1280.webp" alt="The sample invitation editor: design, the essentials, extras and every word guests read, with a phone preview" wide>
                <Screen src="tour-editor" alt="The sample invitation editor: design, the essentials, extras and every word guests read, with a phone preview" />
              </Enlarge>
              <figcaption className="text-[14px] leading-[1.5]" style={{ color: SOFT }}>Your invitation, as you make it</figcaption>
            </figure>
          </div>
          <ul className="m-0 p-0 list-none grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {COUPLE_FEATURES.map((f) => (
              <li key={f.title} className={card} style={{ background: IVORY, borderColor: '#ecdcd3' }}>
                <h4 className="m-0 text-[21px] leading-[1.2] font-normal" style={{ fontFamily: serif, color: INK }}>
                  {f.title}
                </h4>
                <p className="m-0 text-[14.5px] leading-[1.6]" style={{ color: INK }}>
                  {f.line}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-6" aria-labelledby="tour-guests">
          <h3 id="tour-guests" className="m-0 text-[28px] sm:text-[32px] leading-[1.15] font-normal" style={{ fontFamily: serif, color: INK }}>
            For your guests
          </h3>
          <p className="m-0 -mt-3 text-[15px] leading-[1.6]" style={{ color: SOFT }}>
            No app and no account: each guest opens their own link on their phone.
          </p>
          <ul className="m-0 p-0 list-none grid grid-cols-3 gap-3 sm:gap-8 max-w-[760px]">
            {GUEST_VIEWS.map((g) => (
              <li key={g.src} className="flex flex-col items-center gap-2 text-center min-w-0">
                <Enlarge label={g.title} big={`/marketing/${g.src}-780.webp`} alt={g.alt} wide={false}>
                  <Phone src={g.src} alt={g.alt} w="min(200px, 28vw)" sizes="(max-width: 639px) 28vw, 200px" />
                </Enlarge>
                <h4 className="m-0 mt-1 text-[17px] sm:text-[20px] leading-[1.25] font-normal" style={{ fontFamily: serif, color: INK }}>
                  {g.title}
                </h4>
                <p className="m-0 hidden sm:block text-[14px] leading-[1.5]" style={{ color: SOFT }}>
                  {g.line}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-6" aria-labelledby="tour-vendors">
          <div className="flex flex-wrap items-center gap-3">
            <h3 id="tour-vendors" className="m-0 text-[28px] sm:text-[32px] leading-[1.15] font-normal" style={{ fontFamily: serif, color: INK }}>
              For wedding vendors
            </h3>
            <SoonTag />
          </div>
          <ul className="m-0 p-0 list-none grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {VENDOR_FEATURES.map((f) => (
              <li key={f.title} className={card} style={{ background: IVORY, borderColor: '#ecdcd3' }}>
                <h4 className="m-0 text-[21px] leading-[1.2] font-normal" style={{ fontFamily: serif, color: INK }}>
                  {f.title}
                </h4>
                <p className="m-0 text-[14.5px] leading-[1.6]" style={{ color: INK }}>
                  {f.line}
                </p>
              </li>
            ))}
          </ul>
          <a href="#vendors" className="self-start inline-flex items-center min-h-[44px] text-[15px] font-semibold underline underline-offset-[5px]" style={{ color: PLUM }}>
            Vendor accounts are coming soon: join the waitlist
          </a>
        </div>
      </div>
    </section>
  );
}

/** What the one payment includes, beside the sample anyone can look around. */
const COMPARE: { what: string; sample: string; yours: string }[] = [
  { what: 'Look around every page', sample: 'Yes', yours: 'Yes' },
  { what: 'Your own invitation, saved', sample: 'No, it’s a made-up wedding', yours: 'Yes' },
  { what: 'Send to your guests and collect their replies', sample: 'No, nothing is sent', yours: 'Yes' },
  { what: 'Guest list, meals, seating, budget, planner and signs', sample: 'To try', yours: 'Yes, for 12 months after your wedding' },
  { what: 'Access', sample: 'Any time', yours: 'For 12 months after your wedding' },
];

function Included() {
  return (
    <section id="included" aria-labelledby="included-title" className="px-4 py-12 sm:px-[64px] sm:py-[64px]" style={{ background: IVORY }}>
      <div className="max-w-[860px] mx-auto flex flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Eyebrow both>One plan</Eyebrow>
          <h2 id="included-title" className="m-0 text-[32px] sm:text-[40px] leading-[1.1] font-light" style={{ fontFamily: serif, color: INK }}>
            One payment, <em className="italic" style={{ color: WINE }}>{TEXTS_LIVE ? 'texts at cost.' : 'everything in it.'}</em>
          </h2>
          <p className="m-0 text-[15px] leading-[1.6] max-w-[560px]" style={{ color: SOFT }}>
            {TEXTS_LIVE ? 'Texts to guests aren’t included: they’re charged at cost. ' : `${TEXTS_SOON} `}Set everything up first, and pay once when you’re ready to send your invitations. No subscription, and nothing renews.
          </p>
        </div>
        <div className="w-full overflow-hidden rounded-[16px] border" style={{ borderColor: '#ecdcd3', background: PAPER }}>
          <table className="w-full border-collapse text-left text-[14.5px] leading-[1.5]" style={{ color: INK }}>
            <caption className="sr-only">What the sample wedding and your own wedding include</caption>
            <thead>
              <tr style={{ background: '#f3e8df' }}>
                <th scope="col" className="py-3 px-4 font-semibold w-[44%]">
                  <span className="sr-only">What</span>
                </th>
                <th scope="col" className="py-3 px-3 font-semibold">
                  The sample
                </th>
                <th scope="col" className="py-3 px-3 font-semibold" style={{ color: WINE }}>
                  Your wedding
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((r) => (
                <tr key={r.what} className="border-t" style={{ borderColor: '#ecdcd3' }}>
                  <th scope="row" className="py-3 px-4 font-normal align-top">
                    {r.what}
                  </th>
                  <td className="py-3 px-3 align-top" style={{ color: SOFT }}>
                    {r.sample}
                  </td>
                  <td className="py-3 px-3 align-top font-semibold">{r.yours}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

const FAQ: { q: string; a: ReactNode }[] = [
  { q: 'What does it cost?', a: `One payment for your wedding, the price above, in Australian dollars. ${TEXTS_LIVE ? 'Texts to guests are charged at cost, and you see the rate before you buy.' : TEXTS_SOON} There’s no subscription and nothing renews.` },
  { q: 'How long can we use it?', a: 'Until 12 months after your wedding, so there’s time for thank-yous and photos. Download anything you want to keep before then.' },
  {
    q: 'Can we try it first?',
    a: (
      <>
        Yes. Look around{' '}
        <Link to="/demo" className="inline-block py-[13px] -my-[13px] underline underline-offset-2" style={{ color: INK }}>
          the sample wedding
        </Link>
        , then set yours up before you pay.
      </>
    ),
  },
  { q: 'Do our guests need an app or an account?', a: 'No. Each guest opens their own link on their phone or computer, and replies there.' },
  {
    q: 'Is our information private?',
    a: (
      <>
        Yes. Your details and your guests’ are never sold and never used for marketing. Each guest sees only their own invitation, vendors see only what you send them, and private vows stay with the partner who wrote them. The short version is above; the{' '}
        <Link to="/privacy" className="inline-block py-[13px] -my-[13px] underline underline-offset-2" style={{ color: INK }}>
          Privacy Policy
        </Link>{' '}
        has the details.
      </>
    ),
  },
  { q: 'Who else can help us plan?', a: 'Invite a partner, planner or family member. Each sees and changes only what their role allows.' },
  {
    q: 'Are vendors on it yet?',
    a: (
      <>
        Vendor accounts are coming soon.{' '}
        <a href="#vendors" className="inline-block py-[13px] -my-[13px] underline underline-offset-2" style={{ color: INK }}>
          Vendors can join the waitlist
        </a>
        .
      </>
    ),
  },
];

function Questions() {
  return (
    <section id="questions" aria-labelledby="questions-title" className="px-4 py-12 sm:px-[64px] sm:py-[72px]" style={{ background: PAPER }}>
      <div className="max-w-[760px] mx-auto flex flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Eyebrow both>Questions</Eyebrow>
          <h2 id="questions-title" className="m-0 text-[32px] sm:text-[40px] leading-[1.1] font-light" style={{ fontFamily: serif, color: INK }}>
            Good to <em className="italic" style={{ color: WINE }}>know.</em>
          </h2>
        </div>
        <div className="flex flex-col">
          {FAQ.map((f) => (
            <details key={f.q} className="group border-b" style={{ borderColor: '#e5d6cb' }}>
              <summary className="list-none flex items-center justify-between gap-4 min-h-[56px] py-3 cursor-pointer text-[19px] leading-[1.3] [&::-webkit-details-marker]:hidden" style={{ fontFamily: serif, color: INK }}>
                {f.q}
                <span aria-hidden className="flex-none text-[22px] transition-transform group-open:rotate-45" style={{ color: WINE }}>
                  +
                </span>
              </summary>
              <p className="m-0 pb-4 text-[15px] leading-[1.6]" style={{ color: INK }}>
                {f.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function LastCall() {
  return (
    <section aria-labelledby="last-call" className="px-4 py-14 sm:px-[64px] sm:py-[80px]" style={{ background: PLUM }}>
      <div className="max-w-[720px] mx-auto flex flex-col items-center gap-5 text-center">
        <h2 id="last-call" className="m-0 text-[36px] sm:text-[52px] leading-[1.08] font-light" style={{ fontFamily: serif, color: IVORY }}>
          Your guests are waiting <em className="italic" style={{ color: GOLD_ON_PLUM }}>to say yes.</em>
        </h2>
        <p className="m-0 text-[15px] leading-[1.6]" style={{ color: CREAM_TEXT }}>
          Set up your wedding today and pay once, when you’re ready to send.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
          <Link to="/start" className="inline-flex items-center justify-center w-full sm:w-[240px] h-[52px] rounded-full no-underline text-[16px] font-semibold" style={{ background: GOLD_ON_PLUM, color: PLUM_DEEP }}>
            Start your wedding
          </Link>
          <Link to="/demo" className="inline-flex items-center justify-center w-full sm:w-[240px] h-[52px] rounded-full no-underline text-[16px] font-semibold border" style={{ borderColor: 'rgba(251,241,232,.6)', color: CREAM_TEXT }}>
            See the sample wedding
          </Link>
        </div>
      </div>
    </section>
  );
}

/**
 * The privacy summary (Forge, after send-24): what we collect and why, where it's kept, who sees it, never sold, how
 * long we keep it, and how to ask, in plain words, with the full policy one tap away. Only what's live on main, and in
 * step with /privacy (Legal.tsx): change one, change the other.
 */
const PRIVACY: { title: string; body: ReactNode }[] = [
  {
    title: 'What we collect, and why',
    body: (
      <>
        <span className="block">Couples: your names, email and the wedding you build (guests, events, seating, budget, plans).</span>
        <span className="block">Guests: names, contact details and replies, including meals and dietary needs.</span>
        <span className="block">Vendors: business details, your listing, and your enquiries and quotes.</span>
        <span className="block mt-2">Only to run your wedding: invitations, replies, planning, and messages with the vendors you choose.</span>
      </>
    ),
  },
  {
    title: 'Where it’s kept',
    body: 'With Cloudflare, which hosts the site, the database and your files, in its data centres in Australia and overseas, including the United States. Email and text providers get only what they need to deliver your messages.',
  },
  {
    title: 'Who can see it',
    body: 'You, and the people you invite to help, each limited by their role. Each guest opens only their own invitation, by a private link. Vendors see only what you send them. Private vows stay private to the partner who wrote them.',
  },
  {
    title: 'Never sold',
    body: 'We never sell your information or your guests’, and never share it for marketing or advertising, ours or anyone else’s.',
  },
  {
    title: 'How long we keep it',
    body: 'Your wedding stays while you have access, until 12 months after the wedding. After that, or sooner if you ask, we delete it within 90 days. Payment records are kept for 5 years, as tax law requires.',
  },
  {
    title: 'Seeing, fixing or deleting it',
    body: (
      <>
        Ask us any time, free: to see what we hold, correct it, or delete it. For now we do this by hand when you ask, through our{' '}
        <Link to="/contact" className="inline-block py-[13px] -my-[13px] underline underline-offset-2 whitespace-nowrap" style={{ color: INK }}>
          Contact page
        </Link>
        , and we reply within 30 days.
      </>
    ),
  },
];

function PrivacySummary() {
  return (
    <section id="privacy" aria-labelledby="your-privacy" className="px-4 py-12 sm:px-[64px] sm:py-[72px]" style={{ background: IVORY }}>
      <div className="max-w-[1152px] mx-auto flex flex-col items-center gap-8 sm:gap-10">
        <div className="flex flex-col items-center gap-3 text-center max-w-[640px]">
          <Eyebrow both>Your privacy</Eyebrow>
          <h2 id="your-privacy" className="m-0 text-[34px] sm:text-[44px] leading-[1.1] font-light" style={{ fontFamily: serif, color: INK }}>
            Your wedding, kept <em className="italic" style={{ color: WINE }}>private.</em>
          </h2>
          <p className="m-0 text-[15px] leading-[1.6]" style={{ color: SOFT }}>
            The short version, in plain English. Our Privacy Policy has the details.
          </p>
        </div>
        <ul className="m-0 p-0 list-none w-full grid gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
          {PRIVACY.map((x) => (
            <li key={x.title} className="rounded-[16px] border px-5 py-5 sm:px-6 sm:py-6 flex flex-col gap-2 min-w-0" style={{ background: PAPER, borderColor: '#ecdcd3' }}>
              <h3 className="m-0 text-[22px] leading-[1.2] font-normal" style={{ fontFamily: serif, color: INK }}>
                {x.title}
              </h3>
              <p className="m-0 text-[14.5px] leading-[1.6]" style={{ color: INK }}>
                {x.body}
              </p>
            </li>
          ))}
        </ul>
        <Link
          to="/privacy"
          className="inline-flex items-center justify-center w-full sm:w-auto min-h-[52px] px-8 rounded-full no-underline text-[16px] font-semibold border-2"
          style={{ borderColor: PLUM, color: PLUM }}
        >
          Read our full Privacy Policy
        </Link>
      </div>
    </section>
  );
}

function SoonTag() {
  return (
    <span className="inline-block px-2 py-[1px] rounded-full text-[11px] font-semibold tracking-[.08em] uppercase whitespace-nowrap" style={{ background: GOLD_ON_PLUM, color: PLUM_DEEP }}>
      Coming soon
    </span>
  );
}

/** One of the vendor band's three benefits, with its gold line icon. */
function Benefit({ icon, title, children, soon = false }: { icon: ReactNode; title: string; children: ReactNode; soon?: boolean }) {
  return (
    <li className="flex items-start gap-3 py-3 border-t border-[rgba(226,196,142,.22)] first:border-t-0">
      <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={GOLD_ON_PLUM} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="flex-none mt-[2px]">
        {icon}
      </svg>
      <span className="text-[15px] leading-[1.5]" style={{ color: CREAM_TEXT }}>
        <strong className="font-semibold">{title}</strong> {soon && <SoonTag />} <span className="opacity-[.88]">{children}</span>
      </span>
    </li>
  );
}

/** The vendor side, illustrated (v5): an example listing and a quote request. A picture, not controls. */
function VendorMock() {
  return (
    <div className="flex flex-col gap-3 w-full max-w-[400px]">
      <div role="img" aria-label="Illustrative example: a florist’s free listing, and a new quote request from Harriet and Theo for 20 March 2027, 120 guests, Hunter Valley" className="flex flex-col gap-3">
        <div aria-hidden className="rounded-[16px] p-4 bg-[#fffcf8] shadow-[0_10px_24px_rgba(0,0,0,.18)]">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 flex-none rounded-full flex items-center justify-center text-[15px] border" style={{ fontFamily: serif, borderColor: GOLD, color: PLUM, background: '#f6ede4' }}>
              WS
            </span>
            <span className="flex flex-col min-w-0 flex-1">
              <span className="text-[20px] leading-[1.15]" style={{ fontFamily: serif, color: INK }}>
                Wildflower Studio
              </span>
              <span className="text-[13px]" style={{ color: WINE }}>
                Florist · Hunter Valley
              </span>
            </span>
            <span className="flex-none self-start px-2 py-[2px] rounded-[4px] border border-dashed text-[11px] font-semibold tracking-[.12em]" style={{ borderColor: GOLD, color: GOLD_INK }}>
              EXAMPLE
            </span>
          </div>
          <div className="mt-3 pt-3 border-t border-[#efe3d6] flex justify-between gap-3 text-[13px]" style={{ color: SOFT }}>
            <span>Weddings and events</span>
            <span className="inline-flex items-center gap-[6px]">
              <span className="w-[7px] h-[7px] rounded-full bg-[#5d7a4a]" />
              Listed free
            </span>
          </div>
        </div>
        <div aria-hidden className="rounded-[16px] p-4 bg-[#fffcf8] shadow-[0_10px_24px_rgba(0,0,0,.18)]">
          <span className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[.2em] uppercase" style={{ color: GOLD_INK }}>
            <span className="w-[6px] h-[6px] rounded-full" style={{ background: WINE }} />
            New quote request
          </span>
          <div className="mt-1 text-[24px] italic leading-[1.15]" style={{ fontFamily: serif, color: INK }}>
            Harriet &amp; Theo
          </div>
          <div className="text-[13px]" style={{ color: SOFT }}>
            20 March 2027 · 120 guests · Hunter Valley
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <span className="h-[40px] rounded-full flex items-center justify-center text-[14px] font-semibold" style={{ background: WINE, color: CREAM_TEXT }}>
              Reply
            </span>
            <span className="h-[40px] rounded-full flex items-center justify-center text-[14px] font-semibold border" style={{ borderColor: INK, color: INK }}>
              Save
            </span>
          </div>
        </div>
      </div>
      {/* In the flow under the cards: in v5 it floated over the band's label, and the two overlapped. */}
      <span className="self-start px-[10px] py-[3px] rounded-full text-[12px] bg-[rgba(255,252,248,.9)]" style={{ color: INK }}>
        Illustrative, vendor side coming soon
      </span>
    </div>
  );
}

/**
 * The serif's three styles used in the first screen. Its words show once they're loaded (up to 1.5 seconds):
 * drawn first in a stand-in font, they'd reflow when it arrives and shift the page (layout shift 0.07 on a
 * throttled phone). The photo, the largest paint, shows straight away.
 */
const FIRST_SCREEN_FONTS = ['300 44px "Cormorant Garamond"', 'italic 300 44px "Cormorant Garamond"', '400 20px "Cormorant Garamond"'];
function useFirstScreenFonts() {
  const [ready, setReady] = useState(() => typeof document === 'undefined' || !document.fonts || FIRST_SCREEN_FONTS.every((f) => document.fonts.check(f)));
  useEffect(() => {
    if (ready) return;
    let live = true;
    const done = () => live && setReady(true);
    const cap = window.setTimeout(done, 1500);
    void Promise.all(FIRST_SCREEN_FONTS.map((f) => document.fonts.load(f))).then(done, done);
    return () => {
      live = false;
      window.clearTimeout(cap);
    };
  }, [ready]);
  return ready;
}

export function SalesPage() {
  const site = useSite();
  const fonts = useFirstScreenFonts();
  const words = { visibility: fonts ? 'visible' : 'hidden' } as const;
  // The hero's still from the HTML (poster.js, the Pages middleware): taken away once this page's own hero photo
  // has loaded (the same picture), or when the page goes.
  const hero = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const still = document.querySelector('[data-sales-poster]');
    if (!still) return;
    const img = hero.current;
    const drop = () => still.remove();
    if (!img || img.complete) drop();
    else img.addEventListener('load', drop, { once: true });
    const cap = window.setTimeout(drop, 5000);
    return () => {
      window.clearTimeout(cap);
      img?.removeEventListener('load', drop);
      drop();
    };
  }, []);
  const navigate = useNavigate();
  // Prices name GST only once the business is registered for it (company portal → Money).
  const gst = !!site?.gst;
  useEffect(() => {
    // From a wedding's "Made with" link, a vendor's link or a post (?ref=, ?code=, ?utm_source=): kept for sign-up.
    rememberRef();
    document.title = `${BRAND} · Wedding invitations, RSVPs and seating, in one beautiful link`;
    const id = window.location.hash.slice(1);
    // Older links to the sign-up form (#start) open its own page now.
    if (id === 'start') navigate('/start', { replace: true });
    else if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [navigate]);

  return (
    <div className="min-h-screen" style={{ background: PAPER, color: INK, fontFamily: sans }}>
      {site?.banner && (
        <div className="px-4 py-2 text-center text-[14px]" style={{ background: INK, color: IVORY }}>
          {site.banner.link ? (
            <a href={site.banner.link} className="!text-[#fffcf8] underline underline-offset-2">
              {site.banner.text}
            </a>
          ) : (
            site.banner.text
          )}
        </div>
      )}

      {/* 1. The header, over the photo: the wordmark, "For vendors" and Sign in (each 44px tall). */}
      <header className="absolute z-[3] inset-x-0" style={{ top: site?.banner ? undefined : 0, ...words }}>
        <div className="max-w-[1280px] mx-auto h-[56px] sm:h-[72px] px-4 sm:px-[64px] flex items-center justify-between gap-3">
          <Link to="/" aria-label={BRAND} className="no-underline inline-flex items-center min-h-[44px]">
            <Wordmark size={20} tone="light" />
          </Link>
          <nav aria-label="Main" className="flex items-center gap-2 sm:gap-5 text-[14px]">
            <a href="#vendors" className="inline-flex items-center min-h-[44px] px-1 underline underline-offset-[5px] decoration-[rgba(251,241,232,.5)]" style={{ color: CREAM_TEXT }}>
              For vendors
            </a>
            <Link to="/admin" className="inline-flex items-center min-h-[44px] px-4 rounded-full no-underline border border-[rgba(251,241,232,.45)]" style={{ color: CREAM_TEXT }}>
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main>
        {/* 2. The hero: the couple at full bleed (720 tall), the plum veil a gradient, one line. */}
        <section aria-labelledby="hero-line" className="relative overflow-hidden h-[720px]" style={{ background: PLUM_DEEP }}>
          <div className="absolute inset-0 max-w-[1280px] mx-auto">
            <picture>
              <source media="(max-width: 639px)" type="image/avif" srcSet="/marketing/sales-hero-phone-390.avif 390w" sizes="100vw" />
              <source media="(max-width: 639px)" type="image/webp" srcSet="/marketing/sales-hero-phone-390.webp 390w" sizes="100vw" />
              <source type="image/avif" srcSet="/marketing/sales-hero-640.avif 640w, /marketing/sales-hero-960.avif 960w, /marketing/sales-hero-1280.avif 1280w" sizes="(max-width: 1280px) 100vw, 1280px" />
              <img
                src="/marketing/sales-hero-1280.webp"
                srcSet="/marketing/sales-hero-640.webp 640w, /marketing/sales-hero-960.webp 960w, /marketing/sales-hero-1280.webp 1280w"
                sizes="(max-width: 1280px) 100vw, 1280px"
                alt="A couple at a valley lookout at golden hour, foreheads together, the bride holding a native bouquet"
                ref={hero}
                width={1280}
                height={720}
                decoding="async"
                {...({ fetchpriority: 'high' } as Record<string, string>)}
                className="absolute inset-0 w-full h-full object-cover object-center sm:object-right"
              />
            </picture>
            {/* The plum veil: from the left on a computer (the words' side), up from the bottom on a phone; and along the
                top, under the header, held at .78 for the header's 72px then fading out by 140px, so its cream words and
                the gold Yes are 4.5:1 or better over the brightest sky at every width (tools/sales/header_contrast.py;
                DESIGN_DEVIATIONS H1). */}
            <span aria-hidden data-header-veil={HEADER_VEIL} className="absolute inset-0 hidden sm:block" style={{ background: `linear-gradient(90deg, ${PLUM_DEEP} 0%, rgba(46,29,40,.9) 30%, rgba(46,29,40,.55) 48%, rgba(46,29,40,0) 66%), ${HEADER_VEIL}` }} />
            <span aria-hidden data-header-veil={HEADER_VEIL} className="absolute inset-0 sm:hidden" style={{ background: `linear-gradient(0deg, ${PLUM_DEEP} 0%, rgba(46,29,40,.94) 30%, rgba(46,29,40,.6) 46%, rgba(46,29,40,0) 64%), ${HEADER_VEIL}` }} />
            {/* Wider than 1,280 the photo isn't enlarged: its edges fade into the plum. */}
            <span aria-hidden className="absolute inset-y-0 right-0 w-[80px] hidden min-[1281px]:block" style={{ background: `linear-gradient(90deg, rgba(46,29,40,0), ${PLUM_DEEP})` }} />
          </div>
          {/* Placed from the top (not the bottom) at every width: when the headline's font arrives after the first paint
              on a slow phone, the words reflow downwards and nothing above them moves (no layout shift). */}
          <div className="absolute z-[2] inset-x-0 top-[462px] min-[376px]:top-[466px] sm:top-[218px]" style={words}>
            <div className="max-w-[1280px] mx-auto px-6 sm:px-[64px] flex flex-col gap-4 sm:gap-6">
              <Eyebrow on="plum">Invitations · RSVPs · Seating</Eyebrow>
              <h1 id="hero-line" className="m-0 max-w-[640px] text-[44px] leading-[1.08] sm:text-[clamp(56px,6.25vw,80px)] sm:leading-[1.04] font-light" style={{ fontFamily: serif, color: IVORY }}>
                {/* The concept's line breaks on a computer; a phone wraps where it fits. */}
                Your wedding,<br className="hidden sm:inline" /> your people, all in<br className="hidden sm:inline" /> one <em className="italic font-light">beautiful</em> link.
              </h1>
            </div>
          </div>
          <AiCaption className="right-3 bottom-3 sm:right-[max(16px,calc(50%-624px))] sm:bottom-4" />
        </section>

        {/* 3–4. The invitation, whole, beside its heading; then three steps in one row (no swiping). */}
        <section aria-labelledby="your-invitation" className="px-4 sm:px-[64px] pt-12 pb-14 sm:pt-[72px] sm:pb-[72px]">
          <div className="max-w-[1152px] mx-auto flex flex-col items-center gap-8 sm:grid sm:grid-cols-[minmax(0,340px)_minmax(0,1fr)] sm:items-center sm:gap-x-[56px] lg:gap-x-[72px]">
            <div className="order-2 sm:order-none [--inv-w:min(300px,78vw)] sm:[--inv-w:min(340px,38vw)]">
              <Phone
                src="sales-invite-open"
                alt="The sample invitation, opened: Dear Harriet & Theo, you are invited to celebrate the wedding of Harriet Lane and Theo Marsh, Saturday 20 March 2027, Hunter Valley"
                w="var(--inv-w)"
                sizes="(max-width: 639px) 300px, 340px"
              />
            </div>
            <div className="order-1 sm:order-none flex flex-col items-center sm:items-start gap-8 w-full min-w-0">
              <div className="flex flex-col items-center sm:flex-row sm:items-center gap-3 sm:gap-5 text-center sm:text-left" style={words}>
                <img src={sealBadge('H & T', '#6e2a45')} alt="" aria-hidden width={64} height={64} className="w-[56px] h-[56px] sm:w-[64px] sm:h-[64px]" />
                <div className="flex flex-col items-center sm:items-start gap-2">
                  <Eyebrow>Your invitation</Eyebrow>
                  <h2 id="your-invitation" className="m-0 text-[34px] sm:text-[44px] leading-[1.1] font-light" style={{ fontFamily: serif, color: INK }}>
                    Sealed for every <em className="italic" style={{ color: WINE }}>guest.</em>
                  </h2>
                </div>
              </div>
              <Steps w="min(176px, 15vw)" numeral="text-[26px]" line="text-[17px] max-w-[170px]" className="hidden sm:grid gap-6 max-w-[600px]" />
            </div>
            <Steps w="min(108px, 28vw)" numeral="text-[22px]" line="text-[15px]" className="order-3 sm:hidden gap-3 max-w-[360px]" />
          </div>
        </section>

        {/* How it works, and what's in it (sales-02). */}
        <HowItWorks />
        <Tour />

        {/* 5–6. One price, on the stationery photo, and the one filled button. */}
        <section id="pricing" aria-labelledby="one-price" className="relative px-4 py-12 sm:py-[64px] overflow-hidden" style={{ background: '#efe6da' }}>
          <picture>
            <source type="image/avif" srcSet="/marketing/sales-stationery-640.avif 640w, /marketing/sales-stationery-960.avif 960w, /marketing/sales-stationery-1280.avif 1280w" sizes="(max-width: 1280px) 100vw, 1280px" />
            <img
              src="/marketing/sales-stationery-1280.webp"
              srcSet="/marketing/sales-stationery-640.webp 640w, /marketing/sales-stationery-960.webp 960w, /marketing/sales-stationery-1280.webp 1280w"
              sizes="(max-width: 1280px) 100vw, 1280px"
              alt=""
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 mx-auto w-full max-w-[1280px] h-full object-cover"
            />
          </picture>
          <AiCaption className="left-3 top-3 sm:left-[max(16px,calc(50%-624px))]" />
          <div className="relative mt-6 sm:mt-0 max-w-[560px] mx-auto rounded-[18px] px-5 py-8 sm:px-10 sm:py-10 text-center flex flex-col items-center gap-3 border shadow-[0_24px_60px_rgba(46,36,48,.14)]" style={{ background: 'rgba(255,252,248,.96)', borderColor: '#e3cfa6' }}>
            <Eyebrow both>One price</Eyebrow>
            <h2 id="one-price" className="m-0 text-[64px] sm:text-[88px] leading-[1] font-light" style={{ fontFamily: serif, color: INK }}>
              {PLAN_PRICE_AUD} <em className="italic" style={{ color: WINE }}>once</em>
            </h2>
            <p className="m-0 text-[15px] leading-[1.55]" style={{ color: INK }}>
              Invitations, guest list and seating, in one payment.
            </p>
            <p className="m-0 text-[14px] leading-[1.55]" style={{ color: WINE }}>
              {TEXTS_LIVE ? 'Texts to guests are charged at cost; you see the rate before you buy.' : TEXTS_SOON}
            </p>
            <p className="m-0 text-[14px] leading-[1.55]" style={{ color: INK }}>
              Access for 12 months after your wedding.
            </p>
            <p className="m-0 text-[13px]" style={{ color: SOFT }}>
              Australian dollars, {gstWords(gst)}.
            </p>
            <Link to="/start" className="mt-2 inline-flex items-center justify-center w-full sm:w-[260px] h-[52px] rounded-full no-underline text-[16px] font-semibold" style={{ background: PLUM, color: CREAM_TEXT }}>
              Start your wedding
            </Link>
            {/* The privacy clause (send-22). */}
            <p className="m-0 mt-1 text-[13px] leading-[1.5] max-w-[420px]" style={{ color: SOFT }}>
              Your details and your guests’ stay private: never sold, never used for advertising. See our{' '}
              <Link to="/privacy" className="inline-block py-[13px] -my-[13px]" style={{ color: INK }}>
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </section>

        {/* What the one payment includes, beside the sample (sales-02). */}
        <Included />

        {/* 7. The vendors' band (v5): a plum card on ivory paper, the vendor side illustrated, three benefits and a
            gold-outline button that opens the waitlist (vendor accounts are coming soon). */}
        <section id="vendors" aria-labelledby="for-vendors" className="px-3 py-10 sm:px-[64px] sm:py-[64px]" style={{ background: PAPER }}>
          <div className="max-w-[1152px] mx-auto rounded-[24px] p-[6px]" style={{ background: PLUM }}>
            <div
              className="rounded-[19px] border border-[rgba(226,196,142,.35)] px-5 py-7 sm:px-[56px] sm:py-[56px] flex flex-col gap-8 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,400px)] md:gap-12 md:items-center"
              style={{ background: `radial-gradient(90% 120% at 100% 0%, #4a2e3f 0%, ${PLUM} 60%)` }}
            >
              <div className="order-2 md:order-none flex flex-col gap-4 min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <Eyebrow on="plum">For wedding vendors</Eyebrow>
                  <SoonTag />
                </div>
                <h2 id="for-vendors" className="m-0 text-[28px] sm:text-[46px] leading-[1.12] font-light" style={{ fontFamily: serif, color: IVORY }}>
                  Get found by couples <em className="italic block" style={{ color: GOLD_ON_PLUM }}>planning right now.</em>
                </h2>
                <p className="m-0 text-[15px] leading-[1.55]" style={{ color: CREAM_TEXT }}>
                  No lead fees, no commission, no lock-in. Free, forever.
                </p>
                <ul className="m-0 p-0 list-none">
                  <Benefit title="Free, forever." icon={<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01" />}>
                    No fees, caps or lock-in.
                  </Benefit>
                  <Benefit title="Real quote requests." icon={<path d="M4 5h16v12H4zM4 6l8 6 8-6" />}>
                    Dates, guest count and location, straight from local couples.
                  </Benefit>
                  <Benefit title="Win more bookings." soon icon={<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />}>
                    Show couples a sample wedding with your name on it.
                  </Benefit>
                </ul>
                <p className="m-0 text-[14px] leading-[1.5] opacity-[.88]" style={{ color: CREAM_TEXT }}>
                  Your couples get 10% off with your partner code. You pay nothing.
                </p>
                <VendorWaitlist gold={GOLD_ON_PLUM} plum={PLUM} cream={CREAM_TEXT} />
              </div>
              <div className="order-1 md:order-none flex justify-center min-w-0">
                <VendorMock />
              </div>
            </div>
          </div>
        </section>

        {/* 8. The privacy summary (Forge, after send-24). */}
        <PrivacySummary />

        {/* Questions, and the last call to start (sales-02). */}
        <Questions />
        <LastCall />
      </main>

      {/* 9. The footer: the sample wedding and the Privacy Policy (send-22), Terms and Contact. */}
      <footer className="px-4 pt-6 pb-8 flex flex-wrap justify-center items-center gap-x-6 gap-y-0 text-[13px] border-t border-[#ecdcd3]" style={{ color: SOFT }}>
        <span>
          © {new Date().getFullYear()} {BRAND} · Australian owned.
        </span>
        <Link to="/demo" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          See the sample wedding
        </Link>
        <Link to="/privacy" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          Privacy Policy
        </Link>
        <Link to="/terms" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          Terms
        </Link>
        <Link to="/contact" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          Contact
        </Link>
      </footer>
    </div>
  );
}
