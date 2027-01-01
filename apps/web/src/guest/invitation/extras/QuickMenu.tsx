import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { prefersLessMotion } from '../openings';

/**
 * Job 54 (Iris's spec), the quick menu: one tap to a section of the long invitation. Only the sections this guest
 * can see are linked (a switched-off section, or the wedding's for a guest invited only to the second event, isn't).
 * It shows once the envelope is open and the cover has mostly scrolled away, and docks: the invitation's scroll area
 * gives up the bar's room, so nothing is covered. A phone: a bar along the bottom; from 760px, a row along the top.
 * It changes nothing of the locked invitation: its own elements, and a few scoped rules while it shows.
 */

export type MenuKey = 'venue' | 'day' | 'stay' | 'questions' | 'rsvp';
interface Item {
  key: MenuKey;
  el: HTMLElement;
}

/** Where each link goes: the first of its sections that this guest can see. */
const TARGETS: Record<MenuKey, string[]> = {
  venue: ['section[data-screen-label="02 The Wedding"]', '[data-invite-extra="getting-there"]'],
  day: ['section[data-screen-label="03 Timeline"]'],
  stay: ['section[data-screen-label="08 Accommodation"]'],
  questions: ['section[data-screen-label="11 FAQ"]'],
  rsvp: ['#rsvp'],
};
/** A guest invited only to the second event: "The day" is that event's own section. */
const SOLO_DAY = 'section[data-screen-label^="05 "]';

/** On the page for this guest: neither it nor anything round it switched off (display: none). */
function shown(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) if (n.hidden || getComputedStyle(n).display === 'none') return false;
  return true;
}

/** The links for this guest, in order (the phone has no Questions: four fit). */
export function menuItems(scroller: HTMLElement, wide: boolean, solo: boolean): Item[] {
  const keys: MenuKey[] = wide ? ['venue', 'day', 'stay', 'questions', 'rsvp'] : ['venue', 'day', 'stay', 'rsvp'];
  const out: Item[] = [];
  for (const key of keys) {
    const sels = solo ? (key === 'day' ? [SOLO_DAY] : key === 'rsvp' ? TARGETS.rsvp : []) : TARGETS[key];
    const el = sels.map((s) => scroller.querySelector(s)).find(shown);
    if (el) out.push({ key, el });
  }
  return out;
}

const ICONS: Partial<Record<MenuKey, ReactNode>> = {
  venue: <path d="M10 18s-5.5-5.2-5.5-9.3a5.5 5.5 0 0 1 11 0C15.5 12.8 10 18 10 18Zm0-7.3a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />,
  day: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l2.6 1.6" />
    </>
  ),
  stay: <path d="M3 16V7.5L10 3l7 4.5V16M7.5 16v-4.5h5V16M2 16h16" />,
  questions: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M8 8a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M10 14h.01" />
    </>
  ),
};

const MQ = '(min-width: 760px)';

export function QuickMenu({
  label,
  names,
  phase,
  solo,
  vars,
}: {
  /** The words for each link and the menu's own name (editable in "Every word guests read"). */
  label: (k: MenuKey | 'nav', wide: boolean) => string;
  names: string;
  phase: number;
  solo: boolean;
  vars: Record<string, string>;
}) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(MQ).matches);
  const [items, setItems] = useState<Item[]>([]);
  const [visible, setVisible] = useState(false);
  const [active, setActive] = useState<MenuKey | null>(null);
  const [keyboard, setKeyboard] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.(MQ);
    if (!mq) return;
    const on = () => setWide(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  // Which sections this guest can see (re-read as the couple switches parts on and off in the live preview).
  const scan = useCallback(() => {
    const sc = document.getElementById('inv-scroll');
    if (!sc) return;
    const next = menuItems(sc, wide, solo);
    setItems((had) => (had.length === next.length && had.every((h, i) => h.key === next[i]!.key && h.el === next[i]!.el) ? had : next));
  }, [wide, solo]);

  useEffect(() => {
    scan();
    const sc = document.getElementById('inv-scroll');
    if (!sc) return;
    const mo = new MutationObserver(() => scan());
    mo.observe(sc, { subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'], childList: true });
    return () => mo.disconnect();
  }, [scan]);

  // Shown once the envelope is open and the cover's bottom is at or above the middle of the scroll area.
  useEffect(() => {
    const sc = document.getElementById('inv-scroll');
    if (!sc || phase < 3) {
      setVisible(false);
      return;
    }
    const cover = sc.querySelector<HTMLElement>('section[data-screen-label="01 Welcome"]');
    const tick = () => {
      const box = sc.getBoundingClientRect();
      const past = !shown(cover) || cover.getBoundingClientRect().bottom <= box.top + sc.clientHeight / 2;
      setVisible(past);
      // The section crossing the line a quarter of the way down is the one they're reading.
      const line = box.top + sc.clientHeight * 0.25;
      let now: MenuKey | null = null;
      for (const it of items) if (it.el.getBoundingClientRect().top <= line) now = it.key;
      setActive(now);
    };
    tick();
    sc.addEventListener('scroll', tick, { passive: true });
    window.addEventListener('resize', tick);
    return () => {
      sc.removeEventListener('scroll', tick);
      window.removeEventListener('resize', tick);
    };
  }, [phase, items]);

  // A phone's keyboard open (a text field in focus and the visible area much shorter): the bar steps aside.
  useEffect(() => {
    const vv = window.visualViewport;
    const field = () => {
      const a = document.activeElement;
      return !!a && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test((a as HTMLInputElement).type)));
    };
    const check = () => setKeyboard(field() && (!vv || vv.height < window.innerHeight - 120 || 'ontouchstart' in window));
    const later = () => setTimeout(check, 0);
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', later);
    vv?.addEventListener('resize', check);
    return () => {
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', later);
      vv?.removeEventListener('resize', check);
    };
  }, []);

  const on = visible && items.length > 0 && !(keyboard && !wide);

  // Docked on a computer: the scroll area starts below the row, so what they were reading stays where it was.
  // Kept on the scroll area itself (not this component), so it's moved once however often the menu is drawn
  // again, and put back if the menu goes.
  useLayoutEffect(() => {
    const sc = document.getElementById('inv-scroll');
    const want = on && wide;
    if (!sc || (sc.dataset.ieDocked === '1') === want) return;
    sc.dataset.ieDocked = want ? '1' : '';
    sc.scrollTop += want ? 56 : -56;
  }, [on, wide]);
  useLayoutEffect(
    () => () => {
      const sc = document.getElementById('inv-scroll');
      if (sc?.dataset.ieDocked !== '1') return;
      delete sc.dataset.ieDocked;
      sc.scrollTop -= 56;
    },
    [],
  );

  const go = (it: Item) => {
    const sc = document.getElementById('inv-scroll');
    if (!sc) return;
    const top = sc.scrollTop + it.el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 8;
    sc.scrollTo({ top, behavior: prefersLessMotion() ? 'auto' : 'smooth' });
    // Focus moves to the section (for a keyboard or screen reader), with no outline round the whole of it.
    const had = it.el.getAttribute('tabindex');
    if (had === null) it.el.setAttribute('tabindex', '-1');
    it.el.setAttribute('data-ie-focus', '');
    it.el.focus({ preventScroll: true });
    it.el.addEventListener(
      'blur',
      () => {
        if (had === null) it.el.removeAttribute('tabindex');
        it.el.removeAttribute('data-ie-focus');
      },
      { once: true },
    );
  };

  if (!items.length) return null;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return createPortal(
    <>
      {on && (
        <style>{`#inv-cue{display:none!important}
@media (max-width:759.98px){#inv-scroll{bottom:calc(64px + env(safe-area-inset-bottom))!important}[data-message-us],[data-welcome-banner]{bottom:calc(72px + env(safe-area-inset-bottom))!important}.dz button[style*="position: fixed"][style*="bottom: 16px"]{bottom:calc(80px + env(safe-area-inset-bottom))!important}}
@media (min-width:760px){#inv-scroll{top:56px!important}[data-party-link]{top:calc(70px + env(safe-area-inset-top))!important}}`}</style>
      )}
      <nav
        aria-label={label('nav', wide)}
        data-invite-extra="quick-menu"
        className={`ie-qm${on ? ' ie-on' : ''}${keyboard ? ' ie-kb' : ''}`}
        style={vars as CSSProperties}
        aria-hidden={on ? undefined : true}
        onClick={stop}
        onKeyDown={stop}
      >
        <div className="ie-qm-inner">
          {wide && <span className="ie-qm-names">{names}</span>}
          <ul className="ie-qm-list">
            {items.map((it) =>
              it.key === 'rsvp' ? (
                <li key={it.key} className="ie-qm-rsvp-wrap">
                  <button type="button" className="ie-qm-rsvp" aria-current={active === 'rsvp' ? 'location' : undefined} onClick={() => go(it)} tabIndex={on ? 0 : -1}>
                    {label('rsvp', wide)}
                  </button>
                </li>
              ) : (
                <li key={it.key}>
                  <button type="button" className="ie-qm-item" aria-current={active === it.key ? 'location' : undefined} onClick={() => go(it)} tabIndex={on ? 0 : -1}>
                    <svg className="ie-qm-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {ICONS[it.key]}
                    </svg>
                    {label(it.key, wide)}
                  </button>
                </li>
              ),
            )}
          </ul>
        </div>
      </nav>
    </>,
    document.body,
  );
}
