import { REQUEST_KIND_LABEL, REQUEST_KINDS, type RequestKind } from '@wp/shared';
import { useEffect, useRef, useState } from 'react';
import { JoinMeeting } from '../../lib/Meeting';
import { requestsApi, type CoupleRequestRow } from '../../lib/api';
import { H2, inputCls, Pill } from '../ui';

/**
 * Job 18: ask a listed vendor for a quote, a call back or a first consult, from their card on Plan → Vendors.
 * One sheet up from the bottom on a phone; a compact dialog on a computer. The date, guests and venue come
 * from the wedding (they can change them); what to include is a short list for that kind of vendor plus a line
 * of their own. Sending puts it in the vendor's Enquiries (and their inbox), and the replies thread here.
 */
export function RequestSheet({
  wid,
  vendor,
  special,
  onClose,
  onSent,
}: {
  wid: string;
  vendor: { slug: string; name: string; category: string };
  /** Job 20: the special they're asking about (shown, not editable). */
  special?: { id: string; title: string };
  onClose: () => void;
  onSent: (name: string) => void;
}) {
  const [kind, setKind] = useState<RequestKind>('quote');
  const [f, setF] = useState({ date: '', guests: '', venue: '', extra: '', message: '' });
  const [lines, setLines] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    requestsApi.prefill(wid).then(
      (p) => {
        if (!live) return;
        setF((x) => ({ ...x, date: p.date, guests: p.guests ? String(p.guests) : '', venue: p.venue }));
        setLines(p.includes[vendor.category] ?? []);
      },
      () => undefined,
    );
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      live = false;
      document.removeEventListener('keydown', esc);
      document.body.style.overflow = was;
    };
  }, [wid, vendor.category, onClose]);
  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      await requestsApi.send(wid, {
        slug: vendor.slug,
        kind,
        date: f.date,
        guests: Math.max(0, Math.min(2000, Number(f.guests) || 0)),
        venue: f.venue.trim(),
        includes: [...picked, ...(f.extra.trim() ? [f.extra.trim()] : [])],
        message: f.message.trim(),
        ...(special ? { specialId: special.id } : {}),
      });
      onSent(vendor.name);
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="fixed inset-0 z-[45] flex flex-col justify-end min-[760px]:justify-center min-[760px]:items-center min-[760px]:p-6">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(51,64,47,.4)]" />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Ask ${vendor.name}`}
        className="relative w-full min-[760px]:max-w-[560px] max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-t-[22px] min-[760px]:rounded-[22px] bg-[var(--adm-bg,#f6f0e2)] text-[var(--adm-ink,#33402f)] px-4 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] flex flex-col gap-3 outline-none shadow-[0_-12px_32px_rgba(51,64,47,.25)]"
      >
        <span aria-hidden className="block mx-auto w-10 h-1 rounded-full bg-[var(--adm-line,#d8ceb6)] min-[760px]:hidden" />
        <div className="flex items-start justify-between gap-3">
          <H2>Ask {vendor.name}</H2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex-none w-11 h-11 rounded-full border border-[var(--adm-line,#c6b794)] bg-[var(--adm-card,#fbf8f0)] text-[20px] cursor-pointer">
            ×
          </button>
        </div>
        {special && (
          <p className="m-0 py-2 px-3 rounded-[12px] bg-[var(--adm-tint,#f3ecd6)] text-[14px]">
            About their special: <strong>{special.title}</strong>
          </p>
        )}
        <div role="radiogroup" aria-label="What you’d like" className="flex flex-wrap gap-2">
          {REQUEST_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-[44px] px-4 rounded-full border text-[15px] cursor-pointer ${kind === k ? 'border-[var(--adm-ink,#33402f)] bg-[var(--adm-ink,#33402f)] text-[#f3ecd6]' : 'border-[var(--adm-line,#c6b794)] bg-white text-[var(--adm-ink,#33402f)]'}`}
            >
              {REQUEST_KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 grid-cols-2">
          <label className="flex flex-col gap-1 text-[14px] min-w-0">
            Date
            <input type="date" value={f.date} onChange={set('date')} className={`${inputCls} min-h-[44px] w-full`} />
          </label>
          <label className="flex flex-col gap-1 text-[14px] min-w-0">
            Guests
            <input type="number" min={0} max={2000} inputMode="numeric" value={f.guests} onChange={set('guests')} className={`${inputCls} min-h-[44px] w-full`} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-[14px]">
          Venue
          <input value={f.venue} maxLength={160} onChange={set('venue')} className={`${inputCls} min-h-[44px]`} />
        </label>
        {lines.length > 0 && (
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
            <legend className="text-[14px] pb-1">What you’d like included (optional)</legend>
            {lines.map((l) => (
              <label key={l} className="flex items-center gap-3 min-h-[44px] text-[15px] cursor-pointer">
                <input type="checkbox" checked={picked.includes(l)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, l] : x.filter((y) => y !== l)))} className="w-5 h-5 accent-[#5d6b47]" />
                {l}
              </label>
            ))}
          </fieldset>
        )}
        <label className="flex flex-col gap-1 text-[14px]">
          Anything else to include (optional)
          <input value={f.extra} maxLength={120} onChange={set('extra')} className={`${inputCls} min-h-[44px]`} />
        </label>
        <label className="flex flex-col gap-1 text-[14px]">
          Your message (optional)
          <textarea rows={3} maxLength={2000} value={f.message} onChange={set('message')} className={`${inputCls} resize-y`} />
        </label>
        {problem && (
          <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
            {problem}
          </p>
        )}
        <Pill kind="primary" disabled={busy} onClick={() => void send()} className="self-stretch min-h-[48px]">
          {busy ? 'Sending…' : `Send to ${vendor.name}`}
        </Pill>
        <p className="m-0 text-[13px] text-[var(--adm-muted,#5b6a52)]">It goes to their Enquiries and their inbox. Their replies come back here, under Your requests.</p>
      </div>
    </div>
  );
}

/** Plan → Vendors → Your requests (Job 18): each request and its thread with the vendor, and a reply box. */
export function RequestsPanel({ wid, refresh }: { wid: string; refresh: number }) {
  const [list, setList] = useState<CoupleRequestRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    requestsApi.list(wid).then((r) => setList(r.requests), () => setList([]));
  }, [wid, refresh]);
  if (!list?.length) return null;
  const reply = async (r: CoupleRequestRow) => {
    setProblem('');
    try {
      const res = await requestsApi.reply(wid, r.id, draft);
      setList((l) => (l ?? []).map((x) => (x.id === r.id ? { ...x, thread: res.thread } : x)));
      setDraft('');
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <section aria-label="Your requests" className="flex flex-col gap-2 p-4 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
      <H2>Your requests</H2>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {list.map((r) => {
          const fromThem = r.thread.filter((m) => m.from === 'vendor').length;
          return (
            <li key={r.id} className="flex flex-col gap-2 p-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-white">
              <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="flex items-center justify-between gap-2 min-h-[44px] p-0 border-0 bg-transparent text-left cursor-pointer text-[var(--adm-ink,#33402f)]">
                <span className="flex flex-col">
                  <strong className="text-[15px]">
                    {REQUEST_KIND_LABEL[r.kind] ?? 'Quote'} · {r.vendor}
                  </strong>
                  <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">{fromThem ? `${fromThem} ${fromThem === 1 ? 'reply' : 'replies'} from them` : 'Waiting for their reply'}</span>
                </span>
                <span aria-hidden>{open === r.id ? '▴' : '▾'}</span>
              </button>
              {open === r.id && (
                <div className="flex flex-col gap-2">
                  {r.message && <p className="m-0 text-[14px] whitespace-pre-line">{r.message}</p>}
                  <ol className="m-0 p-0 list-none flex flex-col gap-2">
                    {r.thread.map((m) => (
                      <li key={m.id} className={`max-w-[85%] py-2 px-3 rounded-[12px] text-[14px] whitespace-pre-line ${m.from === 'couple' ? 'self-end bg-[var(--adm-tint,#f3ecd6)]' : 'self-start bg-[#eef1e6]'}`}>
                        <span className="block text-[12px] text-[var(--adm-muted,#5b6a52)]">{m.from === 'couple' ? 'You' : r.vendor}</span>
                        {m.body}
                        <JoinMeeting body={m.body} />
                      </li>
                    ))}
                  </ol>
                  <label className="flex flex-col gap-1 text-[14px]">
                    Reply to {r.vendor}
                    <textarea rows={2} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} className={`${inputCls} resize-y`} />
                  </label>
                  {problem && (
                    <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
                      {problem}
                    </p>
                  )}
                  <Pill disabled={!draft.trim()} onClick={() => void reply(r)} className="self-start min-h-[44px]">
                    Send reply
                  </Pill>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
