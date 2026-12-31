import { z } from 'zod';
import { ENVELOPE_PAPERS, MOTIONS, OPENINGS, SEAL_COLOURS, SEAL_LETTERS, SEAL_STYLES, SCENES } from './designs';
import { INV_SCOPES } from './generated/invScopes';

/** A photo dropped onto the invitation is kept with it, made small enough to load quickly (characters of its data link). */
export const PHOTO_MAX = 85_000;

/** Pictures a timeline row can carry (drawn as in the design); "end" is the closing diamond. */
export const TIMELINE_ICONS = [
  'arrive', 'rings', 'camera', 'drinks', 'sunset', 'dinner', 'music', 'speech', 'cake', 'heart', 'sparkle', 'car', 'end',
] as const;
export type TimelineIcon = (typeof TIMELINE_ICONS)[number];
export const TimelineItem = z.object({
  time: z.string().max(40),
  until: z.string().max(40),
  title: z.string().max(120),
  note: z.string().max(400),
  /** Where it happens ("The Lookout"), shown under the detail; optional. */
  where: z.string().max(120).optional(),
  icon: z.enum(TIMELINE_ICONS),
});
export type TimelineItem = z.infer<typeof TimelineItem>;

/**
 * Per-wedding content for the guest pages (all editable in Admin → Guest pages).
 * The wording itself lives in the text catalogue (content.texts), keyed like "inv.1a2b3c4d".
 */
export const InvitationContent = z
  .object({
    /** Wax-seal / sign-off initials, e.g. "A & B". */
    initials: z.string().max(40),
    rsvpBy: z.string().max(120),
    rideTime: z.string().max(40),
    directionsUrl: z.string().max(500),
    registryUrl: z.string().max(500),
    giftAccount: z.string().max(500),
    giftAccountLabel: z.string().max(60),
    /** MP3 (preferred) or YouTube link; plays once from the envelope tap. */
    audioUrl: z.string().max(500),
    /** Backup RSVP by email. */
    rsvpEmail: z.string().max(200),
    /** The couple's own touches on the theme: paper, ink and metallic colours, and how the names are set. */
    custom: z
      .object({
        paper: z.string().regex(/^#[0-9a-f]{6}$/i),
        ink: z.string().regex(/^#[0-9a-f]{6}$/i),
        accent: z.string().regex(/^#[0-9a-f]{6}$/i),
        soft: z.string().regex(/^#[0-9a-f]{6}$/i),
        envelope: z.string().regex(/^#[0-9a-f]{6}$/i),
        names: z.enum(['script', 'caps', 'vibes', 'parisienne', 'playfair']),
        /** The names a little smaller or larger than the style sets them (1 is as designed). */
        nameSize: z.number().min(0.6).max(1.5),
        /** The invitation's look (shapes, frames, ornaments, lettering); the design's own when unset. */
        look: z.enum(['classic', 'romantic', 'garden', 'coastal', 'luxe', 'modern']),
      })
      .partial(),
    /** The last day replies can be changed online ("2027-08-01"); after it, guests are asked to email. */
    rsvpClose: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
    /** The wax seal's colour or finish (Sandstone when unset). */
    seal: z.enum(SEAL_COLOURS),
    /** What is pressed into the seal and how: classic initials when unset, in the flowing italic, reading the couple's initials. */
    sealDesign: z
      .object({
        style: z.enum(SEAL_STYLES),
        letters: z.enum(SEAL_LETTERS),
        /** Their own words on the seal ("O & J", "B", "20.03.27"); empty: their initials (or the date for the date seal). */
        text: z.string().max(12),
      })
      .partial(),
    /** The envelope's finishing touches: the liner inside the flap, the guest's name, gold leaves above the seal, a ribbon, a shimmer. */
    envelope: z
      .object({
        liner: z.enum(['none', 'floral', 'eucalyptus', 'stripes', 'confetti', 'foil']),
        name: z.boolean(),
        /** No longer drawn (the stamp was retired); kept so saved invitations still load. */
        stamp: z.boolean(),
        sprig: z.boolean(),
        ribbon: z.enum(['none', 'silk', 'twine']),
        /** The paper's finish: smooth (fine, quiet grain; the default), linen (a fine woven texture) or cotton (felted, with fibres). */
        finish: z.enum(['smooth', 'linen', 'cotton']),
        shimmer: z.boolean(),
        /** The envelope's paper colour by name; the look's own envelope colour when unset. */
        paper: z.enum(ENVELOPE_PAPERS),
      })
      .partial(),
    /** How the envelope opens (Setup → Design it your way); the classic lift when unset. */
    opening: z.enum(OPENINGS),
    /** A moving scene over the opening (petals, fairy lights…); the look's own when unset or 'auto'. */
    motion: z.enum(MOTIONS),
    /** A full-screen opening scene in place of the envelope (doors, a bow…); the design's own when unset or 'auto'. */
    scene: z.enum(SCENES),
    /** Their photo (images.backdrop) behind the words: the opening only, or the whole invitation; the veil (0 to .8) keeps it readable. */
    backdrop: z.object({ where: z.enum(['none', 'welcome', 'all']), veil: z.number().min(0).max(0.8) }).partial(),
    /** Their own film behind their names: a link to a video file, played silently on a loop ('' for none). */
    film: z.union([z.literal(''), z.string().max(500).regex(/^https:\/\/\S+$/)]),
    /** What the couple started from and the wording tone they chose, so the builder shows their picks. */
    design: z.object({ template: z.string().max(60), tone: z.string().max(40) }).partial(),
    /** Photos in the design's picture slots, by slot id (e.g. "lookout"): a link, or a small photo dropped onto the card. */
    images: z.record(z.union([z.string().max(500), z.string().max(PHOTO_MAX).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)])),
    /** The couple's own order of the sections (by the design's section name); the design's order when unset. */
    order: z.array(z.string().max(80)).max(40),
    /** Sections switched off, by the design's section name ("11 FAQ"). */
    hidden: z.record(z.string().max(80), z.boolean()),
    /**
     * The dress code's colour swatches (07 Dress Code: the fan of colours, its arrows and names), send-24 item 5.
     * Shown unless false. New weddings start with false (an opt-in); weddings from before keep theirs as they were.
     */
    dressPalette: z.boolean(),
    /** The couple's own questions for an accordion list ("11 FAQ#1"), replacing the design's. */
    lists: z.record(z.string().max(80), z.array(z.object({ q: z.string().max(300), a: z.array(z.string().max(1000)).max(30) })).max(40)),
    /** The couple's own order of events (03 Timeline), replacing the design's rows. */
    timeline: z.array(TimelineItem).max(30),
    /** How the timeline's times read: "2:00pm" (12h) or "14:00" (24h). */
    timelineClock: z.enum(['12h', '24h']),
    /** Each other event's own timeline, by event key, shown at the end of that event's section of the invitation. */
    timelines: z.record(z.string().max(40), z.array(TimelineItem).max(30)),
    /**
     * The thank-you page (/w/:slug/thanks), sent after the day: their words, and the photos when they're ready
     * (`ready`: show the photo buttons; `gallery`: the photographer's gallery link). Its photo is images.thanks.
     */
    /**
     * Guest extras (Iris's Jobs 54-57, Nick 31 Dec): each its own object, off unless `enabled` is exactly true.
     * Switched off, its content is kept. Job 54, the quick menu: a bar of links to the sections a guest can see.
     */
    quickMenu: z.object({ enabled: z.boolean() }).strict(),
    thanks: z
      .object({
        heading: z.string().max(120),
        message: z.string().max(2000),
        signoff: z.string().max(120),
        ready: z.boolean(),
        gallery: z.union([z.literal(''), z.string().max(500).regex(/^https:\/\/\S+$/)]),
      })
      .partial(),
  })
  .partial();
export type InvitationContent = z.infer<typeof InvitationContent>;

/** The guest extras (Jobs 54-57) that have shipped, in build order. */
export const INVITE_EXTRAS = ['quickMenu'] as const;
export type InviteExtra = (typeof INVITE_EXTRAS)[number];
/** Whether an extra is on: only the exact value true. */
export const extraOn = (inv: Partial<Record<InviteExtra, { enabled?: unknown } | undefined>> | undefined, k: InviteExtra) => inv?.[k]?.enabled === true;
/** The invitation without its guest extras (an invitation they're not allowed on). */
export function withoutExtras<T extends object>(inv: T): T {
  const out = { ...inv } as Record<string, unknown>;
  for (const k of INVITE_EXTRAS) delete out[k];
  return out as T;
}
/** The invitation as a guest gets it: extras that are off left out (their content stays with the couple). */
export function extrasForGuests<T extends object>(inv: T): T {
  const out = { ...inv } as Record<string, unknown>;
  for (const k of INVITE_EXTRAS) if (!extraOn(out as never, k)) delete out[k];
  return out as T;
}

/** Design parts that are per event: in this template the first event is "W", the second "B". */
const PART_EVENT: Record<string, 0 | 1> = { wDisp: 0, invW: 0, bSecDisp: 1, bFaqDisp: 1, bDisp: 1, rideDisp: 1, invB: 1 };
/** Which event (0 = first, 1 = second) a per-guest part of the design belongs to. */
export const eventSlotOfPart = (part: string | undefined): 0 | 1 | undefined => (part ? PART_EVENT[part] : undefined);

/**
 * The wording a guest may receive (docs/09 §J): everything for unidentified visitors; for an
 * identified guest, nothing that belongs to an event they're not invited to.
 */
export function textsFor(
  page: 'inv' | 'gd' | 'g30' | 'ph',
  texts: Record<string, string>,
  invitedSlots: (0 | 1)[] | null,
): Record<string, string> {
  const scopes = page === 'inv' ? INV_SCOPES : {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(texts)) {
    if (!k.startsWith(`${page}.`)) continue;
    if (invitedSlots) {
      const parts = (scopes[k] ?? '').split(',').filter(Boolean);
      if (parts.some((p) => PART_EVENT[p] !== undefined && !invitedSlots.includes(PART_EVENT[p]!))) continue;
    }
    out[k] = v;
  }
  return out;
}

/** Fill {tags} in a catalogue sentence. Unknown tags are left as written. */
export const fillTags = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined ? String(vars[k]) : m));

/** "Ann", "Ann and Bob", "Ann, Bob and Cy" */
export const andList = (xs: string[], and = 'and') =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`;

/**
 * The couple's own accordion lists a guest may receive: like the wording, a list that belongs to an
 * event they're not invited to (e.g. the second event's FAQ) is never sent to them.
 */
export function listsFor(lists: Record<string, unknown> | undefined, invitedSlots: (0 | 1)[] | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, list] of Object.entries(lists ?? {})) {
    const parts = (INV_SCOPES[`list:${key}`] ?? '').split(',').filter(Boolean);
    if (invitedSlots && parts.some((p) => PART_EVENT[p] !== undefined && !invitedSlots.includes(PART_EVENT[p]!))) continue;
    out[key] = list;
  }
  return out;
}
