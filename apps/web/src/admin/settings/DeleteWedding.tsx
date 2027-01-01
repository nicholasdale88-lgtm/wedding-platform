import { useEffect, useRef, useState } from 'react';
import { accountApi, ApiError, settingsApi } from '../../lib/api';
import { DEMO_WID } from '../../try/demoMode';
import { useAdmin } from '../Shell';
import { inputCls, Pill } from '../ui';

/**
 * Delete your wedding (owners; Forge after send-24), at the end of Settings → Profile. One button opens a
 * confirmation that says what goes and what stays, offers the backup first, and needs DELETE typed. Then
 * everything of the wedding is deleted at once (every event in it), and they're taken to their weddings.
 */
export function DeleteWedding() {
  const { wid, overview } = useAdmin();
  const [owner, setOwner] = useState(false);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (wid === DEMO_WID) return; // the sample: nothing to delete
    let live = true;
    accountApi
      .members(wid)
      .then((m) => live && setOwner(m.you.role === 'owner'))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [wid]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !busy && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, busy]);
  if (!owner) return null;
  const names = [overview?.wedding.name1, overview?.wedding.name2].filter(Boolean).join(' & ') || 'your wedding';
  const close = () => {
    setOpen(false);
    setTyped('');
    setError('');
  };
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await settingsApi.deleteWedding(wid);
      window.location.assign('/admin');
    } catch (e) {
      // Already gone (deleted in another tab, or by the other owner a moment ago): that's what was asked for.
      if (e instanceof ApiError && e.status === 404) return window.location.assign('/admin');
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="delete-wedding" className="flex flex-col gap-2 p-4 rounded-[14px] border border-[#e6c9bd] bg-white max-w-[640px]">
      <h2 id="delete-wedding" className="m-0 font-display font-medium text-[22px]">
        Delete your wedding
      </h2>
      <p className="m-0 text-[14px] text-[var(--adm-muted,#5b6a52)]">
        Deletes {names} and every event in it, for everyone: guests, replies, plans, messages, photos and files. It can’t be undone. Your sign-in stays.
      </p>
      <Pill kind="danger" className="self-start min-h-[44px]" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Delete wedding…
      </Pill>
      {open && (
        <div className="fixed inset-0 z-[50] flex items-end sm:items-center justify-center bg-[rgba(27,34,24,.45)] p-3" onClick={(e) => e.target === e.currentTarget && !busy && close()}>
          <div role="dialog" aria-modal="true" aria-labelledby="delete-title" className="w-full max-w-[460px] max-h-[calc(100vh-24px)] overflow-y-auto flex flex-col gap-3 p-5 rounded-[18px] bg-[var(--adm-bg,#f6f0e2)] text-[var(--adm-ink,#33402f)]">
            <h2 id="delete-title" className="m-0 font-display font-medium text-[24px] leading-[1.15]">
              Delete {names}?
            </h2>
            <ul className="m-0 pl-5 flex flex-col gap-1 text-[14px]">
              <li>Everything goes now: every event, guest, reply, seating plan, plan, message, photo and file.</li>
              <li>Guests’ links stop working.</li>
              <li>Payment records stay, as tax law requires. Nothing else does.</li>
              <li>It can’t be undone, by you or by us.</li>
            </ul>
            <a href={settingsApi.backupUrl(wid)} download className="self-start inline-flex items-center min-h-[44px] text-[14px] underline !text-[var(--adm-ink,#33402f)]">
              Download a backup first
            </a>
            <label className="flex flex-col gap-[5px] text-[13px] text-[var(--adm-muted,#5b6a52)]">
              Type DELETE to confirm
              <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} className={inputCls} />
            </label>
            {error && (
              <p role="alert" className="m-0 text-[14px] text-[#8a3f2a]">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2 justify-end">
              <Pill className="min-h-[44px]" disabled={busy} onClick={close}>
                Cancel
              </Pill>
              <Pill kind="danger" className="min-h-[44px]" disabled={typed.trim() !== 'DELETE' || busy} aria-busy={busy || undefined} onClick={() => void go()}>
                {busy ? 'Deleting…' : 'Delete wedding for good'}
              </Pill>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
