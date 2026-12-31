import type { EnvelopeOptions } from './EnvelopeExtras';
/** Guest API: the invitation, the night-before guides and the photo page. */
import type { DayoutGuide, Forecast, ReceptionGuide, SealColour, SealLetters, SealStyle, TableShape, TimelineItem, Motion, Scene } from '@wp/shared';

export interface GuestInvitation {
  token: string;
  people: { idx: number; name: string; diet: string }[];
  seatsHeld: number;
  invited: string[];
  rsvp: Record<string, { attending: boolean | null; count: number; answers: Record<string, string> }>;
  message: string;
  repliedAt: string | null;
  /** Someone on this invitation is in the wedding party (they have a run sheet of their own). */
  party?: boolean;
}

export interface InvitePayload {
  wedding: { slug: string; name1: string; name2: string; monogram: string; theme: string; timezone: string };
  /** Free plan: the small "Made with" line shows under the invitation (never on a paid one). */
  branded?: boolean;
  content: {
    initials?: string; rsvpBy?: string; rideTime?: string; directionsUrl?: string; registryUrl?: string; giftAccount?: string;
    giftAccountLabel?: string; audioUrl?: string; rsvpEmail?: string; seal?: SealColour;
    /** What is pressed into the seal, how the letters are cut, and their own words on it. */
    sealDesign?: { style?: SealStyle; letters?: SealLetters; text?: string };
    envelope?: EnvelopeOptions;
    /** How the envelope opens (one of OPENINGS); the classic lift when unset. */
    opening?: string;
    /** A moving scene over the opening (one of MOTIONS); the look's own when unset. */
    motion?: Motion;
    /** A full-screen opening scene (one of SCENES); the design's own when unset. */
    scene?: Scene;
    /** Their photo (images.backdrop) behind the words. */
    backdrop?: { where?: 'none' | 'welcome' | 'all'; veil?: number };
    /** Their own film behind their names (a video file link), or ''. */
    film?: string;
    custom?: { paper?: string; ink?: string; accent?: string; soft?: string; envelope?: string; names?: 'script' | 'caps' | 'vibes' | 'parisienne' | 'playfair'; nameSize?: number };
    images?: Record<string, string>;
    hidden?: Record<string, boolean>;
    /** The dress code's colour swatches: shown unless false (send-24 item 5). */
    dressPalette?: boolean;
    /** Guest extras (Jobs 54-57): sent only when switched on. */
    quickMenu?: { enabled?: boolean };
    /** The couple's own order of the sections, by the design's section name. */
    order?: string[];
    lists?: Record<string, { q: string; a: string[] }[]>;
    timeline?: TimelineItem[];
    timelines?: Record<string, TimelineItem[]>;
  };
  texts: Record<string, string>;
  events: { key: string; name: string; startsAt: string; slot: number; questions: { key: string; label: string; type: string; options?: string[] }[]; shuttles?: boolean; venue?: string; address?: string; /** The date is still to be set: no Add to calendar. */ tbc?: boolean }[];
  invitation: GuestInvitation | null;
  /** "Who's who" in the wedding party, when the couple shows it (side '' is neither side). */
  party?: { sides: { p1: string; p2: string }; people: { name: string; role: string; side: 'p1' | 'p2' | '' }[] } | null;
}

export interface RsvpBody {
  token: string;
  events: Record<string, { attending: boolean; answers?: Record<string, string> }>;
  count: number;
  diet: string;
  message: string;
}

export interface GuidePayload {
  wedding: { slug: string; name1: string; name2: string; monogram: string; theme: string; timezone: string };
  images: Record<string, string>;
  event: { key: string; name: string; startsAt: string; slot: number };
  guide: ReceptionGuide | DayoutGuide;
  texts: Record<string, string>;
  guest: {
    token: string;
    people: { idx: number; name: string; diet: string; tableId: string | null; /** Their chair at the table, when the couple chose one. */ seat?: number | null; meals: { e: string; m: string; d: string } }[];
    attending: boolean | null;
    answers: Record<string, string>;
  };
  seating: {
    aspect: string;
    planImg: string;
    tables: { id: string; name: string; shape: TableShape; dir: 'h' | 'v'; len: number; x: number; y: number }[];
    features: { label: string; x: number; y: number; w: number; h: number }[];
  } | null;
  mates: Record<string, string[]>;
  weather: Forecast | null;
  photoUrl: string;
}

export interface PhotoEvent {
  key: string;
  name: string;
  startsAt: string;
  slot: number;
}
export interface PhotoPagePayload {
  wedding: { slug: string; name1: string; name2: string; theme: string; monogram?: string; timezone?: string };
  /** Every event (each has its own album); `event` is the one this page is for, if the link names one. */
  events?: PhotoEvent[];
  event?: PhotoEvent | null;
  images: Record<string, string>;
  name: string;
  linked: boolean;
  /** Opened from the table-card QR code (anyone at the tables, giving their name). */
  qr?: boolean;
  open: boolean;
  /** The couple has shared the album (everyone's photos). */
  album?: boolean;
  /** The frames and looks the couple offers, and the look to start on (all of them when not set). */
  looks?: { frames?: string[]; looks?: string[]; def?: string } | null;
  texts: Record<string, string>;
}

export class GuestApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const go = () => fetch(`/api${path}`, { ...init, headers: init?.body ? { 'content-type': 'application/json' } : undefined });
  let res = await go();
  // Briefly busy (503): nothing was saved, so try again quietly before saying anything.
  for (let i = 0; i < 3 && res.status === 503; i++) {
    await new Promise((ok) => setTimeout(ok, 400 * (i + 1)));
    res = await go();
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: { message: string } }) | null;
  if (!res.ok) throw new GuestApiError(res.status, body?.error?.message ?? 'Something went wrong.');
  return body as T;
}

export const guestApi = {
  invite: (slug: string, token: string | null, preview: boolean) =>
    call<InvitePayload>(`/p/${encodeURIComponent(slug)}/invite${token ? `?g=${encodeURIComponent(token)}${preview ? '&preview=1' : ''}` : ''}`),
  /** Finds a guest by name; their link is texted to their own mobile (never shown here). */
  find: (slug: string, name: string) => call<{ found: true; texted: boolean }>(`/p/${encodeURIComponent(slug)}/find`, { method: 'POST', body: JSON.stringify({ name }) }),
  rsvp: (slug: string, body: RsvpBody) => call<{ ok: true; invitation: GuestInvitation }>(`/p/${encodeURIComponent(slug)}/rsvp`, { method: 'POST', body: JSON.stringify(body) }),
  guide: (slug: string, token: string, event?: string, preview = false, share = '') =>
    call<GuidePayload>(
      `/p/${encodeURIComponent(slug)}/guide?g=${encodeURIComponent(token)}${event ? `&event=${encodeURIComponent(event)}` : ''}${preview ? '&preview=1' : ''}${share ? `&share=${encodeURIComponent(share)}` : ''}`,
    ),
  photos: (slug: string, token: string, event = '', code = '') =>
    call<PhotoPagePayload>(`/p/${encodeURIComponent(slug)}/photos?g=${encodeURIComponent(token)}${event ? `&event=${encodeURIComponent(event)}` : ''}${code ? `&t=${encodeURIComponent(code)}` : ''}`),
  /** The thank-you page, after the day (their words, and the photos once ready). */
  thanks: (slug: string, token: string) => call<ThanksPayload>(`/p/${encodeURIComponent(slug)}/thanks${token ? `?g=${encodeURIComponent(token)}` : ''}`),
  /** Their conversation with the couple (needs their own link). */
  messages: (slug: string, token: string) =>
    call<{ couple: string; messages: { id: string; from: 'guest' | 'couple'; kind: string; body: string; at: string }[] }>(`/p/${encodeURIComponent(slug)}/messages?g=${encodeURIComponent(token)}`),
  /** A wedding party member's own run sheet (needs their own link). */
  party: (slug: string, token: string) => call<PartyPayload>(`/p/${encodeURIComponent(slug)}/party?g=${encodeURIComponent(token)}`),
  /** The wedding party portal: who's signed in, sign in and out, set or reset a password. */
  portalMe: (slug: string) => call<PortalMe>(`/p/${encodeURIComponent(slug)}/portal/me`),
  portalLogin: (slug: string, email: string, password: string) => call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/portal/login`, { method: 'POST', body: JSON.stringify({ email, password }) }),
  portalLogout: (slug: string) => call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/portal/logout`, { method: 'POST', body: '{}' }),
  portalLink: (slug: string, t: string) => call<{ name: string; role: string; couple: string; theme: string; email: string; setUp: boolean }>(`/p/${encodeURIComponent(slug)}/portal/link?t=${encodeURIComponent(t)}`),
  /** `login`: what they'll sign in with, an email or a mobile. */
  portalSetPassword: (slug: string, t: string, password: string, login?: string) =>
    call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/portal/password-link`, { method: 'POST', body: JSON.stringify({ t, password, ...(login ? (login.includes('@') ? { email: login } : { phone: login }) : {}) }) }),
  portalForgot: (slug: string, email: string) => call<{ ok: true; message: string }>(`/p/${encodeURIComponent(slug)}/portal/forgot`, { method: 'POST', body: JSON.stringify({ email }) }),
  portalPassword: (slug: string, current: string, next: string) => call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/portal/password`, { method: 'POST', body: JSON.stringify({ current, next }) }),
  /** A party member ticks or adds their own things (saved with the couple's plan). */
  partyAct: (slug: string, body: PartyAct) => call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/party`, { method: 'POST', body: JSON.stringify(body) }),
  /** Shuttle runs for their events, seats left, and theirs. */
  shuttles: (slug: string, token: string) => call<ShuttlePayload>(`/p/${encodeURIComponent(slug)}/shuttles?g=${encodeURIComponent(token)}`),
  bookShuttle: (slug: string, token: string, shuttleId: string, seats: number) =>
    call<ShuttlePayload>(`/p/${encodeURIComponent(slug)}/shuttles`, { method: 'POST', body: JSON.stringify({ token, shuttleId, seats }) }),
  /** Ask for a song (the couple passes requests to the DJ). */
  requestSong: (slug: string, token: string, title: string, artist: string) =>
    call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/songs`, { method: 'POST', body: JSON.stringify({ token, title, artist }) }),
  /** The message board (a public wall; needs their own link). */
  board: (slug: string, token: string) => call<BoardPayload>(`/p/${encodeURIComponent(slug)}/board?g=${encodeURIComponent(token)}`),
  boardPost: (slug: string, token: string, body: string, parent?: string) =>
    call<{ ok: true; pending: boolean }>(`/p/${encodeURIComponent(slug)}/board`, { method: 'POST', body: JSON.stringify({ token, body, ...(parent ? { parent } : {}) }) }),
  /** Heart on (liked) or off; saying which means a quiet retry can't undo a tap that landed. */
  boardLike: (slug: string, token: string, id: string, liked: boolean) =>
    call<{ liked: boolean; likes: number }>(`/p/${encodeURIComponent(slug)}/board/${encodeURIComponent(id)}/like`, { method: 'POST', body: JSON.stringify({ token, liked }) }),
  boardRemove: (slug: string, token: string, id: string) =>
    call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/board/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify({ token }) }),
  sendMessage: (slug: string, token: string, body: string, kind: 'message' | 'support' | 'question') =>
    call<{ ok: true }>(`/p/${encodeURIComponent(slug)}/messages`, { method: 'POST', body: JSON.stringify({ token, body, kind }) }),
  /** One photo, into an event's album; the server checks it really is one. */
  uploadPhoto: async (slug: string, token: string, by: string, photo: Blob, event = '', look = '', code = '', rawOf = '') => {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/photos?g=${encodeURIComponent(token)}${event ? `&event=${encodeURIComponent(event)}` : ''}${code ? `&t=${encodeURIComponent(code)}` : ''}${rawOf ? `&raw=${encodeURIComponent(rawOf)}` : ''}`, {
      method: 'PUT',
      // A video keeps its look as a setting (shown when it plays); a photo has it drawn in already.
      headers: { 'content-type': photo.type || 'image/jpeg', 'X-Photo-By': encodeURIComponent(by), ...(look ? { 'X-Photo-Look': look } : {}) },
      body: photo,
    });
    if (!res.ok) throw new GuestApiError(res.status, ((await res.json().catch(() => null)) as { error?: { message: string } } | null)?.error?.message ?? 'Upload failed');
    return ((await res.json().catch(() => null)) as { id?: string } | null)?.id ?? '';
  },
  /** The small copy for the album grid (best effort: the photo itself is already safe). */
  uploadThumb: async (slug: string, token: string, id: string, thumb: Blob) => {
    await fetch(`/api/p/${encodeURIComponent(slug)}/photos/${encodeURIComponent(id)}/thumb?g=${encodeURIComponent(token)}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: thumb }).catch(() => undefined);
  },
};

export interface BoardPost {
  id: string;
  parentId: string | null;
  author: string;
  body: string;
  at: string;
  pinned: boolean;
  couple: boolean;
  mine: boolean;
  pending: boolean;
  likes: number;
  liked: boolean;
  replies: BoardPost[];
}
export interface ShuttlePayload {
  party: number;
  events: { key: string; name: string; startsAt: string; runs: { id: string; time: string; from: string; to: string; note: string; left: number; mine: number }[] }[];
}
export interface PortalMe {
  signedIn: boolean;
  couple: string;
  theme: string;
  signInRequired: boolean;
  name?: string;
  role?: string;
  email?: string;
  token?: string;
}
export interface PartyAct {
  token: string;
  personId: string;
  action: 'task' | 'add-task' | 'remove-task' | 'packed' | 'add-pack' | 'own-pack' | 'remove-pack';
  id?: string;
  text?: string;
  done?: boolean;
}
export interface PartyMine {
  personId: string;
  name: string;
  role: string;
  /** A personal message from the couple. */
  message?: string;
  tasks: { id: string; text: string; due: string; done: boolean; mine: boolean }[];
  packed: string[];
  pack: { text: string; done: boolean }[];
  /** Their own calendar feed (https …/x.ics): subscribe on their phone. */
  calendar?: string;
  /** Their side's look (bought, hired or their own) with their size and fitting; null when not on a side. */
  outfit?: { how: '' | 'buy' | 'hire' | 'own'; payer?: '' | 'us' | 'them' | 'split'; each?: number; what: string; colour: string; where: string; orderBy: string; returnBy: string; notes: string; size: string; fitting: string; collected: boolean } | null;
  /** Their side's hens or bucks night, once there's a date or place. */
  night?: { title: string; date: string; place: string; organiser: string } | null;
}

export interface PartyPayload {
  /** Each member on this link: their to-dos and what they've packed. */
  mine?: PartyMine[];
  couple: string;
  names: { p1: string; p2: string };
  theme: string;
  me: { name: string; role: string }[];
  /** What the two sides are called ("Bride", "Groom" by default). */
  sides?: { p1: string; p2: string };
  party: { name: string; role: string; side: 'p1' | 'p2' | ''; phone?: string }[];
  /** What the couple lets this member see and do (signed in to the portal). */
  perms?: Record<'runsheet' | 'tasks' | 'addTasks' | 'sideTasks' | 'packing' | 'speeches' | 'people' | 'vendors' | 'guests' | 'seating', boolean>;
  /** Signed in to the portal: who (and their invitation's link). */
  account?: { name: string; token: string } | null;
  vendors?: { name: string; category: string; arrival: string; phone: string; contact: string }[];
  guests?: { coming: number; invited: number; waiting: number };
  seating?: { table: string; people: string[] }[];
  events: {
    key: string;
    name: string;
    startsAt: string;
    note: string;
    items: { time: string; until: string; title: string; detail: string; place: string; who: string[] }[];
    packing?: { text: string; who: string[] }[];
    /** The speaking order, and what this member holds on the day. */
    speeches?: { who: string; minutes: number }[];
    holding?: string[];
  }[];
}
export interface ThanksPayload {
  wedding: { slug: string; name1: string; name2: string; monogram: string; theme: string };
  /** Their first names (with their own link). */
  guest: string;
  heading: string;
  message: string;
  signoff: string;
  photo: string;
  /** The shared album is open to them (the couple said the photos are ready). */
  album: boolean;
  /** The photographer's gallery, once ready. */
  gallery: string;
  /** They can add their own photos (their own link). */
  addPhotos: boolean;
}
export interface BoardPayload {
  on: boolean;
  /** The wedding's theme (the board's colours come with it: no second request). */
  theme?: string;
  approve: boolean;
  couple: string;
  me: string;
  posts: BoardPost[];
}
