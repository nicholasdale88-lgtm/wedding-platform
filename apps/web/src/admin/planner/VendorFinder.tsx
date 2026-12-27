import { VENDOR_SEARCH, type Vendor } from '@wp/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { plannerApi, type ListedHit } from '../../lib/api';
import { H2, inputCls, Pill } from '../ui';
import { OwnVenue } from './OwnVenue';

/**
 * Plan → Vendors → Find vendors (send-16; the part of Job 12 the venue launch needs): listed vendors of a kind
 * for their venue, in three groups: those who've worked at it, those happy to work at it (Job 17), then those
 * within the distance chosen (10, 25, 50 or 100 km). The first two are never hidden by distance. Each card opens
 * the vendor's page, adds them to the plan, or (Job 18) asks for a quote, a call back or a consult.
 */
export type FinderHit = ListedHit & { special?: { id: string; title: string } | null; recommends?: number };
export type FinderResult = { worked: FinderHit[]; happy: FinderHit[]; listed: FinderHit[]; venue: { event: string } };

const KMS = [10, 25, 50, 100] as const;
const KINDS = Object.entries(VENDOR_SEARCH).filter(([k]) => k !== 'venue');

export function VendorFinder({
  wid,
  list,
  onAdd,
  request,
  extraFilter,
  footer,
}: {
  wid: string;
  list: Vendor[];
  onAdd: (h: FinderHit, category: string) => void;
  /** Job 18: the request button on each card (and the special's). */
  request?: (h: FinderHit, category: string, special?: { id: string; title: string }) => ReactNode;
  /** Job 20: the Specials toggle (a filter on the hits). */
  extraFilter?: { label: string; on: boolean; toggle: () => void; test: (h: FinderHit) => boolean };
  /** Job 24: under the results (and when there are none): Can't find them? */
  footer?: (category: string, empty: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [km, setKm] = useState<number>(25);
  const [res, setRes] = useState<FinderResult | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  // Bumped when their own venue changes (Job 12), so the search runs again from the new pin.
  const [venueRev, setVenueRev] = useState(0);
  useEffect(() => {
    if (!open || !category) return;
    let live = true;
    setBusy(true);
    setProblem('');
    plannerApi
      .searchVendors(wid, category, km, false)
      .then(
        (r) => live && setRes({ worked: r.worked ?? [], happy: r.happy ?? [], listed: r.listed ?? [], venue: r.venue }),
        (e: Error) => live && (setRes(null), setProblem(e.message)),
      )
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [wid, category, km, open, venueRev]);
  const label = VENDOR_SEARCH[category]?.label ?? '';
  const keep = (hs: FinderHit[]) => (extraFilter?.on ? hs.filter(extraFilter.test) : hs);
  const groups: [string, string, FinderHit[]][] = res
    ? [
        ['worked', 'Worked at your venue', keep(res.worked)],
        ['happy', 'Happy to work at your venue', keep(res.happy)],
        ['near', `Within ${km} km`, keep(res.listed.filter((h) => h.km <= km))],
      ]
    : [];
  const empty = !!res && groups.every(([, , hs]) => !hs.length);
  const onPlan = (h: FinderHit) => list.some((v) => v.dirId === h.id);
  return (
    <section aria-label="Find vendors" className="flex flex-col gap-3 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <H2>Find vendors</H2>
        <Pill aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          {open ? 'Close' : 'Find vendors near your venue'}
        </Pill>
      </div>
      {open && (
        <>
          <OwnVenue wid={wid} onChange={() => setVenueRev((n) => n + 1)} />
          <div className="flex flex-wrap gap-2 items-center">
            <label className="flex flex-col gap-1 text-[14px] flex-1 min-w-[200px]">
              What you need
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} min-h-[44px]`}>
                <option value="">Choose…</option>
                {KINDS.map(([k, c]) => (
                  <option key={k} value={k}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div role="radiogroup" aria-label="How far" className="flex flex-wrap gap-2">
            {KMS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={km === k}
                onClick={() => setKm(k)}
                className={`min-h-[44px] px-4 rounded-full border text-[14px] cursor-pointer ${km === k ? 'border-[var(--adm-ink,#33402f)] bg-[var(--adm-ink,#33402f)] text-[#f3ecd6]' : 'border-[var(--adm-line,#c6b794)] bg-white text-[var(--adm-ink,#33402f)]'}`}
              >
                {k} km
              </button>
            ))}
            {extraFilter && (
              <button
                type="button"
                aria-pressed={extraFilter.on}
                onClick={extraFilter.toggle}
                className={`min-h-[44px] px-4 rounded-full border text-[14px] cursor-pointer ${extraFilter.on ? 'border-[var(--adm-ink,#33402f)] bg-[var(--adm-tint,#f3ecd6)] font-semibold' : 'border-[var(--adm-line,#c6b794)] bg-white'} text-[var(--adm-ink,#33402f)]`}
              >
                {extraFilter.label}
              </button>
            )}
          </div>
          {problem && (
            <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
              {problem}
            </p>
          )}
          {busy && <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">Looking…</p>}
          {res &&
            groups.map(([key, title, hs]) =>
              hs.length ? (
                <div key={key} role="group" aria-label={title} className="flex flex-col gap-2">
                  <strong className={key === 'happy' ? 'text-[14px] text-[var(--adm-muted,#5b6a52)]' : 'text-[15px]'}>{title}</strong>
                  <ul className="m-0 p-0 list-none flex flex-col gap-2">
                    {hs.map((h) => (
                      <li key={h.id} aria-label={h.name} className="flex flex-wrap items-center gap-2 p-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-white">
                        <span className="flex-1 min-w-[180px] flex flex-col">
                          <strong className="text-[15px]">{h.name}</strong>
                          <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">
                            {[key === 'happy' ? 'Happy to work at your venue' : key === 'worked' ? 'Has worked at your venue' : '', `about ${h.km} km away`, h.priceFrom ? `from $${h.priceFrom.toLocaleString('en-AU')}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          <span className="flex flex-wrap gap-2 mt-1">
                            {h.special && <span className="py-[2px] px-2 rounded-full text-[12px] font-semibold bg-[#f3ecd6] text-[#6b5320]">Special</span>}
                            {!!h.recommends && (
                              <span className="text-[12px] text-[var(--adm-muted,#5b6a52)]">
                                Recommended by {h.recommends} {h.recommends === 1 ? 'couple' : 'couples'}
                              </span>
                            )}
                          </span>
                        </span>
                        <a href={`/vendors/${encodeURIComponent(h.slug)}`} target="_blank" rel="noopener" className="inline-flex items-center min-h-[44px] px-3 text-[14px] !text-[var(--adm-ink,#33402f)]">
                          Their page
                        </a>
                        {request?.(h, category)}
                        {onPlan(h) ? (
                          <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">On your plan</span>
                        ) : (
                          <Pill onClick={() => onAdd(h, category)}>Add to my plan</Pill>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          {res && empty && <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">No {label.toLowerCase() || 'vendors'} listed near {res.venue.event.toLowerCase()} yet.</p>}
          {res && footer?.(category, empty)}
        </>
      )}
    </section>
  );
}
