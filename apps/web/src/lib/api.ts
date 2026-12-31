import type { CoupleStage, InclusionAnswer, OwnVenueView, VenuePhoto, VendorLook, AdDraft, AdsSettings, AdsState, GuestCounts, Tools } from '@wp/shared';
import type { AssistantAction, CompanyHelpPack, DayChecklist, Enquiry, FeeProposal, FeeProposalRevision, ProposalSummary, ProposalView, GuideContent, InvitationContent, Listing, ListingCard, ListingFields, VenueHit, RequestKind, EnquiryStageKey, Special, SpecialFields, Expo, ExpoPrefs, PartyRunsheet, PartySetup, PlannerKind, SeatChanges, SeatStage, Side, TableShape, TaskTotals, ContactGap } from '@wp/shared';
import { isDemo } from '../try/demoMode';
import { isVendorDemo, vendorDemo } from '../try/vendorDemo';
/** Typed client for the Worker API (same origin, cookies included). Errors carry the server's plain-English message. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Fired on the window when the server says the plan doesn't include something (detail: the feature). */
export const UPGRADE_EVENT = 'wp:upgrade';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Try the app (/admin/demo): a made-up wedding answered in the browser; nothing reaches the server.
  // Loaded only here, so guests' pages never download the sample (or the planner's form rules it uses).
  if (isDemo()) return (await import('../try/demo')).demoRequest<T>(path, init);
  // The sample vendor account (/vendors/me?sample=1): answered in the browser too.
  if (isVendorDemo()) {
    await new Promise((ok) => setTimeout(ok, 120));
    const r = vendorDemo(path.split('?')[0]!, (init.method ?? 'GET').toUpperCase(), init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {});
    if (r === null) throw new ApiError(400, 'demo', 'In the sample, that isn’t saved or sent.');
    return r as T;
  }
  let res: Response | undefined;
  // A save carries one Idempotency-Key for this action, sent again on each automatic retry: if the first try saved
  // and only its reply was lost or came back busy, the server answers with that result instead of saving twice.
  const write = ['POST', 'PUT', 'PATCH', 'DELETE'].includes((init.method ?? 'GET').toUpperCase());
  const key = write ? idempotencyKey() : '';
  const go = () =>
    fetch(`/api${path}`, {
      credentials: 'same-origin',
      // On a bad connection a request gives up after 30 seconds (and says so) instead of hanging.
      ...(init.signal || typeof AbortSignal === 'undefined' || !('timeout' in AbortSignal) ? {} : { signal: AbortSignal.timeout(30_000) }),
      ...init,
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}), ...init.headers },
    });
  // Briefly busy (503), slowed down for a moment (429, asked to wait 3 seconds or less), or the connection dropped
  // (a save only, once, quickly: the same key makes it safe): try again quietly before saying anything.
  let dropped = 0;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, dropped && !res ? 250 : 400 * i));
    try {
      res = await go();
    } catch {
      res = undefined;
      if (!write || dropped++ >= 1) break;
      continue;
    }
    const wait = Number(res.headers.get('retry-after'));
    if (i < 3 && (res.status === 503 || (res.status === 429 && write && wait > 0 && wait <= 3))) continue;
    break;
  }
  if (!res) throw new ApiError(0, 'offline', "Can't reach the server. Check your connection and try again.");
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string; feature?: string } } | null;
  if (!res.ok) {
    // Not in the wedding's plan: the admin shows the Upgrade card for it (admin/Upgrade.tsx, UpgradeWhenRefused).
    if (res.status === 402 && body?.error?.code === 'upgrade' && body.error.feature && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: body.error.feature }));
    }
    throw new ApiError(res.status, body?.error?.code ?? 'error', body?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return body as T;
}

/** A fresh key for one save (randomUUID where the browser has it). */
function idempotencyKey() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

const send = <T>(method: string, path: string, body?: unknown, version?: number) =>
  request<T>(path, {
    method,
    body: JSON.stringify(body ?? {}),
    headers: version === undefined ? {} : { 'If-Match': String(version) },
  });

export type Role = 'owner' | 'editor' | 'viewer';
export interface Me {
  /** staff: their role in the company portal, when they work on the app. */
  user: { id: string; email: string; superAdmin: boolean; staff?: string | null; perms?: string[]; staffName?: string };
  weddings: { id: string; slug: string; name1: string; name2: string; role: Role; event?: string | null; date?: string | null }[];
  /** Their vendor listing (the directory), when they have one. */
  vendor?: { slug: string; name: string } | null;
}

export interface EventInfo {
  id: string;
  key: string;
  name: string;
  pendingLabel: string;
  startsAt: string;
  sort: number;
  hasSeating: boolean;
  catered: boolean;
  questions: { key: string; label: string; type: string; options?: string[] }[];
}

export interface Person {
  id: string;
  idx: number;
  name: string;
  diet: string;
  table: string | null;
  meal: { entree: string; main: string; dessert: string };
  /** Their meal at each event: a special menu's id ('' the set menu) and any course changed just for them. */
  meals?: Record<string, { menu: string; entree: string; main: string; dessert: string }>;
  /** Their wedding party role ('' when they aren't in it). */
  role?: string;
  /** A child (everyone is an adult unless marked). */
  child?: boolean;
}

export interface Reply {
  attending: boolean | null;
  count: number;
  answers: Record<string, string>;
  message: string;
  via: string;
  updatedAt: string;
}

export interface Guest {
  id: string;
  phone: string | null;
  phoneDisplay: string;
  /** A second mobile on the invitation (the other person on it), or null. */
  phone2?: string | null;
  phone2Display?: string;
  /** The main contact's email ('' when none). */
  email?: string;
  /** How they hear from you: '' (text when there's a mobile, otherwise email), text, email or both. */
  channel?: '' | 'text' | 'email' | 'both' | 'phone';
  seatsHeld: number;
  party: string;
  /** Whose side they're on ('p1', 'p2', 'both' or ''), how they know the couple, and their circles (who knows who). */
  side?: '' | 'p1' | 'p2' | 'both';
  relation?: string;
  circles?: string[];
  /** Postal address (printed invitations), and how the invitation reaches them: digital, post (printed only) or both. */
  address?: { street: string; suburb: string; state: string; postcode: string; country: string };
  delivery?: 'digital' | 'post' | 'both';
  optOut: boolean;
  version: number;
  createdAt: string;
  openedAt: string | null;
  people: Person[];
  invited: string[];
  rsvp: Record<string, Reply>;
  repliedAt: string | null;
  lastSms: { name: string; at: string; status: string } | null;
  /** When its save the date card was ticked off as received (send-24 item 3), or null. */
  saveTheDateAt?: string | null;
}

export interface GuestDetail {
  guest: Guest;
  link: string;
  sms: { name: string; at: string; status: string }[];
  events: EventInfo[];
  campaigns: { id: string; name: string }[];
}

export interface Overview {
  /** The optional tools: what the couple switched on, and what shows (texts only once credits are bought). */
  tools?: { chosen: Tools; on: Tools; textsBought: boolean; credits: number | null };
  wedding: { id: string; slug: string; name1: string; name2: string; monogram?: string; theme?: string; timezone: string; adminName: string; adminLook?: { palette?: string; eventColours?: boolean; large?: boolean }; plan?: 'free' | 'basic' | 'essentials' | 'complete'; planRequested?: string; private?: boolean; rsvpClose?: string; seal?: { colour: NonNullable<InvitationContent['seal']>; design: NonNullable<InvitationContent['sealDesign']> }; qaTest?: boolean };
  total: number;
  replied: number;
  awaiting: number;
  /** About how many guests they expect (0 = not set). */
  expectedGuests?: number;
  yesInv: number;
  noInv: number;
  seatsHeld: number;
  /** Guests for the event in view (or the first): coming + can't come + still to reply = guests invited. */
  guests?: GuestCounts | null;
  events: { key: string; name: string; startsAt: string; venue: string; coming: number }[];
  diet: { people: number; serious: number; mealsSet: number };
  daysToGo: number | null;
  needsYou: { kind: string; title: string; detail: string; cta: string; link: string; event?: string }[];
  nextUp: { campaignId: string; name: string; sendAt: string }[];
  latest: { id: string; name: string; at: string; summary: string; message: string }[];
  nav: { guests: number; dietary: number; autopilot: number; smsLive: boolean; messages?: number };
  /** What the wedding party's sides are called ("Bride", "Groom" unless changed). */
  partySides?: { p1: string; p2: string };
  /** build-specs-07: the new couple menu (Jobs 48 to 50) and the Home banner photo (Job 51). */
  flags?: { oneBarNav: boolean; homeBannerPhoto: boolean; tenderBoard?: boolean };
  /** Their Home banner photo, when they've set one (`src`: the sample's own picture). */
  homeBanner?: { at: string; src?: string } | null;
  /** The event these figures are about (the admin's event switcher), or null for all. */
  focus?: string | null;
  perEvent?: { key: string; name: string; startsAt: string; invited: number; guests?: number; counts?: GuestCounts; yes: number; no: number; awaiting: number; coming: number; diet: number; seated: number; hasSeating: boolean; catered: boolean }[];
}

export interface GuestPatch {
  people?: string[];
  /** Which people are children, in order (adult unless marked). */
  children?: boolean[];
  phone?: string | null;
  phone2?: string | null;
  email?: string | null;
  channel?: '' | 'text' | 'email' | 'both' | 'phone';
  seatsHeld?: number;
  party?: string;
  side?: '' | 'p1' | 'p2' | 'both';
  relation?: string;
  circles?: string[];
  address?: Partial<{ street: string; suburb: string; state: string; postcode: string; country: string }>;
  delivery?: 'digital' | 'post' | 'both';
  invited?: string[];
  table?: string | null;
  /** The event the table is for (the section it was typed in). */
  tableEvent?: string;
}
export interface RsvpPut {
  events: Record<string, { attending: boolean | null; answers?: Record<string, string> }>;
  count?: number;
  diet?: string;
  message?: string;
}

const w = (wid: string) => `/a/w/${encodeURIComponent(wid)}`;

export const api = {
  me: () => request<Me>('/a/me'),
  /**
   * Who's signed in, for public pages: { me: null } when signed out (a 200, so no 401 in the console).
   * The sample apps answer it in the browser as /a/me.
   */
  session: async (): Promise<{ me: Me | null }> => (isDemo() || isVendorDemo() ? { me: await request<Me>('/a/me').catch(() => null) } : request<{ me: Me | null }>('/a/session')),
  /** Book a free trial (/try) before the sample app opens. */
  bookTrial: (b: { name1: string; name2: string; email: string; date: string; news: boolean; website: string }) => send<null>('POST', '/site/trial', b),
  login: (email: string, passcode: string) => send<Me>('POST', '/a/auth/login', { email, passcode }),
  logout: () => send<{ ok: true }>('POST', '/a/auth/logout'),
  /** Forgot your passcode: emailed: false when the site can't send email yet. */
  /** `to`: where the emailed link lands once the new passcode is set. */
  forgot: (email: string, to: 'admin' | 'vendor' | 'company' = 'admin') => send<{ ok: true; emailed: boolean }>('POST', '/a/auth/forgot', to === 'admin' ? { email } : { email, to }),
  reset: (token: string, passcode: string) => send<Me>('POST', '/a/auth/reset', { token, passcode }),
  /** Private: the wedding's pages open only with each guest's own link. */
  setPrivate: (wid: string, on: boolean) => send<{ ok: true; private: boolean }>('PUT', `${w(wid)}/privacy`, { private: on }),
  /** Ask to upgrade (the platform owner sends a payment link). */
  requestPlan: (wid: string, plan: 'basic' | 'essentials' | 'complete' | 'event') => send<{ ok: true; requested: string }>('POST', `${w(wid)}/plan/request`, { plan }),
  /** Whether paying by card (Stripe Checkout) is switched on. */
  planCard: (wid: string) => request<{ on: boolean }>(`${w(wid)}/plan/card`),
  /** Opens a Stripe Checkout page for a plan or another event; the browser goes to `url` to pay. */
  checkout: (wid: string, what: 'basic' | 'essentials' | 'complete' | 'event', code = '', textsAck = false) => send<{ url: string }>('POST', `${w(wid)}/plan/checkout`, { what, code, textsAck }),
  /** Buy texts: opens a Stripe Checkout page for a pack of text credits (texts are never included in a plan). */
  buyTexts: (wid: string, credits: number) => send<{ url: string }>('POST', `${w(wid)}/texts/checkout`, { credits }),
  /** What a promo code makes the price. */
  promo: (wid: string, what: 'essentials' | 'complete' | 'event', code: string) => send<{ cents: number; off: number; code: string }>('POST', `${w(wid)}/plan/promo`, { what, code }),
  /** From the front page: a new account and wedding, signed in. */
  signup: (b: { firstName: string; partnerName: string; email: string; passcode: string; date: string; guests?: number; plan: 'free' | 'essentials' | 'complete'; marketing: boolean; website: string; ref?: string }) =>
    send<Me & { weddingId: string }>('POST', '/a/signup', b),

  overview: (wid: string, event?: string) => request<Overview>(`${w(wid)}/overview${event ? `?event=${encodeURIComponent(event)}` : ''}`),
  guests: (wid: string) => request<{ events: EventInfo[]; guests: Guest[]; links?: Record<string, string> }>(`${w(wid)}/guests`),
  /** Save the date cards (send-24 item 3): an invitation's card ticked off as received, or not. */
  saveTheDate: (wid: string, id: string, received: boolean) => send<{ saveTheDateAt: string | null }>('PUT', `${w(wid)}/guests/${encodeURIComponent(id)}/save-the-date`, { received }),
  guest: (wid: string, id: string) => request<GuestDetail>(`${w(wid)}/guests/${id}`),
  /** A new guest; `invited` limits them to those events (added from inside an event). */
  addGuest: (wid: string, invited?: string[]) => send<GuestDetail>('POST', `${w(wid)}/guests`, invited ? { invited } : {}),
  patchGuest: (wid: string, g: Pick<Guest, 'id' | 'version'>, patch: GuestPatch) => send<GuestDetail>('PATCH', `${w(wid)}/guests/${g.id}`, patch, g.version),
  putRsvp: (wid: string, g: Pick<Guest, 'id' | 'version'>, body: RsvpPut) => send<GuestDetail>('PUT', `${w(wid)}/guests/${g.id}/rsvp`, body, g.version),
  removeGuest: (wid: string, id: string) => send<{ ok: true }>('DELETE', `${w(wid)}/guests/${id}`),
  restoreGuest: (wid: string, id: string) => send<GuestDetail>('POST', `${w(wid)}/guests/${id}/restore`),
  estimateOne: (wid: string, id: string, campaignId: string) =>
    send<{ count: number; parts: number; costCents: number; sample: string | null; quiet: boolean }>('POST', `${w(wid)}/guests/${id}/send?dry=1`, { campaignId }),
  /** Several guests at once: their side, how they know you, circles added or taken away. */
  bulkGuests: (wid: string, b: { ids: string[] } & BulkSet) => send<{ updated: number; flagged?: { name: string; gaps: ContactGap[] }[] }>('POST', `${w(wid)}/guests/bulk`, b),
  importGuests: (wid: string, rows: unknown[], dry: boolean) => send<ImportResult>('POST', `${w(wid)}/guests/import${dry ? '?dry=1' : ''}`, { rows }),
  setAdminLook: (wid: string, look: { palette: string; eventColours: boolean; large: boolean }) => send<{ ok: true }>('PUT', `${w(wid)}/look`, look),
  setTools: (wid: string, patch: Partial<Tools>) => send<{ chosen: Tools }>('PUT', `${w(wid)}/tools`, patch),
  moveCredits: (wid: string, to: string, credits: number) => send<{ ok: true; left: number }>('POST', `${w(wid)}/texts/move`, { to, credits }),
  anotherEvent: (b: { name1: string; name2: string; event: string; date: string }) => send<{ weddingId: string; slug: string }>('POST', '/a/signup/another', b),
  textPurchases: (wid: string) => request<{ purchases: { at: string; credits: number; cents: number | null }[] }>(`${w(wid)}/texts/purchases`),
  setAdminName: (wid: string, name: string) => send<{ ok: true; name: string }>('PUT', `${w(wid)}/admin-name`, { name }),
  /** A person's meal at an event: a special menu (id, '' the set menu) and courses changed just for them. */
  setMeal: (wid: string, personId: string, meal: { event?: string; menu?: string; entree: string; main: string; dessert: string }) => send<{ ok: true }>('PUT', `${w(wid)}/people/${personId}/meal`, meal),
  sendOne: (wid: string, id: string, campaignId: string) =>
    send<{ queued: number; sent: number; failed: number; stopped?: { reason: string; error: string } }>('POST', `${w(wid)}/guests/${id}/send`, { campaignId }),
};

// ---------------------------------------------------------------- Guest pages

export interface PagesData {
  version: number;
  /** Guest extras (Jobs 54-57) can be switched on (false: the owner's own invitation). */
  inviteExtrasAllowed?: boolean;
  /** Their role here: a viewer sees the settings but can't change them. */
  role?: Role;
  slug: string;
  theme: string;
  /** The couple's names and monogram (the invitation, texts and the admin's title all use them). */
  names?: PageNames;
  /** The secret preview code for sharing (null: sharing is off). */
  share?: string | null;
  events: { key: string; name: string }[];
  invitation: InvitationContent;
  guides: Record<string, GuideContent>;
  texts: Record<string, string>;
  /** The starting wording's placeholders as guests see them, filled from the events (the date, the venue). */
  filled?: Record<string, string>;
  samples: { token: string; label: string; invited: string[] }[];
}
export interface PageNames {
  name1: string;
  name2: string;
  monogram: string;
}
export type PagesPut = Partial<{ names: PageNames; theme: string; invitation: InvitationContent; guides: Record<string, GuideContent>; texts: Record<string, string> }>;

export const pagesApi = {
  get: (wid: string) => request<PagesData>(`${w(wid)}/pages`),
  save: (wid: string, version: number, body: PagesPut) => send<PagesData>('PUT', `${w(wid)}/pages`, body, version),
  /** Turn the preview link on (a new secret code) or off (every shared link stops working). */
  share: (wid: string, on: boolean) => send<PagesData>('POST', `${w(wid)}/pages/share`, { on }),
};

// ---------------------------------------------------------------- SMS messages

export type Audience = Record<string, unknown>;
export interface Campaign {
  id: string;
  key: string;
  name: string;
  body: string;
  mode: 'auto' | 'dates' | 'manual';
  enabled: boolean;
  trigger: 'invitation_created' | 'rsvp_changed' | null;
  audience: Audience;
  audienceLabel: string;
  excluded: string[];
  custom: boolean;
  version: number;
  count: number;
  /** The same message by email: who it would go to now, sent, waiting for tomorrow, failed. */
  email?: { count: number; sent: number; waiting: number; failed: number };
  slots: { id: string; sendAt: string; status: string; error: string | null }[];
}
export interface TextsData {
  live: boolean;
  /** Texts due in the next two days that won't go as planned, and why. */
  upcoming?: { slotId: string; campaign: string; sendAt: string; problems: string[]; codes: string[] }[];
  sender: string | null;
  paused: boolean;
  adminMobile: string | null;
  timezone: string;
  /** When invitations start going out (null: no events yet). */
  invitesFrom: string | null;
  invitesFromCustom: boolean;
  quiet: { start: number; end: number };
  events: { key: string; name: string }[];
  audiences: { key: string; label: string; audience: Audience }[];
  presets: { k: string; label: string; text: string }[];
  people: { id: string; name: string; phone: boolean; optOut: boolean; email?: boolean }[];
  /** Sending by email: switched on for the site, and how many emails are left today. */
  email?: { on: boolean; left: number };
  campaigns: Campaign[];
  inbox: { id: string; at: string; name: string; body: string; action: string; handled: boolean }[];
  history: { at: string; name: string; count: number; sent: number; failed: number; sample: string }[];
}
export interface Estimate {
  count: number;
  ids: string[];
  parts: number;
  costCents: number;
  sample: string | null;
  quiet: boolean;
}
export interface SendResult {
  queued: number;
  sent: number;
  failed: number;
  /** The same message by email. */
  email?: { queued: number; sent: number; failed: number; waiting: number };
  /** Set when today's emails ran out (the rest go tomorrow morning). */
  emailNote?: string;
  stopped?: { reason: string; error: string };
  /** Ready to send from the couple's own phone (Texts → Ready to send from your phone). */
  phone?: number;
}
export type CampaignPatch = Partial<{ name: string; body: string; enabled: boolean; audience: Audience; excluded: string[]; dates: string[] }>;

export const textsApi = {
  get: (wid: string) => request<TextsData>(`${w(wid)}/texts`),
  add: (wid: string, name: string, audience: Audience, body?: string, dates?: string[]) =>
    send<{ id: string }>('POST', `${w(wid)}/texts`, { name, audience, ...(body ? { body } : {}), ...(dates?.length ? { dates } : {}) }),
  patch: (wid: string, c: Pick<Campaign, 'id' | 'version'>, patch: CampaignPatch) => send<{ ok: true; version: number }>('PATCH', `${w(wid)}/texts/${c.id}`, patch, c.version),
  remove: (wid: string, id: string) => send<{ ok: true }>('DELETE', `${w(wid)}/texts/${id}`),
  estimate: (wid: string, id: string, draft: Partial<{ body: string; audience: Audience; excluded: string[]; only: string[] }> = {}) =>
    send<Estimate>('POST', `${w(wid)}/texts/${id}/estimate`, draft),
  sendNow: (wid: string, id: string, only?: string[]) => send<SendResult>('POST', `${w(wid)}/texts/${id}/send`, only ? { only } : {}),
  test: (wid: string, body: string) => send<SendResult>('POST', `${w(wid)}/texts/test`, { body }),
  invitesFrom: (wid: string, date: string | null) => send<{ invitesFrom: string | null; invitesFromCustom: boolean }>('PUT', `${w(wid)}/texts/invites-from`, { date }),
};

// ---------------------------------------------------------------- SMS setup

export interface SettingsData {
  version: number;
  /** Which SMS service sends (set by the platform: SMS_PROVIDER). */
  provider: string;
  /** False when there are no text credits (or the site's texting service isn't set up): nothing is texted automatically. */
  connected?: boolean;
  /** Texts can be bought here (the site's texting service is set up). */
  canBuy?: boolean;
  /** Text credits left: bought by the couple, one per text part. */
  credits?: number;
  rate?: { centsPerCredit: number; serviceFeePct: number; minCredits: number; maxCredits: number; sendCreditsPerGuest?: number; replyCreditsPerGuest?: number; creditsPerGuest: number };
  /** Credits the texts planned so far need, for the guests on the list now. */
  plannedCredits?: number;
  /** "Text messages are not included in any plan…" */
  costNote?: string;
  /** Whether prices may say "GST included" (the business is GST registered); none is charged until then. */
  gst?: boolean;
  live: boolean;
  sender: string;
  adminMobile: string;
  paused: boolean;
  dailyCap: number;
  quietStart: number;
  quietEnd: number;
  optOutFooter: string;
  replies: { yes: string; no: string; multi: string };
  rateX100: number;
  timezone: string;
  plan: { name: string; detail: string; costCents: number; auto: boolean; fixed?: boolean }[];
  planTotalCents: number;
}
export type SettingsPut = Partial<Omit<SettingsData, 'version' | 'live' | 'timezone' | 'plan' | 'planTotalCents' | 'replies'> & { replies: Partial<SettingsData['replies']> }>;

export const settingsApi = {
  /** About how many guests they expect. */
  setExpected: (wid: string, guests: number) => send<{ guests: number }>('PUT', `${w(wid)}/settings/expected`, { guests }),
  get: (wid: string) => request<SettingsData>(`${w(wid)}/settings`),
  save: (wid: string, version: number, body: SettingsPut) => send<SettingsData>('PUT', `${w(wid)}/settings`, body, version),
  backupUrl: (wid: string) => `/api${w(wid)}/settings/backup`,
  /** Delete the wedding, everything of it, now (owners; it can't be undone). */
  deleteWedding: (wid: string) => send<{ ok: true }>('POST', `${w(wid)}/settings/delete`, { confirm: 'DELETE' }),
  changePasscode: (current: string, next: string) => send<{ ok: true }>('POST', '/a/auth/passcode', { current, next }),
};

// ---------------------------------------------------------------- Your account and the people who run the wedding

/** You, as a customer: what Settings → Your details shows and saves (user.id is the customer id). */
export interface Profile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  mobile: string;
  state: string;
  postcode: string;
  heardFrom: string;
  marketing: { optIn: boolean; at: string | null };
  createdAt: string;
  lastLoginAt: string | null;
}
export type ProfilePut = Partial<Pick<Profile, 'firstName' | 'lastName' | 'mobile' | 'state' | 'postcode' | 'heardFrom'> & { marketingOptIn: boolean }>;
export interface Member {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** Who they are to the couple: partner, planner, celebrant… ('' for older accounts). */
  relation?: string;
  lastLoginAt: string | null;
}
export interface Members {
  /** `main`: you're the main account (the plan and billing are yours). */
  you: { id: string; role: Role; main?: boolean };
  /** The main account's user id: the person who signed up (payments). */
  main?: string | null;
  members: Member[];
  invites: { id: string; email: string; role: Role; relation?: string; expiresAt: string }[];
}
export const accountApi = {
  profile: () => request<{ profile: Profile; states: string[]; heardFrom: string[] }>('/a/me/profile'),
  saveProfile: (body: ProfilePut) => send<{ profile: Profile }>('PUT', '/a/me/profile', body),
  changeEmail: (email: string, passcode: string) => send<{ ok: true; email: string }>('POST', '/a/me/email', { email, passcode }),
  members: (wid: string) => request<Members>(`${w(wid)}/members`),
  invite: (wid: string, email: string, role: Role, relation: string) => send<{ link: string; expiresAt: string; emailed?: boolean }>('POST', `${w(wid)}/members/invite`, { email, role, relation }),
  setRelation: (wid: string, uid: string, relation: string) => send<{ ok: true }>('PATCH', `${w(wid)}/members/${encodeURIComponent(uid)}`, { relation }),
  cancelInvite: (wid: string, id: string) => send<{ ok: true }>('DELETE', `${w(wid)}/members/invites/${encodeURIComponent(id)}`),
  setRole: (wid: string, uid: string, role: Role) => send<{ ok: true }>('PATCH', `${w(wid)}/members/${encodeURIComponent(uid)}`, { role }),
  remove: (wid: string, uid: string) => send<{ ok: true }>('DELETE', `${w(wid)}/members/${encodeURIComponent(uid)}`),
  inviteInfo: (token: string) => request<{ email: string; role: Role; couple: string; hasAccount: boolean }>(`/a/invite/${encodeURIComponent(token)}`),
  acceptInvite: (token: string, body: { passcode: string; firstName?: string; lastName?: string; marketingOptIn?: boolean }) => send<Me>('POST', `/a/invite/${encodeURIComponent(token)}`, body),
};

// ---------------------------------------------------------------- Seating

export interface SeatTable {
  id: string;
  name: string;
  shape: TableShape;
  dir: 'h' | 'v';
  len: number;
  x: number;
  y: number;
  seats: number;
  /** Long and head tables: 2 both sides, 1 the top/left side only, -1 the bottom/right side only. */
  sides?: number;
  /** Its real size in metres (diameter, side or length); null or unset: the usual size for its shape. */
  size?: number | null;
}
export interface SeatArea {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface SeatingData {
  /** The plan guests see; null until first published. changes = edits saved since; saidNo = shown at a table, can't come now. */
  published: { at: string; changes: number; saidNo?: string[] } | null;
  /** Where the plan is in its life (worked out, or chosen), with the facts behind it. */
  stage?: { auto: SeatStage; chosen: SeatStage | null; sent: boolean; invited: number; replied: number; closed: boolean; published: boolean };
  /** What changed since the plan was last saved (null: nothing). */
  sinceSave?: ({ at: string } & SeatChanges) | null;
  /** Named versions, newest first. */
  versions?: { id: string; name: string; at: string; tables: number; seated: number }[];
  /** The version nominated as the current arrangement, and saved edits since. */
  current?: { id: string; name: string; changes: number } | null;
  version: number;
  event: { key: string; name: string };
  events: { key: string; name: string }[];
  aspect: string;
  planImg: string;
  tables: SeatTable[];
  areas: SeatArea[];
  people: { id: string; invitationId: string; name: string; party: string; side?: string; relation?: string; circles?: string[]; role?: string; diet: string; meal: { e: string; m: string; d: string }; tableId: string | null; chair?: number | null; coming: boolean }[];
  /** The couple themselves (always in the seating; not on their own guest list). */
  couple?: SeatingData['people'];
}
export interface SeatingSave {
  event: string;
  aspect: string;
  tables: SeatTable[];
  areas: SeatArea[];
  seats: Record<string, string | null>;
  /** Which chair each seated guest has (1 = the first). */
  chairs: Record<string, number>;
}

/** The couple are always in the seating: they come first, beside their guests. */
const withCouple = <T extends SeatingData>(d: T): T => (d.couple?.length ? { ...d, people: [...d.couple, ...d.people.filter((p) => !p.id.startsWith('couple-'))], couple: [] } : d);

export const seatingApi = {
  get: (wid: string, event?: string) => request<SeatingData>(`${w(wid)}/seating${event ? `?event=${encodeURIComponent(event)}` : ''}`).then(withCouple),
  save: (wid: string, version: number, body: SeatingSave) => send<SeatingData>('PUT', `${w(wid)}/seating`, body, version).then(withCouple),
  publish: (wid: string, version: number, event: string) => send<SeatingData>('POST', `${w(wid)}/seating/publish`, { event }, version).then(withCouple),
  saveVersion: (wid: string, event: string, name: string) => send<SeatingData>('POST', `${w(wid)}/seating/versions`, { event, name }).then(withCouple),
  /** A suggested plan kept as a new version beside the current one (it doesn't become current). */
  suggestVersion: (wid: string, event: string, name: string, seats: Record<string, string | null>) =>
    send<SeatingData & { created: string }>('POST', `${w(wid)}/seating/versions/suggest`, { event, name, seats }).then(withCouple),
  version: (wid: string, id: string) => request<{ id: string; name: string; aspect: string; tables: SeatTable[]; areas: SeatArea[]; seats: Record<string, string>; chairs?: Record<string, number> }>(`${w(wid)}/seating/versions/${encodeURIComponent(id)}`),
  renameVersion: (wid: string, id: string, name: string) => send<SeatingData>('PATCH', `${w(wid)}/seating/versions/${encodeURIComponent(id)}`, { name }).then(withCouple),
  deleteVersion: (wid: string, id: string) => send<SeatingData>('DELETE', `${w(wid)}/seating/versions/${encodeURIComponent(id)}`, {}).then(withCouple),
  makeCurrent: (wid: string, version: number, id: string) => send<SeatingData>('POST', `${w(wid)}/seating/versions/${encodeURIComponent(id)}/current`, {}, version).then(withCouple),
  setStage: (wid: string, event: string, stage: SeatStage | null) => send<SeatingData>('PUT', `${w(wid)}/seating/stage`, { event, stage }).then(withCouple),
  seen: (wid: string, event: string) => send<SeatingData>('POST', `${w(wid)}/seating/seen`, { event }).then(withCouple),
};

// ---------------------------------------------------------------- Photos

export interface PhotosData {
  enabled: boolean;
  items: { id: string; by: string; at: string; bytes: number; type: string; url: string; event?: string | null; look?: string; thumb?: string | null; original?: string | null }[];
}
export interface PhotoLink {
  id: string;
  provider: 'gdrive' | 'gphotos' | 'dropbox' | 'onedrive';
  name: string;
  account: string;
  ok: boolean;
  problem: string | null;
  copied: number;
  waiting: number;
  failed: number;
  since: string;
  /** Planning files (quotes, contracts, menus) are kept here too. */
  docs?: boolean;
  /** Everything is filed in one wedding folder (Photos, Planning files, Signs and print, Backups). */
  filed?: boolean;
  /** A welcome file was saved in the wedding folder when it connected: the link really can save there. */
  verified?: boolean;
  /** The wedding folder's name in their storage ("The Yes List – A & B"). */
  folder?: string | null;
  /** Where to see it in their own storage (Google Drive: the wedding's folder). */
  openUrl?: string;
}
export interface PhotoLinks {
  siteStorage: boolean;
  redirectUri: string;
  /** Whoever runs the site (a super-admin) sees how to switch each service on; couples never do. */
  canSetUp?: boolean;
  providers: { key: PhotoLink['provider']; name: string; ready: boolean }[];
  links: PhotoLink[];
}
/** Linked photo storage: the couple's own Google Drive, Google Photos, Dropbox or OneDrive. */
export const photoLinksApi = {
  get: (wid: string) => request<PhotoLinks>(`${w(wid)}/photo-links`),
  connect: (wid: string, provider: PhotoLink['provider']) => send<{ url: string }>('POST', `${w(wid)}/photo-links/connect`, { provider }),
  remove: (wid: string, id: string) => send<{ ok: true }>('DELETE', `${w(wid)}/photo-links/${id}`),
  copyAll: (wid: string, id: string) => send<{ ok: true; queued: number }>('POST', `${w(wid)}/photo-links/${id}/copy-all`),
  setDocs: (wid: string, id: string, on: boolean) => send<{ ok: true }>('PUT', `${w(wid)}/photo-links/${id}/docs`, { on }),
  setUpFolders: (wid: string, id: string) => send<{ ok: true; folders: string[] }>('POST', `${w(wid)}/photo-links/${id}/folders`),
};
/** Automatic daily backups to the linked storage (owners). */
export interface BackupStatus {
  last: string | null;
  where: string | null;
  problem: string | null;
  auto: boolean;
  /** The linked storage backups go to (null: none linked yet). */
  linked: string | null;
}
/** The system check: each outside service, and whether it's working. */
export interface CheckItem {
  key: string;
  name: string;
  state: 'ok' | 'warn' | 'off';
  detail: string;
  fix: string;
}
export const backupsApi = {
  check: (wid: string) => request<{ at: string; items: CheckItem[] }>(`${w(wid)}/settings/check`),
  /** The daily summary email (about 6pm, only with news). */
  digest: (wid: string) => request<{ on: boolean; email: boolean }>(`${w(wid)}/settings/digest`),
  setDigest: (wid: string, on: boolean) => send<{ on: boolean; email: boolean }>('PUT', `${w(wid)}/settings/digest`, { on }),
  get: (wid: string) => request<BackupStatus>(`${w(wid)}/settings/backups`),
  now: (wid: string) => send<{ ok: true; at: string; where: string }>('POST', `${w(wid)}/settings/backups/now`),
  auto: (wid: string, on: boolean) => send<{ ok: true; auto: boolean }>('PUT', `${w(wid)}/settings/backups/auto`, { on }),
};

/** A vendor who's signed up to the directory, near the venue. */
export type ListedHit = ListingCard & { id: string; km: number; phone: string; website: string };

/** The vendor directory: vendors who've signed up (public), and a vendor's own listing (signed in). */
export interface MyListing {
  /** Their partner code: their couples get this much off The Yes List; how many have used it. */
  partner?: { code: string; percentOff: number; uses: number } | null;
  /** pending: waiting for the site to approve it (not in the directory yet). */
  listing: Listing & { email: string; abn?: string; hidden: boolean; pending?: boolean; look?: VendorLook };
  enquiries: {
    id: string; name: string; email: string; phone: string; date: string; guests: number; message: string; read: boolean; at: string; stage?: EnquiryStage; note?: string;
    /** Job 18: what they asked for, their venue, what to include; from a couple's plan (a thread in the app); replies so far, unread. */
    kind?: RequestKind; venue?: string; includes?: string[]; couple?: boolean; replies?: number; unread?: number;
    /** Job 19: the vendor's quote and deposit (whole AUD, a record only) and a follow-up date. */
    quoteAmount?: number; depositAmount?: number; followUpOn?: string;
    /** Job 20: the special they asked about (its title). */
    special?: string;
    /** send-20 (Jobs 32 and 36): a tender lead's ticked items and the vendor's quote; opened; declined; their messages. */
    tender?: { asked: { id: string; label: string }[]; category: string; answers: Record<string, InclusionAnswer>; includes: string; note: string; file: string; link: string; accepted: boolean } | null;
    viewed?: boolean;
    declined?: boolean;
    vendorMessages?: number;
  }[];
  /** send-20: the tender board is on (the five headings and the quote form). */
  tenderBoard?: boolean;
  /** Days they've marked unavailable (yyyy-mm-dd). */
  busy?: { date: string; note: string }[];
}
/** Where an enquiry is up to, in the vendor's pipeline. */
/** Where a lead is (Job 19): New enquiry, Quote sent, Follow up, Booked, Deposit paid, Balance paid, Lost. */
export type EnquiryStage = EnquiryStageKey;
export const directoryApi = {
  browse: (p: { category?: string; region?: string; q?: string }) =>
    request<{ results: ListingCard[] }>(`/directory?${new URLSearchParams(Object.entries(p).filter(([, v]) => !!v) as [string, string][]).toString()}`),
  listing: (slug: string) => request<Listing>(`/directory/v/${encodeURIComponent(slug)}`),
  enquire: (slug: string, e: Omit<Enquiry, 'kind' | 'venue' | 'includes'> & Partial<Pick<Enquiry, 'kind' | 'venue' | 'includes' | 'specialId'>>) =>
    send<{ ok: true; id?: string }>('POST', `/directory/v/${encodeURIComponent(slug)}/enquire`, e),
  /** A request's thread (Job 18), and the vendor's reply in it. */
  thread: (id: string) => request<{ thread: RequestMessage[] }>(`/a/vendor/enquiries/${encodeURIComponent(id)}/messages`),
  reply: (id: string, body: string) => send<{ ok: true; thread: RequestMessage[] }>('POST', `/a/vendor/enquiries/${encodeURIComponent(id)}/messages`, { body }),
  join: (f: ListingFields & { email: string; passcode: string; company: string }) => send<{ slug: string; venue?: { id: string; name: string; matched: string } }>('POST', '/directory/join', f),
  mine: () => request<MyListing>('/a/vendor'),
  save: (f: ListingFields) => send<{ ok: true; slug: string }>('PUT', '/a/vendor', f),
  read: (id: string) => send<{ ok: true }>('POST', `/a/vendor/enquiries/${encodeURIComponent(id)}/read`),
  /** Move an enquiry along the pipeline, or keep a private note on it. */
  updateEnquiry: (id: string, patch: { stage?: EnquiryStage; note?: string; quoteAmount?: number; depositAmount?: number; followUpOn?: string }) => send<{ ok: true }>('PUT', `/a/vendor/enquiries/${encodeURIComponent(id)}`, patch),
  /** Their unavailable days: the whole list each time. */
  setBusy: (dates: { date: string; note: string }[]) => send<{ ok: true; busy: { date: string; note: string }[] }>('PUT', '/a/vendor/busy', { dates }),
  /** Their account's look (colours, menu, logo shape, which places show). */
  setLook: (look: VendorLook) => send<{ ok: true; look: VendorLook }>('PUT', '/a/vendor/look', look),
  /** Their logo (base64), already made small. */
  setLogo: (type: string, data: string) => send<{ ok: true; logo: string }>('PUT', '/a/vendor/logo', { type, data }),
  removeLogo: () => send<{ ok: true }>('POST', '/a/vendor/logo/remove', {}),
};

/** Job 24: a couple suggests an unlisted vendor (internal only), and recommends a vendor they're booked with. */
export const recsApi = {
  suggest: (wid: string, b: { name: string; category: string; website: string; email: string; note: string; company: string }) =>
    send<{ ok: true; filed?: boolean; listed?: { slug: string; name: string; category: string } }>('POST', `${w(wid)}/vendor-recs/suggestions`, b),
  recommends: (wid: string) => request<{ booked: { id: string; slug: string }[]; recommended: string[] }>(`${w(wid)}/vendor-recs/recommends`),
  recommend: (wid: string, slug: string, note: string) => send<{ ok: true }>('POST', `${w(wid)}/vendor-recs/recommends`, { slug, note }),
  withdraw: (wid: string, slug: string) => send<{ ok: true }>('DELETE', `${w(wid)}/vendor-recs/recommends/${encodeURIComponent(slug)}`),
};

/** A couple's own venue (Job 12, the minimum): chosen from the shared list or added by hand, seen only by them. */
export const ownVenueApi = {
  get: (wid: string) => request<{ venue: OwnVenueView | null }>(`${w(wid)}/own-venue`),
  search: (wid: string, q: string) => request<{ venues: VenueHit[] }>(`${w(wid)}/own-venue/search?q=${encodeURIComponent(q)}`),
  save: (wid: string, b: { listedId?: string; name?: string; address?: string; lat?: number | null; lon?: number | null }) => send<{ venue: OwnVenueView | null }>('PUT', `${w(wid)}/own-venue`, b),
  remove: (wid: string) => send<{ venue: null }>('DELETE', `${w(wid)}/own-venue`),
};

/** Wedding expos (Job 21): a vendor's (Your listing), the search for one already listed, and a couple's alerts. */
export type ExpoAlert = { vendor: string; slug: string; expo: Expo; km: number };
export const expoApi = {
  search: (q: string) => request<{ results: Expo[] }>(`/expos?q=${encodeURIComponent(q)}`),
  mine: () => request<{ expos: (Expo & { past: boolean })[]; max: number }>('/a/vendor/expos'),
  attend: (b: { expoId?: string; name?: string; date?: string; venue?: string; address?: string; region?: string; link?: string; stand: string }) => send<{ ok: true; expoId: string }>('POST', '/a/vendor/expos', b),
  stand: (expoId: string, stand: string) => send<{ ok: true }>('PUT', `/a/vendor/expos/${encodeURIComponent(expoId)}`, { stand }),
  remove: (expoId: string) => send<{ ok: true }>('DELETE', `/a/vendor/expos/${encodeURIComponent(expoId)}`),
  prefs: (wid: string) => request<ExpoPrefs>(`${w(wid)}/expos/prefs`),
  savePrefs: (wid: string, p: ExpoPrefs) => send<{ ok: true }>('PUT', `${w(wid)}/expos/prefs`, p),
  alerts: (wid: string) => request<{ alerts: ExpoAlert[]; where: boolean; inApp: boolean }>(`${w(wid)}/expos/alerts`),
};

/** A vendor's specials (Job 20): free, under Your listing. */
export const specialsApi = {
  mine: () => request<{ specials: Special[]; max: number }>('/a/vendor/specials'),
  add: (s: SpecialFields) => send<{ ok: true; special: Special }>('POST', '/a/vendor/specials', s),
  save: (id: string, s: SpecialFields) => send<{ ok: true; special: Special }>('PUT', `/a/vendor/specials/${encodeURIComponent(id)}`, s),
  end: (id: string) => send<{ ok: true }>('POST', `/a/vendor/specials/${encodeURIComponent(id)}/end`, {}),
};

/** The shared venue list (Job 10): search, and a vendor's own venue lists. */
export const venuesApi = {
  search: (q: string) => request<{ results: VenueHit[] }>(`/directory/venues?q=${encodeURIComponent(q)}`),
  mine: () => request<{ worked: VenueHit[]; interests: VenueHit[]; max: { worked: number; interests: number; photos?: number }; photosOpen?: boolean }>('/a/vendor/venues'),
  addPhoto: (venueId: string, b: { type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string; width: number; height: number }) =>
    send<{ ok: true; photos: VenuePhoto[] }>('POST', `/a/vendor/venues/${encodeURIComponent(venueId)}/photos`, b),
  removePhoto: (venueId: string, photoId: string) => send<{ ok: true; photos: VenuePhoto[] }>('DELETE', `/a/vendor/venues/${encodeURIComponent(venueId)}/photos/${encodeURIComponent(photoId)}`),
  add: (b: { list: 'worked' | 'interest'; venueId?: string; name?: string; suburb?: string; region?: string }) => send<{ ok: true; venue: VenueHit }>('POST', '/a/vendor/venues', b),
  remove: (id: string, list: 'worked' | 'interest') => send<{ ok: true }>('DELETE', `/a/vendor/venues/${encodeURIComponent(id)}?list=${list}`),
};

/** One message in a request's thread (Job 18). */
export interface RequestMessage {
  id: string;
  from: 'couple' | 'vendor';
  body: string;
  at: string;
  read: boolean;
}
/** A couple's requests to vendors from their plan (Job 18). */
export interface CoupleRequestRow {
  id: string; kind: RequestKind; date: string; guests: number; venue: string; message: string; at: string; slug: string; vendor: string; category: string; thread: RequestMessage[];
}
export const requestsApi = {
  prefill: (wid: string) => request<{ couple: string; date: string; guests: number; venue: string; includes: Record<string, string[]> }>(`${w(wid)}/requests/prefill`),
  list: (wid: string) => request<{ requests: CoupleRequestRow[] }>(`${w(wid)}/requests`),
  send: (wid: string, r: { slug: string; kind: RequestKind; date: string; guests: number; venue: string; includes: string[]; message: string; specialId?: string }) =>
    send<{ ok: true; id: string }>('POST', `${w(wid)}/requests`, r),
  reply: (wid: string, id: string, body: string) => send<{ ok: true; thread: RequestMessage[] }>('POST', `${w(wid)}/requests/${encodeURIComponent(id)}/messages`, { body }),
};

/** A message between a vendor and a couple. */
export interface VendorChatMessage {
  id: string;
  fromVendor: boolean;
  body: string;
  at: string;
  read: boolean;
}
/** One of a vendor's couples: linked by the vendor's link or the couple adding them (counts only, no guest names). */
/** A couple's quote request to a vendor, as their portal's Quotes area shows it. */
export interface VendorQuoteLead {
  id: string;
  title: string;
  lines: number;
  due: string;
  sent: string;
  answered: boolean;
  answeredOn?: string;
  declined: boolean;
  /** The couple have decided (booked someone, or closed it). */
  closed?: boolean;
  amount?: number;
  /** They booked this vendor on this quote. */
  won?: boolean;
  samples?: boolean;
  /** A video tasting the couple booked (yyyy-mm-ddThh:mm, the wedding's time). */
  tasting?: { at: string; mins: number } | null;
  link: string;
}
export interface VendorCouple {
  id: string;
  couple: string;
  date: string;
  venue: string;
  coming: number;
  invited: number;
  status: 'booked' | 'considering' | 'linked';
  via: string;
  since: string;
  unread: number;
  last: { body: string; at: string } | null;
  /** Their page for this wedding (the details the couple shares), when the couple has them in their planner. */
  details: string;
  /** The couple's quote requests to this vendor (leads), each with its link to price it. */
  quotes?: VendorQuoteLead[];
}
export const vendorCouplesApi = {
  list: () => request<{ couples: VendorCouple[]; unread: number; quotesOpen?: number }>('/a/vendor/couples'),
  thread: (wid: string) => request<{ couple: string; messages: VendorChatMessage[] }>(`/a/vendor/couples/${encodeURIComponent(wid)}/messages`),
  send: (wid: string, body: string) => send<{ messages: VendorChatMessage[] }>('POST', `/a/vendor/couples/${encodeURIComponent(wid)}/messages`, { body }),
  invite: (name: string, email: string) => send<{ sent: boolean }>('POST', '/a/vendor/couples/invite', { name, email }),
  details: (wid: string) => request<{ couple: string; inPlanner: boolean; details: VendorCoupleDetails | null }>(`/a/vendor/couples/${encodeURIComponent(wid)}/details`),
};
/** Fee proposals: a vendor's priced proposals to their couples and enquiries, and the couple's view by link. */
export const proposalsApi = {
  list: () => request<{ proposals: ProposalSummary[]; waiting: number; changes?: number }>('/a/vendor/proposals'),
  /** The next revision of a proposal not yet answered. */
  revise: (id: string, p: FeeProposalRevision) => send<{ id: string; link: string; revision: number; emailed: boolean }>('POST', `/a/vendor/proposals/${encodeURIComponent(id)}/revise`, p),
  send: (p: FeeProposal) => send<{ id: string; link: string; emailed: boolean }>('POST', '/a/vendor/proposals', p),
  view: (token: string) => request<ProposalView>(`/directory/proposal/${encodeURIComponent(token)}`),
  answer: (token: string, answer: 'accept' | 'decline' | 'changes', revision: number, message = '') => send<{ status: ProposalView['status'] }>('POST', `/directory/proposal/${encodeURIComponent(token)}/answer`, { answer, revision, message }),
};
/** What a couple shares with a vendor in their planner, as the vendor's portal shows it (counts, never guests' names). */
export interface VendorCoupleDetails {
  couple: string;
  vendor: { name: string; category: string; arrival: string; meals: number; confirmedOn: string };
  event: { name: string; startsAt: string; venue: string; address: string } | null;
  timezone: string;
  parking: string;
  timeline: { t: string; what: string; where: string; mine: boolean }[];
  guests: { coming: number; waiting: number } | null;
  dietary: { diet: string; n: number; serious: boolean }[];
  meals: { course: string; choice: string; n: number }[];
  vendorMeals: { name: string; meals: number }[];
  team: { name: string; category: string; arrival: string; contact: string; phone: string; email?: string }[];
  contacts: { name: string; role: string; phone: string }[];
  payments: { label: string; amount: number; due: string; paid: boolean }[];
  files: { dietary: string; day: string; songs: string };
}
/** The couple's side: vendors linked to the wedding, and the conversations. */
export interface LinkedVendor {
  id: string;
  slug: string;
  name: string;
  category: string;
  unread: number;
  last: string;
}
export const vendorChatApi = {
  list: (wid: string) => request<{ vendors: LinkedVendor[] }>(`/a/w/${wid}/vendor-chat`),
  thread: (wid: string, lid: string) => request<{ vendor: { id: string; name: string; category: string }; messages: VendorChatMessage[] }>(`/a/w/${wid}/vendor-chat/${encodeURIComponent(lid)}`),
  send: (wid: string, lid: string, body: string) => send<{ messages: VendorChatMessage[] }>('POST', `/a/w/${wid}/vendor-chat/${encodeURIComponent(lid)}`, { body }),
  end: (wid: string, lid: string) => send<{ ok: true }>('DELETE', `/a/w/${wid}/vendor-chat/${encodeURIComponent(lid)}`),
  invite: (wid: string, vendorId: string) => send<{ linked: boolean; sent: boolean }>('POST', `/a/w/${wid}/vendor-chat/invite/vendor`, { vendorId }),
};

export interface VendorHit {
  /** Its id in the shared vendor directory. */
  id?: string;
  /** How many weddings added it, and booked it. */
  added?: number;
  booked?: number;
  osm: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  km: number;
  lat: number;
  lon: number;
}
export interface PartyMember {
  personId: string;
  invitationId: string;
  name: string;
  role: string;
  side: Side;
  token: string | null;
  /** Their invitation's mobile ('' when there isn't one), for "Text it". */
  phone?: string;
}
export interface PartyData {
  slug: string;
  names: { p1: string; p2: string };
  roles: { role: string; side: Side }[];
  events: { key: string; name: string; startsAt: string }[];
  event: string | null;
  members: PartyMember[];
  runsheet: { data: PartyRunsheet; version: number } | null;
  checklist: { data: DayChecklist; version: number } | null;
  /** What the two sides are called ("Bride", "Groom" by default). */
  setup?: { data: PartySetup; version: number };
}
/** The planner: wedding party roles, its run sheet, the on-the-day checklists (versioned documents). */
export const plannerApi = {
  party: (wid: string, event?: string) => request<PartyData>(`${w(wid)}/planner/party${event ? `?event=${encodeURIComponent(event)}` : ''}`),
  setRole: (wid: string, personId: string, role: string) => send<{ ok: true; members: PartyMember[] }>('PUT', `${w(wid)}/planner/people/${personId}/role`, { role }),
  /** Someone new in the wedding party: they join the guest list too (invited to the wedding). */
  addMember: (wid: string, name: string, mobile: string, role: string) =>
    send<{ ok: true; personId: string; members: PartyMember[] }>('POST', `${w(wid)}/planner/people`, { name, mobile, role }),
  saveDoc: <T>(wid: string, kind: PlannerKind, scope: string, data: T, version: number) =>
    send<{ data: T; version: number }>('PUT', `${w(wid)}/planner/doc/${kind}${scope ? `/${encodeURIComponent(scope)}` : ''}`, data, version),
  aiStatus: (wid: string) => request<{ on: boolean; readsFiles: boolean }>(`${w(wid)}/planner/ask`),
  /** The personal assistant. `page`: the screen they asked from. Its answer may offer up to two buttons. */
  ask: (wid: string, question: string, history: { role: 'user' | 'assistant'; text: string }[], page?: string) =>
    send<{ answer: string; actions?: AssistantAction[] }>('POST', `${w(wid)}/planner/ask`, { question, history, ...(page ? { page } : {}) }),
  /** File a quote (PDF or photo, up to 1.5 MB). */
  uploadFile: async (wid: string, file: File) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return send<{ id: string; name: string; where?: string }>('POST', `${w(wid)}/planner/files`, { name: file.name.slice(0, 160), type: file.type, data: btoa(bin) });
  },
  fileUrl: (wid: string, id: string) => `/api${w(wid)}/planner/files/${encodeURIComponent(id)}`,
  /** The ceremony page's people: who's signed in (private vows), their role and relation, and the celebrant(s). */
  ceremonyPeople: (wid: string) => request<{ me: string; role: Role; relation: string; celebrants: { name: string; email: string }[] }>(`${w(wid)}/planner/ceremony/people`),
  readQuote: (wid: string, id: string) =>
    send<{ amount: number; deposit: number; validUntil: string; date: string; includes: string; excludes: string; extract: string }>('POST', `${w(wid)}/planner/files/${encodeURIComponent(id)}/read`, {}),
  compare: (wid: string, vendorIds: string[]) => send<{ answer: string }>('POST', `${w(wid)}/planner/compare`, { vendorIds }),
  /** Whether quote requests can be emailed from the site (email is set up). */
  rfqEmail: (wid: string) => request<{ on: boolean }>(`${w(wid)}/planner/rfq/email`),
  /** Email a quote request (or a reminder) to these vendors, each with their own link. */
  sendRfq: (wid: string, id: string, vendorIds: string[], remind = false) => send<{ sent: string[]; skipped: string[] }>('POST', `${w(wid)}/planner/rfq/${encodeURIComponent(id)}/send`, { vendorIds, remind }),
  /** A per-event planning document (e.g. that event's shuttles). */
  docFor: <T>(wid: string, kind: PlannerKind, scope: string) => request<{ data: T; version: number }>(`${w(wid)}/planner/doc/${kind}/${encodeURIComponent(scope)}`),
  doc: <T>(wid: string, kind: PlannerKind) => request<{ data: T; version: number }>(`${w(wid)}/planner/doc/${kind}`),
  /** A vendor's own page (the details they need, always up to date). */
  vendorHub: (wid: string, vendorId: string) => request<{ url: string }>(`${w(wid)}/planner/vendors/${encodeURIComponent(vendorId)}/hub`),
  /** Vendors near the venue: those listed in the directory first, then (with `map`) places from the map. */
  searchVendors: (wid: string, category: string, km: number, map = false) =>
    request<{ venue: { event: string; lat: number; lon: number }; km: number; category: string; worked?: ListedHit[]; happy?: ListedHit[]; listed?: ListedHit[]; results: VendorHit[]; price?: { low: number; typical: number; high: number; weddings: number } | null }>(
      `${w(wid)}/planner/vendors/search?category=${encodeURIComponent(category)}&km=${km}&map=${map ? 1 : 0}`,
    ),
};

/** The shared album (guests see everyone's photos from their events, once switched on). */
export const albumApi = {
  get: (wid: string) => request<{ on: boolean }>(`${w(wid)}/album`),
  set: (wid: string, on: boolean) => send<{ on: boolean }>('PUT', `${w(wid)}/album`, { on }),
};

/** The live photo wall (a secret link to a full-screen slideshow). */
export const liveApi = {
  get: (wid: string) => request<{ on: boolean; code: string | null; slug: string }>(`${w(wid)}/live`),
  set: (wid: string, on: boolean) => send<{ on: boolean; code: string | null; slug: string }>('PUT', `${w(wid)}/live`, { on }),
};

export interface SongRow {
  id: string;
  title: string;
  artist: string;
  note: string;
  status: 'new' | 'must' | 'maybe' | 'no';
  at: string;
  by: string;
}
/** Song requests and the couple's own picks, for the DJ. */
export const songsApi = {
  list: (wid: string) => request<{ songs: SongRow[] }>(`${w(wid)}/songs`),
  add: (wid: string, title: string, artist: string, status: 'must' | 'maybe' | 'no') => send<{ songs: SongRow[] }>('POST', `${w(wid)}/songs`, { title, artist, status }),
  mark: (wid: string, id: string, status: SongRow['status']) => send<{ songs: SongRow[] }>('PATCH', `${w(wid)}/songs/${id}`, { status }),
  remove: (wid: string, id: string) => send<{ songs: SongRow[] }>('DELETE', `${w(wid)}/songs/${id}`),
};

/** Who has booked shuttle seats, by run. */
export const shuttlesApi = {
  bookings: (wid: string) => request<{ bookings: Record<string, { names: string; seats: number }[]> }>(`${w(wid)}/shuttles`),
};

export interface PhotoLooksCfg {
  frames?: string[];
  looks?: string[];
  def?: string;
}
export const photosApi = {
  list: (wid: string) => request<PhotosData>(`${w(wid)}/photos`),
  /** The table-card QR code for the photo page (/w/:slug/photos?t=<code>). */
  qr: (wid: string) => request<{ code: string }>(`${w(wid)}/photos/qr`),
  looks: (wid: string) => request<PhotoLooksCfg>(`${w(wid)}/photos/looks`),
  setLooks: (wid: string, cfg: Required<PhotoLooksCfg>) => send<PhotoLooksCfg>('PUT', `${w(wid)}/photos/looks`, cfg),
  remove: (wid: string, id: string) => send<{ ok: true }>('DELETE', `${w(wid)}/photos/${id}`),
  /** Add one photo to an event's album as the couple (sends the image itself; the header marks it as an upload). */
  upload: (wid: string, photo: Blob, by: string, event: string) =>
    request<{ ok: true; id: string; duplicate: boolean }>(`${w(wid)}/photos/upload${event ? `?event=${encodeURIComponent(event)}` : ''}`, {
      method: 'PUT',
      body: photo,
      headers: { 'content-type': photo.type || 'application/octet-stream', 'X-Photo-Upload': '1', 'X-Photo-By': encodeURIComponent(by) },
    }),
};

/** The tender board (send-20, Jobs 31 to 33): one request to several vendors, their board, compare and threads. */
export type TenderLead = {
  id: string;
  vendor: string;
  slug: string;
  claimed: boolean;
  stage: CoupleStage;
  price: number;
  includes: string;
  note: string;
  answers: Record<string, InclusionAnswer | null>;
  file: { name: string } | null;
  link: { url?: string; host?: string; disabled?: boolean } | null;
  accepted: boolean;
  declined: boolean;
};
export type TenderRequestView = { id: string; category: string; kind: string; date: string; guests: number; venue: string; budget: number | null; notes: string; inclusions: { id: string; label: string }[]; at: string; leads: TenderLead[] };
export type TenderCandidate = { id: string; name: string; slug: string; km: number; claimed: boolean; note: string; blocked?: boolean };
export const tenderApi = {
  prefill: (wid: string, category: string) => request<{ couple: string; date: string; guests: number; venue: string; inclusions: { id: string; label: string }[] }>(`${w(wid)}/tender/prefill?category=${encodeURIComponent(category)}`),
  candidates: (wid: string, category: string, km: number) => request<{ vendors: TenderCandidate[] }>(`${w(wid)}/tender/candidates?category=${encodeURIComponent(category)}&km=${km}`),
  send: (wid: string, b: { category: string; kind: string; date: string; guests: number; venueLabel: string; budget: number | null; notes: string; inclusionIds: string[]; vendors: string[]; clientKey: string }) =>
    send<{ ok: true; id: string; emailed: number }>('POST', `${w(wid)}/tender`, b),
  board: (wid: string, category = '') => request<{ requests: TenderRequestView[] }>(`${w(wid)}/tender/board${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  thread: (wid: string, id: string) => request<{ thread: RequestMessage[] }>(`${w(wid)}/tender/leads/${encodeURIComponent(id)}/thread`),
  message: (wid: string, id: string, body: string) => send<{ ok: true; thread: RequestMessage[] }>('POST', `${w(wid)}/tender/leads/${encodeURIComponent(id)}/messages`, { body }),
  accept: (wid: string, id: string) => send<{ ok: true }>('POST', `${w(wid)}/tender/leads/${encodeURIComponent(id)}/accept`),
  decline: (wid: string, id: string) => send<{ ok: true }>('POST', `${w(wid)}/tender/leads/${encodeURIComponent(id)}/decline`),
  fileUrl: (wid: string, id: string) => `/api${w(wid)}/tender/leads/${encodeURIComponent(id)}/quote-file`,
};

/** A vendor's quote on a lead (send-20, Job 36), signed in; and the no-login reply page (Job 34). */
export type TenderPage = {
  request: { couple: string; category: string; kind: string; date: string; guests: number; venue: string; budget: number | null; notes: string; inclusions: { id: string; label: string }[] };
  quote: { amount: number; includes: string; note: string; inclusions: Record<string, InclusionAnswer>; file: { name: string } | null; link: string };
  declined: boolean;
  accepted: boolean;
  claimed: boolean;
  thread: RequestMessage[];
};
export type QuoteBody = { amount: number; includes: string; note: string; inclusions: Record<string, InclusionAnswer>; link?: string };
const putFile = <T>(path: string, file: File) => request<T>(path, { method: 'PUT', body: file, headers: { 'content-type': file.type || 'application/octet-stream', 'X-Photo-Upload': '1', 'X-File-Name': encodeURIComponent(file.name) } });
export const quoteApi = {
  save: (leadId: string, b: QuoteBody) => send<{ ok: true }>('PUT', `/a/vendor/leads/${encodeURIComponent(leadId)}/quote`, b),
  upload: (leadId: string, file: File) => putFile<{ ok: true }>(`/a/vendor/leads/${encodeURIComponent(leadId)}/quote-file`, file),
  fileUrl: (leadId: string) => `/api/a/vendor/leads/${encodeURIComponent(leadId)}/quote-file`,
  viewed: (leadId: string) => send<{ ok: true }>('POST', `/a/vendor/leads/${encodeURIComponent(leadId)}/viewed`),
  decline: (leadId: string) => send<{ ok: true }>('POST', `/a/vendor/leads/${encodeURIComponent(leadId)}/decline`),
  unavailable: (leadId: string) => send<{ ok: true }>('POST', `/a/vendor/leads/${encodeURIComponent(leadId)}/unavailable`),
  pageUnavailable: (token: string) => send<{ ok: true }>('POST', `/tender/t/${token}/unavailable`),
  page: (token: string) => request<TenderPage>(`/tender/t/${token}`),
  pageQuote: (token: string, b: QuoteBody) => send<{ ok: true }>('POST', `/tender/t/${token}/quote`, b),
  pageUpload: (token: string, file: File) => putFile<{ ok: true }>(`/tender/t/${token}/file`, file),
  pageFileUrl: (token: string) => `/api/tender/t/${token}/file`,
  pageMessage: (token: string, body: string) => send<{ ok: true; thread: RequestMessage[] }>('POST', `/tender/t/${token}/messages`, { body }),
  pageDecline: (token: string) => send<{ ok: true }>('POST', `/tender/t/${token}/decline`),
};

/** The couple's Home banner photo (Job 51): only the wedding's own members can see it. */
export const homeBannerApi = {
  src: (wid: string, at: string) => `/api${w(wid)}/home-banner?v=${encodeURIComponent(at)}`,
  upload: async (wid: string, photo: Blob) => {
    if (isDemo()) throw new ApiError(400, 'demo', 'In the sample, your own photo isn’t saved. Start your wedding to add yours.');
    return request<{ ok: true; homeBanner: { at: string } }>(`${w(wid)}/home-banner`, { method: 'PUT', body: photo, headers: { 'content-type': photo.type || 'application/octet-stream', 'X-Photo-Upload': '1' } });
  },
  remove: (wid: string) => send<{ ok: true; homeBanner: null }>('DELETE', `${w(wid)}/home-banner`),
};

export interface ImportResult {
  added: number;
  wouldAdd: number;
  dry: boolean;
  skipped: { row: number; name: string; reason: string }[];
  problems: { row: number; name: string; reason: string }[];
}

// ---------------------------------------------------------------- Events

export interface EventQuestion {
  key: string;
  label: string;
  type: 'choice' | 'text';
  options?: string[];
}
export interface EventFull {
  id: string;
  key: string;
  name: string;
  pendingLabel: string;
  startsAt: string;
  venue: string;
  address: string;
  mapUrl: string;
  catered: boolean;
  hasSeating: boolean;
  questions: EventQuestion[];
  sort: number;
  version: number;
  invited: number;
  coming: number;
}
export type EventFields = Omit<EventFull, 'id' | 'key' | 'version' | 'invited' | 'coming'>;
export interface EventsData {
  timezone: string;
  events: EventFull[];
}

export const eventsApi = {
  list: (wid: string) => request<EventsData>(`${w(wid)}/events`),
  add: (wid: string, body: Partial<EventFields> & { name: string; startsAt: string; inviteEveryone?: boolean }) =>
    send<{ events: EventFull[]; added: string }>('POST', `${w(wid)}/events`, body),
  save: (wid: string, id: string, version: number, body: Partial<EventFields>) => send<{ events: EventFull[] }>('PUT', `${w(wid)}/events/${id}`, body, version),
  remove: (wid: string, id: string, version: number) => send<{ events: EventFull[] }>('DELETE', `${w(wid)}/events/${id}`, {}, version),
};

// ---------------------------------------------------------------- Messages

export interface MessageThread {
  invitationId: string;
  name: string;
  canText: boolean;
  last: { body: string; at: string; from: 'guest' | 'couple' };
  unread: number;
  kinds: string[];
}
export interface ThreadMessage {
  id: string;
  from: 'guest' | 'couple';
  body: string;
  at: string;
  via: 'page' | 'rsvp' | 'sms' | 'reply';
  kind: 'message' | 'support' | 'question';
  sentSms: boolean;
}
export interface Conversation {
  invitationId: string;
  name: string;
  canText: boolean;
  messages: ThreadMessage[];
}

export interface AdminBoardPost {
  id: string;
  parentId: string | null;
  invitationId: string | null;
  author: string;
  body: string;
  at: string;
  pinned: boolean;
  couple: boolean;
  status: 'shown' | 'pending' | 'hidden';
  likes: number;
  replies: AdminBoardPost[];
}
export interface AdminBoard {
  settings: { on: boolean; approve: boolean };
  pending: number;
  posts: AdminBoardPost[];
}
/** The message board on guests' pages: settings and moderation. */
export const boardApi = {
  get: (wid: string) => request<AdminBoard>(`${w(wid)}/board`),
  settings: (wid: string, on: boolean, approve: boolean) => send<AdminBoard>('PUT', `${w(wid)}/board/settings`, { on, approve }),
  post: (wid: string, body: string, parent?: string) => send<AdminBoard>('POST', `${w(wid)}/board`, { body, ...(parent ? { parent } : {}) }),
  update: (wid: string, id: string, change: { status?: 'shown' | 'hidden'; pinned?: boolean }) => send<AdminBoard>('PATCH', `${w(wid)}/board/${id}`, change),
  remove: (wid: string, id: string) => send<AdminBoard>('DELETE', `${w(wid)}/board/${id}`),
};

export interface InsightsData {
  /** The plan's tasks: by status, overdue and due soon, by person, done per week (12 Mondays), the next eight. */
  tasks: TaskTotals;
  events: { key: string; name: string; startsAt: string; venue: string; invited: number; yes: number; no: number; awaiting: number; people: number; seats: number; guests?: number; cantCome?: number; awaitingGuests?: number }[];
  opened: { invitations: number; opened: number };
  repliesByDay: { day: string; n: number }[];
  groups: { group: string; invited: number; yes: number; no: number }[];
  texts: { sent: number; parts: number; failed: number };
  /** Each message: sent, arrived, failed, and guests who replied within three days of it. */
  byMessage: { name: string; sent: number; delivered: number; failed: number; replied: number }[];
  catering: { people: number; withNeeds: number; diets: [string, number][]; mains: [string, number][] };
  /** seated of people: guests who can be seated (as the Seating page counts them); seats: chairs at the tables. */
  seating: { tables: number; seats: number; seated: number; people: number };
  shuttles: { runs: number; capacity: number; booked: number };
  rsvpClose: string;
  /** Still to reply to the wedding: when they opened it (null: not yet), whether they can be texted, the last text. */
  chase: { id: string; name: string; opened: string | null; phone: boolean; texted: string | null }[];
  guests: { photos: number; board: number; songs: number; emails: number; vendorEmails: number; guestEmails: number; party: number };
}
/** The day-of coordinator's private link. */
export const coordinatorApi = {
  get: (wid: string) => request<{ on: boolean; name: string; url: string }>(`${w(wid)}/coordinator`),
  set: (wid: string, body: { on: boolean; name?: string; fresh?: boolean }) => send<{ on: boolean; name: string; url: string }>('PUT', `${w(wid)}/coordinator`, body),
};
/** The plan as a private calendar link to subscribe to. */
export const plannerCalendarApi = {
  get: (wid: string) => request<{ url: string }>(`${w(wid)}/planner-calendar`),
  set: (wid: string, on: boolean) => send<{ url: string }>('PUT', `${w(wid)}/planner-calendar`, { on }),
};
/** The wedding party portal: each member's sign-in, what they can see and do, and resets. */
export type PartyPermKey = 'runsheet' | 'tasks' | 'addTasks' | 'sideTasks' | 'packing' | 'speeches' | 'people' | 'vendors' | 'guests' | 'seating';
export interface PortalMember {
  personId: string;
  name: string;
  role: string;
  side: string;
  hasMobile: boolean;
  paused: boolean;
  account: { status: 'invited' | 'active'; email: string; lastLogin: string | null; inviteExpires: string | null; locked: boolean } | null;
  perms: Record<PartyPermKey, boolean>;
}
export const partyAccountsApi = {
  list: (wid: string) => request<{ signIn: boolean; members: PortalMember[] }>(`${w(wid)}/party-accounts`),
  settings: (wid: string, signIn: boolean) => send<{ signIn: boolean }>('PUT', `${w(wid)}/party-accounts/settings`, { signIn }),
  invite: (wid: string, pid: string, email?: string) => send<{ link: string; expires: string; phone: string; emailed?: boolean; email?: string }>('POST', `${w(wid)}/party-accounts/${encodeURIComponent(pid)}/invite`, email ? { email } : {}),
  perms: (wid: string, pid: string, perms: Record<PartyPermKey, boolean>) => send<{ perms: Record<PartyPermKey, boolean> }>('PUT', `${w(wid)}/party-accounts/${encodeURIComponent(pid)}/perms`, { perms }),
  reset: (wid: string, pid: string) => send<{ link: string; phone: string; emailed?: boolean; email?: string }>('POST', `${w(wid)}/party-accounts/${encodeURIComponent(pid)}/reset`, {}),
  signOut: (wid: string, pid: string) => send<{ ok: true }>('POST', `${w(wid)}/party-accounts/${encodeURIComponent(pid)}/signout`, {}),
  remove: (wid: string, pid: string) => send<{ ok: true }>('DELETE', `${w(wid)}/party-accounts/${encodeURIComponent(pid)}`),
};
/** Payment reminders by text to the couple's own mobile (off until switched on). */
export interface PayReminders {
  on: boolean;
  days: number;
  hasMobile: boolean;
  costCents: number;
}
export const payRemindersApi = {
  get: (wid: string) => request<PayReminders>(`${w(wid)}/pay-reminders`),
  set: (wid: string, body: { on: boolean; days: number }) => send<PayReminders>('PUT', `${w(wid)}/pay-reminders`, body),
};
export const insightsApi = { get: (wid: string) => request<InsightsData>(`${w(wid)}/insights`) };

export interface InboxEmail {
  id: string;
  from: string;
  fromName: string;
  subject: string;
  preview: string;
  kind: 'guest' | 'vendor' | 'other';
  invitationId: string | null;
  guest: string | null;
  vendorId: string | null;
  vendor: string | null;
  files: { id: string; name: string; type: string }[];
  /** The vendor a quote from it was filed under ('' when none). */
  filed: string;
  receivedAt: string;
  read: boolean;
  /** Sent from the wedding's address (in Sent), and who to. */
  sent?: boolean;
  to?: string;
}
export interface InboxSettings {
  address: string;
  /** The domain addresses are made on ('' when the site has none yet). */
  domain: string;
  canSend: boolean;
  /** Owners and editors (viewers can read, not send). */
  canWrite: boolean;
  /** Copies' replies come back and go out from the wedding's address. */
  replyByEmail: boolean;
  left: number;
  perDay: number;
  copies: { id: string; email: string; name: string; role: string; on: boolean }[];
}
export interface InboxSend {
  to?: string[];
  guests?: string[];
  vendors?: string[];
  subject?: string;
  body: string;
  replyTo?: string;
}
/** The event's own email address: what arrived, sorted into guests, vendors and other; and sending from it. */
/** How messages go (Settings → Texting): own phone (free), email (free) or a texting service (paid). */
export type SendVia = 'phone' | 'email' | 'service';
export interface OwnPhoneData {
  via: SendVia;
  chosen: boolean;
  ready: { id: string; invitationId: string | null; campaignId: string | null; name: string; phone: string; message: string; body: string; at: string }[];
  batches: { message: string; count: number }[];
  sent: number;
  /** "Send from my own number (automatic)": available when the site's texting service is connected. */
  ownNumber: { available: boolean; number?: string; status?: 'pending' | 'active' | 'expired' | 'lost'; requestedAt?: string };
}
/** "Send me a test": what to test, and how it went (sent, a link to text yourself, or a preview only). */
export interface TestSendIn {
  what: 'campaign' | 'invitation' | 'compose' | 'digest' | 'party';
  campaignId?: string;
  channel?: 'text' | 'email' | 'phone';
  guestId?: string;
  body?: string;
  subject?: string;
}
export interface TestSendResult {
  result: 'sent' | 'link' | 'preview';
  channel: 'text' | 'email' | 'phone';
  to?: string;
  phone?: string;
  message: string;
  preview: { kind: 'text' | 'email'; subject?: string; text: string; html?: string };
  sample: string;
}
export const testSendApi = {
  send: (wid: string, b: TestSendIn) => send<TestSendResult>('POST', `${w(wid)}/test-send`, b),
};

/** The D-Day rehearsal (Account → Rehearsal): the wedding run as a simulation on the real data. Read-only. */
export type RehearsalStepKey = 'invites' | 'replies' | 'reminders' | 'rsvp' | 'seating' | 'night' | 'morning' | 'ceremony' | 'reception' | 'after';
export type RehearsalLevel = 'green' | 'amber' | 'red';
export type RehearsalPersona = 'yes' | 'no' | 'waiting';
export interface RehearsalFix {
  tab: string;
  event?: boolean;
  query?: string;
}
export interface RehearsalCheck {
  key: string;
  area: string;
  level: 'amber' | 'red';
  title: string;
  detail: string;
  fix: RehearsalFix;
  step: RehearsalStepKey;
}
export interface RehearsalMessage {
  campaignId: string;
  name: string;
  sendAt: string | null;
  enabled: boolean;
  sent: boolean;
  quiet: boolean;
  reach: Record<string, number>;
  gets: { persona: RehearsalPersona; how: string | null; text: string | null; why: string }[];
}
export interface RehearsalStep {
  key: RehearsalStepKey;
  label: string;
  at: string;
  past: boolean;
  messages: RehearsalMessage[];
  guests: { persona: RehearsalPersona; name: string; standIn: boolean; page: { kind: 'invitation' | 'guide' | 'photos'; path: string }; sees: string[] }[];
  party: string[];
  coordinator: string[];
  checks: string[];
}
export interface RehearsalData {
  now: string;
  asOf: string;
  current: RehearsalStepKey;
  timezone: string;
  steps: RehearsalStep[];
  manual: { campaignId: string; name: string }[];
  checks: RehearsalCheck[];
  areas: { area: string; label: string; level: RehearsalLevel; count: number }[];
}
export const rehearsalApi = {
  get: (wid: string, asOf?: string) => request<RehearsalData>(`${w(wid)}/rehearsal${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}`),
};
/** Messages to send from the couple's own phone, one guest at a time. */
export const ownPhoneApi = {
  get: (wid: string) => request<OwnPhoneData>(`${w(wid)}/own-phone`),
  setVia: (wid: string, sendVia: SendVia) => send<{ via: SendVia }>('PUT', `${w(wid)}/own-phone/send-via`, { sendVia }),
  mark: (wid: string, id: string, what: 'sent' | 'skip') => send<{ ok: true }>('POST', `${w(wid)}/own-phone/${encodeURIComponent(id)}/${what}`, {}),
  requestOwn: (wid: string, mobile: string) => send<{ number: string; status: string }>('POST', `${w(wid)}/own-phone/own-number`, { mobile }),
  checkOwn: (wid: string) => send<{ status: string }>('POST', `${w(wid)}/own-phone/own-number/check`, {}),
  removeOwn: (wid: string) => send<{ ok: true }>('DELETE', `${w(wid)}/own-phone/own-number`, {}),
};
export const inboxApi = {
  list: (wid: string, show: 'inbox' | 'archived' | 'sent' = 'inbox') =>
    request<{ address: string; emails: InboxEmail[] }>(`${w(wid)}/inbox${show === 'archived' ? '?archived=1' : show === 'sent' ? '?sent=1' : ''}`),
  settings: (wid: string) => request<InboxSettings>(`${w(wid)}/inbox/settings`),
  setCopies: (wid: string, userIds: string[]) => send<{ ok: true; userIds: string[] }>('PUT', `${w(wid)}/inbox/settings/copies`, { userIds }),
  send: (wid: string, m: InboxSend) => send<{ sent: number; failed: string[]; skipped: string[]; left: number }>('POST', `${w(wid)}/inbox/send`, m),
  invitations: (wid: string) => request<{ ready: number; already: number; without: string[]; left: number; canSend: boolean }>(`${w(wid)}/inbox/invitations`),
  sendInvitations: (wid: string) =>
    send<{ sent: number; failed: number; left: number; without: string[]; already: number; message?: string }>('POST', `${w(wid)}/inbox/invitations`, {}),
  get: (wid: string, id: string) => request<{ body: string }>(`${w(wid)}/inbox/${encodeURIComponent(id)}`),
  update: (wid: string, id: string, patch: { kind?: InboxEmail['kind']; vendorId?: string | null; archived?: boolean; read?: boolean }) =>
    send<{ ok: true }>('PUT', `${w(wid)}/inbox/${encodeURIComponent(id)}`, patch),
  file: (wid: string, id: string, vendorId: string, fileId: string) => send<{ ok: true }>('POST', `${w(wid)}/inbox/${encodeURIComponent(id)}/file`, { vendorId, fileId }),
  setAddress: (wid: string, address: string) => send<{ address: string }>('PUT', `${w(wid)}/inbox/settings/address`, { address }),
};

export const messagesApi = {
  list: (wid: string) => request<{ threads: MessageThread[] }>(`${w(wid)}/messages`),
  open: (wid: string, inv: string) => request<Conversation>(`${w(wid)}/messages/${inv}`),
  reply: (wid: string, inv: string, body: string, sms: boolean) => send<{ ok: true; sentSms: boolean; smsLater?: boolean; messages: ThreadMessage[] }>('POST', `${w(wid)}/messages/${inv}`, { body, sms }),
};

/** The company portal (super admins only). */
export interface CompanyStats {
  weddings: number;
  signups: { last7: number; last30: number; weekly: { weekOf: string; n: number }[] };
  plans: Record<string, number>;
  revenue: { total: number; thisMonth: number; payments: number };
  requests: number;
  guests: number;
  replies: number;
  directory: { listings: number; enquiries: number };
  quoteRequests: number;
  referrals: { ref: string; n: number; paid: number }[];
  optIns: number;
}
export interface CompanyWedding { id: string; slug: string; names: string; plan: string; createdAt: string; requested: string; requestedAt: string; linkSentAt: string; paidCents: number; extraEvents: number; ref: string; day: string; guests: number; email: string }
export interface CompanyListing { id: string; slug: string; name: string; category: string; region: string; email: string; hidden: boolean; pending?: boolean; created_at: string; enquiries: number; code?: string; codeUses?: number }
export interface VendorProspect { id: string; business: string; contact: string; email: string; category: string; region: string; website: string; status: 'new' | 'invited' | 'joined' | 'stopped'; invitedAt: string; note: string }
export interface CompanySettings {
  social: { instagram: string; tiktok: string; facebook: string; pinterest: string; youtube: string };
  supportEmail: string;
  /** Our Google review link: asked of every couple after feedback, never rewarded. */
  googleReview?: string;
  banner: { on: boolean; text: string; link: string };
  madeWith: boolean;
  paymentLinks: { essentials: string; complete: string; event: string };
  /** Venue portfolios (send-12, -16) and the partners page (send-17). */
  venuePortfolio?: boolean;
  partnersPage?: boolean;
  oneBarNav?: boolean;
  homeBannerPhoto?: boolean;
  tenderBoard?: boolean;
  tenderEmailKill?: boolean;
  businessAddress?: string;
  /** Vendors' partner codes (send-22): off by default. */
  partnerCodes?: boolean;
}
export interface CompanyFeedback { id: string; kind: 'idea' | 'problem' | 'love'; text: string; page: string; status: 'new' | 'planned' | 'in_progress' | 'done' | 'not_now'; note: string; createdAt: string; assignee: string; names: string; slug: string; email: string }
export interface CompanyStaff { id: string; name: string; email: string; role: string; roleName?: string; founder: boolean; since: string; lastIn: string }
export interface CompanyTaskAction { method: 'POST' | 'PUT'; path: string; body: Record<string, unknown> }
export interface CompanyTask { id: string; kind: 'approve' | 'report'; title: string; body: string; action: CompanyTaskAction | null; status: 'waiting' | 'done' | 'skipped'; result: string; createdAt: string; decidedAt: string | null; from: string }
export interface CompanyRole { id: string; name: string; does: string; perms: string[]; deny?: string[]; people?: number }
type MoneyQuarter = { q: number; sales: number; gross: number; fees: number; gstCollected: number; gstPaid: number; gstOwed: number; spent: number; profit: number; setAside: number };
export interface CompanyMoney {
  fy: number;
  tax: { abn: string; gstRegistered: boolean; gstFrom: string; setAsidePct: number; feePct: number; feeCents: number; monthlyCosts: { what: string; cents: number }[]; targetProfitCents: number; targetMonths: number; targetFrom: string; goalCents: number; stretchCents: number; longTermCents: number; goalBy: string };
  months: { month: string; sales: number; essentials: number; deluxe: number; events: number; gross: number; fees: number; running: number; oneOff: number; profit: number }[];
  prices: { essentials: number; deluxe: number; event: number };
  quarters: MoneyQuarter[];
  total: MoneyQuarter;
  sales: { at: string; names: string; what: string; cents: number; fee: number; gst: number; promo: string; manual: boolean }[];
  expenses: { id: string; date: string; what: string; kind: 'hosting' | 'domain' | 'sms' | 'email' | 'ads' | 'software' | 'fees' | 'other'; cents: number; gstCents: number }[];
  last12Cents: number;
  gstThresholdCents: number;
}
export interface CompanyTodo { id: string; text: string; link: string; group: string; done: boolean; doneAt: string; doneBy: string }
export interface CompanyActivity { id: string; action: string; target: string; detail: string; at: string; who: string; names: string }
export interface CompanyPromo { code: string; percentOff: number; amountOffCents: number; plans: ('essentials' | 'complete' | 'event')[]; expires: string; maxUses: number; note: string; on: boolean; used: number }
export interface CompanyAccountRow { id: string; name: string; link: string; login: string; kept: string; twoStep: boolean; status: 'todo' | 'started' | 'done' | 'problem'; note: string }
export interface CompanyCapacity {
  level: 'ok' | 'soon' | 'now';
  notes: { level: 'ok' | 'soon' | 'now'; text: string }[];
  weddings: number;
  paid: number;
  active: number;
  dbBytes: number;
  dbLimitBytes: number;
  cronAt: string;
  cronWeddings: number;
}
/** The Ads bot (Promote → Ads). */
export type CompanyAds = AdsState & { images: { id: string; file: string; label: string }[]; connected: boolean; missing: string[]; canSpend: boolean };
export interface CompanySuggestion {
  id: string;
  name: string;
  category: string;
  website: string;
  email: string;
  created_at: string;
  seen_at: string;
  sightings: number;
  notes: string;
}
/** One venue in the shared list, as the company portal sees it. */
export interface CompanyVenue {
  id: string;
  name: string;
  suburb: string;
  state: string;
  area: string;
  source: string;
  source_date: string;
  listing_id: string | null;
  listing_slug: string | null;
  listing_name: string | null;
  claimed_by: string;
  hidden_at: string | null;
  hidden_reason: string;
}
export interface CompanyVenues {
  venues: CompanyVenue[];
  counts: { total: number; unclaimed: number; claimed: number; hidden: number; seeded: number };
}
export interface CompanySuppression {
  email: string;
  scope: string;
  reason: string;
  note: string;
  created_at: string;
}

export const companyApi = {
  capacity: () => request<CompanyCapacity>('/a/company/capacity'),
  accounts: () => request<{ list: CompanyAccountRow[] }>('/a/company/accounts'),
  saveAccounts: (list: CompanyAccountRow[]) => send<{ list: CompanyAccountRow[] }>('PUT', '/a/company/accounts', { list }),
  /** The Ads bot: drafts, approval (owners and managers only), pause, stop, caps, check now. */
  ads: () => request<CompanyAds>('/a/company/ads'),
  saveAdDraft: (d: AdDraft) => send<{ ok: true }>('POST', '/a/company/ads/drafts', d),
  removeAdDraft: (id: string) => send<{ ok: true }>('DELETE', `/a/company/ads/drafts/${encodeURIComponent(id)}`),
  adAction: (id: string, what: 'approve' | 'pause' | 'resume') => send<{ ok: true }>('POST', `/a/company/ads/${encodeURIComponent(id)}/${what}`, {}),
  adsAll: (what: 'stop-all' | 'start-all' | 'run') => send<{ ok: true; changed?: string[] }>('POST', `/a/company/ads/${what}`, {}),
  saveAdsSettings: (s: AdsSettings) => send<{ ok: true }>('PUT', '/a/company/ads/settings', s),
  stats: () => request<CompanyStats>('/a/company/stats'),
  /** The portal's own Help, only the guides this person's role can use (staff only). */
  help: () => request<CompanyHelpPack>('/a/company/help'),
  /** The inbox: drafts and reports waiting for a person, and the last week's decided ones. */
  tasks: () => request<{ tasks: CompanyTask[] }>('/a/company/tasks'),
  decideTask: (id: string, status: 'done' | 'skipped', result = '') => send<{ ok: true }>('PUT', `/a/company/tasks/${encodeURIComponent(id)}`, { status, result }),
  /** Runs an approved task's action as the person approving it (the API checks their role). */
  runTask: (a: CompanyTaskAction) => send<unknown>(a.method, `/a/company${a.path}`, a.body),
  weddings: (q: string, requests = false) => request<{ weddings: CompanyWedding[] }>(`/a/company/weddings?q=${encodeURIComponent(q)}${requests ? '&requests=1' : ''}`),
  /** A wedding's portals (Preview): each link as that person opens it. */
  portals: (slug: string) => request<{ names: string; groups: { title: string; links: { name: string; what: string; url: string }[] }[] }>(`/a/company/weddings/${encodeURIComponent(slug)}/portals`),
  setPlan: (slug: string, body: { plan?: 'free' | 'basic' | 'essentials' | 'complete'; extraEvents?: number }) => send<{ ok: true }>('PUT', `/a/company/weddings/${encodeURIComponent(slug)}/plan`, body),
  listings: () => request<{ listings: CompanyListing[] }>('/a/company/listings'),
  /** Couples' suggestions of unlisted vendors (Job 24): no outreach from here. */
  suggestions: () => request<{ suggestions: CompanySuggestion[] }>('/a/company/suggestions'),
  /** The sales page's vendor waitlist (send-22): nothing was sent to anyone on it. */
  vendorWaitlist: () => request<{ list: { id: string; business: string; email: string; category: string; joinedAt: string; updatedAt: string }[] }>('/a/company/vendor-waitlist'),
  venues: (q: string, show: string) => request<CompanyVenues>(`/a/company/venues?${new URLSearchParams({ q, show }).toString()}`),
  hideVenue: (id: string, hidden: boolean) => send<{ ok: true }>('PUT', `/a/company/venues/${encodeURIComponent(id)}`, { hidden }),
  suppression: () => request<{ entries: CompanySuppression[] }>('/a/company/suppression'),
  suppress: (email: string, note: string) => send<{ ok: true; venuesHidden: number; listingsHidden: number }>('POST', '/a/company/suppression', { email, note }),
  hideListing: (id: string, hidden: boolean) => send<{ ok: true }>('PUT', `/a/company/listings/${encodeURIComponent(id)}`, { hidden }),
  approveListing: (id: string) => send<{ ok: true }>('PUT', `/a/company/listings/${encodeURIComponent(id)}`, { approve: true }),
  settings: () => request<CompanySettings>('/a/company/settings'),
  saveSettings: (s: CompanySettings) => send<CompanySettings>('PUT', '/a/company/settings', s),
  promos: () => request<{ codes: CompanyPromo[] }>('/a/company/promos'),
  savePromos: (codes: CompanyPromo[]) => send<{ codes: CompanyPromo[] }>('PUT', '/a/company/promos', { codes }),
  sendLink: (slug: string) => send<{ ok: true; emailed: boolean; email: string; link: string; cents: number }>('POST', `/a/company/weddings/${encodeURIComponent(slug)}/send-link`, {}),
  markPaid: (slug: string, what: 'essentials' | 'complete' | 'event', cents: number) => send<{ ok: true }>('POST', `/a/company/weddings/${encodeURIComponent(slug)}/paid`, { what, cents }),
  feedback: () => request<{ feedback: CompanyFeedback[]; counts: Record<string, number> }>('/a/company/feedback'),
  setFeedback: (id: string, body: { status?: CompanyFeedback['status']; note?: string; assignee?: string }) => send<{ ok: true }>('PUT', `/a/company/feedback/${encodeURIComponent(id)}`, body),
  saveBanner: (b: CompanySettings['banner']) => send<CompanySettings>('PUT', '/a/company/banner', b),
  staff: () => request<{ staff: { id: string; name: string; role: string; roleName?: string }[]; me: { id: string; role: string } }>('/a/company/staff'),
  roles: () => request<{ roles: CompanyRole[] }>('/a/company/roles'),
  saveRoles: (roles: CompanyRole[]) => send<{ roles: CompanyRole[] }>('PUT', '/a/company/roles', { roles: roles.map(({ id, name, does, perms, deny }) => ({ id, name, does, perms, deny: deny ?? [] })) }),
  team: () => request<{ staff: CompanyStaff[]; invites: { id: string; email: string; role: string; roleName?: string; expiresAt: string }[] }>('/a/company/team'),
  invite: (email: string, role: string) => send<{ ok: true; emailed: boolean; link: string }>('POST', '/a/company/team/invite', { email, role }),
  cancelInvite: (id: string) => send<{ ok: true }>('DELETE', `/a/company/team/invites/${encodeURIComponent(id)}`),
  setRole: (userId: string, role: string) => send<{ ok: true }>('PUT', `/a/company/team/${encodeURIComponent(userId)}`, { role }),
  activity: () => request<{ activity: CompanyActivity[] }>('/a/company/activity'),
  traffic: () => request<CompanyTraffic>('/a/company/traffic'),
  todo: () => request<{ items: CompanyTodo[]; canEdit: boolean }>('/a/company/todo'),
  saveTodo: (items: CompanyTodo[]) => send<{ items: CompanyTodo[]; canEdit: boolean }>('PUT', '/a/company/todo', { items }),
  connections: () => request<{ status: Record<string, 'deploy' | 'saved' | ''>; choices?: Record<string, string>; redirectUri: string; stripeHook: string }>('/a/company/connections'),
  saveConnections: (keys: Record<string, string>) => send<{ status: Record<string, 'deploy' | 'saved' | ''> }>('PUT', '/a/company/connections', keys),
  refund: (slug: string, cents: number, reason: string, downgrade: boolean) => send<{ ok: true; stripe: boolean }>('POST', `/a/company/weddings/${encodeURIComponent(slug)}/refund`, { cents, reason, downgrade }),
  replyFeedback: (id: string, text: string) => send<{ ok: true; to: string }>('POST', `/a/company/feedback/${encodeURIComponent(id)}/reply`, { text }),
  goals: () =>
    request<{
      goal: { at_least: number; ideally: number; then_a_year: number; by: string; profitSoFar: number };
      week: { paidWeddings: number; needed: number; neededForIdeal: number };
      keptPerWedding: number;
      people: { userId: string; name: string; weddings: number; work: string }[];
      mine: { userId: string; weddings: number; work: string } | null;
    }>('/a/company/goals'),
  saveTargets: (people: { userId: string; weddings: number; work: string }[]) => send<{ people: unknown[] }>('PUT', '/a/company/goals/people', { people }),
  vendorCode: (id: string) => send<{ code: string }>('POST', `/a/company/listings/${encodeURIComponent(id)}/code`, {}),
  prospects: () => request<{ list: VendorProspect[]; emailOn: boolean }>('/a/company/prospects'),
  saveProspects: (list: VendorProspect[]) => send<{ list: VendorProspect[] }>('PUT', '/a/company/prospects', { list }),
  inviteProspects: (ids: string[]) => send<{ sent: number; skipped: string[] }>('POST', '/a/company/prospects/invite', { ids }),
  assistantOn: () => request<{ on: boolean }>('/a/company/assistant'),
  assistant: (task: 'brief' | 'feedback' | 'posts' | 'outreach' | 'ask', note = '', id = '') => send<{ text: string }>('POST', '/a/company/assistant', { task, note, id }),
  bots: () => request<{ bots: { id: string; name: string; role: string; roleName?: string; createdAt: string; lastUsedAt: string; revoked: boolean }[] }>('/a/company/bots'),
  addBot: (name: string, role: string) => send<{ id: string; key: string }>('POST', '/a/company/bots', { name, role }),
  revokeBot: (id: string) => send<{ ok: true }>('DELETE', `/a/company/bots/${encodeURIComponent(id)}`),
  money: (fy?: number) => request<CompanyMoney>(`/a/company/money${fy ? `?fy=${fy}` : ''}`),
  saveTax: (t: CompanyMoney['tax']) => send<CompanyMoney['tax']>('PUT', '/a/company/money/settings', t),
  addExpense: (e: Omit<CompanyMoney['expenses'][number], 'id'>) => send<CompanyMoney['expenses'][number]>('POST', '/a/company/money/expenses', e),
  removeExpense: (id: string) => send<{ ok: true }>('DELETE', `/a/company/money/expenses/${encodeURIComponent(id)}`),
  moneyCsv: (fy: number) => `/api/a/company/money.csv?fy=${fy}`,
  xeroCsv: (fy: number) => `/api/a/company/money.xero.csv?fy=${fy}`,
  optInsUrl: '/api/a/company/optins.csv',
};
/** Joining the company team from an emailed invitation. */
export const staffJoinApi = {
  get: (token: string) => request<{ email: string; role: string; roleName: string; hasAccount: boolean }>(`/a/staff-join/${encodeURIComponent(token)}`),
  accept: (token: string, passcode: string, firstName = '') => send<Me>('POST', `/a/staff-join/${encodeURIComponent(token)}`, { passcode, firstName }),
};
/** Help → Tell us: a couple's idea, problem or love note, and what's planned from everyone's. */
export const feedbackApi = {
  /** `reward`: free text credits for the wedding's first feedback (0 after that); `reviewUrl`: our Google review page, asked of everyone. */
  send: (wid: string, body: { kind: 'idea' | 'problem' | 'love'; text: string; page?: string }) =>
    send<{ ok: true; reward: number; reviewUrl: string }>('POST', `/a/w/${encodeURIComponent(wid)}/feedback`, body),
  updates: (wid: string) => request<{ updates: { text: string; done: boolean; at: string }[] }>(`/a/w/${encodeURIComponent(wid)}/feedback/updates`),
};

/** What can be set for several ticked guests at once. */
export type BulkSet = { side?: '' | 'p1' | 'p2' | 'both'; relation?: string; addCircles?: string[]; removeCircles?: string[]; delivery?: 'digital' | 'post' | 'both'; channel?: '' | 'text' | 'email' | 'both' | 'phone' };

/** Traffic & errors (company portal): the last 30 days. */
export interface CompanyTraffic {
  days: { day: string; visitors: number; views: number; logins: number; failedLogins: number; newCouples: number; errors: number }[];
  pages: { page: string; views: number }[];
  errors: { message: string; source: string; n: number; last: string; first: string; path: string; detail: string }[];
  /** Free trial bookings (/try), latest first. */
  trials?: { at: string; name1: string; name2: string; email: string; weddingDate: string; news: boolean }[];
}
