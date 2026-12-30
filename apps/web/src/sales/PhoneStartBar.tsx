import { useEffect, useState, type ReactNode } from 'react';
import { MobileMenu, type MenuLink } from './MobileMenu';

/**
 * A phone's one bar along the bottom of the public pages (send-11 Job 28, send-15): Menu (the sheet that rises
 * from the bottom) and the page's one main button (Start your wedding on the front page, Book your free trial on
 * /try), with the price when there is one. It steps aside while the page's own form (`formId`) is well on screen, and
 * the page leaves room for it (PHONE_BAR_PAD). From 760px the header's links do this instead.
 */
export const PHONE_BAR_PAD = 'pb-[calc(68px+env(safe-area-inset-bottom))] min-[760px]:pb-0';

export function PhoneStartBar({ cta, formId, price, menu, title, ink, paper }: { cta: { label: string; href: string }; formId: string; price?: string; menu: MenuLink[]; title: ReactNode; ink: string; paper: string }) {
  const [formIn, setFormIn] = useState(false);
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!form || typeof IntersectionObserver === 'undefined') return;
    // "On screen": the form has come up into the top 30% of the screen (scrolled to). Only part of it showing lower
    // down, as on /try's first screen, still leaves the bar, so Menu is always in reach.
    const io = new IntersectionObserver((seen) => setFormIn(seen.some((e) => e.isIntersecting)), { rootMargin: '0px 0px -70% 0px' });
    io.observe(form);
    return () => io.disconnect();
  }, [formId]);
  // send-21: it also steps aside whenever it would cover one of the form's fields (one in the bottom 96px of the
  // screen, where the bar sits) or while a field has the focus, so it never covers a field or the opt-in.
  // Sentinel (send-24 item 11): on the first screen too (it used to stay there, over /try's date and opt-in);
  // the page's header keeps a way back.
  const [overField, setOverField] = useState(false);
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!form || typeof IntersectionObserver === 'undefined') return;
    const fields = [...form.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([aria-hidden="true"]), select, textarea, button[type="submit"]')].map((el) => el.closest('label') ?? el);
    let io: IntersectionObserver | null = null;
    const under = new Set<Element>();
    const watch = () => {
      io?.disconnect();
      under.clear();
      io = new IntersectionObserver(
        (seen) => {
          for (const e of seen) {
            if (e.isIntersecting) under.add(e.target);
            else under.delete(e.target);
          }
          setOverField(under.size > 0 || form.contains(document.activeElement));
        },
        { rootMargin: `-${Math.max(0, window.innerHeight - 96)}px 0px 0px 0px` },
      );
      for (const f of fields) io.observe(f);
    };
    watch();
    const focus = () => setOverField(under.size > 0 || form.contains(document.activeElement));
    window.addEventListener('resize', watch);
    window.addEventListener('scroll', focus, { passive: true });
    form.addEventListener('focusin', focus);
    form.addEventListener('focusout', () => setTimeout(focus, 0));
    return () => {
      io?.disconnect();
      window.removeEventListener('resize', watch);
      window.removeEventListener('scroll', focus);
      form.removeEventListener('focusin', focus);
    };
  }, [formId]);
  // A class that sets display would beat the hidden attribute, so the bar is simply not drawn while the form shows.
  if (formIn || overField) return null;
  return (
    <div
      role="region"
      aria-label={cta.label}
      className="min-[760px]:hidden fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 px-3 pt-2 pb-[calc(8px+env(safe-area-inset-bottom))] border-t border-[#ecdcd3] shadow-[0_-8px_24px_rgba(46,36,48,.12)]"
      style={{ background: 'rgba(255,250,245,.97)' }}
    >
      <MobileMenu compact links={menu} ink={ink} paper={paper} title={title} />
      {price && (
        <span className="text-[13px] leading-tight min-w-0" style={{ color: ink, opacity: 0.8 }}>
          <strong className="block text-[16px]" style={{ opacity: 1 }}>
            {price}
          </strong>
          paid once
        </span>
      )}
      <a href={cta.href} className="ml-auto inline-flex items-center justify-center min-h-[48px] px-5 rounded-full no-underline text-[15px] font-semibold whitespace-nowrap" style={{ background: ink, color: '#fbf1e8' }}>
        {cta.label}
      </a>
    </div>
  );
}
