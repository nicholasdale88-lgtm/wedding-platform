import { parsePin, type OwnVenueView, type VenueHit } from '@wp/shared';
import { useEffect, useState } from 'react';
import { ownVenueApi } from '../../lib/api';
import { inputCls, Pill } from '../ui';

/**
 * Find vendors → Your venue (Job 12, the minimum): where the finder measures from when the event has no pin of its
 * own. Choose the venue from the shared list, or "Add my own venue": a name, an address and a map pin (paste a map
 * link, or type "latitude, longitude"; nothing is looked up anywhere). Seen only by this couple; never listed.
 */
export function OwnVenue({ wid, onChange }: { wid: string; onChange: () => void }) {
  const [venue, setVenue] = useState<OwnVenueView | null | undefined>(undefined);
  const [editing, setEditing] = useState<'' | 'list' | 'own'>('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<VenueHit[]>([]);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [pinText, setPinText] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    ownVenueApi.get(wid).then(
      (r) => live && setVenue(r.venue),
      () => live && setVenue(null),
    );
    return () => {
      live = false;
    };
  }, [wid]);

  useEffect(() => {
    if (editing !== 'list' || q.trim().length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      ownVenueApi.search(wid, q.trim()).then(
        (r) => live && setHits(r.venues),
        () => live && setHits([]),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [wid, q, editing]);

  const pin = parsePin(pinText);
  const save = async (b: Parameters<typeof ownVenueApi.save>[1]) => {
    setBusy(true);
    setProblem('');
    try {
      const r = await ownVenueApi.save(wid, b);
      setVenue(r.venue);
      setEditing('');
      onChange();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const startOwn = () => {
    setName(venue && !venue.listedId ? venue.name : '');
    setAddress(venue && !venue.listedId ? venue.address : '');
    setPinText(venue && !venue.listedId && venue.lat !== null ? `${venue.lat}, ${venue.lon}` : '');
    setProblem('');
    setEditing('own');
  };

  if (venue === undefined) return null;
  return (
    <div role="group" aria-label="Your venue" className="flex flex-col gap-2 p-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-white">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 min-w-[180px] flex flex-col">
          <strong className="text-[15px]">Your venue</strong>
          <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">
            {venue
              ? [venue.name, venue.address, venue.lat === null ? 'no pin yet' : venue.approx ? 'pin is the area’s centre (approximate)' : 'pin set'].filter(Boolean).join(' · ')
              : 'Choose it from the list, or add your own. Only you see it.'}
          </span>
        </span>
        {!editing && (
          <>
            <Pill onClick={() => (setQ(''), setProblem(''), setEditing('list'))}>{venue ? 'Change' : 'Choose from the list'}</Pill>
            <Pill onClick={startOwn}>{venue && !venue.listedId ? 'Edit my venue' : 'Add my own venue'}</Pill>
          </>
        )}
      </div>

      {editing === 'list' && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-[14px]">
            Venue name or suburb
            <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus className={`${inputCls} min-h-[44px]`} placeholder="Larkwood Estate" />
          </label>
          {hits.length > 0 && (
            <ul className="m-0 p-0 list-none flex flex-col gap-1">
              {hits.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void save({ listedId: h.id })}
                    className="w-full text-left min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)] cursor-pointer text-[14px] text-[var(--adm-ink,#33402f)]"
                  >
                    <strong>{h.name}</strong>
                    <span className="text-[var(--adm-muted,#5b6a52)]"> · {[h.suburb, h.state].filter(Boolean).join(', ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {q.trim().length >= 2 && !hits.length && <p className="m-0 text-[13px] text-[var(--adm-muted,#5b6a52)]">Not on the list? Add it as your own.</p>}
          <div className="flex flex-wrap gap-2">
            <Pill onClick={startOwn}>Add my own venue</Pill>
            <Pill onClick={() => setEditing('')}>Cancel</Pill>
          </div>
        </div>
      )}

      {editing === 'own' && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (pinText.trim() && !pin) return setProblem('We couldn’t find a pin in that. Paste a map link, or type it as “-32.79, 151.36”.');
            void save({ name, address, lat: pin?.lat ?? null, lon: pin?.lon ?? null });
          }}
        >
          <label className="flex flex-col gap-1 text-[14px]">
            Venue name
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={100} autoFocus className={`${inputCls} min-h-[44px]`} />
          </label>
          <label className="flex flex-col gap-1 text-[14px]">
            Address
            <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} autoComplete="street-address" className={`${inputCls} min-h-[44px]`} />
          </label>
          <label className="flex flex-col gap-1 text-[14px]">
            Map pin
            <input value={pinText} onChange={(e) => setPinText(e.target.value)} className={`${inputCls} min-h-[44px]`} placeholder="Paste a map link, or -32.79, 151.36" />
            <span className="text-[12px] text-[var(--adm-muted,#5b6a52)]">
              {pin ? `Pin: ${pin.lat.toFixed(5)}, ${pin.lon.toFixed(5)}` : 'In a map app, drop a pin on the venue, then copy its link or its numbers here.'}
            </span>
          </label>
          <p className="m-0 text-[12px] text-[var(--adm-muted,#5b6a52)]">Only you see this venue. It isn’t added to any list, and nothing is looked up.</p>
          <div className="flex flex-wrap gap-2">
            <Pill kind="primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save my venue'}
            </Pill>
            <Pill onClick={() => setEditing('')}>Cancel</Pill>
            {venue && (
              <Pill
                disabled={busy}
                onClick={() =>
                  void ownVenueApi.remove(wid).then(() => {
                    setVenue(null);
                    setEditing('');
                    onChange();
                  })
                }
              >
                Remove
              </Pill>
            )}
          </div>
        </form>
      )}
      {problem && (
        <p role="alert" className="m-0 text-[14px] text-[#7a4a37]">
          {problem}
        </p>
      )}
    </div>
  );
}
