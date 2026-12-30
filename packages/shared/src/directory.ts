import { z } from 'zod';
import { VENDOR_SEARCH } from './planner';

/**
 * The vendor directory: wedding vendors who sign up and list themselves (free), found by what they do and
 * where they work. Couples browse it on the public site, send an enquiry, or add a vendor to their plan.
 * Regions are the places Australians usually marry; a vendor has a home region and can add the others
 * they travel to.
 */
export interface Region {
  slug: string;
  name: string;
  state: 'NSW' | 'ACT' | 'VIC' | 'QLD' | 'SA' | 'WA' | 'TAS' | 'NT';
  lat: number;
  lon: number;
}

export const REGIONS: Region[] = [
  { slug: 'sydney', name: 'Sydney', state: 'NSW', lat: -33.87, lon: 151.21 },
  { slug: 'central-coast', name: 'Central Coast', state: 'NSW', lat: -33.43, lon: 151.34 },
  { slug: 'hunter-valley', name: 'Hunter Valley', state: 'NSW', lat: -32.78, lon: 151.28 },
  { slug: 'newcastle', name: 'Newcastle & Port Stephens', state: 'NSW', lat: -32.93, lon: 151.78 },
  { slug: 'blue-mountains', name: 'Blue Mountains', state: 'NSW', lat: -33.71, lon: 150.31 },
  { slug: 'southern-highlands', name: 'Southern Highlands', state: 'NSW', lat: -34.48, lon: 150.42 },
  { slug: 'south-coast', name: 'NSW South Coast', state: 'NSW', lat: -34.77, lon: 150.69 },
  { slug: 'byron-bay', name: 'Byron Bay & Northern Rivers', state: 'NSW', lat: -28.64, lon: 153.61 },
  { slug: 'canberra', name: 'Canberra', state: 'ACT', lat: -35.28, lon: 149.13 },
  { slug: 'melbourne', name: 'Melbourne', state: 'VIC', lat: -37.81, lon: 144.96 },
  { slug: 'yarra-valley', name: 'Yarra Valley', state: 'VIC', lat: -37.66, lon: 145.45 },
  { slug: 'mornington', name: 'Mornington Peninsula', state: 'VIC', lat: -38.33, lon: 144.97 },
  { slug: 'geelong', name: 'Geelong & the Great Ocean Road', state: 'VIC', lat: -38.15, lon: 144.36 },
  { slug: 'brisbane', name: 'Brisbane', state: 'QLD', lat: -27.47, lon: 153.03 },
  { slug: 'gold-coast', name: 'Gold Coast', state: 'QLD', lat: -28.02, lon: 153.4 },
  { slug: 'sunshine-coast', name: 'Sunshine Coast', state: 'QLD', lat: -26.65, lon: 153.07 },
  { slug: 'cairns', name: 'Cairns & Port Douglas', state: 'QLD', lat: -16.92, lon: 145.77 },
  { slug: 'adelaide', name: 'Adelaide', state: 'SA', lat: -34.93, lon: 138.6 },
  { slug: 'barossa', name: 'Barossa Valley', state: 'SA', lat: -34.53, lon: 138.95 },
  { slug: 'mclaren-vale', name: 'McLaren Vale', state: 'SA', lat: -35.22, lon: 138.54 },
  { slug: 'perth', name: 'Perth', state: 'WA', lat: -31.95, lon: 115.86 },
  { slug: 'margaret-river', name: 'Margaret River', state: 'WA', lat: -33.95, lon: 115.07 },
  { slug: 'hobart', name: 'Hobart', state: 'TAS', lat: -42.88, lon: 147.33 },
  { slug: 'launceston', name: 'Launceston', state: 'TAS', lat: -41.44, lon: 147.14 },
  { slug: 'darwin', name: 'Darwin', state: 'NT', lat: -12.46, lon: 130.84 },
];
export const regionOf = (slug: string) => REGIONS.find((r) => r.slug === slug);

const region = z.string().refine((s) => !!regionOf(s), 'Choose a region.');
const category = z.string().refine((s) => Object.hasOwn(VENDOR_SEARCH, s), 'Choose what you do.');
const link = z
  .string()
  .trim()
  .max(300)
  .refine((u) => !u || /^https:\/\/[^\s"'<>]+$/i.test(u), 'Links start with https://');

/** How a package is priced. */
export const PACKAGE_UNITS = ['total', 'per guest', 'per hour'] as const;
/** One package on a vendor's price list. */
export const ListingPackage = z.object({
  name: z.string().trim().min(1, 'Give each package a name.').max(80),
  /** Whole dollars. */
  price: z.number().int().min(0, 'Prices can’t be below $0.').max(1_000_000),
  unit: z.enum(PACKAGE_UNITS).default('total'),
  includes: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
  popular: z.boolean().default(false),
});
export type ListingPackage = z.infer<typeof ListingPackage>;

/** What a vendor can change on their listing. */
export const ListingFields = z.object({
  name: z.string().trim().min(2, 'Add your business name.').max(100),
  category,
  region,
  /** Other regions they travel to. */
  regions: z.array(region).max(12).default([]),
  contactName: z.string().trim().max(60).default(''),
  phone: z.string().trim().max(30).default(''),
  website: link.default(''),
  instagram: z
    .string()
    .trim()
    .max(60)
    .regex(/^@?[\w.]*$/, 'Just your Instagram handle, like @yourbusiness')
    .default(''),
  about: z.string().trim().max(2000).default(''),
  /** Prices start from (whole dollars; 0 = not shown). */
  priceFrom: z.number().int().min(0).max(1_000_000).default(0),
  /** Photos by link (from their website or a photo host), up to six. */
  photos: z.array(link.refine((u) => !!u, 'Add a link')).max(6).default([]),
  /** Their packages (a price list), up to eight. */
  packages: z.array(ListingPackage).max(8, 'Up to eight packages.').default([]),
  /** Their ABN (11 digits; optional): matches an unclaimed venue when they join. Never shown publicly. */
  abn: z
    .string()
    .trim()
    .transform((s) => s.replace(/\D/g, ''))
    .refine((s) => !s || s.length === 11, 'An ABN has 11 digits.')
    .default(''),
  /** A venue's own listing (category venue, Job 14): its street address and suburb, and how many it holds. */
  address: z.string().trim().max(160).default(''),
  suburb: z.string().trim().max(80).default(''),
  capacityCeremony: z.number().int().min(0).max(5000).default(0),
  capacityReception: z.number().int().min(0).max(5000).default(0),
});
export type ListingFields = z.infer<typeof ListingFields>;

/** A venue is listed in this category (VENDOR_SEARCH.venue): it has an address and capacity, not travel regions. */
export const VENUE_CATEGORY = 'venue';

/** A public venue from the shared list (the tag picker, couples' search). Never a couple's private venue. */
export interface VenueHit {
  id: string;
  name: string;
  suburb: string;
  state: string;
  /** The area it's in, as the source named it ("Hunter Valley", "Mornington Peninsula"). */
  area: string;
  /** The directory region (REGIONS slug), or '' when it's outside them. */
  region: string;
  /** A venue has joined and claimed it (its own listing's slug). */
  listing?: string;
  /** A vendor's own photos from it (their worked-at list only). */
  photos?: VenuePhoto[];
}
export interface VenuePhoto {
  id: string;
  url: string;
  width: number;
  height: number;
}
/** A vendor adds a venue to one of their lists: one from the shared list, or a new public one (name + suburb). */
export const VenueTag = z
  .object({
    list: z.enum(['worked', 'interest']).default('worked'),
    venueId: z.string().max(60).optional(),
    name: z.string().trim().min(2, 'Add the venue’s name.').max(100).optional(),
    suburb: z.string().trim().min(2, 'Add the suburb or town.').max(80).optional(),
    region: region.optional(),
    note: z.string().trim().max(120).default(''),
  })
  .strict()
  .refine((v) => !!v.venueId || (!!v.name && !!v.suburb), 'Choose a venue, or add its name and suburb.');
/** How many venues a vendor can list (Job 10). */
export const MAX_WORKED_VENUES = 20;
export const MAX_INTEREST_VENUES = 40;

/** Joining: the listing, plus the account to sign in with. */
export const ListingJoin = ListingFields.extend({
  email: z.string().trim().toLowerCase().email('Check your email address.').max(200),
  passcode: z.string().max(200),
  /** Left empty by people; filled in by bots. */
  company: z.string().max(200).default(''),
}).strict();

/** What a couple asks a vendor for (Job 18): a quote, a call back, or a first consult. */
export const REQUEST_KINDS = ['quote', 'callback', 'consult'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_KIND_LABEL: Record<RequestKind, string> = { quote: 'Quote', callback: 'Call back', consult: 'Initial consult booking' };
/** The request's details any sender gives: the type, their date, numbers, venue, what to include. */
const RequestDetails = {
  kind: z.enum(REQUEST_KINDS).default('quote'),
  date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
  guests: z.number().int().min(0).max(2000).default(0),
  venue: z.string().trim().max(160).default(''),
  includes: z.array(z.string().trim().min(1).max(120)).max(15).default([]),
  /** A special they're asking about (Job 20). */
  specialId: z.string().max(60).optional(),
};
/** A couple's enquiry to a vendor from the vendor's page (a visitor: no wedding, their name and email). */
export const Enquiry = z
  .object({
    name: z.string().trim().min(1, 'Add your name.').max(80),
    email: z.string().trim().toLowerCase().email('Check your email address.').max(200),
    phone: z.string().trim().max(30).default(''),
    message: z.string().trim().min(5, 'Tell them a little about your wedding.').max(2000),
    company: z.string().max(200).default(''),
    ...RequestDetails,
  })
  .strict();
export type Enquiry = z.infer<typeof Enquiry>;
/** A signed-in couple's request from their plan (Job 18): their wedding fills in who they are. */
export const CoupleRequest = z
  .object({
    slug: z.string().min(1).max(120),
    message: z.string().trim().max(2000).default(''),
    ...RequestDetails,
  })
  .strict();
export type CoupleRequest = z.infer<typeof CoupleRequest>;
/** Enquiries as a light CRM (Job 19): the stages, in order, and their names. Booked, deposit and balance are booked. */
export const ENQUIRY_STAGES = ['new', 'quoted', 'followup', 'booked', 'deposit', 'balance', 'lost'] as const;
export type EnquiryStageKey = (typeof ENQUIRY_STAGES)[number];
export const ENQUIRY_STAGE_LABEL: Record<EnquiryStageKey, string> = {
  new: 'New enquiry',
  quoted: 'Quote sent',
  followup: 'Follow up',
  booked: 'Booked',
  deposit: 'Deposit paid',
  balance: 'Balance paid',
  lost: 'Lost',
};
export const isBookedStage = (s: string) => s === 'booked' || s === 'deposit' || s === 'balance';
/** A change to a lead: its stage, the vendor's note, the quote and deposit (whole AUD, a record only), a follow-up date. */
export const LeadUpdate = z
  .object({
    stage: z.enum(ENQUIRY_STAGES).optional(),
    note: z.string().max(2000, 'That note is too long.').optional(),
    quoteAmount: z.number().int().min(0).max(10_000_000).optional(),
    depositAmount: z.number().int().min(0).max(10_000_000).optional(),
    followUpOn: z.union([z.literal(''), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Dates look like 2027-03-14.')]).optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Send a change.');
/**
 * A vendor's special (Job 20): free, and ACCC-safe. What's included, not a discount: no price field, and the words
 * may not carry a was-price, a countdown or a hurry ("was $", "now only", "ending soon", "only 3 left", "hurry").
 * A plain end date ("Until 31 March") is fine.
 */
const ymd = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Dates look like 2027-03-14.');
const PRESSURE = /\bwas\s*\$|\bnow\s+only\b|\bsave\s*\$|\bhurry\b|ending\s+soon|ends\s+soon|only\s+\d+\s+(left|remaining)|\blimited\s+time\b|\bcountdown\b|\blast\s+chance\b|\d+\s*%\s*off\b/i;
const calm = (s: string) => !PRESSURE.test(s);
const CALM_MESSAGE = 'Say what’s included: no was-prices, countdowns or “hurry” words.';
export const SPECIAL_STATUSES = ['scheduled', 'live', 'expired', 'ended'] as const;
export type SpecialStatus = (typeof SPECIAL_STATUSES)[number];
export const MAX_LIVE_SPECIALS = 3;
export const SpecialFields = z
  .object({
    title: z.string().trim().min(3, 'Give it a title.').max(80).refine(calm, CALM_MESSAGE),
    inclusions: z.string().trim().max(600).refine(calm, CALM_MESSAGE).default(''),
    validFrom: ymd,
    validTo: ymd,
    applies: z
      .object({ midweek: z.boolean().default(false), offPeak: z.boolean().default(false), dates: z.array(ymd).max(30).default([]) })
      .strict()
      .default({}),
    terms: z.string().trim().max(600).refine(calm, CALM_MESSAGE).default(''),
  })
  .strict()
  .refine((s) => s.validTo >= s.validFrom, { message: 'The end date is before the start.', path: ['validTo'] });
export type SpecialFields = z.infer<typeof SpecialFields>;
export interface Special extends SpecialFields {
  id: string;
  status: SpecialStatus;
}
/** Wedding expos (Job 21): one a vendor is at (a new one, or one already listed by its id), with their stand. */
const httpsLink = z.string().trim().max(300).refine((u) => !u || /^https:\/\/[^\s"'<>]+$/i.test(u), 'Links start with https://');
export const ExpoAttend = z
  .object({
    expoId: z.string().max(60).optional(),
    name: z.string().trim().min(3, 'Add the expo’s name.').max(100).optional(),
    date: ymd.optional(),
    venue: z.string().trim().min(2, 'Add where it is.').max(120).optional(),
    address: z.string().trim().max(200).default(''),
    region: region.optional(),
    link: httpsLink.default(''),
    stand: z.string().trim().max(20).default(''),
  })
  .strict()
  .refine((v) => !!v.expoId || (!!v.name && !!v.date && !!v.venue && !!v.region), 'Choose an expo, or add its name, date, venue and region.');
export const MAX_UPCOMING_EXPOS = 10;
export interface Expo {
  id: string;
  name: string;
  date: string;
  venue: string;
  address: string;
  region: string;
  link: string;
  /** Their stand, on a vendor's list. */
  stand?: string;
}
/** A couple's expo alerts (Job 21): their home area (never shown), how far, in the app and by email. */
export const EXPO_RADII = [10, 25, 50, 100] as const;
export const ExpoPrefs = z
  .object({
    homeSuburb: z.string().trim().max(80).default(''),
    homeRegion: z.union([z.literal(''), region]).default(''),
    radiusKm: z.union([z.literal(10), z.literal(25), z.literal(50), z.literal(100)]).default(50),
    inApp: z.boolean().default(true),
    email: z.boolean().default(false),
  })
  .strict();
export type ExpoPrefs = z.infer<typeof ExpoPrefs>;
/** Job 24: a couple suggests a business that isn't listed (internal only; the business is never contacted). */
export const VendorSuggestion = z
  .object({
    name: z.string().trim().min(2, 'Add the business’s name.').max(100),
    category,
    website: z.string().trim().max(300).default(''),
    email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Check the email address.').max(200)]).default(''),
    note: z.string().trim().max(500).default(''),
    company: z.string().max(200).default(''),
  })
  .strict();
/** Job 24: a booked couple's recommend (the note is kept for the company only). */
export const Recommend = z.object({ slug: z.string().min(1).max(120), note: z.string().trim().max(200).default('') }).strict();
/** A reply in a request's thread. */
export const ThreadReply = z.object({ body: z.string().trim().min(1, 'Write a reply first.').max(4000) }).strict();

/** A listing as couples see it in the directory. */
export interface ListingCard {
  slug: string;
  name: string;
  category: string;
  region: string;
  regions: string[];
  about: string;
  priceFrom: number;
  photo: string;
  /** Couples who've booked them through the planner. */
  booked: number;
}
export interface Listing extends ListingCard {
  contactName: string;
  phone: string;
  website: string;
  instagram: string;
  photos: string[];
  packages: ListingPackage[];
  /** Their logo's address, when they've added one. */
  logo?: string;
  /** A venue's listing (Job 14): where it is and how many it holds (0 = not said). */
  address?: string;
  suburb?: string;
  capacityCeremony?: number;
  capacityReception?: number;
  /** A venue's page: vendors who've worked there, and (quieter) vendors who'd be happy to. */
  workedHere?: ListingCard[];
  /** Photos from this venue by vendors who've worked here (a venue's page). */
  venuePhotos?: { id: string; url: string; width: number; height: number; by: string; slug: string }[];
  happyHere?: ListingCard[];
  /** Job 20: their specials showing today. */
  specials?: Special[];
  /** Job 21: upcoming expos they're at ("Find us at"). */
  expos?: Expo[];
  /** Job 24: booked couples who recommend them (shown only when 1 or more). */
  recommends?: number;
  /** send-24 item 9: how their page looks. */
  look?: PublicVendorLook;
}

/** The places in a vendor's account menu, in order. */
export const VENDOR_MENU = ['home', 'couples', 'quotes', 'enquiries', 'proposals', 'calendar', 'recommend', 'listing'] as const;
export type VendorMenuKey = (typeof VENDOR_MENU)[number];
/** Colour sets for a vendor's account (or their own brand colour). */
export const VENDOR_PALETTES = ['forest', 'midnight', 'plum', 'clay', 'ocean', 'charcoal', 'blush', 'custom'] as const;
const MenuKey = z.enum(VENDOR_MENU);
/** A vendor's public page (send-24 item 9): Classic (a photo grid), Gallery (a wide cover, then the rest) or Simple (the cover only). */
export const PROFILE_LAYOUTS = ['classic', 'gallery', 'minimal'] as const;
/**
 * How a vendor's account looks: colours (a set, or their own brand colour), a dark or light menu, roomy or
 * compact, their logo's shape, a line under their name, which places show in the menu (Overview and Your
 * listing always do) and the four on their phone's bottom bar.
 */
export const VendorLook = z
  .object({
    palette: z.enum(VENDOR_PALETTES).default('forest'),
    colour: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Choose a colour.')
      .optional(),
    side: z.enum(['dark', 'light']).default('dark'),
    compact: z.boolean().default(false),
    logoShape: z.enum(['round', 'square', 'wide']).default('square'),
    tagline: z.string().trim().max(60, 'Keep the line under your name short.').default(''),
    hidden: z
      .array(MenuKey)
      .max(6)
      .default([])
      .refine((h) => !h.includes('home') && !h.includes('listing'), 'Overview and Your listing always show.'),
    bar: z.array(MenuKey).max(4).default(['home', 'couples', 'quotes', 'calendar']),
    /** send-24 item 9: their public page: its layout, which photo leads, and whether it wears their colours. */
    profile: z
      .object({
        layout: z.enum(PROFILE_LAYOUTS).default('classic'),
        cover: z.number().int().min(0).max(5).default(0),
        brand: z.boolean().default(true),
        /** The style of their name on the page: an elegant serif, a script, or a clean modern sans. */
        font: z.enum(['serif', 'script', 'sans']).default('serif'),
      })
      .strict()
      .default({}),
  })
  .strict();
export type VendorLook = z.infer<typeof VendorLook>;
/** What a visitor's page needs of a vendor's look (never their menu choices). */
export type PublicVendorLook = Pick<VendorLook, 'palette' | 'colour' | 'tagline' | 'logoShape' | 'profile'>;
export const publicLook = (l: VendorLook): PublicVendorLook => ({ palette: l.palette, ...(l.colour ? { colour: l.colour } : {}), tagline: l.tagline, logoShape: l.logoShape, profile: l.profile });
export const DEFAULT_VENDOR_LOOK: VendorLook = VendorLook.parse({});

/** One line of a fee proposal: what it is and what it costs (whole dollars). */
export const ProposalLine = z.object({
  what: z.string().trim().min(1, 'Say what each line is for.').max(200, 'Keep each line short.'),
  amount: z.number().int('Whole dollars only.').min(0, 'Amounts can’t be below $0.').max(1_000_000, 'That amount is too big.'),
});
export type ProposalLine = z.infer<typeof ProposalLine>;

/** A vendor's fee proposal to one of their couples or to an enquiry. */
const FeeProposalFields = z
  .object({
    to: z.union([z.object({ couple: z.string().min(1).max(60) }).strict(), z.object({ enquiry: z.string().min(1).max(60) }).strict()]),
    title: z.string().trim().min(1, 'Give the proposal a title.').max(120, 'Keep the title shorter.'),
    lines: z.array(ProposalLine).min(1, 'Add at least one line.').max(30, 'Up to 30 lines.'),
    deposit: z.number().int('Whole dollars only.').min(0, 'The deposit can’t be below $0.').max(1_000_000).default(0),
    validUntil: z.union([z.literal(''), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Dates look like 2027-03-14.')]).default(''),
    note: z.string().trim().max(2000, 'That note is too long.').default(''),
  })
  .strict();
/** The deposit is part of the price, never more (send-24 item 6: a deposit over the total was accepted). */
const depositFits = (p: { deposit: number; lines: { amount: number }[] }) => p.deposit <= p.lines.reduce((a, l) => a + l.amount, 0);
const DEPOSIT_OVER = { message: 'The deposit can’t be more than the total.', path: ['deposit'] };
export const FeeProposal = FeeProposalFields.refine(depositFits, DEPOSIT_OVER);
export type FeeProposal = z.infer<typeof FeeProposal>;

/** A revision of a proposal (the vendor's answer to a request for changes): the same, without who it's to. */
export const FeeProposalRevision = FeeProposalFields.omit({ to: true }).refine(depositFits, DEPOSIT_OVER);
export type FeeProposalRevision = z.infer<typeof FeeProposalRevision>;

/** The couple's answer: accept or decline the latest revision, or ask for changes (with what they'd like). */
export const ProposalAnswer = z
  .object({
    answer: z.enum(['accept', 'decline', 'changes']),
    /** The revision they were looking at: a stale page can't answer an older one. */
    revision: z.number().int().min(1).max(1000).optional(),
    message: z.string().trim().max(2000, 'Keep your message under 2,000 characters.').default(''),
  })
  .strict()
  .refine((v) => v.answer !== 'changes' || v.message.length > 0, { message: 'Say what you’d like changed.', path: ['message'] });

/** What a proposal adds up to. */
export const proposalTotal = (lines: { amount: number }[]) => lines.reduce((a, l) => a + (Number.isFinite(l.amount) ? l.amount : 0), 0);

/** Where a proposal is up to: sent, the couple asked for changes, or final (accepted or declined). */
export type ProposalStatus = 'sent' | 'changes' | 'accepted' | 'declined';

/** One revision of a proposal, as it was sent. */
export interface ProposalVersion {
  revision: number;
  title: string;
  lines: ProposalLine[];
  total: number;
  deposit: number;
  validUntil: string;
  note: string;
  at: string;
}

/** A couple's request for changes, against the revision they were looking at. */
export interface ProposalRequest {
  revision: number;
  message: string;
  at: string;
}

/** A proposal as the couple sees it by its link: the latest revision, the earlier ones and their requests. */
export interface ProposalView extends ProposalVersion {
  vendor: { name: string; category: string; slug: string; contactName: string; phone: string };
  status: ProposalStatus;
  to: string;
  /** Earlier revisions, oldest first. */
  versions: ProposalVersion[];
  requests: ProposalRequest[];
}

/** A proposal in the vendor's list: the latest revision, with the couple's latest request. */
export interface ProposalSummary extends ProposalVersion {
  id: string;
  to: string;
  kind: 'couple' | 'enquiry';
  status: ProposalStatus;
  sentAt: string;
  answeredAt: string;
  link: string;
  /** The couple's latest request for changes (when they asked). */
  request: ProposalRequest | null;
}

/** What changed between two revisions, in a few plain lines (lines added, removed or repriced; the total). */
export function proposalChanges(before: Pick<ProposalVersion, 'lines' | 'deposit' | 'validUntil'>, after: Pick<ProposalVersion, 'lines' | 'deposit' | 'validUntil'>): string[] {
  const aud = (n: number) => `$${Math.round(n).toLocaleString('en-AU')}`;
  const key = (s: string) => s.trim().toLowerCase();
  const was = new Map(before.lines.map((l) => [key(l.what), l]));
  const now = new Map(after.lines.map((l) => [key(l.what), l]));
  const out: string[] = [];
  for (const l of after.lines) {
    const b = was.get(key(l.what));
    if (!b) out.push(`Added: ${l.what}, ${aud(l.amount)}`);
    else if (b.amount !== l.amount) out.push(`${l.what}: ${aud(b.amount)} → ${aud(l.amount)}`);
  }
  for (const l of before.lines) if (!now.has(key(l.what))) out.push(`Removed: ${l.what} (${aud(l.amount)})`);
  if (before.deposit !== after.deposit) out.push(`Deposit: ${aud(before.deposit)} → ${aud(after.deposit)}`);
  if (before.validUntil !== after.validUntil && after.validUntil) out.push(`Now valid until ${after.validUntil}`);
  const diff = proposalTotal(after.lines) - proposalTotal(before.lines);
  out.push(diff === 0 ? 'The total is the same.' : `The total is ${aud(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} (${aud(proposalTotal(before.lines))} → ${aud(proposalTotal(after.lines))}).`);
  return out;
}

/**
 * A couple's own venue (Job 12, the minimum): one place per wedding, seen only by that couple, never listed and
 * never given a page. Either chosen from the shared list (`listedId`: its name, place and pin are copied) or added
 * by hand with a name, an address and a map pin (pasted from a map link, or typed as "latitude, longitude").
 * Plan → Vendors → Find vendors uses its pin when the event has none.
 */
export const OwnVenue = z
  .object({
    listedId: z.string().max(60).optional(),
    name: z.string().trim().max(100).default(''),
    address: z.string().trim().max(200).default(''),
    lat: z.number().min(-90).max(90).nullable().default(null),
    lon: z.number().min(-180).max(180).nullable().default(null),
  })
  .strict()
  .refine((v) => !!v.listedId || v.name.length >= 2, 'Add your venue’s name, or choose it from the list.')
  .refine((v) => !!v.listedId || (v.lat === null) === (v.lon === null), 'Add both halves of the pin, or neither.');
export type OwnVenue = z.infer<typeof OwnVenue>;
export interface OwnVenueView {
  name: string;
  address: string;
  lat: number | null;
  lon: number | null;
  /** The pin is a region's centre, not the venue's own spot. */
  approx: boolean;
  /** Chosen from the shared list (its id), or '' when added by hand. */
  listedId: string;
}

/**
 * A map pin from what a couple pastes: "-32.79, 151.36", or a map link carrying the place
 * (…/@-32.79,151.36,15z, ?q=-32.79,151.36, ?ll=…, !3d-32.79!4d151.36). Null when there's no pin in it,
 * or it is outside the world. Read in the browser only: nothing is looked up anywhere.
 */
export function parsePin(text: string): { lat: number; lon: number } | null {
  const t = text.trim();
  if (!t) return null;
  const num = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const tries = [
    new RegExp(String.raw`!3d${num}!4d${num}`),
    new RegExp(String.raw`@${num},\s*${num}`),
    new RegExp(String.raw`[?&](?:q|ll|query|center|destination)=${num}(?:,|%2C)\s*${num}`, 'i'),
    new RegExp(String.raw`^${num}\s*[,\s]\s*${num}$`),
  ];
  for (const re of tries) {
    const m = re.exec(t);
    if (!m) continue;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) return { lat, lon };
  }
  return null;
}

/**
 * schema.org data for a vendor's public page (send-24 item 10): a LocalBusiness with what's on the page and
 * nothing more (no ratings or reviews, which we don't have). Ready to drop into a JSON-LD script: "<" is escaped
 * so nothing a vendor types can close the script.
 */
export function listingJsonLd(v: Listing, origin: string): string {
  const r = regionOf(v.region);
  const venue = v.category === VENUE_CATEGORY;
  const url = `${origin}/vendors/${encodeURIComponent(v.slug)}`;
  const insta = v.instagram ? `https://instagram.com/${encodeURIComponent(v.instagram.replace(/^@/, ''))}` : '';
  const links = [v.website, insta].filter(Boolean);
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': venue ? ['LocalBusiness', 'EventVenue'] : 'LocalBusiness',
    '@id': url,
    name: v.name,
    url,
    ...(v.about ? { description: v.about.slice(0, 500) } : {}),
    ...(v.photos.length ? { image: v.photos } : {}),
    ...(v.logo ? { logo: v.logo.startsWith('/') ? `${origin}${v.logo}` : v.logo } : {}),
    ...(v.phone ? { telephone: v.phone } : {}),
    address: {
      '@type': 'PostalAddress',
      ...(venue && v.address ? { streetAddress: v.address } : {}),
      addressLocality: (venue && v.suburb) || r?.name || v.region,
      ...(r ? { addressRegion: r.state } : {}),
      addressCountry: 'AU',
    },
    areaServed: [v.region, ...v.regions].map((s) => ({ '@type': 'Place', name: regionOf(s)?.name ?? s })),
    ...(v.priceFrom > 0 ? { priceRange: `From $${v.priceFrom.toLocaleString('en-AU')}` } : {}),
    ...(links.length ? { sameAs: links } : {}),
    ...(v.packages?.length
      ? {
          makesOffer: v.packages.map((p) => ({
            '@type': 'Offer',
            name: p.name,
            ...(p.price ? { price: p.price, priceCurrency: 'AUD' } : {}),
            ...(p.includes.length ? { description: p.includes.join(', ') } : {}),
          })),
        }
      : {}),
    ...(venue && (v.capacityReception || v.capacityCeremony) ? { maximumAttendeeCapacity: Math.max(v.capacityReception ?? 0, v.capacityCeremony ?? 0) } : {}),
  };
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
