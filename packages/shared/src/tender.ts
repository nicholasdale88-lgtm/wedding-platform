import { z } from 'zod';
import { TENDER_INCLUSIONS, VENDOR_SEARCH } from './planner';

/**
 * The couple's tender board (send-20: build-specs-04 Jobs 30 to 34, build-specs-05 Job 36). One request, sent to
 * several directory vendors, claimed or not. Each vendor's lead is a Job 18 / 19 enquiry (the same inbox and stages).
 * Behind the tenderBoard flag (off by default); its emails also stop with the staff kill switch (tenderEmailKill).
 */

/** The caps (Job 30): backend rules, shown to a couple only when one is hit, in one plain sentence. */
export const TENDER_CAPS = {
  vendorsPerRequest: 8,
  unclaimedPerRequest: 5,
  sendsPerDay: 3,
  enquiriesPerDay: 20,
  sameListingPer24h: 3,
  emailsPerAddressPerWeek: 2,
  cooldownHours: 48,
  /** The token page's quote uploads. */
  uploadsPerTokenPerHour: 6,
  uploadsPerIpPerHour: 12,
} as const;
export const TENDER_SAY = {
  tooMany: 'You can pick up to 8 vendors on one request.',
  tooManyUnclaimed: 'You can include up to 5 vendors who aren’t on The Yes List yet.',
  cantEmail: 'We can’t email this business this week.',
  sendsToday: 'That’s three requests today. You can send more tomorrow.',
  enquiriesToday: 'That would be more than 20 requests today. Send to fewer vendors, or try again tomorrow.',
  sameListing: 'You’ve asked this business three times today. Try again tomorrow.',
} as const;

export const TENDER_KINDS = ['quote', 'callback', 'consult'] as const;
/** The three pills (the third is "Consult" here; the stored kind is unchanged). */
export const TENDER_KIND_LABEL: Record<(typeof TENDER_KINDS)[number], string> = { quote: 'Quote', callback: 'Call back', consult: 'Consult' };

/** A couple's request (Job 31). `vendors`: directory ids ("v:<listing>" for a listed vendor; others are unclaimed). */
export const TenderRequestIn = z
  .object({
    category: z.string().refine((c) => Object.hasOwn(VENDOR_SEARCH, c), 'Choose what you need.'),
    kind: z.enum(TENDER_KINDS).default('quote'),
    date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
    guests: z.number().int().min(0).max(5000).default(0),
    venueLabel: z.string().trim().max(120).default(''),
    venueId: z.string().max(60).optional(),
    /** Whole dollars; null: not shared. */
    budget: z.number().int().min(0).max(10_000_000).nullable().default(null),
    notes: z.string().trim().max(2000).default(''),
    inclusionIds: z.array(z.string().max(80)).max(12).default([]),
    vendors: z.array(z.string().min(1).max(120)).min(1, 'Pick at least one vendor.').max(20),
    /** The same tap twice is one send. */
    clientKey: z.string().min(8).max(80),
  })
  .strict();
export type TenderRequestIn = z.infer<typeof TenderRequestIn>;

/** The couple's board stages (derived from the lead; Follow up and Balance paid stay vendor-side). */
export const COUPLE_STAGES = ['sent', 'viewed', 'quoted', 'declined', 'booked', 'deposit'] as const;
export type CoupleStage = (typeof COUPLE_STAGES)[number];
export const COUPLE_STAGE_LABEL: Record<CoupleStage, string> = { sent: 'Sent', viewed: 'Viewed', quoted: 'Quoted', declined: 'Declined', booked: 'Booked', deposit: 'Deposit paid' };
/** Job 30's table: a lead's place on the couple's board. */
export function coupleStage(l: { stage: string; viewed_at?: string | null; declined_at?: string | null; quote_amount?: number; vendor_messages?: number }): CoupleStage {
  if (l.stage === 'deposit' || l.stage === 'balance') return 'deposit';
  if (l.stage === 'booked') return 'booked';
  if (l.declined_at || l.stage === 'lost') return 'declined';
  if ((l.stage === 'quoted' || l.stage === 'followup') && (l.quote_amount ?? 0) > 0) return 'quoted';
  if (l.viewed_at || l.stage === 'quoted' || l.stage === 'followup' || (l.vendor_messages ?? 0) > 0) return 'viewed';
  return 'sent';
}

/** The vendor's five headings (Job 36): display only, over Job 19's stored stages. */
export const VENDOR_HEADINGS = ['new', 'replied', 'quoted', 'won', 'lost'] as const;
export type VendorHeading = (typeof VENDOR_HEADINGS)[number];
export const VENDOR_HEADING_LABEL: Record<VendorHeading, string> = { new: 'New', replied: 'Replied', quoted: 'Quote sent', won: 'Won', lost: 'Lost or Declined' };
/** Where a lead sits on the vendor's board (first match wins). */
export function vendorHeading(l: { stage: string; viewed?: boolean; declined?: boolean; quoteAmount?: number; vendorMessages?: number }): VendorHeading {
  if (l.stage === 'booked' || l.stage === 'deposit' || l.stage === 'balance') return 'won';
  if (l.declined || l.stage === 'lost') return 'lost';
  if (l.stage === 'quoted' || l.stage === 'followup' || (l.quoteAmount ?? 0) > 0) return 'quoted';
  if (l.viewed || (l.vendorMessages ?? 0) > 0) return 'replied';
  return 'new';
}

/** A vendor's answer to one ticked item (Job 36): Yes, No, or Extra cost (an optional whole-dollar amount). */
export const InclusionAnswer = z
  .object({ a: z.enum(['yes', 'no', 'extra']), amount: z.number().int().min(0).max(100_000).optional() })
  .strict()
  .refine((x) => x.amount === undefined || x.a === 'extra', 'An amount goes with Extra cost only.');
export type InclusionAnswer = z.infer<typeof InclusionAnswer>;

/** A vendor's quote (Job 36): one screen; a total, what's included, a note; a file or a link is sent on its own. */
export const QuoteIn = z
  .object({
    /** The price, whole dollars: required to send a quote. */
    amount: z.number().int().min(1, 'Add your price.').max(10_000_000),
    includes: z.string().trim().max(1000).default(''),
    note: z.string().trim().max(2000).default(''),
    inclusions: z.record(z.string().max(80), InclusionAnswer).default({}),
    /** A pasted link (Upload your quote OR Paste a link, never both: a link clears the file). '' clears it. */
    link: z.string().max(2000).optional(),
  })
  .strict();
export type QuoteIn = z.infer<typeof QuoteIn>;

/** "3 of 4 included": Yes only (Job 33). */
export function includedCount(asked: string[], answers: Record<string, InclusionAnswer>) {
  return { yes: asked.filter((id) => answers[id]?.a === 'yes').length, of: asked.length };
}
/** One ticked item's answer in plain words. */
export function inclusionWord(a: InclusionAnswer | undefined) {
  if (!a) return 'Not answered';
  if (a.a === 'yes') return 'Included';
  if (a.a === 'no') return 'Not included';
  return a.amount ? `Extra $${a.amount.toLocaleString('en-AU')}` : 'Extra cost';
}
/** The items a request can tick, for its category. */
export const inclusionsFor = (category: string) => TENDER_INCLUSIONS[category] ?? [];

/**
 * A vendor's pasted quote link (Job 36), checked and tidied, or the reason it's refused. https only; no user name
 * or password, no IP address or localhost, no port but 443, no punycode, no link shortener, no program or archive
 * file; at most 2,000 characters. It is never fetched: only shown, behind a notice, and opened in a new tab.
 */
const SHORTENERS = new Set(['db.tt', '1drv.ms', 'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'rb.gy', 'tiny.cc', 'bl.ink', 'lnkd.in', 's.id', 'v.gd', 'qr.ae', 'adf.ly', 'shorte.st', 't.ly']);
const RISKY_PATH = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|apk|app|dmg|pkg|sh|bin|dll|zip|rar|7z|tar|gz|tgz|bz2|xz|iso)$/i;
export function checkQuoteLink(raw: string): { ok: true; url: string; host: string } | { ok: false; why: string } {
  const text = raw.trim();
  if (!text) return { ok: false, why: 'Paste the link to your quote.' };
  if (text.length > 2000) return { ok: false, why: 'That link is too long.' };
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, why: 'That isn’t a web link. Paste the link that starts with https://' };
  }
  if (u.protocol !== 'https:') return { ok: false, why: 'Use a secure link (it starts with https://).' };
  if (u.username || u.password) return { ok: false, why: 'Links with a user name or password in them aren’t allowed.' };
  if (u.port && u.port !== '443') return { ok: false, why: 'That link uses an unusual port. Use the normal link to your quote.' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return { ok: false, why: 'That link isn’t to a public website.' };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[') || /^[0-9a-f:]+$/i.test(host)) return { ok: false, why: 'Use the website’s address, not a number (IP) address.' };
  if (host.split('.').some((l) => l.startsWith('xn--'))) return { ok: false, why: 'That link’s address isn’t allowed. Use the plain address of your file.' };
  if (SHORTENERS.has(host) || SHORTENERS.has(host.replace(/^www\./, ''))) return { ok: false, why: 'Short links aren’t allowed. Paste the full link to your quote.' };
  if (RISKY_PATH.test(decodeURIComponent(u.pathname))) return { ok: false, why: 'Links to programs or archives aren’t allowed. Share the quote itself (a PDF or a document).' };
  u.hash = '';
  return { ok: true, url: u.toString(), host };
}

/** A quote file (Job 36): by extension and by its first bytes; up to 10 MB; one per quote. */
export const MAX_QUOTE_UPLOAD = 10 * 1024 * 1024;
export const QUOTE_FILE_KINDS: Record<string, { type: string; inline: boolean }> = {
  pdf: { type: 'application/pdf', inline: true },
  doc: { type: 'application/msword', inline: false },
  docx: { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', inline: false },
  xls: { type: 'application/vnd.ms-excel', inline: false },
  xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', inline: false },
  jpg: { type: 'image/jpeg', inline: true },
  jpeg: { type: 'image/jpeg', inline: true },
  png: { type: 'image/png', inline: true },
  heic: { type: 'image/heic', inline: false },
  heif: { type: 'image/heif', inline: false },
};
/** The file's kind from its name and first bytes, or why it's refused (no double extensions, no programs). */
export function quoteFileKind(name: string, b: Uint8Array): { ext: string; type: string; inline: boolean } | { why: string } {
  const base = name.trim().toLowerCase().split(/[\\/]/).pop() ?? '';
  const parts = base.split('.');
  if (parts.length < 2) return { why: 'Choose a PDF, Word, Excel, JPG, PNG or HEIC file.' };
  const ext = parts.pop()!;
  // a double extension (quote.pdf.exe, quote.exe.pdf) is refused
  if (parts.length > 1 && parts.slice(1).some((p) => /^(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|apk|sh|dll|zip|rar|7z|html?|svg|pdf|docx?|xlsx?|jpe?g|png|heic)$/.test(p))) return { why: 'That file name has two types in it. Rename it, then try again.' };
  const kind = QUOTE_FILE_KINDS[ext];
  if (!kind) return { why: 'Choose a PDF, Word, Excel, JPG, PNG or HEIC file.' };
  const at = (i: number, ...xs: number[]) => xs.every((x, j) => b[i + j] === x);
  const ascii = (i: number, s: string) => [...s].every((ch, j) => b[i + j] === ch.charCodeAt(0));
  const zip = at(0, 0x50, 0x4b, 0x03, 0x04);
  const ole = at(0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  const ok =
    ext === 'pdf' ? ascii(0, '%PDF-')
    : ext === 'docx' || ext === 'xlsx' ? zip
    : ext === 'doc' || ext === 'xls' ? ole
    : ext === 'jpg' || ext === 'jpeg' ? at(0, 0xff, 0xd8, 0xff)
    : ext === 'png' ? at(0, 0x89, 0x50, 0x4e, 0x47)
    : ext === 'heic' || ext === 'heif' ? ascii(4, 'ftyp') && /^(heic|heif|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(String.fromCharCode(...b.slice(8, 12)))
    : false;
  if (!ok) return { why: 'That file isn’t what its name says. Save it again as a PDF, Word, Excel, JPG, PNG or HEIC file.' };
  return { ext, ...kind };
}
