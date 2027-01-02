import type { DayoutGuide, GuideContent, InvitationContent, ReceptionGuide } from '@wp/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ALL_TOOLS_ON } from '@wp/shared';
import { ThemeGallery } from './ThemeGallery';
import { DesignBuilder } from './DesignBuilder';
import { SealPicker } from './SealPicker';
import { initialsOf } from '../../guest/invitation/WaxSeal';
import { ENVELOPE_PAPER_INFO, SEAL_STYLE_INFO, MOTIONS, MOTION_LABEL, type Motion, SCENES, SCENE_INFO, type Scene } from '@wp/shared';
import { LiveEditBar } from './LiveEditBar';
import { ApiError, pagesApi, type PageNames, type PagesData, type PagesPut } from '../../lib/api';
import { PhoneActions, useAdmin } from '../Shell';
import { Eyebrow, inputCls, Label, Pill, subNavCls, tabCls, useMedia, useToast } from '../ui';
import { Extra, ExtrasGrid } from './ExtrasGrid';
import { extrasSummary, GuestExtras } from './extras/GuestExtras';
import { Grid, Lines, Rows, Section, TextField } from './fields';
import { TimelineEditor } from './TimelineEditor';
import { ThanksEditor } from './ThanksEditor';
import { Events } from '../events/Events';
import { LISTS as INV_LISTS, SECTIONS as INV_SECTIONS } from '../../guest/generated/InvitationView.meta';
import { ORIGINAL, Wording } from './Wording';
import { DevicePicker, DevicePreview, useDevice } from './DevicePreview';
import { checkMusic } from '../../guest/audio';
import { photoData } from '../../guest/invitation/LiveEdit';
import { PHOTO_ACCEPT, PhotoProblem } from '../../lib/photoFile';
import { SaveToPhone } from '../../lib/SaveToPhone';
import { isDemo } from '../../try/demoMode';

/**
 * Admin → Setup (Account: the shared invitation and photo page; an event: its details, timeline and night-before page and text). Pick a page (the invitation, each
 * event's night-before guide, the photo page), edit it, and watch the real page update beside it.
 * Saves by itself a moment after you stop typing; a clash with another editor reloads.
 */

type Doc = Pick<PagesData, 'names' | 'theme' | 'invitation' | 'guides' | 'texts' | 'filled'>;
type PageKey = 'invitation' | 'photos' | 'thanks' | 'details' | 'timeline' | `guide:${string}`;
const SAVE_AFTER_MS = 700;

export function GuestPages() {
  const { wid, event: chosen, reload: reloadOverview, overview, path: adminPath } = useAdmin();
  const toast = useToast();
  const nav = useNavigate();
  // Optional tools (Settings → What you're using): the extra pages show once they're switched on.
  const tools = overview?.tools?.on ?? ALL_TOOLS_ON;
  const [params, setParams] = useSearchParams();
  const wide = useMedia('(min-width: 1100px)');
  const phoneSize = useMedia('(max-width: 759px)');
  const [data, setData] = useState<PagesData | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'saved' | 'saving' | 'waiting' | 'error'>('saved');
  const [previewKey, setPreviewKey] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false); // phones: the preview opens full screen
  const [liveEdit, setLiveEdit] = useState(false); // "Edit on the invitation": the preview is the editor
  const [device, setDevice] = useDevice();

  // Pending edits: section -> generation, so an edit made while saving is saved next time.
  const dirty = useRef(new Map<string, number>());
  const gen = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const saving = useRef(false);
  const again = useRef(false); // an edit asked to save while a save was in flight: send it straight after
  const previewTimer = useRef<ReturnType<typeof setTimeout>>();
  const docRef = useRef<Doc | null>(null);
  const versionRef = useRef(0);
  docRef.current = doc;

  const load = useCallback(async () => {
    try {
      const d = await pagesApi.get(wid);
      setData(d);
      versionRef.current = d.version;
      setDoc({ names: d.names, theme: d.theme, invitation: d.invitation, guides: d.guides, texts: d.texts, filled: d.filled });
      dirty.current.clear();
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [wid]);
  useEffect(() => void load(), [load]);

  const flush = useCallback(async () => {
    const d = docRef.current;
    if (saving.current) {
      again.current = true;
      return;
    }
    if (!d || !dirty.current.size) return;
    clearTimeout(timer.current);
    saving.current = true;
    setStatus('saving');
    const sent = new Map(dirty.current);
    const body: PagesPut = {};
    for (const k of sent.keys()) {
      if (k === 'theme') body.theme = d.theme;
      else if (k === 'names' && d.names && d.names.name1.trim() && d.names.name2.trim()) body.names = d.names; // never blank names
      else if (k === 'invitation') body.invitation = d.invitation;
      else if (k.startsWith('guide:')) (body.guides ??= {})[k.slice(6)] = d.guides[k.slice(6)]!;
      else if (k.startsWith('text:')) (body.texts ??= {})[k.slice(5)] = d.texts[k.slice(5)] ?? '';
    }
    try {
      const res = await pagesApi.save(wid, versionRef.current, body);
      versionRef.current = res.version;
      setData(res);
      for (const [k, g] of sent) if (dirty.current.get(k) === g) dirty.current.delete(k);
      setStatus(dirty.current.size ? 'waiting' : 'saved');
      // The preview reloads once typing settles, not after every save.
      clearTimeout(previewTimer.current);
      previewTimer.current = setTimeout(() => setPreviewKey((n) => n + 1), 1200);
      if (sent.has('names') || sent.has('theme')) void reloadOverview(); // the admin's title and colours follow
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast('Updated elsewhere, reloaded.');
        await load();
        setStatus('saved');
      } else {
        setStatus('error');
        toast((e as Error).message);
      }
    } finally {
      saving.current = false;
      if (again.current && dirty.current.size) {
        again.current = false;
        void flush();
      } else if (dirty.current.size) timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
    }
  }, [wid, load, toast, reloadOverview]);

  const mark = useCallback(
    (section: string, next: (d: Doc) => Doc) => {
      setDoc((d) => (d ? next(d) : d));
      dirty.current.set(section, ++gen.current);
      setStatus('waiting');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
    },
    [flush],
  );
  // Leaving the tab saves straight away (after any save in flight); closing the browser with edits unsent asks first.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(previewTimer.current);
      void flush();
    },
    [flush],
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current.size || saving.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // The sample app (Company → Preview, Try the app): the invitation only, previewed from this tab's copy.
  const demo = isDemo();
  const pages = useMemo(() => {
    if (!data) return [];
    // The sample: its invitation and its night-before guide, both changed for real in this tab.
    // The extra pages show once switched on (Settings → What you're using); the sample has them off, as a new wedding does.
    if (demo) return [{ key: 'invitation', label: 'Invitation' }, ...(tools.nightBefore ? [{ key: 'guide:wedding', label: 'Night-before page' }] : []), ...(tools.thankYou ? [{ key: 'thanks', label: 'Thank-you page' }] : [])] as { key: PageKey; label: string }[];
    // Each event's own pages. The invitation lives with the first event (the other events have their
    // section and timeline in it); every event has its own photo page.
    const ev = data.events.find((e) => e.key === chosen) ?? data.events[0];
    if (!ev) return [{ key: 'invitation', label: 'Invitation' }] as { key: PageKey; label: string }[];
    const list: { key: PageKey; label: string }[] = [];
    if (data.events.indexOf(ev) === 0) list.push({ key: 'invitation', label: 'Invitation' });
    list.push({ key: 'details', label: 'Details' }, { key: 'timeline', label: 'Timeline' });
    if (doc?.guides[ev.key] && tools.nightBefore) list.push({ key: `guide:${ev.key}`, label: 'Night-before page' });
    if (tools.photos) list.push({ key: 'photos', label: 'Photo page' });
    // After the day: the thank-you page (with the photos once they're ready), with the first event.
    if (data.events.indexOf(ev) === 0 && tools.thankYou) list.push({ key: 'thanks', label: 'Thank-you page' });
    return list;
  }, [data, doc, chosen, demo, tools.nightBefore, tools.photos, tools.thankYou]);
  const page = (pages.find((p) => p.key === params.get('page'))?.key ?? pages[0]?.key ?? 'invitation') as PageKey;
  const eventKey = page.startsWith('guide:') ? page.slice(6) : null;
  const ev = data?.events.find((e) => e.key === chosen) ?? data?.events[0];
  const evSlot = ev && data ? data.events.indexOf(ev) : 0;

  const samples = useMemo(() => (data?.samples ?? []).filter((s) => !eventKey || s.invited.includes(eventKey)), [data, eventKey]);
  // In a later event's section (the 30th), its invitation is previewed as its own guests get it: invited to that
  // event only. "Preview as" also offers each event on its own, and everything together.
  const laterEvent = !!data && !!ev && data.events.indexOf(ev) > 0;
  const pv = params.get('as') ?? (laterEvent && ev ? `ev:${ev.key}` : '');
  // No guest picked: the invitation as a stranger sees it, the guides and photo page with a stand-in guest.
  const sample = samples.find((s) => s.token === pv) ?? null;
  const asEvents = !sample && pv.startsWith('ev:') ? pv.slice(3) : '';

  if (error) return <p role="alert" className="text-[#7a4a37]">{error}</p>;
  if (!data || !doc) return <div aria-busy="true" className="text-[var(--adm-muted,#5b6a52)]">Loading your pages…</div>;

  const setParam = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      // Moving between Setup's pages adds a history entry (Back returns to the last one); other choices replace.
      { replace: k !== 'page' },
    );
  const base = `/w/${data.slug}`;
  const path = page === 'thanks' ? '/thanks' : page === 'photos' ? `/photos${ev ? `/${ev.key}` : ''}` : eventKey ? `/tomorrow/${eventKey}` : '/';
  const editingCard = liveEdit && page === 'invitation' && !demo;
  const previewUrl = demo ? (page === 'thanks' ? '/demo/thanks?mine=1' : eventKey ? '/demo/tomorrow?mine=1' : '/demo?embed=1&mine=1') : `${base}${path}?${sample ? `g=${encodeURIComponent(sample.token)}&` : ''}${asEvents && path === '/' ? `events=${encodeURIComponent(asEvents)}&` : ''}preview=1${editingCard ? '&edit=1' : ''}`;
  const shareUrl = `${window.location.origin}${base}${path}${sample ? `?g=${encodeURIComponent(sample.token)}` : ''}`;

  const guide = eventKey ? doc.guides[eventKey] : undefined;
  const setGuide = (g: GuideContent) => mark(`guide:${eventKey}`, (d) => ({ ...d, guides: { ...d.guides, [eventKey!]: g } }));
  const setInv = (patch: Partial<InvitationContent>) => mark('invitation', (d) => ({ ...d, invitation: { ...d.invitation, ...patch } }));
  const setText = (key: string, value: string) => mark(`text:${key}`, (d) => ({ ...d, texts: { ...d.texts, [key]: value } }));
  /** The timeline's moments onto an event's night-before run sheet (none when that event has no guide). */
  const copyToGuide = (key: string | undefined) =>
    key && doc.guides[key]
      ? (runsheet: { t: string; what: string; where: string }[]) => {
          mark(`guide:${key}`, (d) => ({ ...d, guides: { ...d.guides, [key]: { ...d.guides[key]!, runsheet } as GuideContent } }));
          toast('Copied to the night-before run sheet');
        }
      : undefined;

  // Step numbers in reading order: each editor numbers its own sections from 1, and the wording comes after them.
  const before = page === 'invitation' ? 3 : guide ? 2 : 0;
  let n = 0;
  const editor = (
    <div className="flex flex-col gap-6 min-w-0">
      {page === 'invitation' && <InvitationEditor doc={doc} extras={{ allowed: data?.inviteExtrasAllowed !== false, viewer: data?.role === 'viewer' }} setInv={setInv} setTexts={(changes) => Object.entries(changes).forEach(([k, v]) => setText(k, v))} setNames={(names) => mark('names', (d) => ({ ...d, names }))} setTheme={(theme) => mark('theme', (d) => ({ ...d, theme }))} />}
      {page === 'details' && ev && <Events only={ev.key} />}
      {page === 'thanks' && <ThanksEditor inv={doc.invitation} setInv={setInv} Photo={VenuePhoto} />}
      {page === 'timeline' && ev && (
        <Section
          n={++n}
          title={`${ev.name}: timeline`}
          hint={evSlot === 0 ? "The invitation's order of events: add your own moments, reorder them, change the times, words and icons." : "This event's moments, shown at the end of its section of the invitation in its own colours."}
        >
          <TimelineEditor eventKey={ev.key} slot={evSlot} inv={doc.invitation} texts={doc.texts} setInv={setInv} setText={setText} onCopyToGuide={copyToGuide(ev.key)} />
        </Section>
      )}
      {guide?.style === 'reception' && <ReceptionEditor g={guide} set={setGuide} />}
      {guide?.style === 'dayout' && <DayoutEditor g={guide} set={setGuide} />}
      {(page === 'invitation' || page === 'photos' || guide) && (
        <Wording n={before + ++n} prefix={page === 'invitation' ? 'inv' : page === 'photos' ? 'ph' : guide?.style === 'dayout' ? 'g30' : 'gd'} texts={doc.texts} filled={doc.filled} onChange={setText} />
      )}
    </div>
  );

  const preview = (
    <div className={`flex flex-col gap-3 ${wide ? 'sticky top-6' : ''}`}>
      <DevicePicker device={device} onChange={setDevice} />
      {page === 'invitation' &&
        !demo &&
        (editingCard ? (
          <LiveEditBar
            inv={doc.invitation}
            texts={doc.texts}
            original={ORIGINAL}
            setInv={setInv}
            setText={setText}
            onDone={() => {
              setLiveEdit(false);
              setPreviewKey((k) => k + 1);
            }}
          />
        ) : (
          <Pill kind="outline" onClick={() => setLiveEdit(true)} className="self-center">
            Edit on the invitation
          </Pill>
        ))}
      {/* While editing in place the card isn't reloaded after saves: it's sent each change instead. */}
      <DevicePreview device={device} src={previewUrl} url={shareUrl.replace(/^https?:\/\//, '')} title="Guest page preview" frameKey={editingCard ? previewUrl : `${previewUrl}#${previewKey}`} stay={!editingCard && previewKey > 0} />
      <div className="flex gap-2 flex-wrap justify-center">
        <a href={previewUrl} target="_blank" rel="noopener" className="inline-flex items-center min-h-[44px] sm:min-h-0 py-[7px] px-[14px] rounded-full border border-[var(--adm-line,#c6b794)] text-[13px] no-underline !text-[var(--adm-ink,#33402f)] hover:bg-[var(--adm-tint,#efe7d3)]">
          Open full screen
        </a>
        <Pill kind="dashed" onClick={() => void navigator.clipboard?.writeText(shareUrl).then(() => toast('Link copied'))} disabled={!sample && page !== 'invitation'}>
          Copy {sample ? 'their' : 'the'} link
        </Pill>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex justify-between items-end gap-4 flex-wrap">
        <div>
          <Eyebrow>{ev ? `${ev.name} · Invitation` : 'Invitation'}</Eyebrow>
          <h1 className="m-0 mt-[6px] font-display font-medium text-[clamp(30px,8vw,40px)] leading-[1.08]">Your invitation</h1>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <span role="status" aria-live="polite" className="text-[13px] text-[var(--adm-muted,#5b6a52)]">
            {page === 'details' ? 'Event details save with the Save button' : status === 'saving' ? 'Saving…' : status === 'waiting' ? 'Unsaved changes' : status === 'error' ? 'Not saved. Check your connection.' : 'All changes saved'}
          </span>
          {!demo && <Pill onClick={() => setSharing((x) => !x)}>Share a preview</Pill>}
        </div>
      </header>
      {sharing && (
        <SharePreview
          data={data}
          onChange={(res) => {
            versionRef.current = res.version;
            setData(res);
          }}
        />
      )}

      {!demo && <SaveToPhone url={`${window.location.origin}/admin/${encodeURIComponent(wid)}`} />}

      {/* Print one invitation (Job 7): for a guest who'd rather have paper; marked on the guest, printed with their address label. */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <Pill
          className="min-h-[44px] w-full sm:w-auto"
          onClick={() => {
            nav(adminPath('guests?show=all'));
            toast('Tap the guest, then “Print one invitation”.');
          }}
        >
          Print one invitation · for a guest who’d rather have paper
        </Pill>
        {!demo && (!tools.nightBefore || !tools.thankYou) && (
          <a href={`${adminPath('settings', 'all')}?view=tools`} className="inline-flex items-center min-h-[44px] text-[13px] underline !text-[var(--adm-muted,#5b6a52)]">
            Add a night-before or thank-you page
          </a>
        )}
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        {/* Sentinel (send-24 item 11): with one page there's nothing to switch to, and the row pushed "3 Extras" under
            the Preview bar on a phone's first screen. It shows once there's a night-before or thank-you page too. */}
        {pages.length > 1 && (
        <nav aria-label="Setup" className={subNavCls}>
          {pages.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={p.key === page}
              onClick={() => setParam('page', p.key === pages[0]?.key ? '' : p.key)}
              className={tabCls(p.key === page)}
            >
              {p.label}
            </button>
          ))}
        </nav>
        )}
        <Label text="Preview as" className="!flex-row items-center gap-2 ml-auto">
          <select value={sample?.token ?? (asEvents ? pv : '')} onChange={(e) => setParam('as', e.target.value || (laterEvent ? 'none' : ''))} className={`${inputCls} !py-2 min-h-[44px] sm:min-h-0`}>
            <option value="">{page === 'invitation' ? 'Someone without their link' : 'A sample guest'}</option>
            {data.events.length > 1 && (
              <optgroup label="Who's invited to what">
                {data.events.map((e) => (
                  <option key={e.key} value={`ev:${e.key}`}>
                    Invited to {e.name} only
                  </option>
                ))}
                <option value={`ev:${data.events.map((e) => e.key).join(',')}`}>Invited to everything</option>
              </optgroup>
            )}
            {samples.map((s) => (
              <option key={s.token} value={s.token}>
                {s.label}
              </option>
            ))}
          </select>
        </Label>
      </div>

      {wide ? (
        <div className={`grid ${device === 'phone' ? 'grid-cols-[minmax(0,1fr)_420px]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]'} gap-8 items-start`}>
          {editor}
          {preview}
        </div>
      ) : (
        // On a phone or tablet the fields fill the screen; the preview opens full screen from a button that stays in view.
        <>
          {editor}
          {phoneSize ? (
            // A phone: Preview in the bar above the tab bar (send-11, Job 28).
            <PhoneActions>
              <button type="button" onClick={() => setPreviewOpen(true)} className="flex-1 flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-full border-0 bg-[var(--adm-accent,#5d6b47)] text-[#fbf8f2] text-[16px] font-medium cursor-pointer">
                Preview <span aria-hidden>↗</span>
              </button>
            </PhoneActions>
          ) : (
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="sticky bottom-[calc(16px+env(safe-area-inset-bottom))] z-[12] self-end flex items-center gap-2 py-3 px-5 min-h-[48px] rounded-full border-0 bg-[var(--adm-accent,#5d6b47)] text-[#fbf8f2] text-[15px] font-medium shadow-[0_8px_20px_rgba(51,64,47,.3)] cursor-pointer"
            >
              Preview <span aria-hidden>↗</span>
            </button>
          )}
          {previewOpen && (
            <div role="dialog" aria-modal="true" aria-label="Preview" className="ph-tap fixed inset-0 z-[40] flex flex-col bg-[var(--adm-bg,#f6f0e2)] pt-[max(12px,env(safe-area-inset-top))] pb-[env(safe-area-inset-bottom)]">
              <div className="flex items-center justify-between gap-3 px-4 pb-2 border-b border-[var(--adm-line,#e2d7bc)]">
                <span className="font-display text-[22px]">Preview</span>
                <button type="button" aria-label="Close preview" onClick={() => setPreviewOpen(false)} className="w-11 h-11 sm:w-10 sm:h-10 rounded-full border border-[var(--adm-line,#c6b794)] bg-[#fbf8f2] text-[20px] cursor-pointer">
                  ×
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">{preview}</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- invitation

/** Whether the music link will actually play for guests (a YouTube video's owner can stop it playing on other sites). */
function MusicCheck({ src }: { src: string }) {
  const [state, setState] = useState<'checking' | 'ok' | 'blocked' | 'missing' | 'unreadable'>('checking');
  useEffect(() => {
    let live = true;
    setState('checking');
    const t = setTimeout(() => void checkMusic(src).then((r) => live && setState(r)), 700);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [src]);
  const say = {
    checking: ['Checking the music plays…', 'text-[var(--adm-muted,#5b6a52)]'],
    ok: ['✓ The music plays: guests hear it when they open the envelope (and the ♪ button turns it off).', 'text-[#3d4a2f] font-semibold'],
    blocked: ['This song can’t play on your invitation: its owner doesn’t allow it on other websites (or it’s been taken down). Try another upload of the same song (search YouTube for the song’s name with “audio” or “lyrics”), or use a link to an MP3.', 'text-[#7a4a37]'],
    missing: ['That YouTube video doesn’t exist or is private. Check the link.', 'text-[#7a4a37]'],
    unreadable: ['That link doesn’t play. Use a YouTube link, or a link to an MP3 file.', 'text-[#7a4a37]'],
  }[state];
  return (
    <p role="status" className={`m-0 mt-2 text-[14px] ${say[1]}`}>
      {say[0]}
    </p>
  );
}

const INV_FIELDS: { key: keyof InvitationContent & string; label: string; ph?: string; hint?: string; type?: 'date' }[] = [
  { key: 'initials', label: 'Initials for the sign-off', ph: 'A & B' },
  { key: 'rsvpBy', label: 'Reply-by line', ph: 'Kindly reply by 1 August' },
  { key: 'rsvpClose', label: 'Replies close on', type: 'date', hint: 'Guests can change their reply online until the end of this day. After it, they’re asked to email you (the backup RSVP email).' },
  { key: 'rsvpEmail', label: 'Backup RSVP email', ph: 'you@example.com' },
  { key: 'directionsUrl', label: 'Directions link', ph: 'https://maps.google.com/…' },
  { key: 'registryUrl', label: 'Registry link', ph: 'https://…' },
  { key: 'giftAccountLabel', label: 'Gift account name', ph: 'Wishing well' },
  { key: 'giftAccount', label: 'Gift account details', ph: 'BSB 000-000, Account 0000 0000' },
  { key: 'audioUrl', label: 'Music link (MP3 or YouTube)', ph: 'https://…', hint: 'Plays once when the guest opens the envelope. A YouTube link or an MP3 link: it’s checked below.' },
  { key: 'rideTime', label: 'Activity time (if your second event has one)', ph: '10:00am' },
];

const LINERS = [
  ['floral', 'Floral'],
  ['eucalyptus', 'Eucalyptus'],
  ['stripes', 'Gold stripes'],
  ['confetti', 'Confetti'],
  ['foil', 'Gold foil'],
  ['none', 'Plain'],
] as const;
const field = (key: string) => INV_FIELDS.find((f) => f.key === key)!;
const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40);

/**
 * The photo in the arch on the invitation (the venue, usually): choose one from the phone or computer, or paste a
 * link; shown in the arch as guests see it. Empty: the design's sample photo.
 */
function VenuePhoto({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const pick = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const [link, setLink] = useState(value.startsWith('data:') ? '' : value);
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setProblem('');
    try {
      onChange(await photoData(f));
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <div className="flex gap-4 items-start flex-wrap">
      <img
        src={value.trim() || '/seed-media/lookout.jpg'}
        alt={value.trim() ? 'Your venue photo, in the arch' : 'The design’s sample photo, in the arch'}
        className="w-[120px] aspect-[4/5] object-cover flex-none"
        style={{ clipPath: 'inset(0 round 999px 999px 0 0)' }}
      />
      <div className="flex flex-col gap-2 flex-[1_1_220px]">
        <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">Your venue, the two of you, or anywhere that means something. A tall photo fits the arch best.</span>
        <div className="flex gap-2 flex-wrap">
          <Pill kind="primary" size="sm" onClick={() => pick.current?.click()}>
            {value.trim() ? 'Choose another photo' : 'Choose a photo'}
          </Pill>
          {value.trim() && (
            <Pill size="sm" onClick={() => (setLink(''), onChange(''))}>
              Use the sample photo
            </Pill>
          )}
        </div>
        <input ref={pick} type="file" accept={PHOTO_ACCEPT} className="hidden" aria-label="Choose a venue photo" onChange={(e) => void choose(e.target.files?.[0])} />
        {problem && <PhotoProblem onDismiss={() => setProblem('')}>{problem}</PhotoProblem>}
        <TextField label="Or a link to a photo" value={link} placeholder="https://…" onChange={(v) => (setLink(v), onChange(v))} />
      </div>
    </div>
  );
}

function InvitationEditor({
  doc,
  setInv,
  setTexts,
  setNames,
  setTheme,
  extras = { allowed: true, viewer: false },
}: {
  doc: Doc;
  /** Guest extras: switchable here (not on the owner's own invitation); a viewer sees them only. */
  extras?: { allowed: boolean; viewer: boolean };
  setInv: (p: Partial<InvitationContent>) => void;
  setTexts: (changes: Record<string, string>) => void;
  setNames: (names: PageNames) => void;
  setTheme: (t: string) => void;
}) {
  // This editor's own steps, numbered from 1 in reading order each time it draws.
  let k = 0;
  const n = () => ++k;
  const [params] = useSearchParams();
  const openSeal = params.get('open') === 'seal';
  const sealRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openSeal) sealRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openSeal]);
  const inv = doc.invitation;
  const [backdropProblem, setBackdropProblem] = useState('');
  const text = (key: string) => {
    const f = field(key);
    return <TextField key={f.key} label={f.label} value={String(inv[f.key] ?? '')} placeholder={f.ph} hint={f.hint} type={f.type} onChange={(v) => setInv({ [f.key]: v })} />;
  };
  const sections = INV_SECTIONS.filter((s) => !ALWAYS_ON.test(s));
  const shown = sections.filter((s) => !inv.hidden?.[s]).length;
  const ownLists = INV_LISTS.filter((l) => inv.lists?.[l.key]).length;
  const liner = LINERS.find(([k]) => k === (inv.envelope?.liner ?? 'floral'))?.[1] ?? 'Floral';
  const ribbon = inv.envelope?.ribbon && inv.envelope.ribbon !== 'none' ? (inv.envelope.ribbon === 'silk' ? ' · silk ribbon' : ' · twine') : '';
  const set = (s?: string) => !!s?.trim();
  const initials = doc.names ? initialsOf(doc.names.monogram, doc.names.name1, doc.names.name2) : (['A', 'B'] as [string, string]);
  const sealStyle = inv.sealDesign?.style ?? 'classic';
  const paper = inv.envelope?.paper ? ` · ${ENVELOPE_PAPER_INFO[inv.envelope.paper].label.toLowerCase()} envelope` : '';
  return (
    <>
      {/* Rolled up into steps: each says what's set now; tap one to open it. */}
      <Section n={n()} title="Design it your way" hint="Start from a template, then mix and match: any look with any names font, envelope, opening and words. The preview follows as it saves." fold={{ now: [doc.theme, inv.design?.tone].filter(Boolean).join(' · ') || 'Choose a template to start from' }}>
        <DesignBuilder theme={doc.theme} inv={inv} texts={doc.texts} original={ORIGINAL} initials={initials} setTheme={setTheme} setInv={setInv} setTexts={setTexts} />
      </Section>

      <Section n={n()} title="The essentials" hint="Pick a look, add your names and when replies close. That’s all your invitation needs: everything under Extras is optional." fold={{ now: [doc.names ? `${doc.names.name1} & ${doc.names.name2}` : '', inv.rsvpBy].filter((x) => x?.trim()).join(' · ') || 'Your names and when replies close' }}>
        <ThemeGallery
          theme={doc.theme}
          custom={inv.custom ?? {}}
          onTheme={(t) => {
            setTheme(t);
            if (inv.custom && (inv.custom.paper || inv.custom.ink || inv.custom.accent || inv.custom.soft || inv.custom.envelope)) setInv({ custom: { names: inv.custom.names } }); // a new theme starts from its own colours
          }}
          onCustom={(custom) => setInv({ custom })}
        />
        {doc.names && (
          <Grid>
            <TextField label="Your name" value={doc.names.name1} onChange={(v) => setNames({ ...doc.names!, name1: v })} hint="As on the invitation. The admin and texts use these too." />
            <TextField label="Your partner's name" value={doc.names.name2} onChange={(v) => setNames({ ...doc.names!, name2: v })} />
          </Grid>
        )}
        <Grid>
          {text('rsvpBy')}
          {text('rsvpClose')}
        </Grid>
        <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">Event names, dates, times and venues come from each event’s Details.</span>
      </Section>

      <Section n={n()} title="Extras" hint="Each card shows what’s set now. Tap one to make it yours; anything you leave keeps the design’s own." fold={{ now: `${SCENE_INFO[(inv.scene ?? 'auto') as Scene].label} · ${inv.seal ?? 'Sandstone'} seal · music, photo, gifts and more`, start: openSeal }}>
        <ExtrasGrid>
          <Extra title="Opening scene" now={SCENE_INFO[(inv.scene ?? 'auto') as Scene].label}>
            <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">What guests tap to open, in place of the envelope. Drawn in your colours, on every plan.</span>
            <div role="radiogroup" aria-label="Opening scene" className="flex flex-col gap-2">
              {SCENES.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={(inv.scene ?? 'auto') === k}
                  onClick={() => setInv({ scene: k })}
                  className={`flex flex-col items-start text-left py-2 px-3 rounded-[12px] border cursor-pointer ${(inv.scene ?? 'auto') === k ? 'bg-[#33402f] text-[#f3ecd6] border-[#33402f]' : 'bg-white border-[var(--adm-line,#c6b794)] text-[var(--adm-ink,#33402f)]'}`}
                >
                  <span className="text-[14px] font-semibold">{SCENE_INFO[k].label}</span>
                  <span className="text-[12px] opacity-80">{SCENE_INFO[k].hint}</span>
                </button>
              ))}
            </div>
          </Extra>
          <Extra title="Moving background" now={`${MOTION_LABEL[(inv.motion ?? 'auto') as Motion]}${inv.film ? ' · your own film' : ''}`}>
            <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">Moves gently over the opening of your invitation, on every plan. Guests who prefer less motion see it still.</span>
            <div role="radiogroup" aria-label="Moving background" className="flex flex-wrap gap-2">
              {MOTIONS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={(inv.motion ?? 'auto') === k}
                  onClick={() => setInv({ motion: k })}
                  className={`py-[7px] px-3 rounded-full border text-[13px] cursor-pointer ${(inv.motion ?? 'auto') === k ? 'bg-[#33402f] text-[#f3ecd6] border-[#33402f]' : 'bg-white border-[var(--adm-line,#c6b794)] text-[var(--adm-ink,#33402f)]'}`}
                >
                  {MOTION_LABEL[k]}
                </button>
              ))}
            </div>
            <Label text="Your own film behind your names (optional)">
              <input
                type="url"
                inputMode="url"
                placeholder="https://… a link to a video file (MP4)"
                defaultValue={inv.film ?? ''}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && !/^https:\/\/\S+$/.test(v)) return;
                  if (v !== (inv.film ?? '')) setInv({ film: v });
                }}
                className={inputCls}
              />
            </Label>
            <span className="-mt-1 text-[12px] text-[var(--adm-muted,#5b6a52)]">A short, quiet clip works best (10 to 30 seconds; it plays silently on a loop). From Dropbox, paste the share link. Leave empty for none.</span>
          </Extra>
          {/* The seal in the admin's header opens straight here (?open=seal). */}
          <div ref={sealRef} className="scroll-mt-6" />
          <Extra start={openSeal} title="Envelope and seal" now={`${inv.seal ?? 'Sandstone'} seal${sealStyle === 'classic' ? '' : ` (${SEAL_STYLE_INFO[sealStyle].label.toLowerCase()})`}${paper} · ${liner} liner${ribbon}${inv.envelope?.name === false ? '' : ' · their name on it'}`}>
            <SealPicker inv={inv} theme={doc.theme} initials={initials} setInv={setInv} />
            <Grid>
              <Label text="Envelope liner">
                <select value={inv.envelope?.liner ?? 'floral'} onChange={(e) => setInv({ envelope: { ...inv.envelope, liner: e.target.value as NonNullable<NonNullable<InvitationContent['envelope']>['liner']> } })} className={inputCls}>
                  {LINERS.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </Label>
              <Label text="Envelope finish">
                <select value={inv.envelope?.finish ?? 'smooth'} onChange={(e) => setInv({ envelope: { ...inv.envelope, finish: e.target.value as 'smooth' | 'linen' | 'cotton' } })} className={inputCls}>
                  <option value="smooth">Smooth paper</option>
                  <option value="linen">Linen</option>
                  <option value="cotton">Handmade cotton (torn edge)</option>
                </select>
              </Label>
              <Label text="Ribbon">
                <select value={inv.envelope?.ribbon ?? 'none'} onChange={(e) => setInv({ envelope: { ...inv.envelope, ribbon: e.target.value as NonNullable<NonNullable<InvitationContent['envelope']>['ribbon']> } })} className={inputCls}>
                  <option value="none">None</option>
                  <option value="silk">Silk ribbon</option>
                  <option value="twine">Twine</option>
                </select>
              </Label>
              {text('initials')}
            </Grid>
            <div className="flex gap-5 flex-wrap text-[14px]">
              {(
                [
                  ['name', 'Their name on the envelope'],
                  ['sprig', 'Gold leaves above the seal'],
                  ['shimmer', 'Gold shimmer'],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={inv.envelope?.[k] !== false} onChange={(e) => setInv({ envelope: { ...inv.envelope, ...(k === 'name' ? { name: e.target.checked } : k === 'sprig' ? { sprig: e.target.checked } : { shimmer: e.target.checked }) } })} className="w-[18px] h-[18px] accent-[#5d6b47]" />
                  {l}
                </label>
              ))}
            </div>
          </Extra>

          <Extra
            title="Photo behind the words"
            now={set(inv.images?.backdrop) && (inv.backdrop?.where ?? 'none') !== 'none' ? (inv.backdrop?.where === 'all' ? 'Behind the whole invitation' : 'Behind the opening') : 'None'}
          >
            <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">A photo of the two of you behind your names, or behind the whole invitation. The words stay easy to read.</span>
            <div className="flex flex-wrap items-center gap-3">
              {set(inv.images?.backdrop) && <img src={inv.images!.backdrop!} alt="Your photo" className="w-[72px] h-[96px] object-cover rounded-[8px] border border-[var(--adm-line,#e2d7bc)]" />}
              <label className="py-[9px] px-4 rounded-full border border-[var(--adm-line,#c6b794)] bg-white text-[14px] font-semibold cursor-pointer">
                {set(inv.images?.backdrop) ? 'Change photo' : 'Choose a photo'}
                <input
                  type="file"
                  accept={PHOTO_ACCEPT}
                  className="sr-only"
                  aria-label="Photo behind the words"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    setBackdropProblem('');
                    let data = '';
                    try {
                      data = await photoData(f);
                    } catch (err) {
                      return setBackdropProblem((err as Error).message);
                    }
                    setInv({ images: { ...inv.images, backdrop: data }, backdrop: { veil: 0.25, ...inv.backdrop, where: inv.backdrop?.where && inv.backdrop.where !== 'none' ? inv.backdrop.where : 'welcome' } });
                  }}
                />
              </label>
              {set(inv.images?.backdrop) && (
                <button type="button" onClick={() => setInv({ images: { ...inv.images, backdrop: '' }, backdrop: { ...inv.backdrop, where: 'none' } })} className="py-[9px] px-4 rounded-full border border-[var(--adm-line,#c6b794)] bg-transparent text-[14px] cursor-pointer">
                  Remove
                </button>
              )}
            </div>
            {backdropProblem && <PhotoProblem onDismiss={() => setBackdropProblem('')}>{backdropProblem}</PhotoProblem>}
            <div role="radiogroup" aria-label="Where the photo goes" className="flex flex-wrap gap-2">
              {(
                [
                  ['none', 'Off'],
                  ['welcome', 'Behind the opening'],
                  ['all', 'Behind everything'],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={(inv.backdrop?.where ?? 'none') === k}
                  onClick={() => setInv({ backdrop: { veil: 0.25, ...inv.backdrop, where: k } })}
                  className={`py-[7px] px-3 rounded-full border text-[13px] cursor-pointer ${(inv.backdrop?.where ?? 'none') === k ? 'bg-[#33402f] text-[#f3ecd6] border-[#33402f]' : 'bg-white border-[var(--adm-line,#c6b794)] text-[var(--adm-ink,#33402f)]'}`}
                >
                  {l}
                </button>
              ))}
            </div>
            <Label text={`Softness over the photo: ${Math.round((inv.backdrop?.veil ?? 0.25) * 100)}%`}>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                value={inv.backdrop?.veil ?? 0.25}
                onChange={(e) => setInv({ backdrop: { ...inv.backdrop, veil: Number(e.target.value) } })}
                className="w-full accent-[#5d6b47]"
              />
            </Label>
          </Extra>

          <Extra title="Venue photo (the arch)" now={set(inv.images?.lookout) ? (inv.images!.lookout!.startsWith('data:') ? 'Your photo' : `Your photo: ${shortUrl(inv.images!.lookout!)}`) : 'The design’s sample photo: add your venue'}>
            <VenuePhoto value={inv.images?.lookout ?? ''} onChange={(v) => setInv({ images: { ...inv.images, lookout: v } })} />
          </Extra>

          <Extra title="Music" now={set(inv.audioUrl) ? `Plays when they open it: ${shortUrl(inv.audioUrl!)}` : 'No music'}>
            {text('audioUrl')}
            {inv.audioUrl?.trim() ? <MusicCheck src={inv.audioUrl.trim()} /> : null}
          </Extra>

          <Extra title="Gifts and registry" now={[set(inv.registryUrl) && `Registry: ${shortUrl(inv.registryUrl!)}`, set(inv.giftAccount) && (inv.giftAccountLabel?.trim() || 'Gift account')].filter(Boolean).join(' · ') || 'Nothing added'}>
            <Grid>
              {text('registryUrl')}
              {text('giftAccountLabel')}
              {text('giftAccount')}
            </Grid>
          </Extra>

          <Extra
            title="Directions, email and extra details"
            now={[set(inv.directionsUrl) && 'Directions link', set(inv.rsvpEmail) && inv.rsvpEmail, set(inv.rideTime) && `Activity at ${inv.rideTime}`, doc.names?.monogram && `Monogram ${doc.names.monogram}`].filter(Boolean).join(' · ') || 'Nothing added'}
          >
            <Grid>
              {text('directionsUrl')}
              {text('rsvpEmail')}
              {text('rideTime')}
              {doc.names && <TextField label="Monogram" value={doc.names.monogram} placeholder="A&B" onChange={(v) => setNames({ ...doc.names!, monogram: v.slice(0, 12) })} />}
            </Grid>
          </Extra>

          <Extra title="Which parts guests see" now={shown === sections.length ? `All ${sections.length} parts shown` : `${shown} of ${sections.length} parts shown`}>
            <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">Switch off any part you don’t need. Your wording is kept if you switch it back on.</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
              {sections.map((s) => {
                const on = !inv.hidden?.[s];
                return (
                  <label key={s} className="flex items-center justify-between gap-3 py-2 border-b border-[var(--adm-line,#ece3cc)] text-[15px] cursor-pointer">
                    <span>{sectionName(s)}</span>
                    <input type="checkbox" role="switch" checked={on} aria-label={`Show ${sectionName(s)}`} onChange={() => setInv({ hidden: { ...inv.hidden, [s]: on } })} className="w-[20px] h-[20px] accent-[#5d6b47]" />
                  </label>
                );
              })}
            </div>
            {/* send-24 item 5: the dress code's colour swatches are an opt-in (new weddings start without them). */}
            <label className="flex items-center justify-between gap-3 py-2 text-[15px] cursor-pointer">
              <span>
                Colour swatches in the dress code
                <span className="block text-[13px] text-[var(--adm-muted,#5b6a52)]">The fan of colours guests can tap through, under Dress code.</span>
              </span>
              <input type="checkbox" role="switch" checked={inv.dressPalette !== false} aria-label="Show colour swatches in the dress code" onChange={() => setInv({ dressPalette: inv.dressPalette === false })} className="w-[20px] h-[20px] accent-[#5d6b47]" />
            </label>
          </Extra>

          <Extra title="Questions and answers" now={ownLists ? `Your own questions in ${ownLists} ${ownLists === 1 ? 'list' : 'lists'}` : 'The design’s questions'}>
            {INV_LISTS.map((l, i) => {
              const own = inv.lists?.[l.key];
              const label = `${sectionName(l.section)}${INV_LISTS.filter((x) => x.section === l.section).length > 1 ? `, list ${INV_LISTS.filter((x) => x.section === l.section).indexOf(l) + 1}` : ''}`;
              const setList = (rows: { q: string; a: string[] }[] | null) => {
                const next = { ...inv.lists };
                if (rows) next[l.key] = rows;
                else delete next[l.key];
                setInv({ lists: next });
              };
              const fromDesign = () =>
                l.defaults.map((d) => ({
                  q: d.q.map((k) => doc.texts[k] ?? ORIGINAL[k] ?? '').join('').trim(),
                  a: d.a.map((line) => line.map((k) => doc.texts[k] ?? ORIGINAL[k] ?? '').join('').trim()).filter(Boolean),
                }));
              return (
                <div key={l.key} className={`flex flex-col gap-2 ${i ? 'pt-4 border-t border-[var(--adm-line,#ece3cc)]' : ''}`}>
                  <div className="flex justify-between items-center gap-3 flex-wrap">
                    <strong className="font-semibold text-[15px]">{label}</strong>
                    <label className="flex items-center gap-2 text-[14px] cursor-pointer">
                      <input type="checkbox" role="switch" checked={!!own} onChange={() => setList(own ? null : fromDesign())} className="w-[18px] h-[18px] accent-[#5d6b47]" />
                      Use my own questions
                    </label>
                  </div>
                  {own ? (
                    <Rows
                      rows={own.map((r) => ({ q: r.q, a: r.a.join('\n') }))}
                      cols={[
                        { key: 'q', label: 'Question' },
                        { key: 'a', label: 'Answer (one point per line)', long: true },
                      ]}
                      blank={{ q: '', a: '' }}
                      addLabel="+ Add a question"
                      onChange={(rows) => setList(rows.map((r) => ({ q: r.q, a: r.a.split('\n') })))} // kept as typed; the invitation skips blanks
                    />
                  ) : (
                    <span className="text-[13px] text-[#7a7466]">Showing the design's {l.defaults.length} questions. Edit their words under "Every word", or switch on to write your own.</span>
                  )}
                </div>
              );
            })}
          </Extra>

          {/* Iris's Jobs 54-57: never on the owner's own invitation (its editor shows none). */}
          {extras.allowed && (
            <Extra title="Guest extras" now={extrasSummary(inv)}>
              <GuestExtras inv={inv} setInv={setInv} disabled={extras.viewer} />
            </Extra>
          )}
        </ExtrasGrid>
      </Section>
    </>
  );
}

/** "11 FAQ" → "FAQ" */
const sectionName = (s: string) => s.replace(/^\d+\w?\s+/, '');
/** The welcome and the RSVP are the invitation itself: they can't be switched off. */
const ALWAYS_ON = /^\d+\w?\s+(welcome|rsvp)$/i;

// ---------------------------------------------------------------- guides

const RUN = { cols: [{ key: 't', label: 'Time', width: 'w-[96px]' }, { key: 'what', label: 'What' }, { key: 'where', label: 'Where' }], blank: { t: '', what: '', where: '' } } as const;
const CONTACT = { cols: [{ key: 'name', label: 'Name' }, { key: 'role', label: 'Role' }, { key: 'phone', label: 'Phone or email' }], blank: { name: '', role: '', phone: '' } } as const;

/** "3 times", "1 question", or what to say when there are none. */
const count = (n: number | undefined, word: string, none: string) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : none);
const filled = (v: string | undefined, yes: string, no = 'Not added yet') => (v?.trim() ? yes : no);
const short = (v: string | undefined, no = 'Not added yet') => (v?.trim() ? (v.trim().length > 60 ? `${v.trim().slice(0, 57)}…` : v.trim()) : no);
const Hint = ({ children }: { children: ReactNode }) => <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">{children}</span>;

/** The cards both guides share: the map and forecast, the wet-weather plan and music. */
function placeExtras<G extends ReceptionGuide | DayoutGuide>(g: G, set: (g: G) => void) {
  return [
    <Extra key="map" title="Map and forecast" now={[g.mapUrl?.trim() && 'Map link', g.lat != null && g.lon != null && 'live forecast', g.bomUrl?.trim() && 'weather link'].filter(Boolean).join(' · ') || 'Not added yet'}>
      <Hint>A map button for guests, and the live forecast for the day (it fills itself in from the week before).</Hint>
      <TextField label="Map link" value={g.mapUrl ?? ''} placeholder="https://maps.google.com/…" onChange={(mapUrl) => set({ ...g, mapUrl })} />
      <div className="grid grid-cols-2 gap-[14px]">
        <CoordField label="Latitude" value={g.lat} placeholder="-33.37" onChange={(lat) => set({ ...g, lat })} hint="For the live forecast." />
        <CoordField label="Longitude" value={g.lon} placeholder="151.19" onChange={(lon) => set({ ...g, lon })} hint="Right-click the venue in Google Maps." />
      </div>
      <TextField label="Weather link (Bureau of Meteorology)" value={g.bomUrl ?? ''} placeholder="https://www.bom.gov.au/places/…" onChange={(bomUrl) => set({ ...g, bomUrl })} />
    </Extra>,
    <Extra key="wet" title="Wet-weather plan" now={short(g.wetPlan)}>
      <Hint>Pops up on the page when the forecast says rain, and is always in the quick answers.</Hint>
      <TextField label="Wet-weather plan" long value={g.wetPlan ?? ''} placeholder="If it rains, the ceremony moves undercover to… Same times; follow the signs from the car park." onChange={(wetPlan) => set({ ...g, wetPlan })} />
    </Extra>,
    <Extra key="music" title="Music" now={filled(g.music, g.musicTitle?.trim() || 'Music added', 'No music')}>
      <Hint>Guests tap to play it; it loops until they pause.</Hint>
      <TextField label="Music (MP3 or YouTube link)" value={g.music ?? ''} placeholder="https://youtu.be/…" onChange={(music) => set({ ...g, music })} />
      <TextField label="Music button wording" value={g.musicTitle ?? ''} placeholder="Play our music" onChange={(musicTitle) => set({ ...g, musicTitle })} />
    </Extra>,
  ];
}

function contactsExtra<G extends ReceptionGuide | DayoutGuide>(g: G, set: (g: G) => void, hint: string) {
  return (
    <Extra title="Contacts on the day" now={(g.contacts ?? []).map((c) => c.name).filter(Boolean).join(', ') || 'Nobody yet'}>
      <Hint>{hint}</Hint>
      <Rows rows={(g.contacts ?? []).map((c) => ({ name: c.name, role: c.role ?? '', phone: c.phone }))} cols={[...CONTACT.cols]} blank={{ ...CONTACT.blank }} addLabel="+ Add contact" onChange={(contacts) => set({ ...g, contacts })} />
    </Extra>
  );
}

/**
 * The night-before page, set up like the invitation: the essentials every guest needs first, then
 * everything else as cards (what's set now on each; tap one to change it).
 */
function ReceptionEditor({ g, set }: { g: ReceptionGuide; set: (g: ReceptionGuide) => void }) {
  // This editor's own steps, numbered from 1 in reading order each time it draws.
  let k = 0;
  const n = () => ++k;
  const f = (key: keyof ReceptionGuide & string, label: string, long = false, ph = '', hint?: string) => (
    <TextField key={key} label={label} long={long} placeholder={ph} hint={hint} value={String(g[key] ?? '')} onChange={(v) => set({ ...g, [key]: v })} />
  );
  return (
    <>
      <Section n={n()} title="The essentials" hint="What guests read first: the date, when to arrive and where. That’s all the page needs: everything under Extras is optional.">
        <Grid>
          {f('date', 'Date line', false, 'Thursday 18 November 2027')}
          {f('arrive', 'Arrive from', false, '1:30pm')}
          {f('start', 'Ceremony starts', false, '2:00pm')}
          {f('address', 'Address')}
        </Grid>
      </Section>
      <Section n={n()} title="Extras" hint="Each card shows what’s set now. Tap one to fill it in; the page only shows the parts that have something to say.">
        <ExtrasGrid>
          <Extra title="Run sheet" now={count(g.runsheet?.length, 'time', 'No times yet')}>
            <Hint>The times guests see for the day. The forecast uses these times.</Hint>
            <Rows rows={(g.runsheet ?? []).map((r) => ({ t: r.t, what: r.what, where: r.where ?? '' }))} cols={[...RUN.cols]} blank={{ ...RUN.blank }} addLabel="+ Add item" onChange={(runsheet) => set({ ...g, runsheet })} />
          </Extra>
          <Extra title="Parking" now={[g.parking?.trim() && 'Parking', g.parkDirections?.trim() && 'directions', g.parkVideo?.trim() && 'video'].filter(Boolean).join(' · ') || 'Not added yet'}>
            <Hint>Where to park and how to find the ceremony from the car park. A short video helps at a big venue.</Hint>
            {f('parking', 'Parking', true)}
            {f('parkDirections', 'Finding the ceremony', true)}
            {f('parkVideo', 'Parking video (YouTube or Google Drive link)', false, 'https://youtu.be/…')}
          </Extra>
          <Extra title="Getting home" now={short(g.transport)}>
            <Hint>Shuttles, taxis and rideshare: how guests get home at the end of the night.</Hint>
            {f('transport', 'Getting home', true)}
          </Extra>
          <Extra title="Menu" now={(g.menu ?? []).map((m) => m.course).filter(Boolean).join(', ') || 'No menu yet'}>
            <Hint>The set menu by course. Guests with dietary needs also see their own meal.</Hint>
            <Rows
              rows={(g.menu ?? []).map((m) => ({ course: m.course, a: m.a, b: m.b ?? '' }))}
              cols={[{ key: 'course', label: 'Course', width: 'w-[120px]' }, { key: 'a', label: 'Dish one' }, { key: 'b', label: 'Dish two (optional)' }]}
              blank={{ course: '', a: '', b: '' }}
              addLabel="+ Add course"
              onChange={(menu) => set({ ...g, menu })}
            />
          </Extra>
          <Extra title="Seating note" now={short(g.tableNote, 'No note')}>
            <Hint>Each guest sees their own table; this note sits under the seating plan.</Hint>
            {f('tableNote', 'Note under the seating plan', true)}
          </Extra>
          {placeExtras(g, set)}
          <Extra title="Photos" now={g.photoUrl?.trim() ? 'Your own album link' : 'Your photo page'}>
            <Hint>Where guests add their photos. Leave it empty to use your own photo page.</Hint>
            {f('photoUrl', 'Photo album link', false, 'https://…')}
          </Extra>
          {contactsExtra(g, set, 'Who guests call on the day, such as you, the venue and the local taxi company.')}
          <Extra title="Quick answers" now={count(g.faq?.length, 'question', 'No questions yet')}>
            <Hint>The questions guests ask the night before.</Hint>
            <Rows rows={(g.faq ?? []).map((q) => ({ q: q.q, a: q.a }))} cols={[{ key: 'q', label: 'Question' }, { key: 'a', label: 'Answer', long: true }]} blank={{ q: '', a: '' }} addLabel="+ Add question" onChange={(faq) => set({ ...g, faq })} />
          </Extra>
        </ExtrasGrid>
      </Section>
    </>
  );
}

function DayoutEditor({ g, set }: { g: DayoutGuide; set: (g: DayoutGuide) => void }) {
  // This editor's own steps, numbered from 1 in reading order each time it draws.
  let k = 0;
  const n = () => ++k;
  const f = (key: keyof DayoutGuide & string, label: string, long = false, ph = '') => (
    <TextField key={key} label={label} long={long} placeholder={ph} value={String(g[key] ?? '')} onChange={(v) => set({ ...g, [key]: v })} />
  );
  return (
    <>
      <Section n={n()} title="The essentials" hint="What every guest reads first: the date, the times and where everyone meets. Everything under Extras is optional.">
        <Grid>
          {f('date', 'Date line', false, 'Saturday 20 November 2027')}
          {f('arriveBy', 'Arrive by (activity)', false, '9:30am')}
          {f('activityTime', 'Activity starts', false, '10:00am')}
          {f('picnicTime', 'Main gathering time', false, '12:00pm')}
          {f('picnicWhere', 'Where everyone meets', false, 'By the river')}
          {f('address', 'Address')}
        </Grid>
      </Section>
      <Section n={n()} title="Extras" hint="Each card shows what’s set now. Tap one to fill it in; the page only shows the parts that have something to say.">
        <ExtrasGrid>
          <Extra title="Photo at the top" now={g.hero?.trim() ? 'Photo added' : 'No photo'}>
            <Hint>The photo across the top of the guide.</Hint>
            {f('hero', 'Photo (link)', false, '/seed-media/valley-30th.jpg')}
          </Extra>
          <Extra title="The day" now={count(g.runsheet?.length, 'time', 'No times yet')}>
            <Hint>The run of the day. The forecast uses these times.</Hint>
            <Rows rows={(g.runsheet ?? []).map((r) => ({ t: r.t, what: r.what, where: r.where ?? '' }))} cols={[...RUN.cols]} blank={{ ...RUN.blank }} addLabel="+ Add item" onChange={(runsheet) => set({ ...g, runsheet })} />
          </Extra>
          <Extra title="Plan by their answer" now={g.choiceKey ? `By their answer to “${g.choiceKey}”` : 'Everyone sees the same plan'}>
            <Hint>Guests who answered yes to the activity see the activity plan; everyone else sees the gathering plan.</Hint>
            <Grid>
              {f('choiceKey', 'RSVP question key', false, 'ride')}
              {f('yesAnswer', 'The "yes" answer', false, 'Yes, I will ride')}
              {f('unsureAnswer', 'The "not sure" answer', false, 'Not sure yet')}
            </Grid>
          </Extra>
          <Extra title="What to bring" now={(g.bring ?? []).filter(Boolean).join(', ') || 'Nothing listed yet'}>
            <Hint>The packing list guests tick off.</Hint>
            <Lines items={g.bring ?? []} label="Item" addLabel="+ Add item" onChange={(bring) => set({ ...g, bring })} />
          </Extra>
          <Extra title="Dress and sign-off" now={[g.dress, g.signoff].filter((x) => x?.trim()).join(' · ') || 'Not added yet'}>
            <Grid>
              {f('dress', 'Dress', false, 'Country casual')}
              {f('signoff', 'Sign-off', false, 'Happy trails')}
            </Grid>
          </Extra>
          <Extra title="Getting there and home" now={short(g.transport)}>
            {f('transport', 'Getting there and home', true)}
          </Extra>
          {placeExtras(g, set)}
          {contactsExtra(g, set, 'Who guests can call.')}
        </ExtrasGrid>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- share a preview

/**
 * Links to send people for their opinion before anything goes out: the invitation (as someone without
 * their link sees it) and each event's night-before page with a stand-in guest. Nothing is sent to
 * guests and no reply is recorded. The night-before links carry a secret code; turning sharing off
 * makes every link sent so far stop working.
 */
function SharePreview({ data, onChange }: { data: PagesData; onChange: (d: PagesData) => void }) {
  const { wid } = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const origin = window.location.origin;
  const base = `${origin}/w/${data.slug}`;
  const links = [
    { label: 'The invitation', url: `${base}/?preview=1` },
    ...(data.share ? data.events.filter((e) => data.guides[e.key]).map((e) => ({ label: `${e.name}: the night-before page`, url: `${base}/tomorrow/${encodeURIComponent(e.key)}?preview=1&share=${encodeURIComponent(data.share!)}` })) : []),
  ];
  const set = async (on: boolean) => {
    setBusy(true);
    try {
      onChange(await pagesApi.share(wid, on));
      toast(on ? 'Preview links ready' : 'Sharing turned off: the links sent so far no longer work');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = (url: string) => void navigator.clipboard?.writeText(url).then(() => toast('Link copied'));
  return (
    <section aria-label="Share a preview" className="flex flex-col gap-3 p-5 rounded-[16px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
      <div>
        <h2 className="m-0 font-display font-medium text-[24px]">Share a preview</h2>
        <p className="m-0 mt-1 text-[14px] text-[var(--adm-muted,#5b6a52)] max-w-[640px]">
          Send these to family or friends for their opinion. They see the pages exactly as guests will, with a stand-in guest. No texts are sent and nothing they tap is saved.
        </p>
      </div>
      {links.map((l) => (
        <div key={l.url} className="flex gap-2 items-center flex-wrap py-2 border-t border-[var(--adm-line,#ece3cc)]">
          <span className="font-medium min-w-[220px]">{l.label}</span>
          <a href={l.url} target="_blank" rel="noopener" className="text-[13px] !text-[var(--adm-ink,#33402f)]">
            Open
          </a>
          <Pill kind="dashed" onClick={() => copy(l.url)}>
            Copy link
          </Pill>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`What do you think? ${l.url}`)}`}
            target="_blank"
            rel="noopener"
            className="py-[7px] px-[14px] rounded-full border border-[var(--adm-line,#c6b794)] text-[13px] no-underline !text-[var(--adm-ink,#33402f)] hover:bg-[var(--adm-tint,#efe7d3)]"
          >
            WhatsApp
          </a>
        </div>
      ))}
      {data.share ? (
        <button type="button" disabled={busy} onClick={() => void set(false)} className="self-start p-0 border-0 bg-transparent text-[13px] underline cursor-pointer text-[#7a4a37]">
          Turn off the night-before preview links
        </button>
      ) : (
        <Pill kind="primary" className="self-start" disabled={busy} onClick={() => void set(true)}>
          Make night-before preview links
        </Pill>
      )}
    </section>
  );
}

/** A latitude or longitude: typed as you like ("-", "-33.", "-33.37"), saved once it's a number. */
function CoordField({ label, value, placeholder, hint, onChange }: { label: string; value: number | undefined; placeholder: string; hint: string; onChange: (n: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  return (
    <TextField
      label={label}
      value={text}
      placeholder={placeholder}
      hint={hint}
      onChange={(v) => {
        const t = v.replace(/[^\d.-]/g, '');
        setText(t);
        if (t.trim() === '') onChange(undefined);
        else if (/^-?\d+(\.\d+)?$/.test(t)) onChange(Number(t));
      }}
    />
  );
}
