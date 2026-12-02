import { useEffect, type CSSProperties, type ReactNode } from 'react';

/** While a bar is showing (`on`), anything scrolled into view (a tab, a link to a part of the page) stops above it. */
export function useTabBarScrollPadding(on: boolean, extra = 0) {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    const was = root.style.scrollPaddingBottom;
    // The bars as measured (useBottomBars), or at least the tab bar and any action bar.
    root.style.scrollPaddingBottom = `max(calc(var(--yl-bottom-bars, 0px) + 16px), calc(${TAB_BAR_H + extra + 16}px + env(safe-area-inset-bottom)))`;
    return () => {
      root.style.scrollPaddingBottom = was;
    };
  }, [on, extra]);
}

/**
 * The phone's tab bar (send-11, Jobs 26 and 28): five places along the bottom, in reach of a thumb. The same
 * bar for the couple's admin and the vendor's account. It is 56px tall plus the phone's safe area (the home
 * bar), and every tab is the full 56px (a 44px tap or more). Pages sit clear of it: their bottom padding is
 * TAB_BAR_PAD or more, and `useTabBarScrollPadding` keeps anything scrolled into view above it.
 */
export const TAB_BAR_H = 56;
/** The bar's height including the safe area, for a page's bottom padding or a floating button's offset. */
export const TAB_BAR_PAD = `calc(${TAB_BAR_H}px + env(safe-area-inset-bottom))`;

export interface Tab {
  key: string;
  label: string;
  /** The icon's drawing: paths on a 24 by 24 grid, stroked in the text colour. */
  icon: ReactNode;
  on: boolean;
  /** A count waiting there (unread messages, new enquiries): a small dot with the number. */
  badge?: number;
  onClick: () => void;
  /** More opens a sheet (a dialog), so it says so. */
  opens?: { expanded: boolean };
}

export function BottomTabBar({ label, tabs, colours, className = '' }: { label: string; tabs: Tab[]; colours: { bg: string; line: string; on: string; off: string; badge?: string }; className?: string }) {
  const style: CSSProperties = {
    gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`,
    background: colours.bg,
    paddingBottom: 'env(safe-area-inset-bottom)',
    // The line along its top is a shadow, so the bar is exactly 56px (a border would make it 57).
    boxShadow: `inset 0 1px 0 ${colours.line}, 0 -4px 18px rgba(0,0,0,.08)`,
  };
  return (
    <nav aria-label={label} data-tab-bar className={`fixed bottom-0 inset-x-0 z-30 grid print:hidden ${className}`} style={style}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-current={t.on ? 'page' : undefined}
          aria-haspopup={t.opens ? 'dialog' : undefined}
          aria-expanded={t.opens ? t.opens.expanded : undefined}
          onClick={t.onClick}
          className="relative flex flex-col items-center justify-center gap-[2px] h-[56px] min-w-[44px] px-1 border-0 bg-transparent cursor-pointer text-[11px] leading-[1.2]"
          style={{ color: t.on ? colours.on : colours.off, fontWeight: t.on ? 600 : 400 }}
        >
          <span aria-hidden className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-8 rounded-b-full" style={{ background: t.on ? colours.on : 'transparent' }} />
          <svg aria-hidden viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="flex-none">
            {t.icon}
          </svg>
          <span className="max-w-full truncate">{t.label}</span>
          {!!t.badge && t.badge > 0 && (
            <span className="absolute top-[5px] left-[calc(50%+6px)] min-w-[18px] h-[18px] px-[5px] rounded-full inline-flex items-center justify-center text-[10px] font-semibold" style={{ background: colours.badge ?? '#c0553f', color: '#fff' }}>
              {t.badge > 99 ? '99+' : t.badge}
              <span className="sr-only"> waiting</span>
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}

/**
 * send-21: one rule for every phone page with bars fixed along the bottom (the tab bar, a page's action bar, a
 * sample's bar): the page's bottom padding is the height they take up together, safe area included, measured as
 * they are (a bar that wraps onto two lines counts as two). Written to --yl-bottom-bars on the page's root, and
 * kept current as bars come, go or change size. Pages pad with `var(--yl-bottom-bars)` plus a little air.
 */
export function useBottomBars(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    let frame = 0;
    const measure = () => {
      frame = 0;
      let taken = 0;
      for (const el of document.querySelectorAll<HTMLElement>('[data-tab-bar], [data-phone-actions], [data-bottom-bar]')) {
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        // Anchored to the bottom (its foot within a bar's height of the screen's): everything from its top down.
        if (r.height && r.bottom >= window.innerHeight - 160) taken = Math.max(taken, window.innerHeight - r.top);
      }
      root.style.setProperty('--yl-bottom-bars', `${Math.ceil(taken)}px`);
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const mo = new MutationObserver(soon);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    window.addEventListener('resize', soon);
    return () => {
      mo.disconnect();
      window.removeEventListener('resize', soon);
      if (frame) cancelAnimationFrame(frame);
      root.style.removeProperty('--yl-bottom-bars');
    };
  }, [on]);
}
/** A page's bottom padding on a phone: every fixed bottom bar (measured), the safe area and 24px of air. */
export const bottomBarsPad = (atLeast: number) => `max(calc(var(--yl-bottom-bars, 0px) + 24px), calc(${atLeast}px + env(safe-area-inset-bottom)))`;
