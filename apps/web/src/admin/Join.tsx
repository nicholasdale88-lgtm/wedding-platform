import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { accountApi, ApiError, type Me } from '../lib/api';
import { AUTH, AuthEyebrow, AuthShell, AuthTitle } from '../sales/AuthShell';

/**
 * /admin/join?t=…: someone was invited to help run a wedding. New to us: their name and a passcode make
 * their account. Already have one: their passcode adds this wedding to it. Either way they're signed in.
 * In the front page's look (login-01); the fields and steps as they were.
 */
/** What an expired, used, missing or wrong invite link says (the server's own words for an expired one). */
export const EXPIRED = 'This invitation has expired or was already used. Ask for a new link.';

export function Join({ onJoined }: { onJoined: (me: Me) => void }) {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const [info, setInfo] = useState<{ email: string; couple: string; hasAccount: boolean } | null>(null);
  const [gone, setGone] = useState('');
  const [firstName, setFirst] = useState('');
  const [lastName, setLast] = useState('');
  const [passcode, setPasscode] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // No link at all (Sentinel, 9 Dec: a bare "Not found"): the same words as an expired one.
    if (!token.trim()) return setGone(EXPIRED);
    accountApi.inviteInfo(token).then(setInfo, (e: Error) => setGone(e instanceof ApiError && (e.status === 404 || e.status === 410) ? EXPIRED : e.message));
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !info) return;
    setBusy(true);
    setError('');
    try {
      onJoined(await accountApi.acceptInvite(token, info.hasAccount ? { passcode } : { passcode, firstName: firstName.trim(), lastName: lastName.trim(), marketingOptIn: optIn }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const label = 'self-stretch flex flex-col gap-[6px] text-left text-[14px] font-semibold';
  return (
    <AuthShell title="Join the wedding admin" fixed>
      {gone ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <AuthEyebrow>Your wedding admin</AuthEyebrow>
          <AuthTitle>This link can’t be used</AuthTitle>
          <p role="alert" className="m-0 text-[16px] leading-[1.5] text-[#8a3a2a]">
            {gone}
          </p>
          <p className="m-0 text-[15px]" style={{ color: AUTH.soft }}>
            Already have a sign-in?{' '}
            <Link to="/admin" className={AUTH.link} style={{ color: AUTH.ink }}>
              Sign in
            </Link>
          </p>
        </div>
      ) : !info ? (
        <div aria-busy="true" className="min-h-[120px]" />
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col items-center gap-4 text-center">
          <AuthEyebrow>Your wedding admin</AuthEyebrow>
          <AuthTitle>{info.couple}</AuthTitle>
          <p className="m-0 text-[15px] leading-[1.5]" style={{ color: AUTH.soft }}>
            You&apos;re invited to help run the wedding admin, as <strong style={{ color: AUTH.ink }}>{info.email}</strong>.
          </p>
          {!info.hasAccount && (
            <>
              <label htmlFor="first" className={`${label} mt-2`}>
                First name
                <input id="first" autoComplete="given-name" value={firstName} onChange={(e) => setFirst(e.target.value)} placeholder="First name" className={AUTH.field} />
              </label>
              <label htmlFor="last" className={label}>
                Last name
                <input id="last" autoComplete="family-name" value={lastName} onChange={(e) => setLast(e.target.value)} placeholder="Last name" className={AUTH.field} />
              </label>
            </>
          )}
          <label htmlFor="passcode" className={label}>
            {info.hasAccount ? 'Your passcode' : 'Choose a passcode'}
            <input
              id="passcode"
              type="password"
              autoComplete={info.hasAccount ? 'current-password' : 'new-password'}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={info.hasAccount ? 'Your passcode' : 'Choose a passcode (8+ characters)'}
              className={AUTH.field}
            />
          </label>
          {!info.hasAccount && (
            <label className="self-stretch flex items-start gap-3 text-left text-[14px] leading-[1.5] cursor-pointer min-h-[44px]" style={{ color: AUTH.soft }}>
              <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} className="mt-[2px] w-[20px] h-[20px] flex-none accent-[#3d2634]" />
              Send me wedding-planning tips and news by email (optional)
            </label>
          )}
          <div role="alert" aria-live="polite" className={`self-stretch text-left ${AUTH.error}`}>
            {error}
          </div>
          <button type="submit" disabled={busy || !passcode || (!info.hasAccount && !firstName.trim())} className={AUTH.button} style={AUTH.buttonStyle}>
            {busy ? 'Opening…' : info.hasAccount ? 'Add this wedding' : 'Create my sign-in'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
