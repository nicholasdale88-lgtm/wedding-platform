import { useRef, useState, type CSSProperties } from 'react';
import { ApiError, homeBannerApi, type Overview } from '../lib/api';
import { PHOTO_ACCEPT, PhotoProblem } from '../lib/photoFile';
import { bannerPhoto, MAX_HOME_BANNER } from '../lib/shrinkFile';
import { useAdmin } from './Shell';
import { useMedia } from './ui';

/**
 * The couple's Home banner photo (build-specs-07 Job 51; art: docs/specs/hero-banner/art-spec-for-claude-code.md).
 * Their own photo, separate from the invitation's, under a plum scrim with their names in script, the days to
 * go, the date and the venue, and the replies so far; or, with no photo, a plain ivory banner with Add a photo.
 * Only the couple sees it. The pencil (Change photo) and Add a photo open the same picker as Settings' row.
 */
const PLUM = '#3a2532';
const PLUM_MID = '#7a3b4f';
const IVORY = '#fbf8f0';
const SCRIM_WIDE = 'linear-gradient(90deg, #3a2532 0%, rgba(58,37,50,.92) 36%, rgba(58,37,50,.70) 52%, rgba(58,37,50,.28) 70%, rgba(58,37,50,0) 82%)';
const SCRIM_TALL = 'linear-gradient(0deg, #3a2532 0%, rgba(58,37,50,.92) 30%, rgba(58,37,50,.70) 48%, rgba(58,37,50,.28) 68%, rgba(58,37,50,0) 82%)';
const IVORY_TEXTURE = 'radial-gradient(120% 80% at 0% 100%, rgba(122,59,79,.10), transparent 55%), radial-gradient(90% 70% at 100% 0%, rgba(58,37,50,.07), transparent 50%)';

/** The pencil (icons/edit-pencil.svg): 24 grid, 1.5 round stroke, currentColor. */
export function PencilIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15.5 4.5l4 4L9 19l-5 1 1-5z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  );
}

/** The one picker: a file chooser (a phone offers its library and camera), then the photo is shrunk and sent. */
export function useBannerPicker() {
  const { wid, reload } = useAdmin();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // The sample can't keep a photo: that's said as a note about the sample, not as a failure.
  const [sample, setSample] = useState(false);
  const chosen = async (file: File | undefined) => {
    if (!file) return;
    setProblem('');
    setSample(false);
    if (file.size > MAX_HOME_BANNER && !file.type.startsWith('image/')) return setProblem('That photo is over 15 MB. Try a smaller one.');
    setBusy(true);
    try {
      const photo = await bannerPhoto(file);
      if (photo.size > MAX_HOME_BANNER) throw new Error('That photo is over 15 MB. Try a smaller one.');
      await homeBannerApi.upload(wid, photo);
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'demo') {
        setSample(true);
        setProblem('This is the sample, so your photo isn’t kept here. Start your wedding to add your own banner photo.');
      } else setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => (setProblem(''), setSample(false));
  const remove = async () => {
    if (!window.confirm('Remove your Home banner photo? Home goes back to the plain banner.')) return;
    setBusy(true);
    setProblem('');
    try {
      await homeBannerApi.remove(wid);
      await reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = (
    <input
      ref={input}
      type="file"
      accept={PHOTO_ACCEPT}
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const el = e.currentTarget;
        void chosen(el.files?.[0]).finally(() => {
          el.value = '';
        });
      }}
    />
  );
  const notice = problem ? (
    <PhotoProblem tone={sample ? 'note' : 'problem'} onDismiss={dismiss}>
      {problem}
    </PhotoProblem>
  ) : null;
  return { open: () => input.current?.click(), field, busy, problem, notice, remove };
}

/** The photo's address (the sample's own picture, or the couple's, private to them). */
export const bannerSrc = (wid: string, o: Overview) => (o.homeBanner ? (o.homeBanner.src ?? homeBannerApi.src(wid, o.homeBanner.at)) : null);

export function HomeBanner({ o }: { o: Overview }) {
  const { wid } = useAdmin();
  const mob = useMedia('(max-width: 759px)');
  const picker = useBannerPicker();
  const [failed, setFailed] = useState('');
  const src = bannerSrc(wid, o);
  const photo = !!src && failed !== src;
  const first1 = o.wedding.name1.split(' ')[0] || o.wedding.name1;
  const first2 = o.wedding.name2.split(' ')[0] || o.wedding.name2;
  const long = `${first1} & ${first2}`.length > 22;
  const nameSize = mob ? (long ? 34 : 40) : long ? 44 : 52;
  const ev = o.events.find((e) => e.key === o.focus) ?? o.events[0];
  let date = '';
  try {
    date = ev?.startsAt ? new Date(ev.startsAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: o.wedding.timezone || 'Australia/Sydney' }) : '';
  } catch {
    date = '';
  }
  const meta = [o.daysToGo !== null && o.daysToGo >= 0 ? `${o.daysToGo} ${o.daysToGo === 1 ? 'day' : 'days'}` : '', date, ev?.venue?.trim() ?? ''].filter(Boolean).join(' · ');
  const n = o.guests;
  const replied = n ? n.guests - n.awaiting : 0;
  const share = n?.guests ? Math.round((replied / n.guests) * 100) : 0;
  const ink = photo ? IVORY : PLUM;
  const frame: CSSProperties = photo
    ? { height: mob ? 300 : 220, borderRadius: mob ? 18 : 22, background: PLUM }
    : { minHeight: mob ? 200 : 220, borderRadius: mob ? 18 : 22, background: `${IVORY_TEXTURE}, ${IVORY}`, boxShadow: 'inset 0 0 0 1px rgba(58,37,50,.10)' };
  // A phone: 20px in from each side (the page's own 16px and 4 more): 350 wide at 390, 335 at 375.
  const place: CSSProperties = mob ? { marginInline: 4, width: 'calc(100% - 8px)' } : {};
  return (
    <section aria-label="Your wedding" data-home-banner={photo ? 'photo' : 'ivory'} className="group relative overflow-hidden w-full max-w-[960px]" style={{ ...frame, ...place }}>
      {picker.field}
      {photo ? (
        <>
          <img
            src={src!}
            alt=""
            decoding="async"
            onError={() => setFailed(src!)}
            className="absolute inset-0 w-full h-full object-cover"
            style={{ objectPosition: mob ? '50% 35%' : '58% 42%' }}
          />
          <span aria-hidden className="absolute inset-0" style={{ background: mob ? SCRIM_TALL : SCRIM_WIDE }} />
        </>
      ) : (
        <span aria-hidden className="absolute inset-0 opacity-[.35] mix-blend-multiply" style={{ backgroundImage: 'url("/themes/_shared/paper-fibre.svg")', backgroundSize: '240px 240px' }} />
      )}
      <div className={`relative h-full flex flex-col ${photo ? (mob ? 'justify-end px-5 pb-6' : 'justify-center px-11') : mob ? 'px-5 pt-6 pb-4' : 'px-11 pt-8 pb-5'} gap-[10px]`} style={{ color: ink }}>
        <h1 className="m-0 font-script font-normal leading-[1.05]" style={{ fontSize: nameSize }}>
          {first1}{' '}
          <span className="inline-block" style={{ fontSize: '.8em', transform: 'translateY(-.08em)' }}>
            &amp;
          </span>{' '}
          {first2}
          <span className="sr-only">: {n ? `${replied} of ${n.guests} guests have replied` : 'your wedding'}</span>
        </h1>
        {meta && (
          <p className="m-0 font-display font-medium tracking-[.02em]" style={{ fontSize: mob ? 14 : 16 }}>
            {meta}
          </p>
        )}
        {n && (
          <div
            role="meter"
            aria-label="Guests who have replied"
            aria-valuemin={0}
            aria-valuemax={n.guests}
            aria-valuenow={replied}
            aria-valuetext={`${replied} of ${n.guests} guests have replied`}
            className="h-[6px] rounded-[99px] overflow-hidden"
            style={{ width: mob ? '100%' : 220, maxWidth: 220, background: photo ? 'rgba(251,248,240,.22)' : 'rgba(58,37,50,.12)' }}
          >
            <div className="h-full rounded-[99px]" style={{ width: `${share}%`, background: photo ? IVORY : PLUM_MID }} />
          </div>
        )}
        {!photo && (
          <button
            type="button"
            onClick={picker.open}
            disabled={picker.busy}
            className="self-start mt-1 -ml-1 inline-flex items-center min-h-[44px] px-1 border-0 bg-transparent font-sans font-semibold text-[15px] cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ color: PLUM_MID, outlineColor: PLUM_MID }}
          >
            {picker.busy ? 'Adding…' : 'Add a photo'}
          </button>
        )}
        {picker.notice}
      </div>
      {photo && (
        <button
          type="button"
          aria-label="Change photo"
          title="Change photo"
          onClick={picker.open}
          disabled={picker.busy}
          className={`absolute top-4 right-4 w-11 h-11 inline-flex items-center justify-center rounded-full border-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fbf8f0] ${mob ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 motion-reduce:transition-none'}`}
          style={{ background: IVORY, color: PLUM, boxShadow: '0 2px 8px rgba(58,37,50,.18)' }}
        >
          <PencilIcon />
        </button>
      )}
    </section>
  );
}

/** Settings' row (56px): the photo (or a plain ivory swatch), "Home banner photo", and Change; Remove when one is set. */
export function HomeBannerRow() {
  const { wid, overview: o } = useAdmin();
  const picker = useBannerPicker();
  const [failed, setFailed] = useState('');
  if (!o?.flags?.homeBannerPhoto) return null;
  const src = bannerSrc(wid, o);
  const photo = !!src && failed !== src;
  return (
    <section aria-label="Home banner photo" className="flex flex-col gap-1">
      {picker.field}
      <div className="flex items-center gap-3 min-h-[56px] py-[6px] px-3 rounded-[14px] border border-[var(--adm-line,#e2d7bc)] bg-[var(--adm-card,#fbf8f0)]">
        {photo ? (
          <img src={src!} alt="" width={44} height={44} onError={() => setFailed(src!)} className="flex-none w-11 h-11 rounded-[10px] object-cover" />
        ) : (
          <span aria-hidden className="flex-none w-11 h-11 rounded-[10px]" style={{ background: `${IVORY_TEXTURE}, ${IVORY}`, boxShadow: 'inset 0 0 0 1px rgba(58,37,50,.10)' }} />
        )}
        <span className="flex-1 min-w-0 flex flex-col">
          <strong className="text-[15px]">Home banner photo</strong>
          <span className="text-[13px] text-[var(--adm-muted,#5b6a52)]">Shown on your Home page</span>
        </span>
        {photo && (
          <button type="button" onClick={() => void picker.remove()} disabled={picker.busy} className="flex-none min-h-[44px] px-3 border-0 bg-transparent text-[14px] underline cursor-pointer text-[var(--adm-muted,#5b6a52)]">
            Remove photo
          </button>
        )}
        <button type="button" onClick={picker.open} disabled={picker.busy} className="flex-none min-h-[44px] px-4 rounded-full border border-[var(--adm-line,#c6b794)] bg-transparent text-[14px] font-semibold cursor-pointer text-[var(--adm-ink,#33402f)]">
          {picker.busy ? 'Saving…' : 'Change'}
        </button>
      </div>
      {picker.notice}
    </section>
  );
}
