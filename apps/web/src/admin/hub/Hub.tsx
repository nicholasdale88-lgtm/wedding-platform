/**
 * Account → Overview's hub: one place that pulls every part of the wedding together. Headline figures
 * across features, then charts for replies, planning tasks, payments and the budget, and a tile for each
 * area with what's waiting there. Each piece opens the page it's about.
 */
import { allPayments, dateIn, moneyOf, taskDue, taskTotals, withSchedules, type Budget as BudgetDoc, type PlanChecklist, type Vendors as VendorsDoc } from '@wp/shared';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { insightsApi, plannerApi, type InsightsData, type Overview } from '../../lib/api';
import { useAutoRefresh } from '../ui';
import { C, Climb, Columns, Donut, Meter, Rows } from './charts';

const aud = (n: number) => `$${Math.round(n).toLocaleString('en-AU')}`;
const audShort = (n: number) => (n >= 10_000 ? `$${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : aud(n));
const monthKey = (iso: string) => iso.slice(0, 7);
const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' });

interface Data {
  insights: InsightsData | null;
  plan: PlanChecklist;
  budget: BudgetDoc;
  vendors: VendorsDoc['list'];
}

/** Everything the hub reads, loaded together; a part that can't load (a viewer, a new wedding) is just empty. */
function useHubData(wid: string) {
  const [d, setD] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const [insights, plan, budget, vendors] = await Promise.all([
      insightsApi.get(wid).catch(() => null),
      plannerApi.doc<PlanChecklist>(wid, 'checklist').then(
        (r) => r.data,
        () => ({ tasks: [], helpers: [] }) as PlanChecklist,
      ),
      plannerApi.doc<BudgetDoc>(wid, 'budget').then((r) => r.data, () => ({ total: 0, guests: 0, lines: [], split: {} }) as BudgetDoc),
      plannerApi.doc<VendorsDoc>(wid, 'vendors').then((r) => r.data.list, () => [] as VendorsDoc['list']),
    ]);
    // Older lists have no status or helpers yet: a task is to do until it's done.
    const tasks = (plan.tasks ?? []).map((t) => ({ ...t, status: t.done ? ('done' as const) : t.status && t.status !== 'done' ? t.status : ('todo' as const) }));
    setD({ insights, plan: { tasks, helpers: plan.helpers ?? [] }, budget, vendors });
  }, [wid]);
  useEffect(() => void load(), [load]);
  useAutoRefresh(load, 60_000);
  return d;
}

export function Hub({ wid, o, to }: { wid: string; o: Overview; to: (link: string, event?: string) => void }) {
  const d = useHubData(wid);
  if (!d) return <div aria-busy="true" className="min-h-[300px]" />;
  const tz = o.wedding.timezone;
  const first = o.events[0];
  const planner = (view: string) => to(`planner?view=${view}`, first?.key);
  const today = Date.parse(dateIn(tz));

  // ---- tasks: by status, by person (partners, both, helpers), due soon, done per week, next up
  const weddingDate = first ? dateIn(tz, new Date(first.startsAt)) : '';
  const todayIso = dateIn(tz);
  const names = { p1: o.wedding.name1.split(' ')[0] || 'Partner 1', p2: o.wedding.name2.split(' ')[0] || 'Partner 2' };
  const t = taskTotals(d.plan, weddingDate, todayIso, names);
  const done = t.byStatus.done;
  const openN = t.total - done;
  const who = t.byPerson.map((p) => ({
    label: p.name,
    parts: [
      { value: p.done, colour: C.accent },
      { value: p.doing, colour: C.sky },
      { value: p.overdue, colour: C.late },
      { value: Math.max(0, p.todo - p.overdue), colour: C.gold },
    ],
    right: `${p.done}/${p.todo + p.doing + p.done}`,
  }));
  // Open tasks by the month they fall due: overdue first, then the next six months.
  const months = Array.from({ length: 6 }, (_, i) => {
    const at = new Date(today);
    at.setUTCDate(1);
    at.setUTCMonth(at.getUTCMonth() + i);
    return at.toISOString().slice(0, 7);
  });
  const openTasks = d.plan.tasks.filter((x) => x.status !== 'done');
  const taskCols = [
    { label: 'Late', parts: [{ value: t.overdue, colour: C.late }], note: t.overdue ? 'late' : undefined },
    ...months.map((m) => ({ label: monthName(m), parts: [{ value: weddingDate ? openTasks.filter((x) => monthKey(taskDue(x, weddingDate)) === m).length : 0, colour: C.gold }] })),
  ];
  const weekCols = t.donePerWeek.map((w) => ({ label: new Date(`${w.week}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'numeric', timeZone: 'UTC' }), parts: [{ value: w.n, colour: C.accent }] }));
  const shortDay = (iso: string) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

  // ---- money
  const lines = withSchedules(d.budget.lines, d.vendors);
  const booked = d.vendors.filter((v) => v.status === 'booked');
  const named = new Set(lines.map((l) => l.vendor.trim().toLowerCase()).filter(Boolean));
  const extra = booked.filter((v) => !named.has(v.name.trim().toLowerCase()));
  const committed = lines.reduce((a, l) => a + (l.quote || l.estimate), 0) + extra.reduce((a, v) => a + moneyOf(v).total, 0);
  const paid = lines.reduce((a, l) => a + l.paid, 0) + extra.reduce((a, v) => a + moneyOf(v).paid, 0);
  const pays = allPayments(d.budget.lines, d.vendors).filter((p) => p.amount > 0);
  const unpaid = pays.filter((p) => !p.paid);
  const overduePay = unpaid.filter((p) => p.due && p.due < todayIso);
  const next = unpaid.filter((p) => p.due && p.due >= todayIso)[0];
  const payCols = [
    { label: 'Late', parts: [{ value: overduePay.reduce((a, p) => a + p.amount, 0), colour: C.late }], note: overduePay.length ? 'late' : undefined },
    ...months.map((m) => ({
      label: monthName(m),
      parts: [
        { value: pays.filter((p) => p.paid && monthKey(p.paidOn || p.due) === m).reduce((a, p) => a + p.amount, 0), colour: C.accent },
        { value: unpaid.filter((p) => p.due && p.due >= todayIso && monthKey(p.due) === m).reduce((a, p) => a + p.amount, 0), colour: C.gold },
      ],
    })),
  ];
  const byCategory = [...lines.reduce((m, l) => m.set(l.category, (m.get(l.category) ?? 0) + (l.quote || l.estimate)), new Map<string, number>())]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const topCats = byCategory.slice(0, 6);
  const otherCats = byCategory.slice(6).reduce((a, [, v]) => a + v, 0);

  // ---- replies
  const ins = d.insights;
  let run = 0;
  const climb = (ins?.repliesByDay ?? []).map((r) => ({ day: r.day, total: (run += r.n) }));
  const goal = o.total;

  // ---- headline figures across every area
  const kpis: { label: string; value: string; sub: string; go: () => void; warn?: boolean }[] = [
    { label: 'Tasks', value: t.total ? `${done}/${t.total}` : '—', sub: t.overdue ? `${t.overdue} overdue` : `${t.due7} due this week`, go: () => planner('checklist'), warn: t.overdue > 0 },
    { label: 'Budget', value: committed ? audShort(committed) : '—', sub: d.budget.total ? `of ${audShort(d.budget.total)} planned` : 'no total set yet', go: () => planner('budget'), warn: d.budget.total > 0 && committed > d.budget.total },
    { label: 'Next payment', value: next ? aud(next.amount) : overduePay.length ? `${overduePay.length} late` : '—', sub: next ? `${next.who}, ${new Date(`${next.due}T12:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : 'nothing scheduled', go: () => planner('payments'), warn: overduePay.length > 0 },
    { label: 'Vendors', value: `${booked.length}`, sub: `booked of ${d.vendors.length} on your list`, go: () => planner('vendors') },
  ];

  return (
    <div className="flex flex-col gap-[34px]">
      <Kpis label="Key figures" items={kpis} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="Replies coming in" action={['Guest list', () => to('guests?show=all', first?.key)]}>
          <Climb points={climb} goal={goal} label="Replies over time" />
        </Card>

        <Card title="Planning tasks" action={['Checklist', () => planner('checklist')]}>
          {t.total ? (
            <>
              <Donut
                label="Planning tasks"
                centre={`${Math.round((done / t.total) * 100)}%`}
                sub="done"
                slices={[
                  { label: 'Done', value: done, colour: C.accent },
                  { label: 'Overdue', value: t.overdue, colour: C.late },
                  { label: 'Due in 30 days', value: t.due30, colour: C.gold },
                  { label: 'Later', value: Math.max(0, openN - t.overdue - t.due30), colour: C.sand },
                ]}
              />
              <p className="m-0 text-[13px] text-[var(--adm-muted,#5b6a52)]">
                {t.byStatus.doing} in progress · {t.due7} due in the next 7 days
              </p>
              <Columns label="Open tasks by month due" cols={taskCols} height={110} />
            </>
          ) : (
            <Starter text="Start your checklist and every task shows here, with what's due when." go={() => planner('checklist')} />
          )}
        </Card>

        <Card title="Who's doing what" action={['Assign tasks', () => planner('checklist')]}>
          {t.total ? (
            <>
              <Rows label="Tasks by person" rows={who} />
              <p className="m-0 text-[12px] text-[var(--adm-muted,#5b6a52)]">Green done · blue in progress · red overdue · gold to do.</p>
              {t.next.length > 0 && (
                <div className="flex flex-col">
                  <span className="text-[11px] font-semibold tracking-[.18em] uppercase text-[var(--adm-muted,#5b6a52)] mb-1">Next up</span>
                  {t.next.slice(0, 5).map((x) => (
                    <div key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-[7px] border-t border-[var(--adm-line,#ece3cc)] text-[13px]">
                      <span className="min-w-0 truncate">
                        {x.text}
                        {x.status === 'doing' && <span className="ml-2 py-[1px] px-[7px] rounded-full bg-[#dde7f3] text-[#2f3d5c] text-[11px]">In progress</span>}
                      </span>
                      <span className={`whitespace-nowrap ${x.due && x.due < todayIso ? 'text-[#a4553c] font-semibold' : 'text-[var(--adm-muted,#5b6a52)]'}`}>
                        {x.who} · {shortDay(x.due)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <Starter text="Give tasks an owner in the checklist to see who has what." go={() => planner('checklist')} />
          )}
        </Card>

        <Card title="Tasks done per week" action={['Checklist', () => planner('checklist')]}>
          {done ? (
            <Columns label="Tasks done per week, last 12 weeks" cols={weekCols} height={110} />
          ) : (
            <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">Tick tasks off and your weekly pace shows here.</p>
          )}
        </Card>

        <Card title="Payments" action={['Payment schedule', () => planner('payments')]}>
          {pays.length ? (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
                <span>
                  <strong className="font-semibold">{aud(pays.filter((p) => p.paid).reduce((a, p) => a + p.amount, 0))}</strong> paid
                </span>
                <span>
                  <strong className="font-semibold">{aud(unpaid.reduce((a, p) => a + p.amount, 0))}</strong> still to pay
                </span>
                {overduePay.length > 0 && <span className="text-[#a4553c] font-semibold">{overduePay.length} overdue</span>}
              </div>
              <Columns label="Payments by month" money cols={payCols} height={130} />
              <p className="m-0 text-[12px] text-[var(--adm-muted,#5b6a52)]">Green paid · gold due · red overdue.</p>
            </>
          ) : (
            <Starter text="Book a vendor or add budget lines with amounts, and their payments line up here by month." go={() => planner('payments')} />
          )}
        </Card>

        <Card title="Budget" action={['Budget', () => planner('budget')]}>
          {committed || d.budget.total ? (
            <>
              <div className="flex flex-col gap-2">
                <Meter
                  label="Budget"
                  total={d.budget.total}
                  parts={[
                    { label: 'Paid', value: paid, colour: C.accent },
                    { label: 'Committed, not paid', value: Math.max(0, committed - paid), colour: C.gold },
                  ]}
                />
                <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">
                  {aud(paid)} paid · {aud(committed)} committed{d.budget.total ? ` · ${aud(d.budget.total)} budget` : ''}
                  {d.budget.total > 0 && committed > d.budget.total && <strong className="text-[#a4553c]"> · {aud(committed - d.budget.total)} over</strong>}
                </span>
              </div>
              {topCats.length > 0 && (
                <Rows
                  label="Where the money goes"
                  rows={[...topCats, ...(otherCats ? [['Everything else', otherCats] as [string, number]] : [])].map(([label, v]) => ({ label, parts: [{ value: v, colour: C.sky }], right: audShort(v) }))}
                />
              )}
            </>
          ) : (
            <Starter text="Set a total and your budget lines to see where the money goes." go={() => planner('budget')} />
          )}
        </Card>

        <Card title="Everything else">
          <div className="grid grid-cols-2 gap-2">
            <Tile label="Unread messages" value={o.nav.messages ?? 0} go={() => to('messages', 'all')} warn={(o.nav.messages ?? 0) > 0} />
            <Tile label="Texts sending automatically" value={o.nav.smsLive ? o.nav.autopilot : 'Off'} go={() => to('texts', o.nav.smsLive ? first?.key : 'all')} warn={!o.nav.smsLive} />
            {ins && <Tile label="Texts sent" value={ins.texts.sent} sub={ins.texts.failed ? `${ins.texts.failed} failed` : undefined} go={() => to('texts', first?.key)} warn={ins.texts.failed > 0} />}
            {ins && ins.seating.tables > 0 && <Tile label="Guests seated" value={`${ins.seating.seated}/${ins.seating.people}`} go={() => to('seating', first?.key)} />}
            {ins && <Tile label="Guest photos" value={ins.guests.photos} go={() => to('photos', first?.key)} />}
            {ins && <Tile label="Board posts" value={ins.guests.board} go={() => to('messages', 'all')} />}
            {ins && ins.opened.invitations > 0 && <Tile label="Invitations opened" value={`${Math.round((ins.opened.opened / ins.opened.invitations) * 100)}%`} go={() => to('guests?show=all', first?.key)} />}
          </div>
        </Card>
      </div>
    </div>
  );
}

/** A strip of headline figures, each opening the page it's about (the dashboard's top row). */
export function Kpis({ label, items }: { label: string; items: { label: string; value: ReactNode; sub: string; go: () => void; warn?: boolean }[] }) {
  return (
    <section aria-label={label} className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {items.map((k) => (
        <button key={k.label} type="button" onClick={k.go} className="relative overflow-hidden flex flex-col gap-[6px] p-4 sm:p-5 rounded-[20px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] text-left cursor-pointer shadow-[0_12px_30px_rgba(60,30,40,.07)] transition-transform hover:-translate-y-[2px] hover:shadow-[0_18px_40px_rgba(60,30,40,.11)] min-w-0">
          <span aria-hidden className="absolute left-0 top-0 bottom-0 w-[3px] bg-[var(--adm-gold,#b9a07a)] opacity-70" />
          <span className="text-[11px] font-semibold tracking-[.18em] uppercase text-[var(--adm-gold,var(--adm-muted,#5b6a52))]">{k.label}</span>
          <span className={`font-display text-[38px] leading-none truncate ${k.warn ? 'text-[#a4553c]' : ''}`}>{k.value}</span>
          <span className={`text-[12px] leading-snug ${k.warn ? 'text-[#a4553c] font-semibold' : 'text-[var(--adm-muted,#5b6a52)]'}`}>{k.sub}</span>
        </button>
      ))}
    </section>
  );
}

/** Whether a card is minimised, remembered on this device (so the overview stays the way you left it). */
function useFolded(key: string): [boolean, (v: boolean) => void] {
  const id = `wp.overview.fold.${key}`;
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(id) === '1';
    } catch {
      return false;
    }
  });
  const set = (v: boolean) => {
    setFolded(v);
    try {
      if (v) localStorage.setItem(id, '1');
      else localStorage.removeItem(id);
    } catch {
      /* this visit only */
    }
  };
  return [folded, set];
}

/**
 * A dashboard card. It can be minimised to its title (and expanded again) with the chevron; the headline
 * figures, quick actions and Needs you aren't cards, so they always stay open.
 */
export function Card({ title, action, children }: { title: string; action?: [string, () => void]; children: ReactNode }) {
  const [folded, setFolded] = useFolded(title);
  return (
    <section aria-label={title} className={`flex flex-col ${folded ? 'gap-0 py-3' : 'gap-4 py-5 sm:py-6'} px-5 sm:px-6 rounded-[24px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] shadow-[0_16px_40px_rgba(60,30,40,.07)] min-w-0 self-start w-full`}>
      <div className="flex justify-between items-center gap-3">
        <h2 className="m-0 min-w-0 font-display font-medium text-[26px]">
          <button
            type="button"
            aria-expanded={!folded}
            onClick={() => setFolded(!folded)}
            className="relative flex items-center gap-2 p-0 before:content-[''] before:absolute before:inset-x-0 before:-inset-y-[3px] border-0 bg-transparent text-left cursor-pointer min-w-0 max-w-full font-[inherit] text-[length:inherit] text-[var(--adm-ink,#33402f)]"
          >
            <span aria-hidden className={`flex-none inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--adm-line,#d9cdb0)] text-[12px] font-sans transition-transform ${folded ? '-rotate-90' : ''}`}>
              ▾
            </span>
            <span className="truncate">{title}</span>
          </button>
        </h2>
        {action && !folded && (
          <button type="button" onClick={action[1]} className="py-[13px] px-1 -my-[13px] border-0 bg-transparent text-[13px] font-medium underline cursor-pointer text-[var(--adm-ink,#33402f)] whitespace-nowrap">
            {action[0]}
          </button>
        )}
      </div>
      {!folded && children}
    </section>
  );
}

export function Tile({ label, value, sub, go, warn }: { label: string; value: ReactNode; sub?: string; go: () => void; warn?: boolean }) {
  return (
    <button type="button" onClick={go} className="flex flex-col gap-[3px] p-[14px] rounded-[16px] border border-[var(--adm-line,#ece3cc)] bg-[var(--adm-bg,#f6f0e2)] text-left cursor-pointer hover:bg-[var(--adm-tint,#efe7d3)] min-w-0">
      <span className={`font-display text-[26px] leading-none ${warn ? 'text-[#a4553c]' : ''}`}>{value}</span>
      <span className="text-[12px] text-[var(--adm-muted,#5b6a52)] truncate">{label}</span>
      {sub && <span className="text-[11px] text-[#a4553c] font-semibold">{sub}</span>}
    </button>
  );
}

function Starter({ text, go }: { text: string; go: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">{text}</p>
      <button type="button" onClick={go} className="py-2 px-[14px] rounded-full border border-[var(--adm-ink,#33402f)] bg-transparent text-[13px] font-medium cursor-pointer">
        Open
      </button>
    </div>
  );
}
