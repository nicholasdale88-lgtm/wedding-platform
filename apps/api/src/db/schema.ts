/**
 * Drizzle mirror of migrations/0001_init.sql (the source of truth).
 * test/schema.test.ts fails if a table or column here drifts from the migration.
 */
import { blob, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const id = () => text('id').primaryKey();
const version = () => integer('version').notNull().default(1);

export const user = sqliteTable('user', {
  id: id(),
  email: text('email').notNull().unique(),
  name: text('name'),
  passHash: text('pass_hash'),
  createdAt: text('created_at').notNull(),
  // migration 0024: the customer's details, for their account page and a CRM later
  firstName: text('first_name'),
  lastName: text('last_name'),
  mobile: text('mobile'),
  state: text('state'),
  postcode: text('postcode'),
  heardFrom: text('heard_from'),
  marketingOptIn: integer('marketing_opt_in', { mode: 'boolean' }).notNull().default(false),
  marketingOptInAt: text('marketing_opt_in_at'),
  lastLoginAt: text('last_login_at'),
  updatedAt: text('updated_at'),
});

export const session = sqliteTable('session', {
  id: id(),
  userId: text('user_id').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export const wedding = sqliteTable('wedding', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name1: text('name1').notNull(),
  name2: text('name2').notNull(),
  monogram: text('monogram').notNull().default(''),
  timezone: text('timezone').notNull().default('Australia/Sydney'),
  theme: text('theme').notNull().default('Cream & Sage'),
  themeOverrides: text('theme_overrides'),
  content: text('content').notNull().default('{}'),
  guide: text('guide').notNull().default('{}'),
  musicKey: text('music_key'),
  heroKey: text('hero_key'),
  /** The couple's Home banner photo (build-specs-07 Job 51), not the invitation's: R2 key and when it was set. */
  homeBannerKey: text('home_banner_key'),
  homeBannerAt: text('home_banner_at'),
  parkVideoKey: text('park_video_key'),
  parkVideoUrl: text('park_video_url'),
  smsSender: text('sms_sender'),
  adminMobile: text('admin_mobile'),
  smsRateCentsX100: integer('sms_rate_cents_x100').notNull().default(176),
  walletCredits: integer('wallet_credits'),
  smsPaused: integer('sms_paused', { mode: 'boolean' }).notNull().default(false),
  smsDailyCap: integer('sms_daily_cap').notNull().default(500),
  smsOptoutFooter: text('sms_optout_footer').notNull().default('Reply STOP to opt out'),
  smsReplies: text('sms_replies').notNull().default('{}'),
  plan: text('plan').notNull().default('trial'),
  quietStart: integer('quiet_start').notNull().default(8),
  quietEnd: integer('quiet_end').notNull().default(20),
  photoRetentionDays: integer('photo_retention_days').notNull().default(365),
  invitesFrom: text('invites_from'), // migration 0006: when invitations start (empty = 8 months before)
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  version: version(),
  deletedAt: text('deleted_at'),
});

export const membership = sqliteTable(
  'membership',
  {
    weddingId: text('wedding_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role', { enum: ['owner', 'editor', 'viewer'] }).notNull(),
    relation: text('relation').notNull().default(''),
  },
  (t) => ({ pk: primaryKey({ columns: [t.weddingId, t.userId] }) }),
);

export const event = sqliteTable('event', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  pendingLabel: text('pending_label').notNull(),
  startsAt: text('starts_at').notNull(),
  venue: text('venue'),
  address: text('address'),
  mapUrl: text('map_url'),
  catered: integer('catered', { mode: 'boolean' }).notNull().default(true),
  hasSeating: integer('has_seating', { mode: 'boolean' }).notNull().default(false),
  questions: text('questions').notNull().default('[]'),
  sort: integer('sort').notNull().default(0),
  version: version(),
  deletedAt: text('deleted_at'),
});

export const invitation = sqliteTable('invitation', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  token: text('token').notNull().unique(),
  phone: text('phone'),
  seatsHeld: integer('seats_held').notNull().default(1),
  party: text('party').notNull().default(''), // migration 0005: guest group
  notes: text('notes'),
  smsOptout: integer('sms_optout', { mode: 'boolean' }).notNull().default(false),
  consent: integer('consent', { mode: 'boolean' }).notNull().default(true),
  openedAt: text('opened_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  version: version(),
  deletedAt: text('deleted_at'),
  email: text('email'), // migration 0035
  channel: text('channel', { enum: ['', 'text', 'email', 'both'] }).notNull().default(''), // migration 0038
  side: text('side').notNull().default(''), // migration 0040: 'p1', 'p2', 'both' or ''
  relation: text('relation').notNull().default(''), // migration 0040: how they know the couple
  circles: text('circles').notNull().default(''), // migration 0040: who knows who, "Uni crew,Acme work"
  addressStreet: text('address_street').notNull().default(''), // migration 0041: postal address (one per household)
  addressSuburb: text('address_suburb').notNull().default(''),
  addressState: text('address_state').notNull().default(''),
  addressPostcode: text('address_postcode').notNull().default(''),
  addressCountry: text('address_country').notNull().default(''),
  delivery: text('delivery', { enum: ['digital', 'post', 'both'] }).notNull().default('digital'), // migration 0041
  phone2: text('phone2'), // migration 0042: a second mobile on the invitation (the other person on it)
  saveTheDateAt: text('save_the_date_at'), // migration 0070: its save the date card ticked off as received (send-24 item 3)
});

export const seatTable = sqliteTable('seat_table', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  eventId: text('event_id').notNull(),
  name: text('name').notNull(),
  shape: text('shape', { enum: ['round', 'long'] }).notNull().default('round'),
  dir: text('dir').notNull().default('h'),
  lengthPct: integer('length_pct').notNull().default(40),
  sides: integer('sides').notNull().default(2),
  x: real('x').notNull(),
  y: real('y').notNull(),
  seats: integer('seats').notNull().default(10),
  sizeM: real('size_m'),
  version: version(),
  deletedAt: text('deleted_at'),
});

export const person = sqliteTable('person', {
  id: id(),
  invitationId: text('invitation_id').notNull(),
  idx: integer('idx').notNull(),
  name: text('name').notNull(),
  diet: text('diet').notNull().default(''),
  mealEntree: text('meal_entree').notNull().default(''),
  mealMain: text('meal_main').notNull().default(''),
  mealDessert: text('meal_dessert').notNull().default(''),
  tableId: text('table_id'), // no longer used: seats are per event (seat, migration 0011)
  partyRole: text('party_role').notNull().default(''), // migration 0012: bridesmaid, best man, MC…
  child: integer('child').notNull().default(0), // migration 0045: a child guest (adult by default)
  version: version(),
  deletedAt: text('deleted_at'),
});

// migration 0011: one seat per person per event
export const seat = sqliteTable(
  'seat',
  { personId: text('person_id').notNull(), eventId: text('event_id').notNull(), tableId: text('table_id').notNull(), chair: integer('chair') },
  (t) => ({ pk: primaryKey({ columns: [t.personId, t.eventId] }) }),
);

export const inviteEvent = sqliteTable(
  'invite_event',
  { invitationId: text('invitation_id').notNull(), eventId: text('event_id').notNull() },
  (t) => ({ pk: primaryKey({ columns: [t.invitationId, t.eventId] }) }),
);

export const rsvp = sqliteTable(
  'rsvp',
  {
    invitationId: text('invitation_id').notNull(),
    eventId: text('event_id').notNull(),
    attending: integer('attending', { mode: 'boolean' }),
    count: integer('count').notNull().default(1),
    answers: text('answers').notNull().default('{}'),
    message: text('message').notNull().default(''),
    via: text('via').notNull().default('invitation'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.invitationId, t.eventId] }) }),
);

export const campaign = sqliteTable('campaign', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  body: text('body').notNull(),
  mode: text('mode', { enum: ['auto', 'dates', 'manual'] }).notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  trigger: text('trigger', { enum: ['invitation_created', 'rsvp_changed'] }),
  audience: text('audience').notNull(),
  excluded: text('excluded').notNull().default('[]'),
  sort: integer('sort').notNull().default(0),
  version: version(),
  deletedAt: text('deleted_at'),
});

export const campaignSlot = sqliteTable('campaign_slot', {
  id: id(),
  campaignId: text('campaign_id').notNull(),
  sendAt: text('send_at').notNull(),
  status: text('status', { enum: ['pending', 'claimed', 'done', 'failed', 'cancelled'] }).notNull().default('pending'),
  claimedAt: text('claimed_at'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  mailBuiltAt: text('mail_built_at'),
});

export const smsOut = sqliteTable('sms_out', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  invitationId: text('invitation_id'),
  campaignId: text('campaign_id'),
  dedupeKey: text('dedupe_key').notNull().unique(),
  kind: text('kind', { enum: ['campaign', 'reply', 'forward', 'test'] }).notNull().default('campaign'),
  toPhone: text('to_phone').notNull(),
  body: text('body').notNull(),
  parts: integer('parts').notNull(),
  status: text('status', { enum: ['queued', 'sending', 'sent', 'delivered', 'failed', 'blocked', 'cancelled'] })
    .notNull()
    .default('queued'),
  providerId: text('provider_id'),
  error: text('error'),
  batchKey: text('batch_key'),
  attemptedAt: text('attempted_at'),
  claimedAt: text('claimed_at'),
  createdAt: text('created_at').notNull(),
  sentAt: text('sent_at'),
});

export const smsIn = sqliteTable('sms_in', {
  id: id(),
  weddingId: text('wedding_id'),
  invitationId: text('invitation_id'),
  providerId: text('provider_id').notNull().unique(),
  type: text('type').notNull().default('inbound'),
  fromPhone: text('from_phone').notNull(),
  toPhone: text('to_phone'),
  body: text('body').notNull(),
  action: text('action').notNull(),
  claimedAt: text('claimed_at'),
  handled: integer('handled', { mode: 'boolean' }).notNull().default(false),
  receivedAt: text('received_at').notNull(),
});

export const optOut = sqliteTable('opt_out', {
  phone: text('phone').primaryKey(),
  source: text('source').notNull(),
  createdAt: text('created_at').notNull(),
});

export const seatArea = sqliteTable('seat_area', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  eventId: text('event_id').notNull(),
  label: text('label').notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  w: real('w').notNull(),
  h: real('h').notNull(),
  deletedAt: text('deleted_at'),
});

export const seatPlan = sqliteTable('seat_plan', {
  eventId: text('event_id').primaryKey(),
  imageKey: text('image_key'),
  aspect: text('aspect').notNull().default('4 / 3'),
  currentVersion: text('current_version'),
});

export const media = sqliteTable('media', {
  rawOf: text('raw_of'), // migration 0027: the framed photo this is the original of
  id: id(),
  weddingId: text('wedding_id').notNull(),
  kind: text('kind', { enum: ['photo', 'video', 'music', 'hero', 'plan'] }).notNull(),
  key: text('key').notNull(),
  thumbKey: text('thumb_key'),
  contentType: text('content_type'),
  bytes: integer('bytes'),
  uploadedBy: text('uploaded_by'),
  invitationId: text('invitation_id'),
  originalKey: text('original_key'),
  edit: text('edit'),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
  eventKey: text('event_key'), // migration 0007: which event's album
  sha: text('sha'), // migration 0010: content hash (the same photo is kept once)
});

// migration 0010: linked photo storage (the couple's own Google Drive, Google Photos, Dropbox, OneDrive)
export const photoLink = sqliteTable('photo_link', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  provider: text('provider', { enum: ['gdrive', 'gphotos', 'dropbox', 'onedrive'] }).notNull(),
  account: text('account').notNull().default(''),
  refreshEnc: text('refresh_enc').notNull(),
  folders: text('folders').notNull().default('{}'),
  status: text('status', { enum: ['ok', 'error'] }).notNull().default('ok'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const photoCopy = sqliteTable(
  'photo_copy',
  {
    mediaId: text('media_id').notNull(),
    linkId: text('link_id').notNull(),
    status: text('status', { enum: ['pending', 'done', 'failed'] }).notNull().default('pending'),
    remoteId: text('remote_id'),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.mediaId, t.linkId] }) }),
);

export const oauthState = sqliteTable('oauth_state', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  userId: text('user_id').notNull(),
  provider: text('provider').notNull(),
  createdAt: text('created_at').notNull(),
});

// migration 0008: messages between guests and the couple (one conversation per invitation)
export const message = sqliteTable('message', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  invitationId: text('invitation_id').notNull(),
  fromGuest: integer('from_guest').notNull(),
  kind: text('kind', { enum: ['message', 'support', 'question'] }).notNull().default('message'),
  body: text('body').notNull(),
  sentSms: integer('sent_sms').notNull().default(0),
  createdAt: text('created_at').notNull(),
  readAt: text('read_at'),
});

// migration 0009: the message board (a public wall on guests' pages)
export const boardPost = sqliteTable('board_post', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  invitationId: text('invitation_id'),
  author: text('author').notNull(),
  body: text('body').notNull(),
  parentId: text('parent_id'),
  status: text('status', { enum: ['shown', 'pending', 'hidden'] }).notNull().default('shown'),
  pinned: integer('pinned').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const boardLike = sqliteTable(
  'board_like',
  { postId: text('post_id').notNull(), invitationId: text('invitation_id').notNull(), createdAt: text('created_at').notNull() },
  (t) => ({ pk: primaryKey({ columns: [t.postId, t.invitationId] }) }),
);

// migration 0012: the couple's planning documents (JSON with a version)
export const plannerDoc = sqliteTable(
  'planner_doc',
  {
    weddingId: text('wedding_id').notNull(),
    kind: text('kind').notNull(),
    scope: text('scope').notNull().default(''),
    data: text('data').notNull().default('{}'),
    version: integer('version').notNull().default(1),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.weddingId, t.kind, t.scope] }) }),
);

// migration 0015: shuttle seats guests book
export const shuttleBooking = sqliteTable(
  'shuttle_booking',
  {
    weddingId: text('wedding_id').notNull(),
    shuttleId: text('shuttle_id').notNull(),
    invitationId: text('invitation_id').notNull(),
    seats: integer('seats').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.shuttleId, t.invitationId] }) }),
);

// migration 0018: emails to the event's own address
export const inboxEmail = sqliteTable('inbox_email', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  messageId: text('message_id'),
  fromAddr: text('from_addr').notNull(),
  fromName: text('from_name').notNull().default(''),
  subject: text('subject').notNull().default(''),
  body: text('body').notNull().default(''),
  kind: text('kind', { enum: ['guest', 'vendor', 'other'] }).notNull().default('other'),
  invitationId: text('invitation_id'),
  vendorId: text('vendor_id'),
  files: text('files').notNull().default('[]'),
  filed: text('filed').notNull().default(''),
  receivedAt: text('received_at').notNull(),
  readAt: text('read_at'),
  archivedAt: text('archived_at'),
  // migration 0035: sent from the wedding's address
  direction: text('direction', { enum: ['in', 'out'] }).notNull().default('in'),
  toAddr: text('to_addr').notNull().default(''),
  inReplyTo: text('in_reply_to'),
});

// migration 0014: song requests for the DJ
export const songRequest = sqliteTable('song_request', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  invitationId: text('invitation_id'),
  title: text('title').notNull(),
  artist: text('artist').notNull().default(''),
  note: text('note').notNull().default(''),
  status: text('status', { enum: ['new', 'must', 'maybe', 'no'] }).notNull().default('new'),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
});

// migration 0013: files kept with the planning (quotes, contracts)
export const plannerFile = sqliteTable('planner_file', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  bytes: integer('bytes').notNull(),
  data: blob('data').notNull(),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
  remote: text('remote'),
});

export const audit = sqliteTable('audit', {
  id: id(),
  weddingId: text('wedding_id'),
  userId: text('user_id'),
  action: text('action').notNull(),
  target: text('target'),
  detail: text('detail'),
  at: text('at').notNull(),
});

export const rateLimit = sqliteTable('rate_limit', {
  k: text('k').primaryKey(),
  n: integer('n').notNull(),
  resetAt: text('reset_at').notNull(),
});

export const weatherCache = sqliteTable('weather_cache', {
  eventId: text('event_id').primaryKey(),
  json: text('json').notNull(),
  fetchedAt: text('fetched_at').notNull(),
});

export const seatPublish = sqliteTable('seat_publish', {
  eventId: text('event_id').primaryKey(),
  snapshot: text('snapshot').notNull(),
  publishedAt: text('published_at').notNull(),
  publishedBy: text('published_by'),
});

// migration 0021: small copies of photos for the grids
export const photoThumb = sqliteTable('photo_thumb', {
  mediaId: text('media_id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  data: blob('data').notNull(),
  createdAt: text('created_at').notNull(),
});

// migration 0023: the wedding party portal's sign-ins and sessions
export const partyAccount = sqliteTable('party_account', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  personId: text('person_id').notNull(),
  email: text('email'),
  passHash: text('pass_hash'),
  perms: text('perms').notNull(),
  phone: text('phone'),
  inviteHash: text('invite_hash'),
  inviteExpires: text('invite_expires'),
  resetHash: text('reset_hash'),
  resetExpires: text('reset_expires'),
  failed: integer('failed').notNull(),
  lockedUntil: text('locked_until'),
  lastLogin: text('last_login'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const partySession = sqliteTable('party_session', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  weddingId: text('wedding_id').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

/** migration 0024: every consent choice as it was made (never changed). */
export const consentLog = sqliteTable('consent_log', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  kind: text('kind').notNull(),
  granted: integer('granted', { mode: 'boolean' }).notNull(),
  source: text('source').notNull(),
  at: text('at').notNull(),
});

/** migration 0024: an invitation to help run a wedding (the link's token stored only as a hash). */
export const memberInvite = sqliteTable('member_invite', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  email: text('email').notNull(),
  role: text('role').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  invitedBy: text('invited_by').notNull(),
  expiresAt: text('expires_at').notNull(),
  acceptedAt: text('accepted_at'),
  createdAt: text('created_at').notNull(),
  relation: text('relation').notNull().default(''),
});

// migration 0025: the shared vendor directory, the areas searched, and each wedding's use of it
export const vendorDirectory = sqliteTable('vendor_directory', {
  id: text('id').primaryKey(),
  source: text('source').notNull(),
  category: text('category').notNull(),
  name: text('name').notNull(),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  cell: text('cell').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  website: text('website').notNull(),
  hidden: integer('hidden').notNull(),
  firstSeen: text('first_seen').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const vendorAreaSearch = sqliteTable(
  'vendor_area_search',
  { category: text('category').notNull(), cell: text('cell').notNull(), searchedAt: text('searched_at').notNull() },
  (t) => ({ pk: primaryKey({ columns: [t.category, t.cell] }) }),
);

export const vendorUse = sqliteTable(
  'vendor_use',
  {
    weddingId: text('wedding_id').notNull(),
    dirId: text('dir_id').notNull(),
    booked: integer('booked').notNull(),
    amount: real('amount').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.weddingId, t.dirId] }) }),
);

// migration 0026: named versions of an event's seating
export const seatVersion = sqliteTable('seat_version', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  eventId: text('event_id').notNull(),
  name: text('name').notNull(),
  snapshot: text('snapshot').notNull(),
  createdAt: text('created_at').notNull(),
  createdBy: text('created_by'),
});

// migration 0028: vendors' own listings in the directory, and couples' enquiries to them
export const vendorListing = sqliteTable('vendor_listing', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  region: text('region').notNull(),
  regions: text('regions').notNull(),
  contactName: text('contact_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  website: text('website').notNull(),
  instagram: text('instagram').notNull(),
  about: text('about').notNull(),
  priceFrom: integer('price_from').notNull(),
  photos: text('photos').notNull(),
  hidden: integer('hidden').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /** migration 0052: their packages (price list), JSON. */
  packages: text('packages').notNull().default('[]'),
  /** migration 0055: when the company approved it for the directory; null = waiting. */
  approvedAt: text('approved_at'),
  /** migration 0058: their account's look (colours, menu), JSON; when their logo last changed. */
  look: text('look').notNull().default('{}'),
  logoAt: text('logo_at'),
  /** migration 0060: ABN (private); a venue's address, suburb and capacity. */
  abn: text('abn').notNull().default(''),
  address: text('address').notNull().default(''),
  suburb: text('suburb').notNull().default(''),
  capacityCeremony: integer('capacity_ceremony').notNull().default(0),
  capacityReception: integer('capacity_reception').notNull().default(0),
  /** migration 0071: when they asked us to remove them (the remove-me list); 60 days on it's deleted (lib/retention.ts). */
  removalAt: text('removal_at'),
});

/** The shared venue list (migrations/0060, lib/venues.ts): public venues (the seed, vendor-added, joined) and couples' private ones. */
export const venues = sqliteTable('venues', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  suburb: text('suburb').notNull().default(''),
  suburbKey: text('suburb_key').notNull().default(''),
  state: text('state').notNull().default(''),
  postcode: text('postcode').notNull().default(''),
  address: text('address').notNull().default(''),
  region: text('region').notNull().default(''),
  area: text('area').notNull().default(''),
  kind: text('kind').notNull().default(''),
  lat: real('lat'),
  lon: real('lon'),
  approx: integer('approx').notNull().default(1),
  website: text('website').notNull().default(''),
  webKey: text('web_key').notNull().default(''),
  emailHash: text('email_hash').notNull().default(''),
  phoneKey: text('phone_key').notNull().default(''),
  abn: text('abn').notNull().default(''),
  visibility: text('visibility').notNull().default('public'),
  weddingId: text('wedding_id'),
  slug: text('slug'),
  listingId: text('listing_id'),
  claimedAt: text('claimed_at'),
  claimedBy: text('claimed_by').notNull().default(''),
  source: text('source').notNull().default(''),
  sourceUrl: text('source_url').notNull().default(''),
  sourceDate: text('source_date').notNull().default(''),
  hiddenAt: text('hidden_at'),
  hiddenReason: text('hidden_reason').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Venues a vendor has worked at (migrations/0060). */
export const vendorVenues = sqliteTable(
  'vendor_venues',
  {
    listingId: text('listing_id').notNull(),
    venueId: text('venue_id').notNull(),
    note: text('note').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.listingId, t.venueId] }) }),
);

/** Photos from a venue a vendor has worked at; the files are in R2 (migrations/0060). */
export const vendorVenuePhotos = sqliteTable('vendor_venue_photos', {
  id: text('id').primaryKey(),
  listingId: text('listing_id').notNull(),
  venueId: text('venue_id').notNull(),
  r2Key: text('r2_key').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  sort: integer('sort').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

/** Venues a vendor would like to work at (migrations/0060). */
export const vendorVenueInterests = sqliteTable(
  'vendor_venue_interests',
  {
    listingId: text('listing_id').notNull(),
    venueId: text('venue_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.listingId, t.venueId] }) }),
);

/** The remove-me list, one for the platform (migrations/0060, lib/suppression.ts). */
export const emailSuppression = sqliteTable('email_suppression', {
  email: text('email').primaryKey(),
  emailHash: text('email_hash').notNull(),
  scope: text('scope').notNull().default('all'),
  reason: text('reason').notNull().default('remove_me'),
  source: text('source').notNull().default(''),
  note: text('note').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

/** Idempotency-Key results, kept 24 hours (migrations/0059, lib/idempotency.ts). */
export const idempotency = sqliteTable('idempotency', {
  scope: text('scope').notNull(),
  key: text('key').notNull(),
  method: text('method').notNull(),
  path: text('path').notNull(),
  status: integer('status'),
  body: text('body'),
  contentType: text('content_type'),
  createdAt: text('created_at').notNull(),
});

/** A vendor's logo (migrations/0058). */
export const vendorLogo = sqliteTable('vendor_logo', {
  listingId: text('listing_id').primaryKey(),
  type: text('type').notNull(),
  bytes: integer('bytes').notNull(),
  data: blob('data').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const vendorEnquiry = sqliteTable('vendor_enquiry', {
  id: text('id').primaryKey(),
  listingId: text('listing_id').notNull(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  date: text('date').notNull(),
  guests: integer('guests').notNull(),
  message: text('message').notNull(),
  read: integer('read').notNull(),
  createdAt: text('created_at').notNull(),
  /** migration 0051: where it is in the vendor's pipeline, and their private note. */
  stage: text('stage').notNull().default('new'),
  note: text('note').notNull().default(''),
  /** migration 0062 (Job 18): quote, callback or consult; the venue; what they'd like included (JSON); their wedding. */
  kind: text('kind').notNull().default('quote'),
  venue: text('venue').notNull().default(''),
  includes: text('includes').notNull().default('[]'),
  weddingId: text('wedding_id'),
  /** migration 0063 (Job 19): the vendor's quote and deposit (whole AUD, a record only) and a follow-up date. */
  quoteAmount: integer('quote_amount').notNull().default(0),
  depositAmount: integer('deposit_amount').notNull().default(0),
  followUpOn: text('follow_up_on'),
  /** migration 0064 (Job 20): the special a request is about. */
  specialId: text('special_id'),
  /** migration 0068 (send-20): the tender request, first look, decline, Accept, the quote, its file or link. */
  requestId: text('request_id'),
  viewedAt: text('viewed_at'),
  declinedAt: text('declined_at'),
  acceptedAt: text('accepted_at'),
  quoteNote: text('quote_note').notNull().default(''),
  quoteIncludes: text('quote_includes').notNull().default(''),
  quoteInclusions: text('quote_inclusions').notNull().default('{}'),
  quotedAt: text('quoted_at'),
  quoteFileKey: text('quote_file_key'),
  quoteFileName: text('quote_file_name'),
  quoteFileType: text('quote_file_type'),
  quoteFileSize: integer('quote_file_size'),
  quoteLinkUrl: text('quote_link_url'),
  quoteLinkDisabledAt: text('quote_link_disabled_at'),
  directoryId: text('directory_id'),
});

/** A couple's tender request (migrations/0068, routes/tender.ts). */
export const tenderRequest = sqliteTable('tender_request', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  category: text('category').notNull(),
  kind: text('kind').notNull().default('quote'),
  date: text('date').notNull().default(''),
  guests: integer('guests').notNull().default(0),
  venueId: text('venue_id'),
  venueLabel: text('venue_label').notNull().default(''),
  budgetCents: integer('budget_cents'),
  notes: text('notes').notNull().default(''),
  inclusionIds: text('inclusion_ids').notNull().default('[]'),
  createdBy: text('created_by').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

/** A no-login reply link for one tender lead (only the hash is kept). */
export const tenderReplyToken = sqliteTable('tender_reply_token', {
  id: text('id').primaryKey(),
  enquiryId: text('enquiry_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

/** Where a business email came from (append-only; the Spam Act). */
export const listingEmailSource = sqliteTable('listing_email_source', {
  id: text('id').primaryKey(),
  listingId: text('listing_id').notNull(),
  email: text('email').notNull(),
  source: text('source').notNull(),
  at: text('at').notNull(),
  actor: text('actor').notNull().default('system'),
});

/** Every tender email sent (for the caps). */
export const tenderEmailLog = sqliteTable('tender_email_log', {
  id: text('id').primaryKey(),
  emailKey: text('email_key').notNull(),
  listingId: text('listing_id').notNull(),
  requestId: text('request_id').notNull(),
  enquiryId: text('enquiry_id').notNull(),
  at: text('at').notNull(),
});

/** A vendor's specials (migrations/0064, lib/specials.ts). */
export const vendorSpecials = sqliteTable('vendor_specials', {
  id: text('id').primaryKey(),
  listingId: text('listing_id').notNull(),
  title: text('title').notNull(),
  inclusions: text('inclusions').notNull().default(''),
  validFrom: text('valid_from').notNull(),
  validTo: text('valid_to').notNull(),
  applies: text('applies').notNull().default('{}'),
  terms: text('terms').notNull().default(''),
  status: text('status').notNull().default('scheduled'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Wedding expos (migrations/0065, routes/expos.ts). */
export const expos = sqliteTable('expos', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  date: text('date').notNull(),
  venue: text('venue').notNull(),
  venueKey: text('venue_key').notNull(),
  address: text('address').notNull().default(''),
  region: text('region').notNull().default(''),
  lat: real('lat'),
  lon: real('lon'),
  approx: integer('approx').notNull().default(1),
  link: text('link').notNull().default(''),
  status: text('status').notNull().default('upcoming'),
  createdAt: text('created_at').notNull(),
});
export const vendorExpos = sqliteTable(
  'vendor_expos',
  {
    listingId: text('listing_id').notNull(),
    expoId: text('expo_id').notNull(),
    stand: text('stand').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.listingId, t.expoId] }) }),
);
/** A couple's expo alerts (migrations/0065). */
export const expoPrefs = sqliteTable('expo_prefs', {
  weddingId: text('wedding_id').primaryKey(),
  homeSuburb: text('home_suburb').notNull().default(''),
  homeRegion: text('home_region').notNull().default(''),
  radiusKm: integer('radius_km').notNull().default(50),
  inApp: integer('in_app').notNull().default(1),
  email: integer('email').notNull().default(0),
  lastDigestAt: text('last_digest_at'),
  updatedAt: text('updated_at').notNull(),
});

/** Couples' suggestions of unlisted vendors, and booked couples' recommends (migrations/0066, routes/recs.ts). */
export const vendorSuggestions = sqliteTable('vendor_suggestions', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  category: text('category').notNull(),
  website: text('website').notNull().default(''),
  webKey: text('web_key').notNull().default(''),
  email: text('email').notNull().default(''),
  note: text('note').notNull().default(''),
  createdAt: text('created_at').notNull(),
  seenAt: text('seen_at').notNull(),
});
export const vendorSuggestionSightings = sqliteTable(
  'vendor_suggestion_sightings',
  {
    suggestionId: text('suggestion_id').notNull(),
    weddingId: text('wedding_id').notNull(),
    note: text('note').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.suggestionId, t.weddingId] }) }),
);
export const vendorRecommends = sqliteTable(
  'vendor_recommends',
  {
    listingId: text('listing_id').notNull(),
    weddingId: text('wedding_id').notNull(),
    note: text('note').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.listingId, t.weddingId] }) }),
);

/** Every change to a special, append-only (migrations/0064). */
export const vendorSpecialAudit = sqliteTable('vendor_special_audit', {
  id: text('id').primaryKey(),
  specialId: text('special_id').notNull(),
  action: text('action').notNull(),
  actor: text('actor').notNull(),
  at: text('at').notNull(),
  content: text('content').notNull(),
});

/** The thread under a request (migrations/0062). sender: couple or vendor. */
export const vendorEnquiryMessages = sqliteTable('vendor_enquiry_messages', {
  id: text('id').primaryKey(),
  enquiryId: text('enquiry_id').notNull(),
  sender: text('sender').notNull(),
  body: text('body').notNull(),
  createdAt: text('created_at').notNull(),
  readAt: text('read_at'),
});

/** migration 0051: dates a vendor is already booked or away. */
export const vendorBusy = sqliteTable(
  'vendor_busy',
  {
    listingId: text('listing_id').notNull(),
    date: text('date').notNull(),
    note: text('note').notNull().default(''),
  },
  (t) => ({ pk: primaryKey({ columns: [t.listingId, t.date] }) }),
);

/** migration 0029: a person's meal at one event (a special menu by id, and courses changed just for them). */
export const mealChoice = sqliteTable(
  'meal_choice',
  {
    personId: text('person_id').notNull(),
    eventId: text('event_id').notNull(),
    menuId: text('menu_id').notNull().default(''),
    entree: text('entree').notNull().default(''),
    main: text('main').notNull().default(''),
    dessert: text('dessert').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.personId, t.eventId] }) }),
);

// migration 0030: forgot your passcode (a one-hour emailed link, kept only as a hash)
export const passcodeReset = sqliteTable('passcode_reset', {
  hash: text('hash').primaryKey(),
  userId: text('user_id').notNull(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),
});

// migration 0032: the company's own settings (the platform owner's portal): one JSON value per key
export const platformSetting = sqliteTable('platform_setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** What couples tell the company (Help → Tell us), triaged in the company portal. */
export const feedback = sqliteTable('feedback', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').references(() => wedding.id),
  userId: text('user_id').references(() => user.id),
  kind: text('kind').notNull().default('idea'),
  text: text('text').notNull(),
  page: text('page').notNull().default(''),
  status: text('status').notNull().default('new'),
  note: text('note').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  assignee: text('assignee'),
  updatedBy: text('updated_by'),
});

/** The people who run the app, and their role in the company portal. */
export const staff = sqliteTable('staff', {
  userId: text('user_id').primaryKey().references(() => user.id),
  role: text('role').notNull(),
  addedBy: text('added_by'),
  createdAt: text('created_at').notNull(),
});
export const staffInvite = sqliteTable('staff_invite', {
  id: text('id').primaryKey(),
  hash: text('hash').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull(),
  invitedBy: text('invited_by'),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

// migration 0036: Help's walkthrough narration (Workers AI text to speech), made once per line and kept
export const helpAudio = sqliteTable('help_audio', {
  key: text('key').primaryKey(),
  model: text('model').notNull(),
  speaker: text('speaker').notNull(),
  chars: integer('chars').notNull(),
  mime: text('mime').notNull(),
  audio: blob('audio').notNull(),
  createdAt: text('created_at').notNull(),
});

/** A bot's key for the company portal (only its hash), tied to its own user (migration 0037). */
export const botKey = sqliteTable('bot_key', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id),
  name: text('name').notNull(),
  hash: text('hash').notNull().unique(),
  createdBy: text('created_by'),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
  revokedAt: text('revoked_at'),
});

// migration 0038: the texts' messages by email, queued and sent from the wedding's own address
export const emailOut = sqliteTable('email_out', {
  id: id(),
  weddingId: text('wedding_id').notNull(),
  invitationId: text('invitation_id'),
  campaignId: text('campaign_id'),
  dedupeKey: text('dedupe_key').notNull(),
  kind: text('kind').notNull().default('campaign'),
  toAddr: text('to_addr').notNull(),
  subject: text('subject').notNull().default(''),
  body: text('body').notNull().default(''),
  status: text('status').notNull().default('queued'),
  error: text('error'),
  createdAt: text('created_at').notNull(),
  sentAt: text('sent_at'),
});

// migration 0046: traffic and errors for the company portal
export const siteDay = sqliteTable(
  'site_day',
  {
    day: text('day').notNull(),
    page: text('page').notNull(),
    views: integer('views').notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.day, t.page] }) }),
);
export const siteVisitor = sqliteTable(
  'site_visitor',
  {
    day: text('day').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.day, t.hash] }) }),
);
export const errorLog = sqliteTable('error_log', {
  id: text('id').primaryKey(),
  at: text('at').notNull(),
  source: text('source').notNull(),
  path: text('path').notNull().default(''),
  message: text('message').notNull(),
  detail: text('detail').notNull().default(''),
});

/** Free trial bookings from the front page (/try). */
export const trialBooking = sqliteTable('trial_booking', {
  id: text('id').primaryKey(),
  at: text('at').notNull(),
  name1: text('name1').notNull(),
  name2: text('name2').notNull().default(''),
  email: text('email').notNull(),
  weddingDate: text('wedding_date').notNull().default(''),
  news: integer('news').notNull().default(0),
});

/** The sales page's vendor waitlist (send-22, migrations/0069): one row per email; nothing is sent automatically. */
export const vendorWaitlist = sqliteTable('vendor_waitlist', {
  id: text('id').primaryKey(),
  business: text('business').notNull(),
  email: text('email').notNull(),
  category: text('category').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** The company portal's inbox: bot drafts and reports waiting for a person (migrations/0048). */
export const companyTask = sqliteTable('company_task', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull().default('approve'),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  action: text('action').notNull().default(''),
  createdBy: text('created_by').notNull(),
  status: text('status').notNull().default('waiting'),
  result: text('result').notNull().default(''),
  createdAt: text('created_at').notNull(),
  decidedAt: text('decided_at'),
  decidedBy: text('decided_by'),
});

/** Vendors' couples: linked by the vendor's link or the couple adding them (migrations/0050). */
/** Vendors' sample photos on a quote (migrations/0056). */
export const quoteMedia = sqliteTable('quote_media', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  rfqKey: text('rfq_key').notNull(),
  type: text('type').notNull(),
  bytes: integer('bytes').notNull(),
  data: blob('data').notNull(),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const vendorCouple = sqliteTable(
  'vendor_couple',
  {
    listingId: text('listing_id').notNull(),
    weddingId: text('wedding_id').notNull(),
    source: text('source').notNull().default('added'),
    status: text('status').notNull().default('active'),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.listingId, t.weddingId] }) }),
);

/** Messages between a vendor and a couple (migrations/0050). */
export const vendorMessage = sqliteTable('vendor_message', {
  id: text('id').primaryKey(),
  listingId: text('listing_id').notNull(),
  weddingId: text('wedding_id').notNull(),
  fromVendor: integer('from_vendor').notNull(),
  body: text('body').notNull(),
  createdAt: text('created_at').notNull(),
  readAt: text('read_at'),
});

/** Fee proposals a vendor sends to a linked couple or an enquiry, answered by link (migrations/0054). */
export const vendorProposal = sqliteTable('vendor_proposal', {
  id: text('id').primaryKey(),
  listingId: text('listing_id').notNull(),
  weddingId: text('wedding_id'),
  enquiryId: text('enquiry_id'),
  token: text('token').notNull().unique(),
  title: text('title').notNull(),
  lines: text('lines').notNull().default('[]'),
  deposit: integer('deposit').notNull().default(0),
  validUntil: text('valid_until').notNull().default(''),
  note: text('note').notNull().default(''),
  status: text('status').notNull().default('sent'),
  revision: integer('revision').notNull().default(1),
  versions: text('versions').notNull().default('[]'),
  requests: text('requests').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  revisedAt: text('revised_at'),
  answeredAt: text('answered_at'),
});
