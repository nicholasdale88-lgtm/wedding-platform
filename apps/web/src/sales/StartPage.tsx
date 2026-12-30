import '@fontsource/cormorant-garamond/400.css';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PLAN_NAME, PLAN_PRICE_AUD, TEXT_CREDIT_ALL_IN, TEXT_RATE } from '@wp/shared';
import { savedRef } from '../lib/site';
import { LogoMark, Wordmark } from './Art';
import { TOKENS } from './tokens';
import { BRAND } from './brand';

/**
 * /start (send-22): signing up, on its own page. The front page is short now (sales-concept-v4) and its one filled
 * button, "Start your wedding", comes here; older links to /#start do too. The form is the one the front page
 * had (the two names, an email and passcode, the date if they have it; the one plan, paid later), with the
 * privacy clause beside the button.
 */
const INK = TOKENS.ink;
const SOFT = TOKENS.muted;
const GOLD = TOKENS.gold;
const CREAM = TOKENS.paper;
const PAPER = TOKENS.paperBright;
const serif = "'Cormorant Garamond', Georgia, serif";
const sans = "'DM Sans Variable', 'DM Sans', system-ui, sans-serif";
/** Texts are never part of the plan: what to budget per guest's mobile, all-in (every text sent, plus replies). */
const TEXT_PER_GUEST = Math.round(TEXT_RATE.creditsPerGuest * TEXT_CREDIT_ALL_IN);

export function StartPage() {
  useEffect(() => {
    document.title = `Start your wedding · ${BRAND}`;
    window.scrollTo(0, 0);
  }, []);
  return (
    <div className="min-h-screen flex flex-col" style={{ background: CREAM, color: INK, fontFamily: sans }}>
      <header className="max-w-[1100px] w-full mx-auto px-4 py-4 flex justify-between items-center gap-3">
        <Link to="/" aria-label={BRAND} className="no-underline inline-flex items-center min-h-[44px]">
          <Wordmark size={22} />
        </Link>
        <Link to="/admin" className="no-underline text-[15px] inline-flex items-center min-h-[44px]" style={{ color: INK }}>
          Sign in
        </Link>
      </header>
      <main id="start" className="flex-1 px-4 pt-4 pb-16">
        <SignUp />
      </main>
      <footer className="px-4 pt-6 pb-8 flex flex-wrap justify-center items-center gap-x-6 text-[13px] border-t border-[#ecdcd3]" style={{ color: SOFT }}>
        <Link to="/" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          Home
        </Link>
        <Link to="/demo" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          See the sample wedding
        </Link>
        <Link to="/privacy" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          Privacy Policy
        </Link>
        <Link to="/terms" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          Terms
        </Link>
      </footer>
    </div>
  );
}

/** Sign up: the two names, an email and passcode, the date if they have it (the one plan, paid later). */
export function SignUp() {
  const [f, setF] = useState({ firstName: '', partnerName: '', email: '', passcode: '', date: '', guests: '', marketing: false, website: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string; checked?: boolean; type?: string } }) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? !!e.target.checked : e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setProblem('');
    if (f.passcode.length < 8) return setProblem('Use at least 8 characters for your passcode.');
    setBusy(true);
    try {
      // The full app's client (60 KB+) loads only when someone signs up, not with the front page.
      const { api } = await import('../lib/api');
      const r = await api.signup({ ...f, guests: Math.max(0, Math.min(3000, Math.round(Number(f.guests) || 0))), plan: 'complete', ref: savedRef() });
      // Their own invitation first (with their names), then "Make it yours" takes them into the admin.
      const slug = r.weddings.find((x) => x.id === r.weddingId)?.slug;
      window.location.assign(slug ? `/w/${encodeURIComponent(slug)}/?preview=1&welcome=1` : `/admin/${encodeURIComponent(r.weddingId)}`);
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  };
  // A field: its label above, a soft box that never runs off the screen (iPhone draws date boxes wide).
  const box = 'block w-full min-w-0 max-w-full appearance-none py-[13px] px-4 rounded-[14px] border border-[#e6d3c8] bg-[#fffdf8] text-[16px] text-[#2e2430] shadow-[inset_0_1px_2px_rgba(70,40,48,.05)] focus:outline-none focus:border-[#a8834a] focus:shadow-[0_0_0_3px_rgba(169,132,63,.18)]';
  const lab = 'flex flex-col gap-[6px] text-[13px] font-medium tracking-[.02em] min-w-0';
  const step = (n: string, title: string) => (
    <div className="flex items-center gap-3 pt-2">
      <span className="w-7 h-7 flex-none rounded-full flex items-center justify-center text-[13px] font-semibold" style={{ background: INK, color: PAPER }}>
        {n}
      </span>
      <span className="text-[13px] font-semibold tracking-[.16em] uppercase" style={{ color: SOFT }}>
        {title}
      </span>
      <span className="flex-1 h-px" style={{ background: '#ecdcd3' }} />
    </div>
  );
  return (
    <form onSubmit={(e) => void submit(e)} className="max-w-[620px] mx-auto">
      <div className="text-center pb-8 flex flex-col items-center gap-3">
        <LogoMark size={56} />
        <h2 className="m-0 text-[clamp(40px,6.5vw,60px)] leading-[1.02] font-normal" style={{ fontFamily: serif }}>
          Start your wedding
        </h2>
        <p className="m-0 text-[16px] max-w-[440px]" style={{ color: SOFT }}>
          It takes a minute. Set everything up and see your own invitation before you pay a cent.
        </p>
      </div>
      <div className="flex flex-col gap-5 p-6 sm:p-9 rounded-[28px] border border-[#ecdcd3] shadow-[0_30px_70px_rgba(70,40,48,.12)]" style={{ background: 'linear-gradient(180deg,#fffdf8 0%,#fffaf5 100%)' }}>
        {step('1', 'The two of you')}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 items-end">
          <label className={lab}>
            Your first name
            <input required value={f.firstName} onChange={set('firstName')} autoComplete="given-name" placeholder="Harriet" className={box} />
          </label>
          <span aria-hidden className="pb-[10px] text-[30px] leading-none" style={{ fontFamily: serif, color: GOLD }}>
            &amp;
          </span>
          <label className={lab}>
            Your partner’s first name
            <input required value={f.partnerName} onChange={set('partnerName')} placeholder="Theo" className={box} />
          </label>
        </div>
        {step('2', 'Your account')}
        <label className={lab}>
          Email
          <input required type="email" value={f.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" className={box} />
        </label>
        <label className={lab}>
          Choose a passcode (8 characters or more)
          <input required type="password" minLength={8} value={f.passcode} onChange={set('passcode')} autoComplete="new-password" className={box} />
        </label>
        {step('3', 'Your day')}
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
          <label className={lab}>
            Wedding date (if you have one)
            <input type="date" value={f.date} onChange={set('date')} className={`${box} min-h-[50px]`} />
          </label>
          <label className={lab}>
            About how many guests? (a guess is fine)
            <input type="number" inputMode="numeric" min={0} max={3000} value={f.guests} onChange={set('guests')} placeholder="e.g. 120" className={box} />
          </label>
        </div>
        {step('4', 'Your plan')}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 p-4 rounded-[18px] border-2" style={{ borderColor: INK, background: '#fffdf8' }}>
            <span className="flex flex-col min-w-0">
              <span className="text-[17px]" style={{ fontFamily: serif, fontWeight: 600 }}>
                {PLAN_NAME}
              </span>
              <span className="text-[12px]" style={{ color: SOFT }}>
                Everything included. Paid once, when you’re ready to send.
              </span>
            </span>
            <span className="text-[26px] leading-none" style={{ fontFamily: serif, color: INK }}>
              {PLAN_PRICE_AUD}
            </span>
          </div>
          <span className="text-[13px] text-center p-3 rounded-[12px] bg-[#f8ece6]" style={{ color: INK }}>
            Texting your guests is optional, at cost: <strong>{TEXT_CREDIT_ALL_IN}c a text credit</strong>, about <strong>{TEXT_PER_GUEST >= 100 ? `$${(TEXT_PER_GUEST / 100).toFixed(2)}` : `${TEXT_PER_GUEST}c`} a guest</strong> for every text (invitation, reminders, thank-yous) and the back-and-forth when guests reply. From your own phone or by email it’s free.
          </span>
        </div>
        {/* Left empty by people (hidden); bots fill it in. */}
        <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={f.website} onChange={set('website')} name="website" className="absolute left-[-9999px] w-px h-px opacity-0" />
        <label className="flex items-start gap-3 text-[14px] cursor-pointer pt-1" style={{ color: SOFT }}>
          <input type="checkbox" checked={f.marketing} onChange={set('marketing')} className="mt-[2px] w-[18px] h-[18px] flex-none accent-[#2e2430]" />
          <span>Send me the odd planning tip by email. No spam, and you can stop any time.</span>
        </label>
        {/* The privacy clause (send-22): what happens to their details and their guests', and the policy. */}
        <p className="m-0 text-[13px] leading-[1.55]" style={{ color: SOFT }}>
          By creating your wedding you agree to our{' '}
          <Link to="/terms" className="inline-block py-[13px] -my-[13px]" style={{ color: INK }}>
            Terms
          </Link>{' '}
          and{' '}
          <Link to="/privacy" className="inline-block py-[13px] -my-[13px]" style={{ color: INK }}>
            Privacy Policy
          </Link>
          . We keep your details and your guests’ only to run your wedding: never sold, never used for advertising. Only add guests you’re inviting.
        </p>
        {problem && (
          <p role="alert" className="m-0 p-3 rounded-[12px] text-[15px] text-[#7a4a37] bg-[#f8e3dd]">
            {problem}{' '}
            {/already an account/i.test(problem) && (
              <Link to="/admin" className="!text-[#7a4a37]">
                Sign in
              </Link>
            )}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="py-[18px] rounded-full border-0 text-[18px] font-semibold cursor-pointer disabled:opacity-60 shadow-[0_14px_30px_rgba(70,40,48,.25)] transition-transform active:scale-[.99]"
          style={{ background: `linear-gradient(180deg, #4a3a4c, ${INK})`, color: PAPER }}
        >
          {busy ? 'Setting up your wedding…' : 'Create our wedding'}
        </button>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-[13px]" style={{ color: SOFT }}>
          <span>✓ Nothing to pay today</span>
          <span>✓ No subscription (texts extra, {TEXT_CREDIT_ALL_IN}c a credit)</span>
          <span>✓ Your guests download nothing</span>
          <span>✓ Australian owned and operated</span>
        </div>
      </div>
      <p className="m-0 mt-5 text-[14px] text-center" style={{ color: SOFT }}>
        Already have one?{' '}
        {/* A 44px tap, the line's height unchanged (it was 18px tall on a phone). */}
        <Link to="/admin" className="inline-block py-[13px] -my-[13px] px-[3px] -mx-[3px]" style={{ color: INK }}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
