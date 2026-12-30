import { COUPLE_STAGE_LABEL, COUPLE_STAGES, inclusionWord, TENDER_CAPS, TENDER_KIND_LABEL, TENDER_KINDS, TENDER_SAY, VENDOR_SEARCH, type CoupleStage } from '@wp/shared';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { JoinMeeting } from '../../lib/Meeting';
import { tenderApi, type RequestMessage, type TenderCandidate, type TenderLead, type TenderRequestView } from '../../lib/api';
import { PhoneActions } from '../Shell';
import { inputCls, Pill, useMedia } from '../ui';

/**
 * Plan → Vendors → Get quotes, with the tender board on (send-20: build-specs-04 Jobs 31 to 33, kept very simple
 * for couples). One request (Quote, Call back or Consult; the wedding's date, guests and venue in one line with
 * Edit; an optional budget; notes; and what they'd like included), sent to the vendors they pick. A board per kind
 * of vendor (only the stages with someone in them), then Compare: each vendor's price, what's included, and Accept
 * or Ask a question. Caps appear only when one is hit, in one sentence.
 */
const KINDS = Object.entries(VENDOR_SEARCH).filter(([k]) => k !== '');
const money = (n: number) => `$${n.toLocaleString('en-AU')}`;
const longDay = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const ink = 'text-[var(--adm-ink,#33402f)]';
const muted = 'text-[var(--adm-muted,#5b6a52)]';

/** A sheet up from the bottom on a phone; a centred panel on a computer. */
function Sheet({ label, onClose, children, footer }: { label: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[40] flex flex-col justify-end sm:justify-center sm:items-center">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(51,64,47,.35)]" />
      <div role="dialog" aria-modal="true" aria-label={label} className="relative w-full sm:max-w-[560px] max-h-[90vh] flex flex-col rounded-t-[22px] sm:rounded-[20px] bg-[var(--adm-bg,#f6f0e2)] shadow-[0_-12px_32px_rgba(51,64,47,.25)]">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2">
          <strong className="font-display font-medium text-[24px]">{label}</strong>
          <button type="button" aria-label="Close" onClick={onClose} className="flex-none w-11 h-11 rounded-full border border-[var(--adm-line,#c6b794)] bg-[var(--adm-card,#fbf8f0)] text-[20px] cursor-pointer">
            ×
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-4 flex flex-col gap-4">{children}</div>
        {footer && <div className="flex gap-2 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] border-t border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] rounded-b-[20px]">{footer}</div>}
      </div>
    </div>
  );
}

export function TenderPanel({ wid, couple }: { wid: string; couple: string }) {
  const [category, setCategory] = useState('florist');
  const [board, setBoard] = useState<TenderRequestView[] | null>(null);
  const [problem, setProblem] = useState('');
  const [writing, setWriting] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [thread, setThread] = useState<{ lead: TenderLead; req: TenderRequestView } | null>(null);
  const mob = useMedia('(max-width: 759px)');
  const load = useCallback(async () => {
    try {
      setBoard((await tenderApi.board(wid, category)).requests);
      setProblem('');
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [wid, category]);
  useEffect(() => {
    void load();
  }, [load]);
  const latest = board?.[0];
  const leads = useMemo(() => (board ?? []).flatMap((r) => r.leads.map((l) => ({ l, r }))), [board]);
  const quoted = leads.filter(({ l }) => l.price > 0 || l.stage === 'quoted');
  const groups = COUPLE_STAGES.map((st) => [st, leads.filter(({ l }) => l.stage === st)] as const).filter(([, ls]) => ls.length);
  const label = VENDOR_SEARCH[category]?.label ?? 'Vendors';
  return (
    <section aria-label="Get quotes" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[14px] flex-1 min-w-[200px]">
          What you need
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} min-h-[44px]`}>
            {KINDS.map(([k, c]) => (
              <option key={k} value={k}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {!mob && (
          <div className="flex gap-2">
            <Pill kind="primary" className="min-h-[44px]" onClick={() => setWriting(true)}>
              New request
            </Pill>
            <Pill className="min-h-[44px]" disabled={quoted.length < 2} onClick={() => setComparing(true)}>
              Compare
            </Pill>
          </div>
        )}
      </div>
      {latest && (
        <p className={`m-0 text-[14px] ${muted}`}>
          {[TENDER_KIND_LABEL[latest.kind as 'quote'] ?? 'Quote', longDay(latest.date), latest.guests ? `${latest.guests} guests` : '', latest.venue].filter(Boolean).join(' · ')}
        </p>
      )}
      {problem && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {problem}
        </p>
      )}
      {board && !leads.length && <p className={`m-0 p-4 rounded-[14px] bg-[var(--adm-card,#fbf8f0)] border border-[var(--adm-line,#e2d7bc)] text-[15px] ${muted}`}>Send a request to start this board.</p>}
      {/* The board: only the stages with someone in them (columns on a computer). */}
      <div className={mob ? 'flex flex-col gap-4' : 'grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]'} data-tender-board>
        {groups.map(([st, ls]) => (
          <div key={st} role="group" aria-label={COUPLE_STAGE_LABEL[st as CoupleStage]} className="flex flex-col gap-2">
            <strong className="text-[14px]">
              {COUPLE_STAGE_LABEL[st as CoupleStage]} <span className={`font-normal ${muted}`}>{ls.length}</span>
            </strong>
            {ls.map(({ l, r }) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setThread({ lead: l, req: r })}
                className={`text-left min-h-[56px] p-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-white cursor-pointer ${ink} ${l.declined ? 'opacity-60' : ''}`}
              >
                <span className="flex justify-between gap-2">
                  <strong className="text-[15px]">{l.vendor}</strong>
                  {l.price > 0 && <span className="text-[15px] tabular-nums">{money(l.price)}</span>}
                </span>
                {!l.claimed && <span className={`block text-[12px] ${muted}`}>Not on The Yes List yet</span>}
              </button>
            ))}
          </div>
        ))}
      </div>
      {mob && (
        <PhoneActions>
          <Pill kind="primary" className="flex-1 min-h-[44px]" onClick={() => setWriting(true)}>
            New request
          </Pill>
          <Pill className="flex-1 min-h-[44px]" disabled={quoted.length < 2} onClick={() => setComparing(true)}>
            Compare
          </Pill>
        </PhoneActions>
      )}
      {writing && (
        <NewRequest
          wid={wid}
          category={category}
          couple={couple}
          onClose={() => setWriting(false)}
          onSent={() => {
            setWriting(false);
            void load();
          }}
        />
      )}
      {comparing && <Compare wid={wid} items={quoted} label={label} onClose={() => setComparing(false)} onAsk={(x) => (setComparing(false), setThread(x))} onChange={load} />}
      {thread && <Thread wid={wid} lead={thread.lead} req={thread.req} onClose={() => setThread(null)} />}
    </section>
  );
}

/** Job 31: one short sheet (type, the one summary line with Edit, budget, notes, included), then pick and Send. */
function NewRequest({ wid, category, couple, onClose, onSent }: { wid: string; category: string; couple: string; onClose: () => void; onSent: () => void }) {
  const [step, setStep] = useState<'write' | 'pick'>('write');
  const [kind, setKind] = useState<(typeof TENDER_KINDS)[number]>('quote');
  const [facts, setFacts] = useState({ date: '', guests: 0, venue: '' });
  const [editing, setEditing] = useState(false);
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<{ id: string; label: string }[]>([]);
  const [ticked, setTicked] = useState<string[]>([]);
  const [showItems, setShowItems] = useState(false);
  const [km, setKm] = useState(25);
  const [vendors, setVendors] = useState<TenderCandidate[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => `t-${crypto.randomUUID()}`);
  useEffect(() => {
    void tenderApi.prefill(wid, category).then(
      (p) => {
        setFacts({ date: p.date, guests: p.guests, venue: p.venue });
        setItems(p.inclusions);
      },
      (e: Error) => setSay(e.message),
    );
  }, [wid, category]);
  useEffect(() => {
    if (step !== 'pick') return;
    setVendors(null);
    void tenderApi.candidates(wid, category, km).then(
      (r) => setVendors(r.vendors),
      (e: Error) => (setVendors([]), setSay(e.message)),
    );
  }, [step, wid, category, km]);
  const toggle = (v: TenderCandidate) => {
    setSay('');
    if (picked.includes(v.id)) return setPicked(picked.filter((x) => x !== v.id));
    if (v.blocked) return setSay(v.note);
    if (picked.length >= TENDER_CAPS.vendorsPerRequest) return setSay(TENDER_SAY.tooMany);
    if (!v.claimed && picked.filter((x) => !x.startsWith('v:')).length >= TENDER_CAPS.unclaimedPerRequest) return setSay(TENDER_SAY.tooManyUnclaimed);
    setPicked([...picked, v.id]);
  };
  const sendIt = async () => {
    setBusy(true);
    setSay('');
    try {
      await tenderApi.send(wid, { category, kind, date: facts.date, guests: facts.guests, venueLabel: facts.venue, budget: budget.trim() ? Math.max(0, Math.round(Number(budget.replace(/[^\d.]/g, '')) || 0)) : null, notes, inclusionIds: ticked, vendors: picked, clientKey: key });
      onSent();
    } catch (e) {
      setSay((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const summary = [longDay(facts.date) || 'Date to be set', facts.guests ? `${facts.guests} guests` : '', facts.venue || 'Venue to be set'].filter(Boolean).join(' · ');
  if (step === 'pick')
    return (
      <Sheet
        label="Pick vendors"
        onClose={onClose}
        footer={
          <>
            <Pill kind="primary" className="flex-1 min-h-[44px]" disabled={!picked.length || busy} onClick={() => void sendIt()}>
              {busy ? 'Sending…' : 'Send'}
            </Pill>
            <button type="button" onClick={() => setStep('write')} className={`min-h-[44px] px-4 border-0 bg-transparent underline cursor-pointer text-[14px] ${ink}`}>
              Back
            </button>
          </>
        }
      >
        <div role="radiogroup" aria-label="How far" className="flex flex-wrap gap-2">
          {[10, 25, 50, 100].map((k) => (
            <button key={k} type="button" role="radio" aria-checked={km === k} onClick={() => setKm(k)} className={`min-h-[44px] px-4 rounded-full border text-[14px] cursor-pointer ${km === k ? 'border-[var(--adm-ink,#33402f)] bg-[var(--adm-ink,#33402f)] text-[#f3ecd6]' : 'border-[var(--adm-line,#c6b794)] bg-white text-[var(--adm-ink,#33402f)]'}`}>
              {k} km
            </button>
          ))}
        </div>
        {say && (
          <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
            {say}
          </p>
        )}
        {!vendors && <p className={`m-0 text-[14px] ${muted}`}>Looking…</p>}
        {vendors && !vendors.length && <p className={`m-0 text-[14px] ${muted}`}>No one found near your venue for this yet.</p>}
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {vendors?.map((v) => (
            <li key={v.id}>
              <label className={`flex items-start gap-3 min-h-[52px] p-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-white cursor-pointer ${v.blocked ? 'opacity-60' : ''}`}>
                <input type="checkbox" checked={picked.includes(v.id)} onChange={() => toggle(v)} className="mt-1 w-[20px] h-[20px] accent-[#33402f]" />
                <span className="flex flex-col">
                  <strong className="text-[15px]">{v.name}</strong>
                  <span className={`text-[12px] ${muted}`}>{[`about ${v.km} km`, v.claimed ? '' : v.note].filter(Boolean).join(' · ')}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Sheet>
    );
  return (
    <Sheet
      label="New request"
      onClose={onClose}
      footer={
        <Pill kind="primary" className="flex-1 min-h-[44px]" onClick={() => setStep('pick')}>
          Next: pick vendors
        </Pill>
      }
    >
      <div role="radiogroup" aria-label="What you’re asking for" className="flex gap-2">
        {TENDER_KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`flex-1 min-h-[44px] px-3 rounded-full border text-[14px] cursor-pointer ${kind === k ? 'border-[var(--adm-ink,#33402f)] bg-[var(--adm-ink,#33402f)] text-[#f3ecd6]' : 'border-[var(--adm-line,#c6b794)] bg-white text-[var(--adm-ink,#33402f)]'}`}>
            {TENDER_KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 min-h-[44px]">
        <span className="flex-1 text-[15px]">{summary}</span>
        <button type="button" aria-expanded={editing} onClick={() => setEditing((x) => !x)} className={`min-h-[44px] px-3 border-0 bg-transparent underline cursor-pointer text-[14px] ${ink}`}>
          {editing ? 'Done' : 'Edit'}
        </button>
      </div>
      {editing && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[13px]">
            Date
            <input type="date" value={facts.date} onChange={(e) => setFacts({ ...facts, date: e.target.value })} className={`${inputCls} min-h-[44px]`} />
          </label>
          <label className="flex flex-col gap-1 text-[13px]">
            Guests
            <input type="number" min={0} max={5000} value={facts.guests || ''} onChange={(e) => setFacts({ ...facts, guests: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className={`${inputCls} min-h-[44px]`} />
          </label>
          <label className="col-span-2 flex flex-col gap-1 text-[13px]">
            Venue
            <input value={facts.venue} maxLength={120} onChange={(e) => setFacts({ ...facts, venue: e.target.value })} className={`${inputCls} min-h-[44px]`} />
          </label>
        </div>
      )}
      <label className="flex flex-col gap-1 text-[14px]">
        Budget (optional)
        <input inputMode="numeric" placeholder="$" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d,$]/g, ''))} className={`${inputCls} min-h-[44px]`} />
      </label>
      <label className="flex flex-col gap-1 text-[14px]">
        Notes
        <textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={`Anything ${couple ? `${couple} would` : 'you’d'} like them to know`} className={`${inputCls} resize-y`} />
      </label>
      {items.length > 0 && (
        <div className="flex flex-col gap-2">
          <button type="button" aria-expanded={showItems} onClick={() => setShowItems((x) => !x)} className={`flex items-center justify-between min-h-[44px] px-3 rounded-[12px] border border-[var(--adm-line,#e2d7bc)] bg-white cursor-pointer text-[15px] ${ink}`}>
            <span>What do you want included?</span>
            <span className={muted}>{ticked.length ? `${ticked.length} selected` : 'None selected'}</span>
          </button>
          {showItems && (
            <ul className="m-0 p-0 list-none flex flex-col">
              {items.map((it) => (
                <li key={it.id}>
                  <label className="flex items-center gap-3 min-h-[44px] px-2 cursor-pointer text-[15px]">
                    <input type="checkbox" checked={ticked.includes(it.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, it.id] : ticked.filter((x) => x !== it.id))} className="w-[20px] h-[20px] accent-[#33402f]" />
                    {it.label}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {say && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {say}
        </p>
      )}
    </Sheet>
  );
}

/** "View quote": a file opens through the private download; a link shows its host and a notice first. */
function ViewQuote({ wid, lead }: { wid: string; lead: TenderLead }) {
  const [notice, setNotice] = useState(false);
  if (lead.file)
    return (
      <a href={tenderApi.fileUrl(wid, lead.id)} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center min-h-[44px] text-[14px] underline ${ink}`}>
        View quote
      </a>
    );
  if (lead.link?.disabled) return <span className={`text-[13px] ${muted}`}>This link is no longer available</span>;
  if (!lead.link?.url) return null;
  return (
    <>
      <button type="button" onClick={() => setNotice(true)} className={`inline-flex items-center min-h-[44px] p-0 border-0 bg-transparent underline cursor-pointer text-[14px] ${ink}`}>
        View quote <span className={`ml-1 no-underline ${muted}`}>({lead.link.host})</span>
      </button>
      {notice && (
        <Sheet
          label="Opening a link"
          onClose={() => setNotice(false)}
          footer={
            <>
              <Pill
                kind="primary"
                className="flex-1 min-h-[44px]"
                onClick={() => {
                  setNotice(false);
                  if (lead.link?.url?.startsWith('https://')) window.open(lead.link.url, '_blank', 'noopener,noreferrer');
                }}
              >
                Continue
              </Pill>
              <Pill className="flex-1 min-h-[44px]" onClick={() => setNotice(false)}>
                Cancel
              </Pill>
            </>
          }
        >
          <p className="m-0 text-[15px]">This link is from the vendor. The Yes List hasn’t checked it. It will open {lead.link.host} in a new tab.</p>
        </Sheet>
      )}
    </>
  );
}

/** Job 33: one card per quote (swipe on a phone, columns on a computer): name, price, included, Accept, Ask. */
function Compare({ wid, items, label, onClose, onAsk, onChange }: { wid: string; items: { l: TenderLead; r: TenderRequestView }[]; label: string; onClose: () => void; onAsk: (x: { lead: TenderLead; req: TenderRequestView }) => void; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [at, setAt] = useState(0);
  const mob = useMedia('(max-width: 759px)');
  const accept = async (l: TenderLead) => {
    await tenderApi.accept(wid, l.id).catch(() => undefined);
    await onChange();
  };
  const shown = mob ? items.slice(at, at + 1) : items;
  return (
    <Sheet
      label={`Compare ${label.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          {mob && (
            <>
              <Pill className="min-h-[44px]" aria-label="Previous quote" disabled={at === 0} onClick={() => setAt(at - 1)}>
                ‹
              </Pill>
              <span className={`flex-1 self-center text-center text-[13px] ${muted}`}>
                {at + 1} of {items.length}
              </span>
              <Pill className="min-h-[44px]" aria-label="Next quote" disabled={at >= items.length - 1} onClick={() => setAt(at + 1)}>
                ›
              </Pill>
            </>
          )}
          <Pill className="min-h-[44px]" aria-expanded={more} onClick={() => setMore((x) => !x)}>
            More
          </Pill>
        </>
      }
    >
      {more && (
        <div className="flex flex-col gap-1 p-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-white">
          {items.map(({ l }) => (
            <button key={l.id} type="button" disabled={l.declined} onClick={() => void tenderApi.decline(wid, l.id).then(onChange)} className={`text-left min-h-[44px] px-2 border-0 bg-transparent cursor-pointer text-[14px] ${ink} disabled:opacity-50`}>
              {l.declined ? `Not going ahead with ${l.vendor}` : `Not going ahead with ${l.vendor}`}
            </button>
          ))}
        </div>
      )}
      <div className={mob ? 'flex flex-col gap-3' : 'grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]'}>
        {shown.map(({ l, r }) => {
          const asked = r.inclusions;
          const yes = asked.filter((x) => l.answers[x.id]?.a === 'yes').length;
          return (
            <article key={l.id} aria-label={l.vendor} className={`flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-white ${l.declined ? 'opacity-60' : ''}`}>
              <strong className="text-[17px]">{l.vendor}</strong>
              {!l.claimed && <span className={`-mt-2 text-[12px] ${muted}`}>Not on The Yes List yet</span>}
              <div className="flex items-baseline gap-3 flex-wrap">
                <span className="font-display text-[28px] tabular-nums">{l.price ? money(l.price) : 'No price yet'}</span>
                <ViewQuote wid={wid} lead={l} />
              </div>
              {asked.length > 0 ? (
                <div>
                  <button type="button" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)} className={`w-full text-left min-h-[44px] p-0 border-0 bg-transparent cursor-pointer text-[15px] underline ${ink}`}>
                    {yes} of {asked.length} included
                  </button>
                  {open === l.id && (
                    <ul className="m-0 p-0 list-none flex flex-col gap-1 text-[14px]">
                      {asked.map((x) => {
                        const a = l.answers[x.id] ?? undefined;
                        return (
                          <li key={x.id} className="flex justify-between gap-2">
                            <span>{x.label}</span>
                            <span className={a?.a === 'yes' ? '' : muted}>
                              <span aria-hidden>{a?.a === 'yes' ? '✓ ' : a?.a === 'no' ? '✕ ' : a?.a === 'extra' ? '+ ' : '– '}</span>
                              {inclusionWord(a)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : (
                l.includes && <p className={`m-0 text-[14px] ${muted}`}>{l.includes}</p>
              )}
              <span className={`text-[12px] ${muted}`}>Only you and this vendor can see this quote.</span>
              <div className="flex gap-2 mt-1">
                {l.accepted ? (
                  <span className="flex-1 inline-flex items-center justify-center min-h-[44px] text-[14px]">Accepted</span>
                ) : (
                  <Pill kind="primary" className="flex-1 min-h-[44px]" disabled={l.declined} onClick={() => void accept(l)}>
                    Accept
                  </Pill>
                )}
                <Pill className="flex-1 min-h-[44px]" onClick={() => onAsk({ lead: l, req: r })}>
                  Ask a question
                </Pill>
              </div>
            </article>
          );
        })}
      </div>
    </Sheet>
  );
}

/** One vendor's conversation: a short summary of the request, the messages, and a box to write in. */
function Thread({ wid, lead, req, onClose }: { wid: string; lead: TenderLead; req: TenderRequestView; onClose: () => void }) {
  const [msgs, setMsgs] = useState<RequestMessage[] | null>(null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    void tenderApi.thread(wid, lead.id).then(
      (r) => setMsgs(r.thread),
      (e: Error) => (setMsgs([]), setProblem(e.message)),
    );
  }, [wid, lead.id]);
  const post = async () => {
    if (!text.trim()) return;
    try {
      setMsgs((await tenderApi.message(wid, lead.id, text.trim())).thread);
      setText('');
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <Sheet
      label={lead.vendor}
      onClose={onClose}
      footer={
        <>
          <input aria-label="Your message" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void post()} className={`${inputCls} flex-1 min-h-[44px]`} placeholder="Write a message" />
          <Pill kind="primary" className="min-h-[44px]" disabled={!text.trim()} onClick={() => void post()}>
            Send
          </Pill>
        </>
      }
    >
      <p className={`m-0 text-[14px] ${muted}`}>{[TENDER_KIND_LABEL[req.kind as 'quote'] ?? 'Quote', longDay(req.date), req.venue].filter(Boolean).join(' · ')}</p>
      {msgs?.map((m) => (
        <div key={m.id} className={`max-w-[85%] p-3 rounded-[14px] text-[15px] ${m.from === 'couple' ? 'self-end bg-[var(--adm-tint,#f3ecd6)]' : 'self-start bg-white border border-[var(--adm-line,#e2d7bc)]'}`}>
          {m.body}
          <JoinMeeting body={m.body} />
        </div>
      ))}
      {msgs && !msgs.length && <p className={`m-0 text-[14px] ${muted}`}>No messages yet.</p>}
      {problem && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {problem}
        </p>
      )}
    </Sheet>
  );
}
