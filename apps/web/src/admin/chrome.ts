import { createContext, useContext, useEffect, useState } from 'react';

/**
 * build-specs-07 (Jobs 48 to 50): whether this wedding shows the new couple menu (`oneBarNav`). Pages read it
 * to drop what the new chrome already says (the "THE WEDDING · …" label) and to raise the guest row to 44px.
 */
export const OneBarCtx = createContext(false);
export const useOneBar = () => useContext(OneBarCtx);

/** A field that brings up a phone's keyboard. */
const typing = (el: Element | null) =>
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLElement && el.isContentEditable) ||
  (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden'].includes(el.type));

/**
 * The phone's keyboard is out: a field that types has the focus and the visible screen has shrunk (by more
 * than a toolbar). Then the bottom bar steps aside and the title bar stays put (Job 48, item 8).
 */
export function useKeyboardOpen(on: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!on) return;
    const vv = window.visualViewport;
    const check = () => setOpen(typing(document.activeElement) && !!vv && vv.height < window.innerHeight - 120);
    const later = () => setTimeout(check, 50);
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    vv?.addEventListener('resize', check);
    return () => {
      document.removeEventListener('focusin', later);
      document.removeEventListener('focusout', later);
      vv?.removeEventListener('resize', check);
      setOpen(false);
    };
  }, [on]);
  return open;
}

/** The title bar hides as the page scrolls down (past a small threshold) and returns as soon as it scrolls up. */
export function useHideOnScroll(on: boolean) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!on) {
      setHidden(false);
      return;
    }
    let last = window.scrollY;
    const scroll = () => {
      const y = window.scrollY;
      if (y <= 0) setHidden(false);
      else if (y > last + 12 && y > 16) setHidden(true);
      else if (y < last - 4) setHidden(false);
      last = y;
    };
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, [on]);
  return on && hidden;
}

/** What each page is called in the title (the same words on a phone and a computer). */
export const PAGE_TITLE: Record<string, string> = {
  overview: 'Home',
  guests: 'Guest list',
  dietary: 'Meals & allergies',
  seating: 'Seating',
  pages: 'Invitation',
  planner: 'Plan',
  settings: 'Settings',
  help: 'Help',
  messages: 'Messages',
  texts: 'Texts',
  photos: 'Photos',
  party: 'Wedding party',
  day: 'Party checklist',
  rehearsal: 'Rehearsal',
  events: 'Events',
  look: 'Colours',
};
