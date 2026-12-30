import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { WAITLIST_CATEGORIES } from '@wp/shared';
import { TOKENS } from './tokens';

/**
 * The vendor band's button (send-22): vendor accounts are coming soon, so it opens a small waitlist form (business
 * name, email, what they do). Kept by the server (POST /api/site/vendor-waitlist); nothing is sent to them
 * automatically, no email and no text. A hidden box catches robots; the server limits how often one network can join.
 */
export function VendorWaitlist({ gold, plum, cream }: { gold: string; plum: string; cream: string }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => setOpen(true)}
        className="self-stretch sm:self-start mt-1 h-[52px] px-8 rounded-full border-[1.5px] bg-transparent text-[16px] font-semibold cursor-pointer"
        style={{ borderColor: gold, color: cream }}
      >
        Join the vendor waitlist
      </button>
      {open && (
        <WaitlistDialog
          plum={plum}
          onClose={() => {
            setOpen(false);
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}

function WaitlistDialog({ plum, onClose }: { plum: string; onClose: () => void }) {
  const title = useId();
  const box = useRef<HTMLDivElement>(null);
  const [f, setF] = useState({ business: '', email: '', category: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input, select, button')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      // Focus stays inside while it's open.
      if (e.key === 'Tab' && box.current) {
        const all = [...box.current.querySelectorAll<HTMLElement>('a[href], button, input:not([tabindex="-1"]), select')];
        const first = all[0];
        const last = all[all.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setProblem('');
    setBusy(true);
    try {
      const r = await fetch('/api/site/vendor-waitlist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
      if (r.ok) setDone(true);
      else setProblem(((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? 'That didn’t go through. Please try again.');
    } catch {
      setProblem('That didn’t go through. Check your connection and try again.');
    }
    setBusy(false);
  };
  const field = 'block w-full min-w-0 h-[48px] px-4 rounded-[12px] border border-[#e6d3c8] bg-[#fffdf8] text-[16px] text-[#2e2430] focus:outline-none focus:border-[#a8834a]';
  const label = 'flex flex-col gap-[6px] text-[14px] font-medium';
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-6 bg-[rgba(30,20,28,.55)]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={title} className="relative w-full sm:max-w-[460px] max-h-[100dvh] overflow-y-auto rounded-t-[22px] sm:rounded-[22px] p-6 sm:p-8 bg-[#fffcf8]" style={{ color: TOKENS.ink }}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-2 right-2 w-[44px] h-[44px] rounded-full border-0 bg-transparent text-[24px] leading-none cursor-pointer" style={{ color: TOKENS.ink }}>
          ×
        </button>
        <span className="inline-block px-2 py-[1px] rounded-full text-[11px] font-semibold tracking-[.08em] uppercase" style={{ background: '#e2c48e', color: '#2e1d28' }}>
          Coming soon
        </span>
        <h2 id={title} className="m-0 mt-2 text-[30px] leading-[1.15] font-light" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>
          Vendor accounts are coming soon
        </h2>
        {done ? (
          <div className="mt-3 flex flex-col gap-4">
            <p role="status" className="m-0 text-[16px] leading-[1.55]">
              Thanks, you’re on the list. We’ll be in touch when vendor accounts open.
            </p>
            <button type="button" onClick={onClose} className="h-[48px] rounded-full border-0 text-[16px] font-semibold cursor-pointer" style={{ background: plum, color: '#fbf1e8' }}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="mt-3 flex flex-col gap-4" aria-label="Join the vendor waitlist">
            <p className="m-0 text-[15px] leading-[1.55]" style={{ color: TOKENS.muted }}>
              Leave your details and we’ll let you know when you can list your business. Vendors never pay.
            </p>
            <label className={label}>
              Business name
              <input required minLength={2} maxLength={120} value={f.business} onChange={(e) => setF({ ...f, business: e.target.value })} autoComplete="organization" className={field} />
            </label>
            <label className={label}>
              Email
              <input required type="email" maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" className={field} />
            </label>
            <label className={label}>
              What you do
              <select required value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={field}>
                <option value="">Choose one</option>
                {WAITLIST_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            {/* Left empty by people (hidden); robots fill it in. */}
            <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} name="website" className="absolute left-[-9999px] w-px h-px opacity-0" />
            {/* The privacy clause (send-22): what it's for, nothing sent automatically, and the policy. */}
            <p className="m-0 text-[13px] leading-[1.55]" style={{ color: TOKENS.muted }}>
              We keep these details only to tell you when vendor accounts open. Nothing is sent to you automatically, and you can ask us to remove them at any time. See our{' '}
              <Link to="/privacy" className="inline-block py-[13px] -my-[13px]" style={{ color: TOKENS.ink }}>
                Privacy Policy
              </Link>
              .
            </p>
            {problem && (
              <p role="alert" className="m-0 p-3 rounded-[12px] text-[15px] text-[#7a4a37] bg-[#f8e3dd]">
                {problem}
              </p>
            )}
            <button type="submit" disabled={busy} className="h-[52px] rounded-full border-0 text-[16px] font-semibold cursor-pointer disabled:opacity-60" style={{ background: plum, color: '#fbf1e8' }}>
              {busy ? 'Joining…' : 'Join the waitlist'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
