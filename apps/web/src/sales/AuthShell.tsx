import '@fontsource/cormorant-garamond/300.css';
import '@fontsource/cormorant-garamond/300-italic.css';
import '@fontsource/cormorant-garamond/400.css';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Wordmark } from './Art';
import { BRAND } from './brand';
import { TOKENS } from './tokens';

/**
 * Sign-in and join screens in the front page's own look (Nick, 31 Dec: "Login needs to match sales page"; login-01):
 * the sales page's plum header with the cream wordmark (cream on solid plum is 12.4:1, the gold "Yes" 8.2:1, well past the
 * 4.5:1 the header fix asked for), its paper, an ivory card, the Cormorant heading, the gold eyebrow, and its plum
 * pill button. Used by the couple's sign-in, Forgot your passcode, Set a new passcode, a helper's join link, and a
 * vendor's sign-in and join. Only the look: every field, label, message and step stays as it was.
 */
const INK = TOKENS.ink;
const PLUM = '#3d2634';
const PAPER = TOKENS.paper;
const IVORY = TOKENS.paperBright;
const SOFT = TOKENS.muted;
export const AUTH = {
  serif: "'Cormorant Garamond', Georgia, serif",
  sans: "'DM Sans Variable', 'DM Sans', system-ui, sans-serif",
  ink: INK,
  soft: SOFT,
  plum: PLUM,
  /**
   * A text field: 48px or more, 16px text (no zoom on an iPhone). Sentinel, 1 Jan: the placeholder reads at 5.3:1
   * on white (was #8a8478, 3.7:1) and the border at 3.5:1 (was #dccbbf).
   */
  field: 'w-full min-h-[48px] py-3 px-4 rounded-[12px] border border-[#9a8678] bg-white text-[16px] text-[#33402f] placeholder:text-[#716b60] placeholder:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3d2634]',
  /** The one filled button: the front page's plum pill. */
  button: 'w-full h-[52px] px-6 rounded-full border-0 text-[16px] font-semibold cursor-pointer disabled:opacity-70 disabled:cursor-wait focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3d2634]',
  buttonStyle: { background: PLUM, color: '#fbf1e8' },
  /** A quiet text link or link-button: 44px tall. */
  link: 'inline-flex items-center justify-center min-h-[44px] px-1 border-0 bg-transparent underline underline-offset-[4px] cursor-pointer text-[15px]',
  error: 'min-h-[20px] m-0 text-[14px] text-[#8a3a2a]',
};

/** A tracked-caps label with a short gold rule each side (as the front page's centred eyebrows). */
export function AuthEyebrow({ children }: { children: ReactNode }) {
  // On a phone the rules give way, so a longer label stays on one line.
  const rule = <span aria-hidden className="hidden sm:inline-block w-[24px] h-px flex-none" style={{ background: TOKENS.gold }} />;
  return (
    <span className="inline-flex items-center justify-center gap-3 text-[12px] font-semibold tracking-[.2em] sm:tracking-[.28em] uppercase text-center" style={{ color: TOKENS.goldInk }}>
      {rule}
      <span>{children}</span>
      {rule}
    </span>
  );
}

export function AuthShell({ title, children, wide = false, fixed = false, page = false }: { title: string; children: ReactNode; wide?: boolean; fixed?: boolean; page?: boolean }) {
  useEffect(() => {
    document.title = `${title} · ${BRAND}`;
  }, [title]);
  return (
    <div data-auth-shell className={`${fixed ? 'fixed inset-0 z-50 overflow-y-auto' : 'min-h-screen'} flex flex-col`} style={{ background: PAPER, color: INK, fontFamily: AUTH.sans }}>
      <header style={{ background: PLUM }}>
        <div className="max-w-[1280px] mx-auto h-[56px] sm:h-[72px] px-4 sm:px-[64px] flex items-center">
          <Link to="/" aria-label={`${BRAND}: the front page`} className="no-underline inline-flex items-center min-h-[44px]">
            <Wordmark size={20} tone="light" />
          </Link>
        </div>
      </header>
      <main className="flex-1 w-full px-4 py-10 sm:py-16 flex justify-center items-start">
        {page ? (
          // A longer page (a vendor's join form): the page's own width, its cards its own.
          <div className="w-full max-w-[1100px]">{children}</div>
        ) : (
          <div className={`w-full ${wide ? 'max-w-[680px]' : 'max-w-[440px]'} rounded-[18px] border px-5 py-7 sm:px-9 sm:py-9 shadow-[0_18px_48px_rgba(46,36,48,.08)]`} style={{ background: IVORY, borderColor: '#ecdcd3' }}>
            {children}
          </div>
        )}
      </main>
      <footer className="px-4 pb-6 flex flex-wrap justify-center gap-x-6 text-[13px]" style={{ color: SOFT }}>
        <Link to="/privacy" className="inline-flex items-center min-h-[44px]" style={{ color: SOFT }}>
          Privacy Policy
        </Link>
        <Link to="/terms" className="inline-flex items-center min-h-[44px]" style={{ color: SOFT }}>
          Terms
        </Link>
        <Link to="/contact" className="inline-flex items-center min-h-[44px]" style={{ color: SOFT }}>
          Contact
        </Link>
      </footer>
    </div>
  );
}

/** The screen's heading, in the front page's light Cormorant. */
export function AuthTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h1 id={id} className="m-0 text-[36px] sm:text-[40px] leading-[1.1] font-light" style={{ fontFamily: AUTH.serif, color: INK }}>
      {children}
    </h1>
  );
}
