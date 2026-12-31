import { useState, type FormEvent } from 'react';
import { api, ApiError, type Me } from '../lib/api';
import { resetMeCache } from '../lib/ProfileSwitch';
import { coupleName, readLast, writeLast } from '../lib/remember';
import { LogoMark } from '../sales/Art';
import { AUTH, AuthEyebrow, AuthShell, AuthTitle } from '../sales/AuthShell';

/** Pill input, verbatim from the design's passcode field. */
const pill =
  'w-full py-3 px-4 border border-[var(--adm-line,#d3c6a4)] rounded-full bg-[#fbf8f2] text-[16px] text-center placeholder:text-[var(--adm-muted,#5b6a52)]/70';

/**
 * Sign-in screen. A couple's (and a helper's): in the front page's look (login-01, DESIGN_DEVIATIONS L1; it was
 * design/RSVP Admin.dc.html's passcode screen, the email field an addition for real accounts, #1).
 * tone 'company': the same sign-in dressed as The Yes List's own (the company portal), not a wedding's: unchanged.
 * Either way the fields, their labels and names, the messages and every step are the same.
 */
export function Login({ onSignedIn, tone = 'wedding' }: { onSignedIn: (me: Me) => void; tone?: 'wedding' | 'company' }) {
  const co = tone === 'company';
  // Signed out (or never signed in): a way back to The Yes List's front page.
  const home = co ? null : (
    <a href="/" className="absolute top-[max(16px,env(safe-area-inset-top))] left-4 inline-flex items-center gap-2 py-2 px-3 rounded-full no-underline text-[14px] text-[var(--adm-ink,#33402f)] hover:bg-[#ece3cd]">
      <span aria-hidden>←</span>
      <LogoMark size={22} />
      The Yes List
    </a>
  );
  const screen = co ? 'fixed inset-0 z-50 flex items-center justify-center p-6 text-[#f3ecd6]' : 'fixed inset-0 z-50 bg-[var(--adm-bg,#f6f0e2)] flex items-center justify-center p-6';
  const screenStyle = co ? { background: 'radial-gradient(120% 90% at 80% 10%, #3f4f39 0%, #263021 55%, #1b2218 100%)', fontFamily: "'DM Sans Variable', 'DM Sans', system-ui, sans-serif" } : undefined;
  const field = co ? 'w-full py-3 px-4 border border-[rgba(243,236,214,.3)] rounded-[12px] bg-[rgba(255,255,255,.06)] text-[16px] text-[#fbf8f2] placeholder:text-[#c9c4b2]' : pill;
  const go = co
    ? 'w-full py-3 px-[18px] rounded-[12px] border-0 bg-[#e6cf9e] text-[#1b2218] text-[15px] font-semibold cursor-pointer hover:bg-[#f1dcaa] disabled:opacity-70 disabled:cursor-wait'
    : 'w-full py-3 px-[18px] rounded-full border border-[#5d6b47] bg-[#5d6b47] text-[#fbf8f2] text-[15px] font-medium cursor-pointer hover:bg-[#46543a] disabled:opacity-70 disabled:cursor-wait';
  const linkCls = co ? 'p-0 border-0 bg-transparent underline cursor-pointer text-[14px] text-[#e6cf9e]' : 'p-0 border-0 bg-transparent underline cursor-pointer text-[14px] text-[var(--adm-ink,#33402f)]';
  const last = readLast();
  const [email, setEmail] = useState(last?.email ?? '');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Forgot your passcode: a link to set a new one is emailed.
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState('');

  async function askReset(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!email.trim()) return setError('Enter the email you sign in with.');
    setBusy(true);
    setError('');
    try {
      const r = await api.forgot(email, tone === 'company' ? 'company' : 'admin');
      setSent(r.emailed ? `If there’s an account for ${email.trim()}, a link to set a new passcode is on its way. It works for an hour.` : 'Email isn’t switched on for this site yet, so we can’t send a link. Ask the person who runs the site to reset it for you.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!email.trim() || !passcode) return setError('Enter your email and passcode.');
    setBusy(true);
    setError('');
    try {
      const me = await api.login(email, passcode);
      resetMeCache(); // the switcher in each header asks again, as this account
      const w = me.weddings[0];
      writeLast({ email: me.user.email, name: w ? coupleName(w) : (last?.name ?? '') });
      onSignedIn(me);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setPasscode('');
    } finally {
      setBusy(false);
    }
  }

  if (forgot && !co)
    return (
      <AuthShell title="Forgot your passcode?" fixed>
        <form onSubmit={askReset} noValidate className="flex flex-col items-center gap-4 text-center">
          <AuthEyebrow>Your wedding admin</AuthEyebrow>
          <AuthTitle>Forgot your passcode?</AuthTitle>
          <p className="m-0 text-[15px] leading-[1.5]" style={{ color: AUTH.soft }}>We’ll email you a link to set a new one.</p>
          <label htmlFor="forgot-email" className="self-stretch flex flex-col gap-[6px] text-left text-[14px] font-semibold mt-2">
            Email
            <input id="forgot-email" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className={AUTH.field} />
          </label>
          <div role="alert" aria-live="polite" className={`self-stretch text-left ${AUTH.error}`}>
            {error}
          </div>
          {sent ? (
            <p role="status" className="m-0 text-[15px] leading-[1.5]">{sent}</p>
          ) : (
            <button type="submit" disabled={busy} className={AUTH.button} style={AUTH.buttonStyle}>
              {busy ? 'Sending…' : 'Email me a link'}
            </button>
          )}
          <button type="button" onClick={() => {
              setForgot(false);
              setSent('');
              setError('');
            }} className={AUTH.link} style={{ color: AUTH.ink }}>
            Back to sign in
          </button>
        </form>
      </AuthShell>
    );

  if (forgot)
    return (
      <main className={screen} style={screenStyle}>
        {home}
        <form onSubmit={askReset} noValidate className="w-[min(380px,100%)] flex flex-col items-center gap-[14px] text-center">
          <h1 className="m-0 font-display font-medium text-[32px] leading-[1.15]">Forgot your passcode?</h1>
          <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">We’ll email you a link to set a new one.</p>
          <label className="sr-only" htmlFor="forgot-email">Email</label>
          <input id="forgot-email" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className={`mt-[10px] ${field}`} />
          <div role="alert" aria-live="polite" className="min-h-[18px] text-[13px] text-[#8a5a45]">
            {error}
          </div>
          {sent ? (
            <p role="status" className="m-0 text-[14px] text-[var(--adm-ink,#33402f)]">{sent}</p>
          ) : (
            <button type="submit" disabled={busy} className={go}>
              {busy ? 'Sending…' : 'Email me a link'}
            </button>
          )}
          <button type="button" onClick={() => {
              setForgot(false);
              setSent('');
              setError('');
            }} className={linkCls}>
            Back to sign in
          </button>
        </form>
      </main>
    );

  if (!co)
    return (
      <AuthShell title="Sign in" fixed>
        <form onSubmit={submit} noValidate className="flex flex-col items-center gap-4 text-center">
          <AuthEyebrow>Your wedding admin · private</AuthEyebrow>
          <AuthTitle>{last?.name || 'Welcome back'}</AuthTitle>
          <label htmlFor="email" className="self-stretch flex flex-col gap-[6px] text-left text-[14px] font-semibold mt-2">
            Email
            <input id="email" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className={AUTH.field} />
          </label>
          <label htmlFor="passcode" className="self-stretch flex flex-col gap-[6px] text-left text-[14px] font-semibold">
            Passcode
            <input id="passcode" type="password" autoComplete="current-password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Passcode" className={AUTH.field} />
          </label>
          <div role="alert" aria-live="polite" className={`self-stretch text-left ${AUTH.error}`}>
            {error}
          </div>
          <button type="submit" disabled={busy} className={AUTH.button} style={AUTH.buttonStyle}>
            {busy ? 'Opening…' : 'Open admin'}
          </button>
          <button type="button" onClick={() => {
              setForgot(true);
              setError('');
            }} className={AUTH.link} style={{ color: AUTH.ink }}>
            Forgot your passcode?
          </button>
          <a href="/" className={`${AUTH.link} no-underline`} style={{ color: AUTH.soft }}>
            New here? Start your wedding
          </a>
        </form>
      </AuthShell>
    );

  return (
    <main className={screen} style={screenStyle}>
      {home}
      <form onSubmit={submit} noValidate className="w-[min(380px,100%)] flex flex-col items-center gap-[14px] text-center">
        {co ? (
          <>
            <span className="rounded-[18px] p-2 bg-[var(--adm-bg,#f6f0e2)]">
              <LogoMark size={44} />
            </span>
            <h1 className="m-0 text-[28px] font-semibold tracking-[-.01em]">Company portal</h1>
            <p className="m-0 text-[11px] font-semibold tracking-[.24em] uppercase text-[#e6cf9e]">The Yes List team</p>
          </>
        ) : (
          <>
            <h1 className="m-0 font-script font-normal text-[40px] leading-[1.15]">{last?.name || 'Welcome back'}</h1>
            <p className="m-0 text-[11px] font-semibold tracking-[.24em] uppercase text-[var(--adm-muted,#5b6a52)]">Your wedding admin · private</p>
          </>
        )}
        <label className="sr-only" htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          className={`mt-[10px] ${field}`}
        />
        <label className="sr-only" htmlFor="passcode">Passcode</label>
        <input
          id="passcode"
          type="password"
          autoComplete="current-password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          placeholder="Passcode"
          className={field}
        />
        <div role="alert" aria-live="polite" className="min-h-[18px] text-[13px] text-[#8a5a45]">
          {error}
        </div>
        <button
          type="submit"
          disabled={busy}
          className={go}
        >
          {busy ? 'Opening…' : co ? 'Open the portal' : 'Open admin'}
        </button>
        <button type="button" onClick={() => {
            setForgot(true);
            setError('');
          }} className={linkCls}>
          Forgot your passcode?
        </button>
        {!co && (
          <a href="/" className="text-[14px] !text-[var(--adm-muted,#5b6a52)]">
            New here? Start your wedding
          </a>
        )}
      </form>
    </main>
  );
}
