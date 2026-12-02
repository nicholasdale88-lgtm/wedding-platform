import { useOneBar } from './chrome';
/**
 * Admin building blocks. Every value is copied from design/RSVP Admin.dc.html (DESIGN_LOCK):
 * eyebrows 11px/600/.22em, Cormorant headings, pill buttons, status pills, ruled sections, drawer, toast.
 *
 * Colours that follow the section you're in come from the shell's theme tokens (Shell themeVars):
 * --adm-ink (headings), --adm-accent and --adm-accent-deep (primary buttons, selected tabs and chips),
 * --adm-soft and --adm-bg; and, set only in the second event, --adm-text, --adm-muted, --adm-card, --adm-tint and
 * --adm-line (each falls back to the sage palette). The second event is blue, so everything in its section turns blue together.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

const INK = 'text-[var(--adm-ink,#33402f)]';

export const Eyebrow = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`text-[11px] font-semibold tracking-[.22em] uppercase text-[var(--adm-gold,var(--adm-muted,#5b6a52))] ${className}`}>{children}</div>
);

export const H2 = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <h2 className={`m-0 font-display font-medium text-[26px] ${INK} ${className}`}>{children}</h2>
);

/** A screen's title block: eyebrow (where you are), the heading, an optional line under it, and actions on the right. */
export function PageHeader({ eyebrow, title, sub, actions }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  // The new menu (build-specs-07) names the page and the event already: no "THE WEDDING · …" label.
  const oneBar = useOneBar();
  return (
    <header className="flex justify-between items-end gap-4 flex-wrap">
      <div className="flex flex-col gap-[10px] min-w-0">
        {eyebrow && !oneBar && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className={`m-0 font-display font-medium text-[clamp(32px,8vw,44px)] leading-[1.06] [text-wrap:balance] ${INK}`}>{title}</h1>
        <span aria-hidden className="flex items-center gap-2 text-[var(--adm-gold,#b9a07a)]"><span className="w-10 h-px bg-current" /><span className="w-[5px] h-[5px] rotate-45 bg-current" /><span className="w-10 h-px bg-current" /></span>
        {sub && <p className="m-0 max-w-[620px] text-[15px] text-[var(--adm-muted,#5b6a52)]">{sub}</p>}
      </div>
      {actions && <div className="flex gap-2 flex-wrap items-center">{actions}</div>}
    </header>
  );
}

type Kind = 'primary' | 'secondary' | 'dashed' | 'outline' | 'danger';
const PILL: Record<Kind, string> = {
  primary: 'border border-[var(--adm-accent,#5d6b47)] bg-[var(--adm-accent,#5d6b47)] text-[#fbf8f2] font-medium hover:bg-[var(--adm-accent-deep,#46543a)]',
  secondary: 'border border-[var(--adm-line,#c6b794)] bg-transparent font-medium hover:bg-[var(--adm-tint,#efe7d3)]',
  dashed: 'border border-dashed border-[#8a9670] bg-transparent hover:bg-[var(--adm-tint,#efe7d3)]',
  outline: 'border border-[var(--adm-ink,#33402f)] bg-transparent font-medium whitespace-nowrap hover:bg-[var(--adm-ink,#33402f)] hover:text-[#f3ecd6]',
  danger: 'border border-[#a4553c] bg-transparent text-[#8a3f2a] font-medium hover:bg-[#a4553c] hover:text-[#fbf8f2]',
};
const SIZE: Record<Kind, string> = {
  primary: 'py-[10px] px-[18px] text-[14px]',
  secondary: 'py-[10px] px-[18px] text-[14px]',
  dashed: 'py-[7px] px-[14px] text-[13px]',
  outline: 'py-2 px-[14px] text-[13px]',
  danger: 'py-2 px-[14px] text-[13px]',
};
/** Pill button. size="sm" is the compact one for rows and toolbars; disabled shows not-allowed (aria-busy shows wait). */
export function Pill({ kind = 'secondary', size, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; size?: 'sm' }) {
  return (
    <button
      type="button"
      {...props}
      className={`relative rounded-full cursor-pointer before:content-[''] before:absolute before:inset-x-0 before:-inset-y-[6px] disabled:opacity-60 disabled:cursor-not-allowed aria-busy:cursor-wait ${PILL[kind]} ${size === 'sm' ? 'py-[5px] px-3 text-[12px] min-h-[40px] sm:min-h-0' : SIZE[kind]} inline-flex items-center justify-center gap-1 ${className}`}
    />
  );
}

/** One row of underlined tabs (Guest planning, Setup pages…): each is a button or a link the caller renders. */
export function Tabs<K extends string>({ label, items, value, onChange }: { label: string; items: readonly { key: K; label: ReactNode }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="tablist" aria-label={label} className={subNavCls}>
      {items.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={t.key === value} onClick={() => onChange(t.key)} className={tabCls(t.key === value)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
/**
 * Every page's own menu looks like the Wedding party's: pills in a soft rounded bar, the page you're on
 * filled. On a phone the bar scrolls sideways; wider, it wraps. `subNavCls` is the bar, `tabCls` each pill.
 */
export const subNavCls = 'flex gap-1 overflow-x-auto [scrollbar-width:none] p-1 rounded-[22px] bg-[var(--adm-tint,#efe7d3)] self-start max-w-full min-[760px]:flex-wrap';
export const tabCls = (on: boolean) =>
  `relative flex-none whitespace-nowrap py-[7px] px-4 max-[759px]:min-h-[44px] max-[759px]:inline-flex max-[759px]:items-center rounded-full before:content-[''] before:absolute before:inset-x-0 before:-inset-y-[4px] border-0 text-[14px] no-underline cursor-pointer ${
    on ? 'bg-[var(--adm-ink,#33402f)] !text-[#f3ecd6] font-medium' : 'bg-transparent !text-[var(--adm-ink,#33402f)] hover:bg-[var(--adm-line,#e2d7bc)]'
  }`;

/** Filter chips: one choice from a few (quick filters, the photo album's people, the device preview…). */
export function Chips<K extends string>({ label, items, value, onChange }: { label: string; items: readonly { key: K; label: ReactNode }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 flex-wrap">
      {items.map((c) => (
        <button key={c.key} type="button" aria-pressed={c.key === value} onClick={() => onChange(c.key)} className={chipCls(c.key === value)}>
          {c.label}
        </button>
      ))}
    </div>
  );
}
export const chipCls = (on: boolean) =>
  `relative flex-none py-[6px] px-3 min-h-[40px] sm:min-h-0 rounded-full before:content-[''] before:absolute before:inset-x-0 before:-inset-y-[6px] border text-[13px] cursor-pointer whitespace-nowrap ${
    on ? 'bg-[var(--adm-accent,#5d6b47)] border-[var(--adm-accent,#5d6b47)] text-[#fbf8f2]' : 'bg-transparent border-[var(--adm-line,#c6b794)] text-[var(--adm-text,#33402f)] hover:bg-[var(--adm-tint,#efe7d3)]'
  }`;

/**
 * Unsaved edits: Discard and Save in a bar that stays at the bottom of the screen while you scroll
 * (above the phone's bottom tab bar), with its own background so it never sits over text unreadably.
 */
export function SaveBar({ onDiscard, onSave, busy, label = 'Save changes', note = 'You have changes that are not saved.' }: { onDiscard: () => void; onSave: () => void; busy?: boolean; label?: string; note?: string }) {
  return (
    <div className="sticky bottom-[calc(12px+env(safe-area-inset-bottom))] min-[760px]:bottom-4 z-[12] flex items-center justify-between gap-3 flex-wrap py-3 px-4 rounded-[14px] border border-[var(--adm-line,#d3c6a4)] bg-[var(--adm-card,#fbf8f2)] shadow-[0_8px_24px_rgba(51,64,47,.16)]">
      <span className="text-[14px] text-[var(--adm-muted,#5b6a52)]">{note}</span>
      <span className="flex gap-2">
        <Pill onClick={onDiscard} disabled={busy}>
          Discard
        </Pill>
        <Pill kind="primary" onClick={onSave} disabled={busy}>
          {label}
        </Pill>
      </span>
    </div>
  );
}

/** A section you open when you need it (settings set once, a long dashboard): a full-width row with a title. */
export function Disclosure({ title, sub, defaultOpen = false, children }: { title: string; sub?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
        className="flex items-center justify-between gap-3 py-3 px-4 min-h-[52px] rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] text-left cursor-pointer hover:bg-[var(--adm-tint,#f3ecd6)]"
      >
        <span className="font-display text-[22px] leading-tight">{title}</span>
        <span className="text-[13px] text-[var(--adm-muted,#5b6a52)] text-right">
          {open ? 'Hide' : sub} <span aria-hidden>{open ? '▴' : '▾'}</span>
        </span>
      </button>
      {open && children}
    </section>
  );
}

/** While a screen's data loads: keeps the space and tells screen readers. */
export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div aria-busy="true" className="min-h-[40vh] text-[14px] text-[var(--adm-muted,#5b6a52)]">
    <span className="sr-only">{label}</span>
  </div>
);

/** A load that failed: what went wrong and a way to try again. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 py-4">
      <p className="m-0 text-[15px] text-[#8a3f2a]">{message || 'Something went wrong.'}</p>
      {onRetry && (
        <Pill size="sm" onClick={onRetry}>
          Try again
        </Pill>
      )}
    </div>
  );
}

/** Nothing here yet: a short line in the design's italic, and what to do next. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-5 border-t border-[var(--adm-line,#e2d7bc)]">
      <p className="m-0 font-display text-[22px] italic">{children}</p>
      {action}
    </div>
  );
}

/** Reply status pill: Attending / Declined / Awaiting / Not invited (design pill()). */
export function replyPill(invited: boolean, attending: boolean | null | undefined): { text: string; bg: string; fg: string } {
  if (!invited) return { text: 'Not invited', bg: 'transparent', fg: '#7a7466' };
  if (attending === true) return { text: 'Attending', bg: '#dfe5cc', fg: '#3d4a2f' };
  if (attending === false) return { text: 'Declined', bg: '#f1e1d6', fg: '#7a4a37' };
  return { text: 'Awaiting', bg: '#f1e7c9', fg: '#5e5130' };
}
export function StatusPill({ invited, attending }: { invited: boolean; attending: boolean | null | undefined }) {
  const p = replyPill(invited, attending);
  return (
    <span className="justify-self-start py-[3px] px-[9px] rounded-full text-[12px] font-medium whitespace-nowrap" style={{ background: p.bg, color: p.fg }}>
      {p.text}
    </span>
  );
}

// 16px on phones: iPhones zoom the page into any smaller box you tap.
export const inputCls = 'py-[10px] px-3 border border-[var(--adm-line,#d3c6a4)] rounded-[10px] bg-[var(--adm-card,#fbf8f2)] text-[16px] sm:text-[15px] text-[var(--adm-text,#33402f)]';
export const Label = ({ text, children, className = '' }: { text: ReactNode; children: ReactNode; className?: string }) => (
  <label className={`flex flex-col gap-[5px] text-[13px] text-[var(--adm-muted,#5b6a52)] ${className}`}>
    {text}
    {children}
  </label>
);

// ---------------------------------------------------------------- toast

interface ToastAction {
  label: string;
  run: () => void;
}
type ShowToast = (text: string, action?: ToastAction) => void;
const ToastCtx = createContext<ShowToast>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; action?: ToastAction } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const show = useCallback<ShowToast>((text, action) => {
    clearTimeout(timer.current);
    setToast({ text, action });
    // Undo stays up for 10 seconds (docs/10 §4); plain messages for 2.6.
    timer.current = setTimeout(() => setToast(null), action ? 10_000 : 2600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div role="status" className="fixed left-1/2 bottom-[calc(20px+env(safe-area-inset-bottom))] max-[759px]:bottom-[calc(84px+env(safe-area-inset-bottom))] -translate-x-1/2 z-40 w-max max-w-[calc(100vw-32px)] py-3 px-5 rounded-[22px] bg-[var(--adm-text,#33402f)] text-[#f3ecd6] text-[14px] shadow-[0_8px_24px_rgba(51,64,47,.25)] flex items-center gap-4">
          {toast.text}
          {toast.action && (
            <button
              onClick={() => {
                toast.action!.run();
                setToast(null);
              }}
              className="p-0 border-0 bg-transparent text-[#f3ecd6] font-semibold underline cursor-pointer"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- drawer

/** Right-side drawer, 480px, dimmed backdrop; Escape and backdrop close it. */
export function Drawer({ onClose, label, children }: { onClose: () => void; label: string; children: ReactNode }) {
  // Set up once while it's open (not again on every change inside it, which made the page behind jump).
  const close = useRef(onClose);
  close.current = onClose;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Leave the field first, so what was typed in it saves (fields save when you leave them).
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      close.current();
    };
    document.addEventListener('keydown', onKey);
    // iPhone: with the keyboard up, Safari slides the page up under it, which left the top of the panel
    // above the screen where it couldn't be scrolled back to. The panel follows the part of the screen
    // you can actually see instead, so it always scrolls from its top to its bottom.
    const vv = window.visualViewport;
    const fit = () => {
      const el = box.current;
      if (!el || !vv) return;
      el.style.top = `${vv.offsetTop}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = 'auto';
    };
    fit();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    // iPhone: tapping a choice while typing in a box first closes the keyboard; the panel moves as it closes
    // and the tap was lost, so every choice needed two taps. A tap that started on a button while typing, and
    // didn't scroll, is carried out if the browser dropped it.
    let tap: { el: HTMLElement; x: number; y: number } | null = null;
    let clicked = false;
    const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input:not([type=checkbox]):not([type=radio]), textarea');
    const onDown = (e: PointerEvent) => {
      // Never a menu, a box or anything holding one: those open themselves (a second tap would shut them).
      const t = e.target instanceof Element ? e.target : null;
      const hit = t && !t.closest('select, option, input, textarea') ? (t.closest('button, [role=button], label, a[href]') as HTMLElement | null) : null;
      const el = hit && !hit.querySelector('select, input:not([type=checkbox]):not([type=radio]), textarea') ? hit : null;
      tap = el && box.current?.contains(el) && typing() ? { el, x: e.clientX, y: e.clientY } : null;
      clicked = false;
    };
    const onClick = () => {
      clicked = true;
    };
    const onUp = (e: PointerEvent) => {
      const t = tap;
      tap = null;
      if (!t || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) return;
      window.setTimeout(() => {
        if (!clicked && t.el.isConnected && !(t.el as HTMLButtonElement).disabled) t.el.click();
      }, 350);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('click', onClick, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('click', onClick, true);
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <>
    {/* Phones: a solid sheet under the panel, so the list behind never shows through while the keyboard moves. */}
    {/* Above the phone's tab bar and action bar (z 30 and 29), so nothing sits over the panel (send-18). */}
    <div aria-hidden className="sm:hidden fixed inset-0 z-[36] bg-[var(--adm-card,#f6f0e2)]" />
    <div ref={box} className="fixed inset-0 z-[36] flex justify-end">
      <div onClick={onClose} className="yl-backdrop absolute inset-0 bg-[rgba(51,64,47,.32)]" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="yl-drawer relative w-[min(480px,100%)] h-full overflow-y-auto overscroll-contain bg-[var(--adm-card,#f6f0e2)] shadow-[-12px_0_40px_rgba(51,64,47,.18)] pt-[max(20px,env(safe-area-inset-top))] sm:pt-[26px] px-[18px] sm:px-[26px] pb-[calc(40px+env(safe-area-inset-bottom))] flex flex-col gap-6"
      >
        {children}
      </aside>
    </div>
    </>
  );
}

export function useMedia(query: string): boolean {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  const [match, setMatch] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

/**
 * Keeps a screen current without reloading: runs `refresh` every `ms` while the page is visible, and
 * straight away when you come back to it (new RSVPs, replies and photos appear by themselves).
 */
/** Every 2 minutes while the page is in view, and when you come back to it (each refresh reads the database). */
export function useAutoRefresh(refresh: () => unknown, ms = 120_000, enabled = true) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    const run = () => {
      if (document.visibilityState === 'visible') void latest.current();
    };
    const timer = setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [ms, enabled]);
}

/**
 * A roll-up: one setting (or a step of a setup) that shows what's set now, and opens on Change. Steps
 * get their number; `start` opens it to begin with (a step still to do). `verbs` swaps Change/Done for a
 * step that's read through rather than set (Open/Close, like the other setup steps).
 */
export function Rollup({ title, now, step, start = false, verbs = ['Change', 'Done'], children }: { title: string; now: string; step?: number; start?: boolean; verbs?: [string, string]; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="rounded-[12px] border border-[var(--adm-line,#e2d7bc)] bg-white">
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="w-full flex justify-between items-center gap-3 py-3 px-4 border-0 bg-transparent text-left cursor-pointer text-[var(--adm-text,#33402f)]">
        <span className="flex items-center gap-3 min-w-0">
          {step !== undefined && <span className="w-[26px] h-[26px] rounded-full bg-[var(--adm-text,#33402f)] text-[#f3ecd6] text-[13px] font-semibold flex items-center justify-center shrink-0">{step}</span>}
          <span className="flex flex-col min-w-0">
            <span className="text-[15px] font-semibold">{title}</span>
            <span className="text-[13px] text-[var(--adm-muted,#5b6a52)] truncate">{now}</span>
          </span>
        </span>
        <span className="text-[13px] underline shrink-0">{open ? verbs[1] : verbs[0]}</span>
      </button>
      {open && <div className="flex flex-col gap-[14px] px-4 pb-4">{children}</div>}
    </div>
  );
}
