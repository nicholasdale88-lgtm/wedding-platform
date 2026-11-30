import { VENDOR_SEARCH } from '@wp/shared';
import { useEffect, useRef, useState } from 'react';
import { recsApi } from '../../lib/api';
import { H2, inputCls, Pill } from '../ui';

/**
 * Job 24 on Plan → Vendors: suggest a vendor who isn't listed (internal only: we never contact them), and recommend
 * a vendor who has you down as booked (only the count is ever shown; it never changes the order vendors appear in).
 */
export function SuggestSheet({ wid, category, onClose, onListed }: { wid: string; category: string; onClose: () => void; onListed: (l: { slug: string; name: string; category: string }) => void }) {
  const [f, setF] = useState({ name: '', category: category || '', website: '', email: '', note: '', company: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<'filed' | { slug: string; name: string; category: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.style.overflow = was;
    };
  }, [onClose]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      const r = await recsApi.suggest(wid, { ...f, website: f.website.trim(), email: f.email.trim() });
      setDone(r.listed ?? 'filed');
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-[45] flex flex-col justify-end min-[760px]:justify-center min-[760px]:items-center min-[760px]:p-6">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(51,64,47,.4)]" />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Suggest a vendor"
        className="relative w-full min-[760px]:max-w-[520px] max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-t-[22px] min-[760px]:rounded-[22px] bg-[var(--adm-bg,#f6f0e2)] text-[var(--adm-ink,#33402f)] px-4 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] flex flex-col gap-3 outline-none shadow-[0_-12px_32px_rgba(51,64,47,.25)]"
      >
        <span aria-hidden className="block mx-auto w-10 h-1 rounded-full bg-[var(--adm-line,#d8ceb6)] min-[760px]:hidden" />
        <div className="flex items-start justify-between gap-3">
          <H2>Suggest a vendor</H2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex-none w-11 h-11 rounded-full border border-[var(--adm-line,#c6b794)] bg-[var(--adm-card,#fbf8f0)] text-[20px] cursor-pointer">
            ×
          </button>
        </div>
        {done === 'filed' ? (
          <>
            <p className="m-0 text-[15px]">Thank you: it’s on our list. We don’t contact them from here.</p>
            <Pill kind="primary" onClick={onClose} className="self-stretch min-h-[48px]">
              Done
            </Pill>
          </>
        ) : done ? (
          <>
            <p className="m-0 text-[15px]">
              Good news: <strong>{done.name}</strong> is already listed.
            </p>
            <div className="flex flex-wrap gap-2">
              <a href={`/vendors/${encodeURIComponent(done.slug)}`} target="_blank" rel="noopener" className="inline-flex items-center min-h-[44px] px-4 text-[15px] !text-[var(--adm-ink,#33402f)]">
                Their page
              </a>
              <Pill kind="primary" onClick={() => onListed(done)} className="min-h-[44px]">
                Ask them for a quote
              </Pill>
            </div>
          </>
        ) : (
          <>
            <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">Love a vendor who isn’t here? Tell us. It goes on our list only: we never contact them from this.</p>
            <label className="flex flex-col gap-1 text-[14px]">
              Business name
              <input value={f.name} maxLength={100} onChange={set('name')} className={`${inputCls} min-h-[44px]`} />
            </label>
            <label className="flex flex-col gap-1 text-[14px]">
              What they do
              <select value={f.category} onChange={set('category')} className={`${inputCls} min-h-[44px]`}>
                <option value="">Choose…</option>
                {Object.entries(VENDOR_SEARCH).map(([k, c]) => (
                  <option key={k} value={k}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[14px]">
              Their website (if you know it)
              <input value={f.website} maxLength={300} placeholder="bloomco.com.au" onChange={set('website')} className={`${inputCls} min-h-[44px]`} />
            </label>
            <label className="flex flex-col gap-1 text-[14px]">
              Or their email
              <input type="email" value={f.email} maxLength={200} onChange={set('email')} className={`${inputCls} min-h-[44px]`} />
            </label>
            <label className="flex flex-col gap-1 text-[14px]">
              Why you love them (optional)
              <textarea rows={2} maxLength={500} value={f.note} onChange={set('note')} className={`${inputCls} resize-y`} />
            </label>
            <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={f.company} onChange={set('company')} name="company" className="absolute left-[-9999px] w-px h-px opacity-0" />
            {problem && (
              <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
                {problem}
              </p>
            )}
            <Pill kind="primary" disabled={busy || f.name.trim().length < 2 || !f.category} onClick={() => void send()} className="self-stretch min-h-[48px]">
              {busy ? 'Sending…' : 'Suggest them'}
            </Pill>
          </>
        )}
      </div>
    </div>
  );
}

/** Which listed vendors have this wedding down as booked, and which they recommend (one fetch per wedding, shared). */
const recsCache = new Map<string, Promise<{ booked: { id: string; slug: string }[]; recommended: string[] }>>();
const recsOf = (wid: string) => {
  if (!recsCache.has(wid)) recsCache.set(wid, recsApi.recommends(wid).catch(() => ({ booked: [], recommended: [] })));
  return recsCache.get(wid)!;
};

/** On a booked vendor's card: Recommend them (once they have you down as booked), or withdraw it. */
export function RecommendButton({ wid, listingId = '', slug = '' }: { wid: string; listingId?: string; slug?: string }) {
  const [state, setState] = useState<{ slug: string; on: boolean } | null>(null);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    void recsOf(wid).then((r) => {
      const b = r.booked.find((x) => x.id === listingId || x.slug === slug);
      if (live) setState(b ? { slug: b.slug, on: r.recommended.includes(b.id) } : null);
    });
    return () => {
      live = false;
    };
  }, [wid, listingId, slug]);
  if (!state) return null;
  const change = async (on: boolean) => {
    setProblem('');
    try {
      if (on) await recsApi.recommend(wid, state.slug, note.trim());
      else await recsApi.withdraw(wid, state.slug);
      recsCache.delete(wid);
      setState({ ...state, on });
      setAsking(false);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {state.on ? (
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <span>You recommend them ✓</span>
          <Pill onClick={() => void change(false)} className="min-h-[44px]">
            Withdraw
          </Pill>
        </div>
      ) : asking ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-[14px]">
            A short note (optional; kept by us, not shown)
            <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={`${inputCls} min-h-[44px]`} />
          </label>
          <div className="flex gap-2">
            <Pill kind="primary" onClick={() => void change(true)} className="min-h-[44px]">
              Recommend them
            </Pill>
            <Pill onClick={() => setAsking(false)} className="min-h-[44px]">
              Cancel
            </Pill>
          </div>
        </div>
      ) : (
        <Pill onClick={() => setAsking(true)} className="self-start min-h-[44px]">
          Recommend
        </Pill>
      )}
      {problem && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {problem}
        </p>
      )}
    </div>
  );
}
