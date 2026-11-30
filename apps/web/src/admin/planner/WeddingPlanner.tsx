import { allPayments, bookedInBudget, bookingTimeline, dateIn, moneyOf, withSchedules, daysUntil, type Budget as BudgetDoc, type PlanChecklist, type Vendors as VendorsDoc } from '@wp/shared';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Hub } from '../hub/Hub';
import { plannerApi } from '../../lib/api';
import { confirmLeave } from '../leave';
import { InstallApp } from '../../lib/InstallApp';
import { useAdmin } from '../Shell';
import { H2, subNavCls, tabCls } from '../ui';
import { Gate } from '../Upgrade';
import { Assistant } from './Assistant';
import { Budget } from './Budget';
import { Ceremony } from './Ceremony';
import { Checklist, nextTasks } from './Checklist';
import { Gifts } from './Gifts';
import { Music } from './Music';
import { Payments } from './Payments';
import { IdeasBoard } from './IdeasBoard';
import { Insights } from './Insights';
import { Print } from './Print';
import { ShotList } from './ShotList';
import { Transport } from './Transport';
import { Vendors } from './Vendors';

/**
 * The wedding's own section → Wedding planner: everything for planning the day in one place. Overview
 * (days to go, money, who's booked, what's still to book, payments coming up), Budget, Vendors (quotes,
 * comparisons) and the planning assistant. ?view= picks the page.
 */

type View = 'glance' | 'ideas' | 'checklist' | 'ceremony' | 'budget' | 'payments' | 'vendors' | 'transport' | 'music' | 'photos' | 'print' | 'gifts' | 'assistant';
/**
 * The planner's menu: seven sections, so it isn't overwhelming. A section with more than one page shows them
 * as a small second row (Money: Budget and Payments; The day: Transport, Music, Shot list, Cards & signs).
 * The assistant isn't in the menu: the Overview and Help open it.
 */
const SECTIONS: { label: string; views: [View, string][] }[] = [
  { label: 'Overview', views: [['glance', 'Overview']] },
  { label: 'Checklist', views: [['checklist', 'Checklist']] },
  { label: 'Ceremony', views: [['ceremony', 'Ceremony']] },
  {
    label: 'Money',
    views: [
      ['budget', 'Budget'],
      ['payments', 'Payments'],
    ],
  },
  { label: 'Vendors', views: [['vendors', 'Vendors']] },
  {
    label: 'The day',
    views: [
      ['transport', 'Transport'],
      ['music', 'Music'],
      ['photos', 'Shot list'],
      ['print', 'Cards & signs'],
    ],
  },
  {
    label: 'Ideas & gifts',
    views: [
      ['ideas', 'Ideas'],
      ['gifts', 'Gifts & thank-yous'],
    ],
  },
];
const VIEWS: [View, string][] = [...SECTIONS.flatMap((g) => g.views), ['assistant', 'Ask the assistant']];
/** What most Australian weddings book (a checklist of vendor kinds; matched loosely against yours). */
const aud = (n: number) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(n || 0);

/** The planner comes with Essentials (older weddings and the platform's own have it). */
export function WeddingPlanner() {
  return (
    <Gate feature="planner">
      <Planner />
    </Gate>
  );
}

function Planner() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.find(([k]) => k === params.get('view'))?.[0] ?? 'glance') as View;
  const section = SECTIONS.find((g) => g.views.some(([k]) => k === view));
  const go = (v: View) => {
    if (!confirmLeave()) return; // unsaved budget, transport or run-sheet edits
    const n = new URLSearchParams(params);
    if (v === 'glance') n.delete('view');
    else n.set('view', v);
    setParams(n, { replace: false });
  };
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2 items-start">
        {view !== 'glance' && (
          <button type="button" onClick={() => go('glance')} className="p-0 border-0 bg-transparent text-[14px] font-medium underline cursor-pointer text-[var(--adm-ink,#33402f)]">
            ← Planner overview
          </button>
        )}
        <h1 className="m-0 font-display font-medium text-[clamp(30px,8vw,40px)] leading-[1.08]">Plan</h1>
      </header>
      {/* The same menu as every page's: pills in a soft bar (scrolling sideways on a phone). */}
      <nav aria-label="Wedding planner" className={subNavCls}>
        {SECTIONS.map((g) => (
          <button key={g.label} type="button" aria-current={g === section ? 'page' : undefined} onClick={() => go(g.views[0]![0])} className={tabCls(g === section)}>
            {g.label}
          </button>
        ))}
      </nav>
      {section && section.views.length > 1 && (
        <nav aria-label={section.label} className="flex gap-4 flex-wrap -mt-2 text-[14px]">
          {section.views.map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-current={view === k ? 'page' : undefined}
              onClick={() => go(k)}
              className={`p-0 pb-[3px] border-0 border-b-2 bg-transparent cursor-pointer ${view === k ? 'border-[var(--adm-ink,#33402f)] text-[var(--adm-ink,#33402f)] font-semibold' : 'border-transparent text-[var(--adm-muted,#5b6a52)] hover:text-[var(--adm-ink,#33402f)]'}`}
            >
              {l}
            </button>
          ))}
        </nav>
      )}
      {view === 'glance' ? (
        <>
          <Glance go={go} />
          <PlanDashboard />
        </>
      ) : view === 'ideas' ? <IdeasBoard /> : view === 'checklist' ? <Checklist /> : view === 'ceremony' ? <Ceremony /> : view === 'budget' ? <Budget /> : view === 'payments' ? <Payments /> : view === 'vendors' ? <Vendors /> : view === 'transport' ? <Transport /> : view === 'music' ? <Music /> : view === 'photos' ? <ShotList /> : view === 'print' ? <Print /> : view === 'gifts' ? <Gifts /> : <Assistant />}
    </div>
  );
}

function Glance({ go }: { go: (v: View) => void }) {
  const { wid, overview } = useAdmin();
  const [budget, setBudget] = useState<BudgetDoc | null>(null);
  const [vendors, setVendors] = useState<VendorsDoc['list'] | null>(null);
  const [plan, setPlan] = useState<PlanChecklist['tasks']>([]);
  // The celebrant chosen in the wedding party counts as booked.
  const [celebrants, setCelebrants] = useState<string[]>([]);
  useEffect(() => {
    plannerApi
      .party(wid)
      .then((r) => setCelebrants((c) => [...c, ...r.members.filter((m) => /celebrant|officiant/i.test(m.role)).map((m) => m.name)]))
      .catch(() => undefined);
    // …and so does the celebrant named on the Ceremony page.
    plannerApi
      .doc<{ celebrant?: { name?: string } }>(wid, 'ceremony')
      .then((r) => {
        const name = r.data.celebrant?.name?.trim();
        if (name) setCelebrants((c) => [...c, name]);
      })
      .catch(() => undefined);
    plannerApi
      .doc<PlanChecklist>(wid, 'checklist')
      .then((r) => setPlan(r.data.tasks))
      .catch(() => setPlan([]));
    plannerApi
      .doc<BudgetDoc>(wid, 'budget')
      .then((r) => setBudget(r.data))
      .catch(() => setBudget({ total: 0, guests: 0, lines: [], split: {} }));
    plannerApi
      .doc<VendorsDoc>(wid, 'vendors')
      .then((r) => setVendors(r.data.list))
      .catch(() => setVendors([]));
  }, [wid]);
  if (!budget || !vendors) return <div aria-busy="true" className="text-[var(--adm-muted,#5b6a52)]">Loading your planner…</div>;

  const first = overview?.events[0];
  const tz = overview?.wedding.timezone;
  const days = first ? daysUntil(first.startsAt, tz) : null;
  const booked = vendors.filter((v) => v.status === 'booked');
  const lines = withSchedules(budget.lines, vendors);
  const named = new Set(lines.map((l) => l.vendor.trim().toLowerCase()).filter(Boolean));
  const extra = booked.filter((v) => !named.has(v.name.trim().toLowerCase()));
  // Suppliers named only in the budget (never added to the vendors list) are booked too.
  const listed = new Set(vendors.map((v) => v.name.trim().toLowerCase()));
  const budgetOnly = [...named].filter((n) => !listed.has(n));
  const committed = lines.reduce((a, l) => a + (l.quote || l.estimate), 0) + extra.reduce((a, v) => a + moneyOf(v).total, 0);
  const paid = lines.reduce((a, l) => a + l.paid, 0) + extra.reduce((a, v) => a + moneyOf(v).paid, 0);
  // Still to book: the usual suppliers not booked yet, soonest "book by" first (the time most couples have booked by).
  // Booked counts from everywhere they record it: the vendors list, the budget (who each line is with) and the
  // celebrant in the wedding party.
  const elsewhere = [...bookedInBudget(budget.lines), ...celebrants.map((name) => ({ what: 'Celebrant', name }))];
  const missing = bookingTimeline(vendors, first ? Date.parse(dateIn(tz, new Date(first.startsAt))) : Date.now() + 400 * 86_400_000, Date.now(), !!first?.venue, elsewhere).filter((r) => r.state !== 'booked').sort((a, b) => a.bookBy.localeCompare(b.bookBy));
  const today = dateIn(tz);
  const payments = allPayments(budget.lines, vendors)
    .filter((p) => !p.paid && p.due && p.amount > 0)
    .map((p) => ({ what: p.label === 'Payment' ? p.who : `${p.who} · ${p.label.toLowerCase()}`, due: p.due, amount: p.amount }))
    .slice(0, 6);
  const expiring = vendors
    .flatMap((v) => v.quotes.filter((q) => v.status !== 'booked' && v.status !== 'declined' && q.validUntil && q.validUntil >= today).map((q) => ({ v, q })))
    .sort((a, b) => a.q.validUntil.localeCompare(b.q.validUntil))
    .slice(0, 4);
  const pct = budget.total ? Math.min(100, Math.round((committed / budget.total) * 100)) : 0;

  return (
    <div className="flex flex-col gap-5">
      <InstallApp what="your wedding admin" />
      <section aria-label="Where things stand" className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
          <span className="text-[12px] font-semibold tracking-[.14em] uppercase text-[var(--adm-muted,#5b6a52)]">Days to go</span>
          <span className="font-display text-[34px] leading-none">{days === null ? '–' : Math.max(0, days)}</span>
        </div>
        <button type="button" onClick={() => go('budget')} className="flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] text-left cursor-pointer hover:bg-[var(--adm-tint,#f3ecd6)]">
          <span className="text-[12px] font-semibold tracking-[.14em] uppercase text-[var(--adm-muted,#5b6a52)]">Budget</span>
          <span className="font-display text-[26px] leading-none">{budget.total ? `${aud(committed)} of ${aud(budget.total)}` : 'Not set yet'}</span>
          {budget.total > 0 && (
            <span className="h-[6px] rounded-full bg-[#e9e2cc] overflow-hidden">
              <span className="block h-full" style={{ width: `${pct}%`, background: committed > budget.total ? '#7a4a37' : '#5d6b47' }} />
            </span>
          )}
        </button>
        <div className="flex flex-col gap-1 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
          <span className="text-[12px] font-semibold tracking-[.14em] uppercase text-[var(--adm-muted,#5b6a52)]">Paid so far</span>
          <span className="font-display text-[26px] leading-none">{aud(paid)}</span>
          <span className="text-[12px] text-[#7a7466]">{aud(Math.max(0, committed - paid))} still to pay</span>
        </div>
        <button type="button" onClick={() => go('vendors')} className="flex flex-col gap-1 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] text-left cursor-pointer hover:bg-[var(--adm-tint,#f3ecd6)]">
          <span className="text-[12px] font-semibold tracking-[.14em] uppercase text-[var(--adm-muted,#5b6a52)]">Vendors booked</span>
          <span className="font-display text-[34px] leading-none">
            {booked.length + budgetOnly.length}
            <span className="text-[16px] text-[#7a7466]"> of {vendors.length + budgetOnly.length}</span>
          </span>
        </button>
      </section>

      <section aria-label="Next up" className="flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
        <div className="flex justify-between items-baseline gap-2">
          <H2>Next up</H2>
          <button type="button" onClick={() => go('checklist')} className="p-0 border-0 bg-transparent underline cursor-pointer text-[13px] text-[var(--adm-ink,#33402f)]">
            {plan.length ? 'The whole checklist' : 'Start your checklist'}
          </button>
        </div>
        {plan.length ? (
          nextTasks(plan, first ? Date.parse(first.startsAt) : null).map((t) => {
            const late = !!t.due && t.due.getTime() < Date.now();
            return (
              <div key={t.id} className="flex justify-between gap-3 text-[14px] py-1 border-t border-[var(--adm-line,#e2d7bc)] first:border-t-0">
                <span className="min-w-0">
                  {t.legal && <span className="mr-2 py-[1px] px-2 rounded-full bg-[#f1e1d6] text-[#7a4a37] text-[11px] font-semibold">Legal</span>}
                  {t.text}
                </span>
                <span className={`flex-none ${late ? 'text-[#7a4a37] font-semibold' : 'text-[var(--adm-muted,#5b6a52)]'}`}>
                  {t.due ? `${late ? 'Overdue · ' : ''}${t.due.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}` : ''}
                </span>
              </div>
            );
          })
        ) : (
          <span className="text-[14px] text-[var(--adm-muted,#5b6a52)]">The usual Australian plan, counted back from your date, including the Notice of Intended Marriage deadlines.</span>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label="Still to book" className="flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
          <H2>Still to book</H2>
          {missing.length ? (
            <div className="flex gap-2 flex-wrap">
              {missing.map((r) => (
                <span
                  key={r.what}
                  title={r.late ? 'Most couples have booked this by now' : `Most couples book by ${new Date(`${r.bookBy}T00:00`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}`}
                  className={`py-[5px] px-3 rounded-full border text-[13px] ${r.late ? 'border-[#a5533c] text-[#7a4a37]' : 'border-[var(--adm-line,#c6b794)]'}`}
                >
                  {r.what}
                  <span className="opacity-70">
                    {' · '}
                    {r.late ? 'now' : new Date(`${r.bookBy}T00:00`).toLocaleDateString('en-AU', { month: 'short', year: '2-digit' })}
                    {r.state === 'looking' ? ' · looking' : ''}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[14px] text-[#3d4a2f]">Everything usual is booked ✓</span>
          )}
          <button type="button" onClick={() => go('vendors')} className="self-start mt-1 p-0 border-0 bg-transparent underline cursor-pointer text-[13px] text-[var(--adm-ink,#33402f)]">
            Get quotes from vendors
          </button>
          {/* Job 24: a vendor they love who isn't listed (our list only; we don't contact them). */}
          <a href="?view=vendors&suggest=1" className="self-start inline-flex items-center min-h-[44px] text-[13px] underline !text-[var(--adm-ink,#33402f)]">
            Know one who isn’t listed? Suggest them
          </a>
        </section>

        <section aria-label="Payments coming up" className="flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
          <div className="flex justify-between items-baseline gap-2">
            <H2>Payments coming up</H2>
            <button type="button" onClick={() => go('payments')} className="p-0 border-0 bg-transparent underline cursor-pointer text-[13px] text-[var(--adm-ink,#33402f)]">
              Every payment
            </button>
          </div>
          {payments.length ? (
            payments.map((p, i) => (
              <div key={i} className="flex justify-between gap-3 text-[14px] py-1 border-t border-[var(--adm-line,#e2d7bc)] first:border-t-0">
                <span className="min-w-0 truncate">{p.what}</span>
                <span className="tabular-nums flex gap-3 flex-none">
                  <span className={p.due < today ? 'text-[#7a4a37] font-semibold' : 'text-[var(--adm-muted,#5b6a52)]'}>
                    {p.due < today ? 'Overdue ' : ''}
                    {new Date(`${p.due}T00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
                  </span>
                  <strong className="font-semibold">{aud(p.amount)}</strong>
                </span>
              </div>
            ))
          ) : (
            <span className="text-[14px] text-[var(--adm-muted,#5b6a52)]">Nothing with a due date yet. Add due dates in Budget or on a booked vendor.</span>
          )}
        </section>
      </div>

      {expiring.length > 0 && (
        <section aria-label="Quotes to decide on" className="flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
          <H2>Quotes to decide on</H2>
          {expiring.map(({ v, q }) => (
            <div key={q.id} className="flex justify-between gap-3 text-[14px] py-1 border-t border-[var(--adm-line,#e2d7bc)] first:border-t-0">
              <span className="min-w-0 truncate">
                {v.name} <span className="text-[var(--adm-muted,#5b6a52)]">· {aud(q.amount)}</span>
              </span>
              <span className="text-[var(--adm-muted,#5b6a52)] flex-none">valid until {new Date(`${q.validUntil}T00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}</span>
            </div>
          ))}
        </section>
      )}

      {/* Progress: replies, money, the plan and how guests are using the site (it used to be a page of its own). */}
      <section aria-label="Progress" className="flex flex-col gap-3 pt-2">
        <H2>Progress</H2>
        <Insights />
      </section>

      <section aria-label="Ask the assistant" className="flex justify-between items-center gap-3 flex-wrap p-4 rounded-[16px] bg-[#33402f] text-[#f3ecd6]">
        <span className="text-[15px]">Not sure what's next? The assistant knows your dates, budget, vendors and wedding party.</span>
        <button type="button" onClick={() => go('assistant')} className="py-2 px-4 rounded-full border-0 bg-[var(--adm-tint,#f3ecd6)] text-[var(--adm-ink,#33402f)] text-[14px] font-medium cursor-pointer">
          Ask the assistant
        </button>
      </section>
    </div>
  );
}

/**
 * The planning dashboard (tasks, payments, budget), moved from Home to Plan (launch simplification, Job 5),
 * with the link to rehearse the day.
 */
function PlanDashboard() {
  const { wid, overview: o, path } = useAdmin();
  const nav = useNavigate();
  if (!o) return null;
  const to = (link: string, event?: string) => nav(path(link, event));
  return (
    <section aria-label="Planning dashboard" className="flex flex-col gap-4 mt-6">
      <div className="flex justify-between items-baseline gap-3 flex-wrap">
        <H2>Planning dashboard</H2>
        <button type="button" onClick={() => to('rehearsal', o.events[0]?.key)} className="inline-flex items-center min-h-[44px] p-0 border-0 bg-transparent underline cursor-pointer text-[14px] text-[var(--adm-ink,#33402f)]">
          Rehearse your day
        </button>
      </div>
      <Hub wid={wid} o={o} to={to} />
    </section>
  );
}
