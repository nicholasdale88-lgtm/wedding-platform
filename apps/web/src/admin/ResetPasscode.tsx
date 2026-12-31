import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { AUTH, AuthEyebrow, AuthShell, AuthTitle } from '../sales/AuthShell';

/**
 * /admin/reset?t=…: the emailed "set a new passcode" link. The new passcode, twice; then signed in, and
 * every other device signed out.
 */
export function ResetPasscode() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  // Where they came from: a vendor's account, the company portal, or (by default) the wedding admin.
  const to = params.get('to');
  const home = to === 'vendor' ? '/vendors/me' : to === 'company' ? '/company' : '/admin';
  const open = to === 'vendor' ? 'Save and open your account' : to === 'company' ? 'Save and open the portal' : 'Save and open admin';
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (a.length < 8) return setError('Use at least 8 characters.');
    if (a !== b) return setError('The two passcodes don’t match.');
    setBusy(true);
    setError('');
    try {
      await api.reset(token, a);
      window.location.assign(home);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };
  // The front page's look (login-01) for a couple's and a vendor's link; the steps as they were.
  const label = 'self-stretch flex flex-col gap-[6px] text-left text-[14px] font-semibold';
  return (
    <AuthShell title="Set a new passcode" fixed>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col items-center gap-4 text-center">
        <AuthEyebrow>{to === 'vendor' ? 'Your vendor account' : to === 'company' ? 'The company portal' : 'Your wedding admin'}</AuthEyebrow>
        <AuthTitle>Set a new passcode</AuthTitle>
        <p className="m-0 text-[15px] leading-[1.5]" style={{ color: AUTH.soft }}>8 characters or more. You’ll be signed out everywhere else.</p>
        <label htmlFor="new-passcode" className={`${label} mt-2`}>
          New passcode
          <input id="new-passcode" type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} placeholder="New passcode" className={AUTH.field} />
        </label>
        <label htmlFor="again-passcode" className={label}>
          The new passcode again
          <input id="again-passcode" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} placeholder="The new passcode again" className={AUTH.field} />
        </label>
        <div role="alert" aria-live="polite" className={`self-stretch text-left ${AUTH.error}`}>
          {error}
        </div>
        <button type="submit" disabled={busy || !token} className={AUTH.button} style={AUTH.buttonStyle}>
          {busy ? 'Saving…' : open}
        </button>
        <a href={home} className={AUTH.link} style={{ color: AUTH.ink }}>
          Back to sign in
        </a>
      </form>
    </AuthShell>
  );
}
