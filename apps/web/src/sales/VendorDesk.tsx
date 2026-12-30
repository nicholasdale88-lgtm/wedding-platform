import { dateIn, ENQUIRY_STAGE_LABEL, ENQUIRY_STAGES, localParts, REQUEST_KIND_LABEL, VENDOR_HEADINGS, VENDOR_HEADING_LABEL, VENDOR_SEARCH, vendorHeading } from '@wp/shared';
import { TenderQuoteForm } from './TenderQuote';
import { useEffect, useMemo, useState } from 'react';
import { directoryApi, quoteApi, type EnquiryStage, type MyListing, type RequestMessage, type VendorCouple } from '../lib/api';
import { amountOf, FeeProposalBuilder } from './FeeProposal';
import { JoinMeeting, MeetingComposer } from '../lib/Meeting';

/**
 * The vendor's desk: their Overview (what needs them, what's coming up, their season, how strong their listing
 * is), a Calendar (booked weddings, pencilled enquiries, days they're unavailable) and their Enquiries as a
 * pipeline (new, replied, quoted, booked, not going ahead), with a private note and a date-clash check on each.
 */

const INK = '#33402f';
const SOFT = '#5b6a52';
const GOLD = '#b39563';
const serif = "'Cormorant Garamond', Georgia, serif";
const card = 'flex flex-col gap-3 p-5 rounded-[16px] bg-white border border-[#e2d7bc] shadow-[0_1px_3px_rgba(51,64,47,.06)]';
const h = 'm-0 text-[12px] font-semibold tracking-[.16em] uppercase';

type Enquiry = MyListing['enquiries'][number];
export type DeskGo = 'couples' | 'quotes' | 'enquiries' | 'proposals' | 'calendar' | 'recommend' | 'listing';

/**
 * Vendors work in Australian time: "today", day counts, the calendar's month and the season's months are all
 * Sydney's, never UTC's (before 11am AEDT, UTC is still on yesterday). A wedding's ISO time is read as the
 * Sydney day it falls on; a plain date stays as it is.
 */
export const DESK_TZ = 'Australia/Sydney';
export const deskDay = (iso: string) => (iso.length > 10 ? dateIn(DESK_TZ, new Date(iso)) : iso.slice(0, 10));
export const deskToday = (now: Date = new Date()) => dateIn(DESK_TZ, now);
/** The next twelve months from this Sydney month: keys (YYYY-MM) and short names. */
export function deskMonths(now: Date = new Date()) {
  const [y, m] = deskToday(now).split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => {
    const t = new Date(Date.UTC(y, m - 1 + i, 15));
    return { key: t.toISOString().slice(0, 7), label: t.toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' }) };
  });
}
const day = deskDay;
const today = () => deskToday();
/** Day of the month and short month name of a wedding, on its Sydney day. */
const dayNum = (iso: string) => Number(day(iso).slice(8, 10));
const monShort = (iso: string) => new Date(`${day(iso)}T12:00:00Z`).toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' });
const longDate = (d: string) => {
  try {
    return new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return d;
  }
};
const daysTo = (d: string) => Math.round((Date.parse(`${day(d)}T12:00:00Z`) - Date.parse(`${today()}T12:00:00Z`)) / 86_400_000);
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`);
const first = (s: string) => s.trim().split(/\s+/)[0] ?? s;

/** The pipeline's stages, in order (Job 19): New enquiry … Booked, Deposit paid, Balance paid, Lost. */
export const STAGES: [EnquiryStage, string][] = ENQUIRY_STAGES.map((k) => [k, ENQUIRY_STAGE_LABEL[k]]);
const stageOf = (e: Enquiry): EnquiryStage => e.stage ?? (e.read ? 'followup' : 'new');
const open = (e: Enquiry) => !['booked', 'deposit', 'balance', 'lost'].includes(stageOf(e));

/** What's already on that date: a booked couple, or a day they marked unavailable. */
function clashOn(date: string, couples: VendorCouple[], busy: MyListing['busy']) {
  if (!date) return null;
  const c = couples.find((x) => x.status === 'booked' && day(x.date) === date);
  if (c) return `You’re booked that day: ${c.couple}`;
  const b = (busy ?? []).find((x) => x.date === date);
  if (b) return `You marked that day unavailable${b.note ? ` (${b.note})` : ''}`;
  return null;
}

/** How complete their directory listing is, and what would make it stronger. */
export function listingStrength(l: MyListing['listing']) {
  const checks: [boolean, string][] = [
    [l.photos.length >= 3, 'Add at least 3 photos of your work'],
    [!!l.priceFrom, 'Add a “from” price: couples filter by it'],
    [(l.packages ?? []).some((p) => p.price > 0), 'Add at least one package with prices'],
    [l.about.trim().length >= 120, 'Write a few lines about how you work (120+ characters)'],
    [!!l.contactName.trim(), 'Add your name, so couples know who they’re talking to'],
    [!!(l.website.trim() || l.instagram.trim()), 'Add your website or Instagram'],
    [l.regions.length > 0, 'Add the other regions you travel to'],
  ];
  const done = checks.filter(([ok]) => ok).length;
  return { score: Math.round((done / checks.length) * 100), todo: checks.filter(([ok]) => !ok).map(([, t]) => t) };
}

// ---------------------------------------------------------------------------------------------- Overview

export function VendorOverview({
  data,
  couples,
  unread,
  quotesOpen,
  changes = [],
  go,
  openLead,
}: {
  data: MyListing;
  couples: VendorCouple[];
  unread: number;
  quotesOpen: number;
  changes?: { to: string; title: string; message: string }[];
  go: (t: DeskGo) => void;
  /** Job 19: open one lead in Enquiries (a follow-up due). */
  openLead?: (id: string) => void;
}) {
  const l = data.listing;
  const now = today();
  const ahead = couples.filter((c) => c.status === 'booked' && day(c.date) >= now).sort((a, b) => a.date.localeCompare(b.date));
  const openEnq = data.enquiries.filter(open);
  const newEnq = data.enquiries.filter((e) => stageOf(e) === 'new');
  const strength = listingStrength(l);
  const hour = localParts(new Date(), DESK_TZ).hour % 24;
  const hello = `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}${l.contactName ? `, ${first(l.contactName)}` : ''}`;

  // What needs them, most pressing first.
  const needs: { text: string; detail: string; to: DeskGo; urgent?: boolean; request?: boolean; lead?: string }[] = [];
  // Follow-ups due today or overdue (Job 19), first: "Follow up Harriet & Theo".
  for (const e of data.enquiries.filter((x) => x.followUpOn && x.followUpOn <= now && open(x)).sort((a, b) => (a.followUpOn ?? '').localeCompare(b.followUpOn ?? '')))
    needs.push({ text: `Follow up ${e.name}`, detail: [e.followUpOn === now ? 'Due today' : `Due ${inDays(daysTo(e.followUpOn!))}`, e.quoteAmount ? `quote $${e.quoteAmount.toLocaleString('en-AU')}` : ''].filter(Boolean).join(' · '), to: 'enquiries', urgent: true, request: true, lead: e.id });
  for (const c of couples.filter((x) => x.unread)) needs.push({ text: `${c.couple} wrote to you`, detail: c.last?.body ?? '', to: 'couples', urgent: true });
  for (const p of changes) needs.push({ text: `${p.to} asked for changes`, detail: `${p.title}: ${p.message}`.slice(0, 160), to: 'proposals', urgent: true, request: true });
  // send-20 (Job 36): in-app reminders only (no email): a request waiting 24 hours unopened, a quote unanswered a week.
  if (data.tenderBoard) {
    const hrs = (iso: string) => (Date.now() - Date.parse(iso)) / 3_600_000;
    for (const e of data.enquiries.filter((x) => x.tender && stageOf(x) === 'new' && !x.viewed && !x.declined && !x.vendorMessages && hrs(x.at) >= 24))
      needs.push({ text: `${e.name}’s request has been waiting 24 hours`, detail: e.date ? longDate(e.date) : '', to: 'enquiries', urgent: true, request: true, lead: e.id });
    for (const e of data.enquiries.filter((x) => x.tender && (stageOf(x) === 'quoted' || stageOf(x) === 'followup') && !x.declined && hrs(x.at) >= 24 * 7 && !x.unread))
      needs.push({ text: `${e.name} haven’t answered your quote`, detail: e.quoteAmount ? `$${e.quoteAmount.toLocaleString('en-AU')}` : '', to: 'enquiries', request: true, lead: e.id });
  }
  for (const e of newEnq) needs.push({ text: `New enquiry from ${e.name}`, detail: [e.date && longDate(e.date), e.guests ? `${e.guests} guests` : ''].filter(Boolean).join(' · '), to: 'enquiries', urgent: true, request: true });
  for (const c of couples)
    for (const q of c.quotes ?? [])
      if (!q.answered && !q.declined && !q.closed) needs.push({ text: `Price ${c.couple}’s quote request`, detail: `${q.title}${q.due ? ` · due ${inDays(daysTo(q.due))}` : ''}`, to: 'quotes', urgent: !!q.due && daysTo(q.due) <= 7, request: true });
  for (const e of openEnq) {
    const clash = clashOn(e.date, couples, data.busy);
    if (clash) needs.push({ text: `${e.name}’s date clashes`, detail: clash, to: 'enquiries' });
  }
  for (const c of ahead.filter((x) => daysTo(x.date) <= 14)) needs.push({ text: `${c.couple}’s wedding is ${inDays(daysTo(c.date))}`, detail: 'Check their timeline, numbers and dietary needs', to: 'couples' });
  if (strength.score < 100) needs.push({ text: `Your listing is ${strength.score}% complete`, detail: strength.todo[0] ?? '', to: 'listing' });
  // Requests waiting: new enquiries, unpriced quote requests and proposals sent back for changes, one each
  // (not messages, wedding dates, date clashes or the listing tip).
  const requests = needs.filter((n) => n.request).length;

  // The next twelve months: weddings booked, and enquiries pencilled, per month.
  const months = deskMonths().map(({ key, label }) => ({
    key,
    label,
    booked: couples.filter((c) => c.status === 'booked' && day(c.date).slice(0, 7) === key).length,
    pencilled: data.enquiries.filter((e) => open(e) && day(e.date).slice(0, 7) === key).length,
  }));
  const top = Math.max(1, ...months.map((m) => m.booked + m.pencilled));

  const stats: [string, string | number, DeskGo, string][] = [
    ['Weddings ahead', ahead.length, 'calendar', ahead[0] ? `Next ${inDays(daysTo(ahead[0].date))}` : 'None booked yet'],
    ['Open enquiries', openEnq.length, 'enquiries', newEnq.length ? `${newEnq.length} new` : 'All answered'],
    ['Unread messages', unread, 'couples', unread ? 'From your couples' : 'All read'],
    ['Quote requests', quotesOpen, 'quotes', quotesOpen ? 'Waiting for your price' : 'All priced'],
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="order-1 lg:order-none">
        <h2 className="m-0 text-[30px] font-normal" style={{ fontFamily: serif, color: INK }}>
          {hello}
        </h2>
        <p className="m-0 text-[15px]" style={{ color: SOFT }}>
          {new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: DESK_TZ })}
          {data.partner ? ` · ${data.partner.uses} ${data.partner.uses === 1 ? 'couple has' : 'couples have'} used your code ${data.partner.code}` : ''}
        </p>
      </div>

      {/* On a phone the four figures come after Next 3 things, so all three and "All enquiries" are on the first
          screen above the tab bar (send-10b); a computer keeps them first. */}
      <div className="order-3 lg:order-none grid gap-3 grid-cols-2 lg:grid-cols-4">
        {stats.map(([k, v, to, sub]) => (
          <button key={k} type="button" onClick={() => go(to)} className="flex flex-col items-start gap-1 p-4 rounded-[16px] border border-[#e2d7bc] bg-[#fbf8f0] text-left cursor-pointer hover:shadow-[0_6px_16px_rgba(51,64,47,.08)]">
            <span className="text-[11px] font-semibold tracking-[.14em] uppercase" style={{ color: SOFT }}>
              {k}
            </span>
            <span className="text-[38px] leading-none" style={{ fontFamily: serif, color: INK }}>
              {v}
            </span>
            <span className="text-[13px]" style={{ color: SOFT }}>
              {sub}
            </span>
          </button>
        ))}
      </div>

      <div className="order-2 lg:order-none grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start">
        <section aria-label="Next 3 things" className={card}>
          <h3 className={h} style={{ color: SOFT }}>
            Next 3 things
          </h3>
          {!needs.length && <p className="m-0 text-[20px] italic" style={{ fontFamily: serif, color: INK }}>All caught up.</p>}
          {needs.slice(0, 3).map((n, i) => (
            <button key={i} type="button" onClick={() => (n.lead && openLead ? openLead(n.lead) : go(n.to))} className="flex items-start gap-3 py-2 border-t border-[#efe6d0] first-of-type:border-t-0 bg-transparent text-left cursor-pointer min-h-[44px]">
              <span aria-hidden className="mt-[6px] flex-none w-[9px] h-[9px] rounded-full" style={{ background: n.urgent ? '#a4553c' : GOLD }} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold" style={{ color: INK }}>
                  {n.text}
                </span>
                {n.detail && (
                  <span className="block text-[13px] truncate" style={{ color: SOFT }}>
                    {n.detail}
                  </span>
                )}
              </span>
              <span aria-hidden className="text-[15px]" style={{ color: SOFT }}>
                →
              </span>
            </button>
          ))}
          {requests > 0 && (
            <button type="button" onClick={() => go('enquiries')} className="self-start inline-flex items-center min-h-[44px] p-0 border-0 bg-transparent underline cursor-pointer text-[14px]" style={{ color: INK }}>
              All enquiries ({requests})
            </button>
          )}
        </section>

        <section aria-label="Coming up" className={card}>
          <h3 className={h} style={{ color: SOFT }}>
            Coming up
          </h3>
          {!ahead.length && <p className="m-0 text-[15px]" style={{ color: SOFT }}>No weddings booked ahead yet. Your couples appear here once they book you in their planner.</p>}
          {ahead.slice(0, 5).map((c) => (
            <button key={c.id} type="button" onClick={() => go('couples')} className="grid grid-cols-[54px_minmax(0,1fr)] gap-3 items-center py-2 border-t border-[#efe6d0] first-of-type:border-t-0 bg-transparent text-left cursor-pointer">
              <span className="flex flex-col items-center justify-center h-[54px] rounded-[12px] bg-[#f3ecd6]" style={{ color: INK }}>
                <span className="text-[11px] font-semibold uppercase tracking-[.1em]">{monShort(c.date)}</span>
                <span className="text-[22px] leading-none" style={{ fontFamily: serif }}>
                  {dayNum(c.date)}
                </span>
              </span>
              <span className="min-w-0">
                <span className="block text-[16px] font-semibold truncate" style={{ color: INK }}>
                  {c.couple}
                </span>
                <span className="block text-[13px] truncate" style={{ color: SOFT }}>
                  {[inDays(daysTo(c.date)), c.venue, c.coming ? `${c.coming} coming` : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          ))}
        </section>
      </div>

      {/* Folded: the twelve-month chart and the listing's strength (not on the first screen). */}
      <details className="order-4 lg:order-none flex flex-col gap-4">
        <summary className="inline-flex items-center min-h-[44px] cursor-pointer text-[14px] font-medium" style={{ color: SOFT }}>
          More: your season and your listing
        </summary>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start pt-3">
        <section aria-label="Your season" className={card}>
          <div className="flex justify-between items-baseline gap-3 flex-wrap">
            <h3 className={h} style={{ color: SOFT }}>
              Your next 12 months
            </h3>
            <span className="flex gap-3 text-[12px]" style={{ color: SOFT }}>
              <span className="flex items-center gap-1">
                <span className="w-[10px] h-[10px] rounded-[3px]" style={{ background: INK }} /> Booked
              </span>
              <span className="flex items-center gap-1">
                <span className="w-[10px] h-[10px] rounded-[3px]" style={{ background: '#e6d3a8' }} /> Enquiries
              </span>
            </span>
          </div>
          <div className="grid grid-cols-12 gap-[6px] items-end h-[120px]" role="img" aria-label={`Weddings booked per month: ${months.map((m) => `${m.label} ${m.booked}`).join(', ')}`}>
            {months.map((m) => (
              <div key={m.key} className="flex flex-col items-stretch justify-end h-full gap-[2px]">
                <div className="rounded-t-[4px]" style={{ height: `${(m.pencilled / top) * 100}%`, background: '#e6d3a8' }} />
                <div className={m.pencilled ? '' : 'rounded-t-[4px]'} style={{ height: `${(m.booked / top) * 100}%`, background: INK, borderRadius: '0 0 4px 4px' }} />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-12 gap-[6px] text-center text-[11px]" style={{ color: SOFT }}>
            {months.map((m) => (
              <span key={m.key}>{m.label}</span>
            ))}
          </div>
        </section>

        <section aria-label="Your listing" className={card}>
          <div className="flex justify-between items-baseline gap-3">
            <h3 className={h} style={{ color: SOFT }}>
              Your listing
            </h3>
            <span className="text-[24px]" style={{ fontFamily: serif, color: INK }}>
              {strength.score}%
            </span>
          </div>
          <div className="h-[8px] rounded-full bg-[#efe6d0] overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${strength.score}%`, background: strength.score === 100 ? '#5d6b47' : GOLD }} />
          </div>
          {strength.todo.length ? (
            <ul className="m-0 pl-5 flex flex-col gap-1 text-[14px]" style={{ color: INK }}>
              {strength.todo.slice(0, 3).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[14px]" style={{ color: SOFT }}>
              Complete: couples see everything they need to choose you.
            </p>
          )}
          <span className="text-[13px]" style={{ color: SOFT }}>
            Booked by {l.booked} {l.booked === 1 ? 'couple' : 'couples'} through the app.
          </span>
          <button type="button" onClick={() => go('listing')} className="self-start py-2 px-4 min-h-[44px] rounded-full border border-[#c6b794] bg-white text-[14px] font-semibold cursor-pointer" style={{ color: INK }}>
            Edit your listing
          </button>
        </section>
      </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- Calendar

export function VendorCalendar({ data, couples, onBusy }: { data: MyListing; couples: VendorCouple[]; onBusy: (busy: NonNullable<MyListing['busy']>) => Promise<void> }) {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [picked, setPicked] = useState('');
  const [why, setWhy] = useState('');
  const [busyNow, setBusyNow] = useState(false);
  const busy = data.busy ?? [];
  const [y, m] = month.split('-').map(Number) as [number, number];
  const firstDay = new Date(y, m - 1, 1);
  const lead = (firstDay.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(y, m, 0).getDate();
  const cells = [...Array(lead).fill(''), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const shift = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    setPicked('');
  };
  const on = (d: string) => ({
    booked: couples.filter((c) => c.status === 'booked' && day(c.date) === d),
    maybe: couples.filter((c) => c.status !== 'booked' && day(c.date) === d),
    asks: data.enquiries.filter((e) => open(e) && e.date === d),
    off: busy.find((b) => b.date === d),
  });
  const sel = picked ? on(picked) : null;
  const toggle = async () => {
    if (!picked) return;
    setBusyNow(true);
    try {
      await onBusy(sel?.off ? busy.filter((b) => b.date !== picked) : [...busy, { date: picked, note: why.trim() }]);
      setWhy('');
    } finally {
      setBusyNow(false);
    }
  };
  const title = firstDay.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start">
      {/* On a phone the month is a little wider (less side padding, narrower gaps) so each day is a 44px tap. */}
      <section aria-label="Calendar" className={`${card} max-sm:px-2.5`}>
        <div className="flex items-center justify-between gap-3">
          <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="w-11 h-11 rounded-full border border-[#c6b794] bg-white cursor-pointer text-[18px]" style={{ color: INK }}>
            ‹
          </button>
          <h2 className="m-0 text-[26px] font-normal" style={{ fontFamily: serif, color: INK }}>
            {title}
          </h2>
          <button type="button" aria-label="Next month" onClick={() => shift(1)} className="w-11 h-11 rounded-full border border-[#c6b794] bg-white cursor-pointer text-[18px]" style={{ color: INK }}>
            ›
          </button>
        </div>
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1 text-center text-[11px] font-semibold tracking-[.1em] uppercase" style={{ color: SOFT }}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
          {cells.map((d, i) => {
            if (!d) return <span key={`x${i}`} />;
            const x = on(d);
            const isPicked = d === picked;
            const bg = x.booked.length ? INK : x.off ? '#d9d2c2' : x.asks.length || x.maybe.length ? '#f3e6c4' : '#fbf8f0';
            const fg = x.booked.length ? '#f3ecd6' : INK;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={isPicked}
                aria-label={`${longDate(d)}${x.booked.length ? `, booked: ${x.booked.map((c) => c.couple).join(', ')}` : ''}${x.off ? ', unavailable' : ''}${x.asks.length ? `, ${x.asks.length} enquiry` : ''}`}
                onClick={() => setPicked(isPicked ? '' : d)}
                className={`relative flex flex-col items-start justify-between min-h-[54px] sm:min-h-[70px] p-1 sm:p-2 rounded-[10px] text-left cursor-pointer border ${isPicked ? 'border-[#33402f] shadow-[0_0_0_1px_#33402f]' : 'border-transparent'} ${d === today() ? 'outline outline-1 outline-[#b39563]' : ''}`}
                style={{ background: bg, color: fg }}
              >
                <span className="text-[13px] font-semibold">{Number(d.slice(8))}</span>
                <span className="hidden sm:block text-[10px] leading-tight truncate w-full">{x.booked[0]?.couple ?? (x.off ? 'Unavailable' : x.asks[0] ? `Enquiry: ${first(x.asks[0].name)}` : x.maybe[0] ? first(x.maybe[0].couple) : '')}</span>
                {(x.asks.length > 0 || x.maybe.length > 0) && !x.booked.length && <span aria-hidden className="sm:hidden absolute bottom-1 right-1 w-[6px] h-[6px] rounded-full" style={{ background: GOLD }} />}
              </button>
            );
          })}
        </div>
        <div className="flex gap-4 flex-wrap text-[12px]" style={{ color: SOFT }}>
          {[
            [INK, 'Booked'],
            ['#f3e6c4', 'Enquiry or considering'],
            ['#d9d2c2', 'Unavailable'],
          ].map(([c, t]) => (
            <span key={t} className="flex items-center gap-1">
              <span className="w-[12px] h-[12px] rounded-[3px] border border-[#e2d7bc]" style={{ background: c }} /> {t}
            </span>
          ))}
        </div>
      </section>

      <section aria-label="That day" className={card}>
        {!sel ? (
          <>
            <h3 className={h} style={{ color: SOFT }}>
              This month
            </h3>
            {couples
              .filter((c) => day(c.date).slice(0, 7) === month)
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((c) => (
                <span key={c.id} className="flex justify-between gap-3 text-[15px]" style={{ color: INK }}>
                  <span>
                    {c.couple} <span style={{ color: SOFT }}>· {c.status === 'booked' ? 'booked' : 'considering you'}</span>
                  </span>
                  <span style={{ color: SOFT }}>{dayNum(c.date)}</span>
                </span>
              ))}
            {!couples.some((c) => day(c.date).slice(0, 7) === month) && <p className="m-0 text-[14px]" style={{ color: SOFT }}>No weddings this month.</p>}
            <p className="m-0 text-[13px]" style={{ color: SOFT }}>
              Tap a day to see it, or to mark it unavailable.
            </p>
          </>
        ) : (
          <>
            <h3 className="m-0 text-[22px] font-normal" style={{ fontFamily: serif, color: INK }}>
              {longDate(picked)}
            </h3>
            {sel.booked.map((c) => (
              <span key={c.id} className="text-[15px] font-semibold" style={{ color: INK }}>
                Booked: {c.couple}
                {c.venue ? ` at ${c.venue}` : ''}
              </span>
            ))}
            {sel.maybe.map((c) => (
              <span key={c.id} className="text-[15px]" style={{ color: INK }}>
                Considering you: {c.couple}
              </span>
            ))}
            {sel.asks.map((e) => (
              <span key={e.id} className="text-[15px]" style={{ color: INK }}>
                Enquiry: {e.name}
                {e.guests ? ` (${e.guests} guests)` : ''}
              </span>
            ))}
            {sel.off && (
              <span className="text-[15px]" style={{ color: INK }}>
                Unavailable{sel.off.note ? `: ${sel.off.note}` : ''}
              </span>
            )}
            {!sel.booked.length && !sel.maybe.length && !sel.asks.length && !sel.off && <span className="text-[15px]" style={{ color: SOFT }}>Free.</span>}
            {!sel.off && (
              <input aria-label="Why you’re unavailable (optional)" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={120} placeholder="Why (optional): another booking, a holiday…" className="w-full py-2 px-3 rounded-[10px] border border-[#c6b794] bg-white text-[16px]" />
            )}
            <button type="button" disabled={busyNow} onClick={() => void toggle()} className="self-start py-2 px-4 min-h-[44px] rounded-full border-0 text-[14px] font-semibold cursor-pointer disabled:opacity-60" style={{ background: INK, color: '#f3ecd6' }}>
              {sel.off ? 'Mark as available again' : 'Mark this day unavailable'}
            </button>
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- Enquiries

/** A lead's thread with the couple (Job 18): replies in the app (the couple sees them on their plan). */
function LeadThread({ id, name, count, unread, couple }: { id: string; name: string; count: number; unread: number; couple: boolean }) {
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<RequestMessage[] | null>(null);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open && !thread) directoryApi.thread(id).then((r) => setThread(r.thread), (e: Error) => setProblem(e.message));
  }, [open, thread, id]);
  if (!couple && !count) return null;
  const send = async () => {
    setProblem('');
    try {
      setThread((await directoryApi.reply(id, draft)).thread);
      setDraft('');
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="self-start inline-flex items-center min-h-[44px] p-0 border-0 bg-transparent underline cursor-pointer text-[14px] font-semibold" style={{ color: INK }}>
        {open ? 'Hide the thread' : `Reply in the app${count ? ` · ${count} ${count === 1 ? 'message' : 'messages'}` : ''}${unread ? ` (${unread} new)` : ''}`}
      </button>
      {open && (
        <div className="flex flex-col gap-2">
          {(thread ?? []).map((m) => (
            <p key={m.id} className={`m-0 max-w-[85%] py-2 px-3 rounded-[12px] text-[14px] whitespace-pre-line ${m.from === 'vendor' ? 'self-end bg-[#eef1e6]' : 'self-start bg-[#f3ecd6]'}`} style={{ color: INK }}>
              <span className="block text-[12px]" style={{ color: SOFT }}>
                {m.from === 'vendor' ? 'You' : name}
              </span>
              {m.body}
              <JoinMeeting body={m.body} />
            </p>
          ))}
          <textarea aria-label={`Reply to ${name}`} rows={2} maxLength={4000} value={draft} onChange={(ev) => setDraft(ev.target.value)} className="w-full py-2 px-3 rounded-[10px] border border-[#e2d7bc] bg-[#fbf8f0] text-[15px] resize-y" style={{ color: INK }} />
          {problem && (
            <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
              {problem}
            </p>
          )}
          <button type="button" disabled={!draft.trim()} onClick={() => void send()} className="self-start min-h-[44px] px-5 rounded-full border-0 text-[14px] font-semibold cursor-pointer disabled:opacity-60" style={{ background: INK, color: '#fbf8f2' }}>
            Send reply
          </button>
          <MeetingComposer onSend={async (text) => setThread((await directoryApi.reply(id, text)).thread)} ink={INK} />
        </div>
      )}
    </div>
  );
}

/** send-20 (Job 36): the stored Job 19 stages under the five headings (New and Replied share New enquiry). */
const STAGE_GROUPS: [string, string[]][] = [
  ['New / Replied', ['new']],
  ['Quote sent', ['quoted', 'followup']],
  ['Won', ['booked', 'deposit', 'balance']],
  ['Lost or Declined', ['lost']],
];

export function EnquiryPipeline({ data, couples, onChanged }: { data: MyListing; couples: VendorCouple[]; onChanged: () => Promise<void> }) {
  const [filter, setFilter] = useState<EnquiryStage | 'open' | 'all'>('open');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [proposing, setProposing] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  // An enquiry's quote or deposit that can't be saved as typed (cents, a minus, not a number, a deposit over the quote).
  const [moneyProblem, setMoneyProblem] = useState<Record<string, string>>({});
  // A lead opened from Overview's Next 3 things or the email's button (?lead=), else none: tap a card to open it.
  const lead = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('lead');
  const [opened, setOpened] = useState<Set<string>>(() => new Set(lead ? [lead] : []));
  useEffect(() => {
    for (const id of opened) {
      const e = data.enquiries.find((x) => x.id === id);
      if (e?.tender && !e.viewed) void quoteApi.viewed(id).catch(() => undefined);
    }
  }, [opened, data.enquiries]);
  useEffect(() => {
    const id = lead;
    if (!id) return;
    setOpened((o) => new Set([...o, id]));
    if (!data.enquiries.some((e) => e.id === id)) return;
    setFilter('all');
    window.setTimeout(() => document.getElementById(`lead-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
  }, [lead, data.enquiries]);
  const l = data.listing;
  const list = useMemo(
    () => data.enquiries.filter((e) => (filter === 'all' ? true : filter === 'open' ? open(e) : stageOf(e) === filter)).sort((a, b) => (stageOf(a) === 'new' ? 0 : 1) - (stageOf(b) === 'new' ? 0 : 1) || b.at.localeCompare(a.at)),
    [data.enquiries, filter],
  );
  const count = (s: EnquiryStage) => data.enquiries.filter((e) => stageOf(e) === s).length;
  const set = async (e: Enquiry, patch: { stage?: EnquiryStage; note?: string; quoteAmount?: number; depositAmount?: number; followUpOn?: string }) => {
    setProblem('');
    try {
      await directoryApi.updateEnquiry(e.id, patch);
      await onChanged();
    } catch (err) {
      setProblem((err as Error).message);
    }
  };
  /** A first reply in their voice, ready to send from their own email (free or booked that day, it says so). */
  const draft = (e: Enquiry) => {
    const clash = clashOn(e.date, couples, data.busy);
    const when = e.date ? ` on ${longDate(e.date)}` : '';
    const body = clash
      ? `Hi ${first(e.name)},\n\nThank you so much for thinking of ${l.name} for your wedding${when}. I’m sorry to say I’m already booked that day. If your date is flexible, I’d love to help, and I’m happy to recommend someone wonderful otherwise.\n\nWarmly,\n${l.contactName || l.name}`
      : `Hi ${first(e.name)},\n\nThank you so much for getting in touch about your wedding${when}. Good news: I’m available that day.\n\n${l.priceFrom ? `My packages start from $${l.priceFrom.toLocaleString('en-AU')}. ` : ''}Could you tell me a little more about what you have in mind? A quick call is often easiest: what suits you?\n\nWarmly,\n${l.contactName || l.name}`;
    return `mailto:${e.email}?subject=${encodeURIComponent(`Your wedding${when} · ${l.name}`)}&body=${encodeURIComponent(body)}`;
  };
  const chips: [typeof filter, string, number][] = [
    ['open', 'Open', data.enquiries.filter(open).length],
    ...STAGES.map(([k, t]) => [k, t, count(k)] as [typeof filter, string, number]),
    ['all', 'All', data.enquiries.length],
  ];
  // Grouped by stage (Job 19): a list of groups on a phone, columns on a computer; each heading with its count.
  const board = !!data.tenderBoard;
  // send-20 (Job 36): the five headings (display only) over the stored stages; Won keeps Booked / Deposit / Balance.
  const headingOf = (e: Enquiry) => vendorHeading({ stage: stageOf(e), viewed: e.viewed, declined: e.declined, quoteAmount: e.quoteAmount, vendorMessages: e.vendorMessages });
  const groups: (readonly [string, string, Enquiry[]])[] = board
    ? VENDOR_HEADINGS.map((h) => [h, VENDOR_HEADING_LABEL[h], list.filter((e) => headingOf(e) === h)] as const).filter(([, , es]) => es.length)
    : STAGES.map(([k, t]) => [k, t, list.filter((e) => stageOf(e) === k)] as const).filter(([k, , es]) => es.length || filter === k);
  const booked = (s: EnquiryStage) => s === 'booked' || s === 'deposit' || s === 'balance';
  const money = (n?: number) => (n ? `$${n.toLocaleString('en-AU')}` : '');
  /**
   * The quote or deposit as typed (send-24 item 6): read as whole dollars the same way as a fee proposal (never
   * rounded, made positive or counted as $0), and a deposit is never more than the quote. Saved only when it's right.
   */
  const saveMoney = (e: Enquiry, field: 'quoteAmount' | 'depositAmount', typed: string) => {
    const a = amountOf(typed);
    if (a && !a.ok) return setMoneyProblem((p) => ({ ...p, [e.id]: a.why }));
    const n = a ? a.n : 0;
    const quote = field === 'quoteAmount' ? n : (e.quoteAmount ?? 0);
    const dep = field === 'depositAmount' ? n : (e.depositAmount ?? 0);
    if (quote > 0 && dep > quote) return setMoneyProblem((p) => ({ ...p, [e.id]: 'The deposit can’t be more than the quote.' }));
    setMoneyProblem((p) => ({ ...p, [e.id]: '' }));
    if (n !== (e[field] ?? 0)) void set(e, field === 'quoteAmount' ? { quoteAmount: n } : { depositAmount: n });
  };
  return (
    <section aria-label="Enquiries" className="flex flex-col gap-4">
      <div className="flex justify-between items-end gap-3 flex-wrap">
        <div>
          <h2 className="m-0 text-[30px] font-normal" style={{ fontFamily: serif, color: INK }}>
            Enquiries
          </h2>
          <p className="m-0 text-[14px]" style={{ color: SOFT }}>
            Every request, by stage. Move each one along as it goes; amounts and notes are only for you (nothing is charged).
          </p>
        </div>
        {data.enquiries.length > 0 && (
          <span className="text-[14px]" style={{ color: SOFT }}>
            {Math.round((data.enquiries.filter((e) => booked(stageOf(e))).length / Math.max(1, data.enquiries.filter((e) => booked(stageOf(e)) || stageOf(e) === 'lost').length)) * 100)}% of decided enquiries booked
          </span>
        )}
      </div>
      <div role="tablist" aria-label="Show enquiries" className={board ? 'hidden' : 'flex flex-wrap gap-2 pb-1'}>
        {chips.map(([k, t, n]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={filter === k}
            onClick={() => setFilter(k)}
            className={`flex-none py-2 px-4 min-h-[44px] whitespace-nowrap rounded-full border text-[14px] cursor-pointer ${filter === k ? 'bg-[#33402f] text-[#f3ecd6] border-[#33402f]' : 'bg-white border-[#c6b794]'}`}
            style={filter === k ? undefined : { color: INK }}
          >
            {t} · {n}
          </button>
        ))}
      </div>
      {problem && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {problem}
        </p>
      )}
      {!list.length && <p className="m-0 text-[15px]" style={{ color: SOFT }}>{data.enquiries.length ? 'Nothing here.' : 'None yet. Couples’ requests appear here.'}</p>}
      <div className="flex flex-col gap-5 lg:grid lg:grid-flow-col lg:auto-cols-[minmax(270px,1fr)] lg:gap-4 lg:overflow-x-auto lg:pb-2">
        {groups.map(([k, t, es]) => (
          <div key={k} role="group" aria-label={`${t}, ${es.length}`} className="flex flex-col gap-3 min-w-0">
            <h3 className="m-0 flex items-center gap-2 text-[13px] font-semibold tracking-[.12em] uppercase" style={{ color: SOFT }}>
              {t}
              <span className="min-w-[24px] h-[24px] px-2 rounded-full inline-flex items-center justify-center text-[12px] tracking-normal" style={{ background: '#efe7d3', color: INK }}>
                {es.length}
              </span>
            </h3>
            {es.map((e) => {
              const st = stageOf(e);
              const clash = clashOn(e.date, couples, data.busy);
              const note = notes[e.id] ?? e.note ?? '';
              const isOpen = opened.has(e.id);
              const due = e.followUpOn && !booked(st) && st !== 'lost' && e.followUpOn <= today();
              return (
                <article key={e.id} id={`lead-${e.id}`} aria-label={`Enquiry from ${e.name}`} className={`scroll-mt-24 flex flex-col gap-2 p-4 rounded-[16px] border bg-white ${st === 'new' || due ? 'border-[#b39563] shadow-[0_0_0_1px_#b39563]' : 'border-[#e2d7bc]'}`}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpened((o) => { const n = new Set(o); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })} className="flex flex-col items-start gap-1 p-0 border-0 bg-transparent text-left cursor-pointer min-h-[44px]">
                    <span className="flex justify-between gap-2 flex-wrap items-baseline w-full">
                      <strong className="text-[17px]" style={{ color: INK }}>
                        {e.name}
                      </strong>
                      <span className="text-[13px]" style={{ color: SOFT }}>
                        {e.kind ? `${REQUEST_KIND_LABEL[e.kind]} · ` : ''}asked {inDays(daysTo(e.at))}
                      </span>
                    </span>
                    <span className="text-[14px]" style={{ color: INK }}>
                      {[e.date && `Wedding ${longDate(e.date)}`, e.venue, e.guests ? `about ${e.guests} guests` : ''].filter(Boolean).join(' · ')}
                    </span>
                    {board && (st === 'booked' || st === 'deposit' || st === 'balance' || st === 'followup') && (
                      <span className="text-[12px] font-semibold" style={{ color: SOFT }}>
                        {st === 'booked' ? 'Booked' : st === 'deposit' ? 'Deposit paid' : st === 'balance' ? 'Balance paid' : 'Follow up'}
                      </span>
                    )}
                    {board && e.tender && <span className="text-[12px]" style={{ color: SOFT }}>Part of a request {e.name} sent to a few {(VENDOR_SEARCH[e.tender.category]?.label ?? 'vendors').toLowerCase()}</span>}
                    {(e.quoteAmount || e.depositAmount || e.followUpOn) && (
                      <span className="text-[13px]" style={{ color: due ? '#7a2e20' : SOFT }}>
                        {[e.quoteAmount ? `Quote ${money(e.quoteAmount)}` : '', e.depositAmount ? `deposit ${money(e.depositAmount)}` : '', e.followUpOn ? `follow up ${inDays(daysTo(e.followUpOn))}` : ''].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </button>
                  <label className="flex items-center gap-2 text-[13px]" style={{ color: SOFT }}>
                    Stage
                    <select aria-label={`${e.name}’s stage`} value={st} onChange={(ev) => void set(e, { stage: ev.target.value as EnquiryStage })} className="min-h-[44px] py-[6px] px-2 rounded-[10px] border border-[#c6b794] bg-white text-[14px] flex-1 min-w-0" style={{ color: INK }}>
                      {board
                        ? STAGE_GROUPS.map(([label, keys]) => (
                            <optgroup key={label} label={label}>
                              {STAGES.filter(([sk]) => keys.includes(sk)).map(([sk, stl]) => (
                                <option key={sk} value={sk}>
                                  {stl}
                                </option>
                              ))}
                            </optgroup>
                          ))
                        : STAGES.map(([sk, stl]) => (
                            <option key={sk} value={sk}>
                              {stl}
                            </option>
                          ))}
                    </select>
                  </label>
                  {isOpen && (
                    <>
                      {e.date && (
                        <span className={`self-start py-[3px] px-3 rounded-full text-[12px] font-semibold ${clash ? 'bg-[#fbe9e4] text-[#7a2e20]' : 'bg-[#e7eedb] text-[#3d5a2c]'}`}>
                          {clash ?? 'You’re free that day'}
                        </span>
                      )}
                      {e.special && (
                        <span className="self-start py-[3px] px-3 rounded-full text-[12px] font-semibold bg-[#f3ecd6] text-[#6b5320]">About their special: {e.special}</span>
                      )}
                      {!!e.includes?.length && (
                        <span className="text-[14px]" style={{ color: INK }}>
                          Would like: {e.includes.join(', ')}
                        </span>
                      )}
                      <p className="m-0 text-[15px] whitespace-pre-line" style={{ color: INK }}>
                        {e.message}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1 text-[13px]" style={{ color: SOFT }}>
                          Quote ($)
                          <input
                            inputMode="numeric"
                            aria-label={`${e.name}: quote`}
                            defaultValue={e.quoteAmount || ''}
                            key={`q-${e.quoteAmount}`}
                            aria-invalid={!!moneyProblem[e.id]}
                            onBlur={(ev) => saveMoney(e, 'quoteAmount', ev.target.value)}
                            className="min-h-[44px] px-3 rounded-[10px] border border-[#c6b794] bg-white text-[15px] w-full min-w-0"
                            style={{ color: INK }}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[13px]" style={{ color: SOFT }}>
                          Deposit ($)
                          <input
                            inputMode="numeric"
                            aria-label={`${e.name}: deposit`}
                            defaultValue={e.depositAmount || ''}
                            key={`d-${e.depositAmount}`}
                            aria-invalid={!!moneyProblem[e.id]}
                            onBlur={(ev) => saveMoney(e, 'depositAmount', ev.target.value)}
                            className="min-h-[44px] px-3 rounded-[10px] border border-[#c6b794] bg-white text-[15px] w-full min-w-0"
                            style={{ color: INK }}
                          />
                        </label>
                        {moneyProblem[e.id] && (
                          <span role="alert" className="col-span-2 text-[13px] text-[#7a4a37]">
                            {moneyProblem[e.id]}
                          </span>
                        )}
                        <label className="flex flex-col gap-1 text-[13px] col-span-2" style={{ color: SOFT }}>
                          Follow up on
                          <input
                            type="date"
                            aria-label={`${e.name}: follow up on`}
                            value={e.followUpOn ?? ''}
                            onChange={(ev) => void set(e, { followUpOn: ev.target.value })}
                            className="min-h-[44px] px-3 rounded-[10px] border border-[#c6b794] bg-white text-[15px] w-full min-w-0"
                            style={{ color: INK }}
                          />
                        </label>
                      </div>
                      <span className="text-[12px]" style={{ color: SOFT }}>
                        Amounts are your record only: nothing is charged through {l.name ? 'the site' : 'us'}.
                      </span>
                      <textarea
                        aria-label={`Your note about ${e.name}`}
                        rows={2}
                        maxLength={2000}
                        value={note}
                        placeholder="A note for you: what they want, what you quoted, when to follow up…"
                        onChange={(ev) => setNotes((x) => ({ ...x, [e.id]: ev.target.value }))}
                        onBlur={() => note !== (e.note ?? '') && void set(e, { note })}
                        className="w-full py-2 px-3 rounded-[10px] border border-[#e2d7bc] bg-[#fbf8f0] text-[15px] resize-y"
                        style={{ color: INK }}
                      />
                      {board && e.tender && (
                        <TenderQuoteForm
                          asked={e.tender.asked}
                          start={{ amount: e.quoteAmount ?? 0, includes: e.tender.includes, note: e.tender.note, inclusions: e.tender.answers, file: e.tender.file, link: e.tender.link, accepted: e.tender.accepted }}
                          onSave={async (b) => {
                            await quoteApi.save(e.id, b);
                            await onChanged();
                          }}
                          onUpload={(f) => quoteApi.upload(e.id, f)}
                          fileUrl={quoteApi.fileUrl(e.id)}
                          onDecline={async () => {
                            await quoteApi.decline(e.id);
                            await onChanged();
                          }}
                          onUnavailable={async () => {
                            await quoteApi.unavailable(e.id);
                            await onChanged();
                          }}
                          date={e.date}
                        />
                      )}
                      <LeadThread id={e.id} name={e.name} count={e.replies ?? 0} unread={e.unread ?? 0} couple={!!e.couple} />
                      <div className="flex gap-x-4 gap-y-1 flex-wrap text-[14px]">
                        <a href={draft(e)} onClick={() => st === 'new' && void set(e, { stage: 'followup' })} className="inline-flex items-center min-h-[44px] font-semibold" style={{ color: INK }}>
                          Reply by email
                        </a>
                        {e.phone && (
                          <a href={`tel:${e.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center min-h-[44px]" style={{ color: INK }}>
                            Call {e.phone}
                          </a>
                        )}
                        {proposing !== e.id && (
                          <button type="button" onClick={() => setProposing(e.id)} className="inline-flex items-center min-h-[44px] p-0 border-0 bg-transparent underline cursor-pointer text-[14px] font-semibold" style={{ color: INK }}>
                            Send a fee proposal
                          </button>
                        )}
                      </div>
                      {proposing === e.id && (
                        <FeeProposalBuilder
                          key={e.id}
                          to={{ enquiry: e.id }}
                          toName={e.name}
                          packages={l.packages ?? []}
                          onClose={() => {
                            setProposing(null);
                            void onChanged();
                          }}
                        />
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        ))}
      </div>
      <p className="m-0 text-[13px]" style={{ color: SOFT }}>
        Tap a request to open it. Reply in the app (couples see it on their plan), or by email with a first reply written for you. Booked, deposit and balance mark them booked on a couple’s plan.
      </p>
    </section>
  );
}
