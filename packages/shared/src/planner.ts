import { z } from 'zod';
import { dietNeeds, isSerious, safeFor } from './diet';
import { Ceremony } from './ceremony';

export * from './ceremony';

/**
 * The planner: the wedding party (roles on guests), the party's own run sheet (more detailed than the
 * guests' one, per event), and each partner's on-the-day checklist. "p1"/"p2" are the two partners, in
 * the order of the couple's names; each side of the wedding party belongs to one of them.
 */

export type Side = 'p1' | 'p2' | '';
/** The usual roles, each with the side it usually stands on (the couple's first name is shown for it). */
export const PARTY_ROLES: { role: string; side: Side }[] = [
  { role: 'Maid of honour', side: 'p1' },
  { role: 'Bridesmaid', side: 'p1' },
  { role: 'Flower girl', side: 'p1' },
  { role: 'Parent of the bride', side: 'p1' },
  { role: 'Grandparent of the bride', side: 'p1' },
  { role: 'Parent of a bridesmaid', side: 'p1' },
  { role: 'Best man', side: 'p2' },
  { role: 'Groomsman', side: 'p2' },
  { role: 'Page boy', side: 'p2' },
  { role: 'Ring bearer', side: 'p2' },
  { role: 'Parent of the groom', side: 'p2' },
  { role: 'Grandparent of the groom', side: 'p2' },
  { role: 'Parent of a groomsman', side: 'p2' },
  { role: 'MC', side: '' },
  { role: 'Usher', side: '' },
  { role: 'Reader', side: '' },
  { role: 'Celebrant', side: '' },
];
export const sideOf = (role: string): Side => PARTY_ROLES.find((r) => r.role.toLowerCase() === role.trim().toLowerCase())?.side ?? '';

const s = (max: number) => z.string().max(max).default('');

/** Who an item is for: "party" (everyone), "p1"/"p2" (one side), or a role ("MC", "Best man"). */
export const PartyItem = z.object({
  time: s(20),
  until: s(20),
  title: z.string().max(120),
  detail: s(800),
  place: s(200),
  who: z.array(z.string().max(40)).max(20).default(['party']),
});
export type PartyItem = z.infer<typeof PartyItem>;
/** Something to bring on the day, for everyone in the party, one side, or one role. */
export const PackItem = z.object({ text: z.string().max(160), who: z.array(z.string().max(40)).max(20).default(['party']) });
export type PackItem = z.infer<typeof PackItem>;
export const PartyRunsheet = z.object({ items: z.array(PartyItem).max(100).default([]), note: s(1500), packing: z.array(PackItem).max(120).default([]) });
export type PartyRunsheet = z.infer<typeof PartyRunsheet>;

/** When a checklist item happens: from a month out to the days after. */
export const PHASES = ['month', 'week', 'eve', 'morning', 'ceremony', 'reception', 'after'] as const;
export type Phase = (typeof PHASES)[number];
export const WEDDING_PHASES: Record<Phase, string> = {
  month: 'The month before',
  week: 'The week before',
  eve: 'The day before',
  morning: 'The morning',
  ceremony: 'The ceremony',
  reception: 'The reception',
  after: 'After the wedding',
};
/** The same moments for a party (a birthday): setting up, guests arriving, the party itself. */
export const PARTY_PHASES: Record<Phase, string> = {
  month: 'The month before',
  week: 'The week before',
  eve: 'The day before',
  morning: 'On the day: setting up',
  ceremony: 'As guests arrive',
  reception: 'The party',
  after: 'After',
};

export const CheckItem = z.object({
  text: z.string().max(200),
  time: s(20),
  done: z.boolean().default(false),
  phase: z.enum(PHASES).default('morning'),
  note: s(300),
  /** Someone it's handed to (a helper's id from Wedding planner → Checklist): it's on their own list and calendar. */
  helper: z.string().max(40).optional(),
  /** Set when it's handed to someone, so their tick finds it again. */
  id: z.string().max(40).optional(),
});
export type CheckItem = z.infer<typeof CheckItem>;

/** The day a checklist moment falls on, from the event's date (yyyy-mm-dd): a month out, a week out, the day before, the day, the day after. */
export function phaseDate(phase: Phase, eventDay: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDay)) return '';
  const back: Record<Phase, number> = { month: -28, week: -7, eve: -1, morning: 0, ceremony: 0, reception: 0, after: 1 };
  return new Date(Date.parse(`${eventDay}T00:00:00Z`) + back[phase] * 86_400_000).toISOString().slice(0, 10);
}
/** Each partner's own list, and the things you do together. */
export const DayChecklist = z.object({
  p1: z.array(CheckItem).max(120).default([]),
  p2: z.array(CheckItem).max(120).default([]),
  both: z.array(CheckItem).max(120).default([]),
});
export type DayChecklist = z.infer<typeof DayChecklist>;
/** A checklist for an event that isn't the wedding (a birthday): the host's things to do. */
export const EventChecklist = z.object({ items: z.array(CheckItem).max(150).default([]) });
export type EventChecklist = z.infer<typeof EventChecklist>;

/** The document that holds a side's people and to-dos (helpers on neither side have their own). */
export const sideDoc = (side: Side) => (side === 'p1' ? 'party-p1' : side === 'p2' ? 'party-p2' : 'party-help') as 'party-p1' | 'party-p2' | 'party-help';

/** Progress over a list: how many are done, of how many. */
export const progressOf = (items: { done: boolean }[]) => ({ done: items.filter((x) => x.done).length, total: items.length });

// ---------------------------------------------------------------- one side of the wedding party

/** Something the side does before the day (order dresses, plan the hens), for one person or the whole side. */
export const SideTask = z.object({
  id: z.string().max(40),
  text: z.string().max(200),
  person: s(40), // a person id, or '' for the whole side
  due: s(10), // yyyy-mm-dd
  done: z.boolean().default(false),
});
export type SideTask = z.infer<typeof SideTask>;
/** One member's details: what they wear, their size, fittings, what they've paid, their thank-you gift. */
export const SidePerson = z.object({
  outfit: s(120),
  size: s(40),
  fitting: s(10), // yyyy-mm-dd
  collected: z.boolean().default(false),
  paid: z.boolean().default(false),
  gift: s(120),
  given: z.boolean().default(false),
  notes: s(500),
  /** A personal message from the couple, at the top of their own page. */
  message: s(1000),
  /** What they've packed from the shared lists (by wording), ticked on their own page. */
  packed: z.array(z.string().max(160)).max(150).default([]),
  /** Things they added to their own packing list. */
  pack: z.array(z.object({ text: z.string().max(160), done: z.boolean().default(false) })).max(40).default([]),
});
export type SidePerson = z.infer<typeof SidePerson>;
/** The side's own celebration before the day (the hens or the bucks). */
export const SideParty = z.object({
  title: s(60),
  date: s(10),
  place: s(200),
  organiser: s(80),
  budget: money0(),
  notes: s(1000),
});
/** What the side wears: one look, where it's from, roughly what it costs each. */
/**
 * What one side wears: bought, hired or their own (how), the look and colour, where from, about what each
 * costs, when to order (or pick up) by, and for hire, when it goes back.
 */
export const SideAttire = z.object({
  how: z.enum(['', 'buy', 'hire', 'own']).default(''),
  /** Who pays for them: the couple ('us'), each person ('them'), or half each ('split'); '' not decided. */
  payer: z.enum(['', 'us', 'them', 'split']).default(''),
  what: s(120),
  colour: s(60),
  where: s(160),
  each: money0(),
  orderBy: s(10),
  returnBy: s(10),
  notes: s(600),
});
/** One person in the hair and makeup chairs: what they're having and how long each takes. */
export const GlamPerson = z.object({
  id: z.string().max(40),
  who: z.string().max(80),
  hair: z.boolean().default(true),
  makeup: z.boolean().default(true),
  hairMins: z.number().int().min(10).max(240).default(45),
  makeupMins: z.number().int().min(10).max(240).default(45),
  /** The bride (or whoever should be done last, fresh for the photos). */
  last: z.boolean().default(false),
});
export type GlamPerson = z.infer<typeof GlamPerson>;
/** The hair and makeup morning: when everyone must be ready, how many artists of each, who's in the chairs. */
export const Glam = z.object({
  finish: s(20),
  hairArtists: z.number().int().min(1).max(6).default(1),
  makeupArtists: z.number().int().min(1).max(6).default(1),
  people: z.array(GlamPerson).max(20).default([]),
});
export type Glam = z.infer<typeof Glam>;

/** "9:30am" (or "14:15") → minutes after midnight; null when it can't be read. */
export function clockMinutes(t: string): number | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(t.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const ap = (m[3] ?? '').toLowerCase();
  if (h > 23 || Number(m[2] ?? 0) > 59) return null;
  if (ap) h = (h % 12) + (ap === 'pm' ? 12 : 0);
  return h * 60 + Number(m[2] ?? 0);
}
/** Minutes after midnight → "9:30am". */
export const clockText = (mins: number) => {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
};

/**
 * The chairs: each artist takes the next person waiting for them (the one marked last goes after everyone
 * else), worked forward, then the whole morning is set to end at the finish time. Returns each person's
 * slots in minutes after midnight (or relative to the end when there's no finish time) and the start.
 */
export function glamSchedule(g: Glam): { start: number; end: number; rows: { id: string; who: string; hair?: [number, number]; makeup?: [number, number] }[] } {
  type Job = { p: GlamPerson; need: Set<'hair' | 'makeup'>; busyUntil: number; slots: { hair?: [number, number]; makeup?: [number, number] } };
  const jobs: Job[] = g.people.map((p) => ({ p, need: new Set([...(p.hair ? ['hair' as const] : []), ...(p.makeup ? ['makeup' as const] : [])]), busyUntil: 0, slots: {} }));
  const artists: { kind: 'hair' | 'makeup'; free: number }[] = [
    ...Array.from({ length: g.hairArtists }, () => ({ kind: 'hair' as const, free: 0 })),
    ...Array.from({ length: g.makeupArtists }, () => ({ kind: 'makeup' as const, free: 0 })),
  ];
  // Whoever is marked last waits until everyone else is done with that service.
  const othersNeed = (kind: 'hair' | 'makeup', who: Job) => jobs.some((j) => j !== who && !j.p.last && j.need.has(kind));
  let guard = 0;
  while (jobs.some((j) => j.need.size) && guard++ < 500) {
    const a = artists.reduce((x, y) => (y.free < x.free ? y : x));
    const waiting = jobs
      .filter((j) => j.need.has(a.kind) && !(j.p.last && othersNeed(a.kind, j)))
      .sort((x, y) => Math.max(x.busyUntil, a.free) - Math.max(y.busyUntil, a.free) || Number(x.p.last) - Number(y.p.last));
    const j = waiting[0];
    if (!jobs.some((x) => x.need.has(a.kind))) {
      a.free = Infinity; // nobody left for this artist
      continue;
    }
    if (!j) {
      // Nothing this artist can do yet: wait for the next person to come free.
      const next = Math.min(...jobs.filter((x) => x.need.has(a.kind)).map((x) => x.busyUntil).filter((t) => t > a.free), Infinity);
      if (!Number.isFinite(next)) a.free = Math.min(...artists.filter((x) => x !== a).map((x) => x.free)) + 1;
      else a.free = next;
      continue;
    }
    const s = Math.max(a.free, j.busyUntil);
    const e = s + (a.kind === 'hair' ? j.p.hairMins : j.p.makeupMins);
    j.slots[a.kind] = [s, e];
    j.need.delete(a.kind);
    j.busyUntil = e;
    a.free = e;
  }
  const total = Math.max(0, ...jobs.flatMap((j) => [j.slots.hair?.[1] ?? 0, j.slots.makeup?.[1] ?? 0]));
  const finish = clockMinutes(g.finish);
  const shift = finish === null ? -total : finish - total;
  const at = (x?: [number, number]): [number, number] | undefined => (x ? [x[0] + shift, x[1] + shift] : undefined);
  return { start: shift, end: shift + total, rows: jobs.map((j) => ({ id: j.p.id, who: j.p.who, hair: at(j.slots.hair), makeup: at(j.slots.makeup) })) };
}

export const PartySide = z.object({
  tasks: z.array(SideTask).max(80).default([]),
  glam: Glam.default({}),
  people: z.record(z.string().max(40), SidePerson).default({}),
  party: SideParty.default({}),
  attire: SideAttire.default({}),
});
export type PartySide = z.infer<typeof PartySide>;

function money0() {
  return z.number().min(0).max(1_000_000).default(0);
}

/** What the two sides are called (the couple can change them, e.g. "Bride" and "Bride"). */
export const PartySetup = z.object({
  p1: z.string().max(30).default('Bride'),
  p2: z.string().max(30).default('Groom'),
  /** "Who's who" on the invitation: the party's names and roles, under the first event. Off until switched on. */
  showOnInvite: z.boolean().default(false),
  /** Wedding party sign-in, per person id: false pauses that member's page (everyone else can sign in). */
  access: z.record(z.string().max(40), z.boolean()).default({}),
  /** The party portal needs a sign-in (email and password): their private links alone no longer open it. */
  signIn: z.boolean().default(false),
});
export type PartySetup = z.infer<typeof PartySetup>;

// ---------------------------------------------------------------- the wedding party portal: what each member can see and do

export const PARTY_PERMS = ['runsheet', 'tasks', 'addTasks', 'sideTasks', 'packing', 'speeches', 'people', 'vendors', 'guests', 'seating'] as const;
export type PartyPerm = (typeof PARTY_PERMS)[number];
/** Each permission: its name and what it means, for the couple. */
export const PARTY_PERM_LABEL: Record<PartyPerm, [string, string]> = {
  runsheet: ['Their part of the day', 'The run sheet lines for them, their side or their role'],
  tasks: ['Their to-dos', 'See and tick off what you’ve given them'],
  addTasks: ['Add their own to-dos', 'Keep their own list with yours'],
  sideTasks: ['Their side’s shared to-dos', 'Everything for the whole side, not just theirs'],
  packing: ['Packing list', 'What to bring on the day, ticked off'],
  speeches: ['Speeches and who holds what', 'The speaking order, and what they’re looking after'],
  people: ['Wedding party phone numbers', 'Everyone in the party, a tap to call or text'],
  vendors: ['Suppliers and arrival times', 'Who’s coming when on the day, with their phone'],
  guests: ['Guest numbers', 'How many are coming and how many still to reply'],
  seating: ['The seating plan', 'Every table and who’s at it'],
};
/** Starting points: the lead of each side (maid of honour, best man) sees more. */
export const PERM_PRESETS: Record<'lead' | 'member' | 'view', { label: string; perms: PartyPerm[] }> = {
  lead: { label: 'Lead (maid of honour, best man)', perms: ['runsheet', 'tasks', 'addTasks', 'sideTasks', 'packing', 'speeches', 'people', 'vendors', 'guests', 'seating'] },
  member: { label: 'Wedding party', perms: ['runsheet', 'tasks', 'addTasks', 'sideTasks', 'packing', 'speeches', 'people'] },
  view: { label: 'Just looking', perms: ['runsheet', 'packing', 'speeches'] },
};
export const presetFor = (role: string): keyof typeof PERM_PRESETS => (/(maid|matron) of honou?r|best (wo)?man|lead/i.test(role) ? 'lead' : 'member');
/** A member's permissions: what the couple set, else the preset for their role. */
export function permsOf(stored: unknown, role: string): Record<PartyPerm, boolean> {
  const set = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : null;
  const preset = new Set(PERM_PRESETS[presetFor(role)].perms);
  return Object.fromEntries(PARTY_PERMS.map((k) => [k, set && typeof set[k] === 'boolean' ? (set[k] as boolean) : preset.has(k)])) as Record<PartyPerm, boolean>;
}

/** A starting packing list for the day. */
export const PACK_TEMPLATE: PackItem[] = [
  { text: 'Phone, charger and a power bank', who: ['party'] },
  { text: 'Water bottle and a snack', who: ['party'] },
  { text: 'Sunscreen and sunglasses (outdoor photos)', who: ['party'] },
  { text: 'Cash or card for a taxi home', who: ['party'] },
  { text: 'Dress, shoes and jewellery', who: ['p1'] },
  { text: 'Flat shoes for dancing', who: ['p1'] },
  { text: 'Emergency kit: safety pins, bobby pins, tissues, blotting paper, painkillers', who: ['Maid of honour'] },
  { text: 'Lipstick and powder for touch-ups', who: ['p1'] },
  { text: 'A wrap or jacket for the evening', who: ['p1'] },
  { text: 'Suit, shirt, tie and cufflinks', who: ['p2'] },
  { text: 'Polished shoes and dark socks', who: ['p2'] },
  { text: 'Lint roller and deodorant', who: ['p2'] },
  { text: 'The rings', who: ['Best man'] },
  { text: 'Vendor envelopes (final payments and tips)', who: ['Best man'] },
  { text: 'Speech notes', who: ['Best man', 'Maid of honour', 'MC'] },
  { text: 'Run sheet and the vendors’ phone numbers', who: ['MC'] },
];

/** What a party member sees: items for everyone in the party, their side, or their own role. */
export function itemsFor<T extends { who: string[] }>(items: T[], role: string): T[] {
  const side = sideOf(role);
  const r = role.trim().toLowerCase();
  return items.filter((it) => !it.who.length || it.who.some((w) => w === 'party' || (side && w === side) || w.toLowerCase() === r));
}

/** A starting point for the wedding day (times are suggestions; everything is editable). */
export const PARTY_TEMPLATE: PartyItem[] = [
  { time: '8:00am', until: '', title: 'Breakfast together', detail: 'Eat properly: it is a long day. Water bottles for everyone.', place: '', who: ['party'] },
  { time: '8:30am', until: '12:30pm', title: 'Hair and makeup', detail: 'In the order the stylists give. Wear button-up shirts so nothing goes over your head after.', place: '', who: ['p1'] },
  { time: '11:00am', until: '', title: 'Suits on, buttonholes pinned', detail: 'Best man: check you have the rings and the vendor envelopes.', place: '', who: ['p2'] },
  { time: '12:00pm', until: '', title: 'Photographer arrives (getting ready photos)', detail: 'Tidy the room: clear bags and bottles out of the shots.', place: '', who: ['party'] },
  { time: '1:00pm', until: '', title: 'Groomsmen and ushers to the ceremony', detail: 'Ushers: hand out programs, seat family in the front rows, keep the aisle clear.', place: '', who: ['p2', 'Usher'] },
  { time: '1:30pm', until: '', title: 'Guests arrive', detail: '', place: '', who: ['party'] },
  { time: '1:45pm', until: '', title: 'Bridal party leaves for the ceremony', detail: 'Bouquets, tissues, the emergency kit.', place: '', who: ['p1'] },
  { time: '2:00pm', until: '2:30pm', title: 'Ceremony', detail: 'Walk order and positions as rehearsed. Phones on silent.', place: '', who: ['party'] },
  { time: '2:30pm', until: '3:30pm', title: 'Family and bridal party photos', detail: 'Stay close by: the photographer works through the list quickly.', place: '', who: ['party'] },
  { time: '5:30pm', until: '', title: 'Reception entrance', detail: 'Line up in pairs at the door when the MC calls.', place: '', who: ['party', 'MC'] },
  { time: '7:30pm', until: '', title: 'Speeches', detail: 'Keep it to 3–4 minutes each. MC introduces each speaker.', place: '', who: ['MC', 'Best man', 'Maid of honour'] },
];

/** A checklist item: `ck('eve', 'Lay out the dress')`, optionally with a time and a tip. */
const ck = (phase: Phase, text: string, time = '', note = ''): CheckItem => ({ text, time, done: false, phase, note });

/**
 * Each partner's own list from a month out to after the day, and the things you do together. Written for
 * an Australian wedding (the celebrant lodges the paperwork; the official certificate comes from the state
 * registry). Everything can be changed, removed or added to.
 */
export const CHECK_TEMPLATE: DayChecklist = {
  p1: [
    ck('month', 'Final dress fitting', '', 'Bring the shoes and underwear you will wear on the day.'),
    ck('month', 'Wear the wedding shoes in at home'),
    ck('month', 'Hair and makeup trial done; photos of the look saved'),
    ck('month', 'Write your vows (or choose the words with the celebrant)'),
    ck('month', 'Bridesmaids’ gifts bought'),
    ck('month', 'Honeymoon: passport valid 6+ months, bookings in the name on the passport'),
    ck('week', 'Collect the dress; steam it and hang it high'),
    ck('week', 'Nails and any beauty appointments'),
    ck('week', 'Confirm hair and makeup: start time, address, how many people'),
    ck('week', 'Practise the vows out loud'),
    ck('week', 'Emergency kit to the maid of honour', '', 'Safety pins, bobby pins, tissues, blotting paper, painkillers, needle and thread.'),
    ck('week', 'Pack the honeymoon bag'),
    ck('eve', 'Rehearsal: the walk, where everyone stands, who holds what'),
    ck('eve', 'Lay out the dress, shoes, jewellery and veil'),
    ck('eve', 'Pack the day bag: wrap, flat shoes, touch-up kit, phone charger'),
    ck('eve', 'Write a note for your partner (the best man can deliver it)'),
    ck('eve', 'A proper dinner, lots of water, early night'),
    ck('morning', 'Breakfast and water', '8:00am', 'Eat something even if you are nervous: it is a long day.'),
    ck('morning', 'Button-up shirt for hair and makeup'),
    ck('morning', 'Something old, new, borrowed, blue'),
    ck('morning', 'Vows card to the maid of honour'),
    ck('morning', 'Phone charged and handed to the maid of honour'),
    ck('morning', 'Details out for the photographer: rings, invitation, perfume, shoes'),
    ck('morning', 'Getting-ready photos: tidy the room first'),
    ck('ceremony', 'Slow down the walk; look at your partner'),
    ck('ceremony', 'Sign the marriage register (two witnesses over 18)'),
    ck('ceremony', 'A minute alone together after the ceremony'),
    ck('reception', 'Actually eat your meal'),
    ck('reception', 'Say hello to every table'),
    ck('reception', 'Bouquet to the coordinator for the toss'),
    ck('after', 'Dress cleaned and stored'),
    ck('after', 'Name change, once the official certificate arrives', '', 'Only if you’re changing it. Driver licence first, then passport, Medicare, ATO, bank and super, employer, electoral roll, insurance. Taking your spouse’s surname needs no registry application.'),
  ],
  p2: [
    ck('month', 'Final suit fitting'),
    ck('month', 'Wedding rings collected; engraving checked'),
    ck('month', 'Write your vows and your speech'),
    ck('month', 'Haircut booked for 2–3 days before'),
    ck('month', 'Groomsmen’s gifts bought'),
    ck('month', 'Honeymoon booked; travel insurance'),
    ck('week', 'Collect the suit; check every piece is there'),
    ck('week', 'Vendor envelopes: final payments and tips, labelled', '', 'The best man hands them over on the night.'),
    ck('week', 'Confirm cars or transport and their times'),
    ck('week', 'Practise the speech out loud (3–5 minutes)'),
    ck('week', 'Shoes polished'),
    ck('week', 'Pack the honeymoon bag'),
    ck('eve', 'Rehearsal: where you stand, when you turn'),
    ck('eve', 'Rings to the best man'),
    ck('eve', 'Lay out suit, shirt, tie, cufflinks, belt, socks'),
    ck('eve', 'Write a note for your partner (the maid of honour can deliver it)'),
    ck('eve', 'Go easy on the drinks; early night'),
    ck('morning', 'Breakfast and water', '8:00am'),
    ck('morning', 'Shave (not with a new razor)'),
    ck('morning', 'Dressed; buttonhole pinned'),
    ck('morning', 'ID for the celebrant'),
    ck('morning', 'Speech notes in your pocket; groomsmen briefed'),
    ck('morning', 'Phone to the best man'),
    ck('morning', 'At the ceremony 30 minutes early to greet guests'),
    ck('ceremony', 'Look up the aisle'),
    ck('ceremony', 'Sign the marriage register'),
    ck('reception', 'Speech: thank the parents, the party and the vendors; toast your partner'),
    ck('reception', 'Check with the best man that every vendor was paid'),
    ck('after', 'Return the hire suit on time'),
  ],
  both: [
    ck('month', 'Final guest numbers and dietary list to the venue'),
    ck('month', 'Seating plan finished'),
    ck('month', 'Paperwork: the Notice of Intended Marriage was lodged at least a month ago', '', 'If not, talk to your celebrant today: it is the law.'),
    ck('month', 'Decide who holds the rings and who has the vendor envelopes'),
    ck('week', 'Run sheet to the venue, the MC, the photographer and the coordinator'),
    ck('week', 'Balances paid (check the budget’s payments due)'),
    ck('week', 'Check the long-range forecast; agree the time for the wet-weather call'),
    ck('eve', 'Signs, decorations and the guest book to the venue'),
    ck('eve', 'Make the wet-weather call and tell the venue'),
    ck('morning', 'From now on, questions go to the coordinator, not you'),
    ck('ceremony', 'Sign the register and the two certificates (celebrant lodges them within 14 days)'),
    ck('after', 'Order the official marriage certificate from the state registry', '', 'The one you sign on the day is commemorative: it isn’t accepted as legal proof.'),
    ck('after', 'Thank-you cards within three months (Gifts has the list)'),
    ck('after', 'Share the album with guests and back up the photos'),
    ck('after', 'Return anything hired; venue bond back; leave reviews for your vendors'),
  ],
};

/** A 30th (or any party) from the host's side: what to do the month, week, day before, and on the day. */
export const PARTY_CHECK_TEMPLATE: EventChecklist = {
  items: [
    ck('month', 'Venue and catering confirmed'),
    ck('month', 'Ask someone to say a few words'),
    ck('month', 'Order the cake'),
    ck('week', 'Final numbers and dietary needs to the venue or caterer'),
    ck('week', 'Playlist done (and a speaker that works there)'),
    ck('week', 'Photo slideshow or a board of old photos'),
    ck('week', 'Decorations, candles, matches and a lighter'),
    ck('week', 'Plan how everyone gets home (taxis, a designated driver)'),
    ck('eve', 'Drinks and ice bought (or ordered for delivery)'),
    ck('eve', 'Outfit ready; phone and speaker charged'),
    ck('eve', 'Run sheet to whoever is helping'),
    ck('morning', 'Set up decorations and the photo board'),
    ck('morning', 'Collect the cake; confirm deliveries (balloons, hire)'),
    ck('morning', 'Check the weather; plan B if it’s outside'),
    ck('morning', 'Ice in the eskies; glasses out'),
    ck('ceremony', 'Music on; welcome everyone at the door'),
    ck('ceremony', 'Point people to food, drinks and the bathrooms'),
    ck('reception', 'Speeches'),
    ck('reception', 'Cake and candles; someone filming'),
    ck('reception', 'Group photo while everyone is still there'),
    ck('reception', 'Taxis and rideshares sorted as people leave'),
    ck('after', 'Pack down and return anything hired'),
    ck('after', 'Thank everyone who helped'),
    ck('after', 'Share the photos'),
  ],
};

const tk = (text: string): SideTask => ({ id: '', text, person: '', due: '', done: false });
/** What each side usually does, from asking them to after the day, in the order it comes up. */
export const SIDE_TEMPLATE: Record<'p1' | 'p2', SideTask[]> = {
  p1: [
    tk('Ask your bridesmaids and maid of honour (in person, or a little gift box)'),
    tk('Share the date, the colour palette and the plan in a group chat'),
    tk('Agree who pays for what: dresses, shoes, hair and makeup'),
    tk('Choose the bridesmaids’ dresses: buy or hire (order 4–6 months before)'),
    tk('Everyone’s measurements in; fittings booked'),
    tk('Shoes and accessories chosen'),
    tk('Jewellery and hair pieces chosen'),
    tk('Plan the hens: date, place, who organises, the budget'),
    tk('Bridal shower or kitchen tea (if you’re having one)'),
    tk('Hair and makeup trial booked'),
    tk('Hair and makeup booked for everyone, with start times'),
    tk('Final dress fittings (about a month before)'),
    tk('Pick up the dresses, steamed and ready'),
    tk('Maid of honour: speech written and timed'),
    tk('Maid of honour: emergency kit packed (pins, tape, painkillers, stain pen, snacks)'),
    tk('Getting-ready place booked, with breakfast and drinks'),
    tk('Robes or matching shirts for getting ready (optional)'),
    tk('Bouquets: who collects them, and when'),
    tk('Know the run sheet: where to be and when'),
    tk('Rehearsal: who walks in with whom, and in what order'),
    tk('At the ceremony: hold the bouquet, fix the dress and veil, check the rings are there'),
    tk('Phone off during the ceremony; someone keeps the bride’s phone'),
    tk('Photos: the order of the group shots, and who rounds everyone up'),
    tk('Reception: who looks after the gifts and cards table'),
    tk('Bridesmaids’ thank-you gifts (from the couple)'),
    tk('After: return anything hired, and take the dress home safely'),
    tk('Thank-you messages to the bridal party'),
  ],
  p2: [
    tk('Ask your best man and groomsmen'),
    tk('Share the date and the plan in a group chat'),
    tk('Agree who pays for what: suits, shoes, the bucks'),
    tk('Choose the suits: buy or hire, colour and fit'),
    tk('Everyone’s measurements sent to the shop or hire company'),
    tk('Shoes, ties, socks and cufflinks matched'),
    tk('Buttonholes ordered (with the florist)'),
    tk('Plan the bucks: date, place, who organises, the budget'),
    tk('Haircuts booked for the week before'),
    tk('Suit fittings (about a month before)'),
    tk('Collect the suits; check every piece is there'),
    tk('Best man: speech written and timed'),
    tk('Best man: holds the rings, and the vendor envelopes on the day'),
    tk('Ushers: who seats which family, and the reserved rows'),
    tk('Getting-ready place, with breakfast, and an emergency kit (sewing kit, phone charger)'),
    tk('Know the run sheet: where to be and when'),
    tk('Rehearsal: who stands where, and the walk in'),
    tk('Transport: who drives whom to the ceremony'),
    tk('At the ceremony: the rings, the pocket handkerchief, phones off'),
    tk('Photos: the order of the group shots, and who rounds everyone up'),
    tk('Reception: help with the speeches, and keep the dance floor going'),
    tk('End of night: the gifts and cards safely home, and someone sober to drive'),
    tk('Groomsmen’s thank-you gifts (from the couple)'),
    tk('After: return the hire suits on time (late fees add up)'),
    tk('Thank-you messages to the groomsmen'),
  ],
};

// ---------------------------------------------------------------- budget and vendors

const money = z.number().min(0).max(10_000_000).default(0);
/** One payment to a vendor: what it's for, how much, when it's due, and whether it's paid (and when). */
export const Payment = z.object({
  id: z.string().max(40),
  label: s(60),
  amount: money,
  due: s(10), // yyyy-mm-dd
  paid: z.boolean().default(false),
  paidOn: s(10),
});
export type Payment = z.infer<typeof Payment>;

/** One budget line: what it's for, the estimate, the quote once you have one, what's paid, when the rest is due. */
export const BudgetLine = z.object({
  category: z.string().max(60),
  item: s(120),
  estimate: money,
  quote: money,
  paid: money,
  due: s(10), // yyyy-mm-dd, when the rest is due
  vendor: s(120),
  note: s(500),
  /** Who's paying for it ('' is the two of you; e.g. "Her parents"). */
  payer: s(80),
  /** Priced per guest (catering, drinks): the estimate follows the guest count. */
  perHead: money,
});
export type BudgetLine = z.infer<typeof BudgetLine>;
/** Saving up for the wedding: what you put away (or took out), when, and by whom. */
export const SavingsEntry = z.object({
  id: z.string().max(40),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Put away (or, negative, taken out). */
  amount: z.number().min(-10_000_000).max(10_000_000),
  who: s(40),
  note: s(120),
});
export type SavingsEntry = z.infer<typeof SavingsEntry>;
export const Savings = z.object({ entries: z.array(SavingsEntry).max(1000).default([]) });
export type Savings = z.infer<typeof Savings>;

/**
 * How the savings stand against what's still to pay: saved so far, what's left to pay, how much more to
 * put away, how much a month until the wedding, and the first payment the savings won't cover by its date
 * (counting what you'd save each month until then at your average so far).
 */
export function savingsPlan(entries: SavingsEntry[], owing: { due: string; amount: number; label: string }[], today: string, weddingDay: string) {
  const saved = entries.reduce((a, e) => a + e.amount, 0);
  const toPay = owing.reduce((a, o) => a + o.amount, 0);
  const short = Math.max(0, toPay - saved);
  const monthsTo = (to: string) => {
    if (!to || !today) return 0;
    const [y1, m1, d1] = today.split('-').map(Number) as [number, number, number];
    const [y2, m2, d2] = to.split('-').map(Number) as [number, number, number];
    return Math.max(0, (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 ? 0 : -1));
  };
  const months = monthsTo(weddingDay);
  const perMonth = short > 0 ? (months > 0 ? Math.ceil(short / months) : short) : 0;
  // Your pace so far: the average a month since your first entry (at least a month).
  const first = entries.map((e) => e.date).sort()[0];
  const pace = first ? Math.max(0, saved) / Math.max(1, monthsBetween(first, today)) : 0;
  let running = 0;
  let gap: { label: string; due: string; by: number } | null = null;
  for (const o of [...owing].filter((x) => x.due).sort((a, b) => a.due.localeCompare(b.due))) {
    running += o.amount;
    const have = saved + pace * monthsTo(o.due);
    if (running > have + 0.5) {
      gap = { label: o.label, due: o.due, by: Math.round(running - have) };
      break;
    }
  }
  return { saved, toPay, short, months, perMonth, pace: Math.round(pace), gap };
}
function monthsBetween(from: string, to: string) {
  const [y1, m1] = from.split('-').map(Number) as [number, number];
  const [y2, m2] = to.split('-').map(Number) as [number, number];
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1));
}

export const Budget = z.object({
  total: money,
  /** The guest count per-guest lines are priced for (0: the number coming so far). */
  guests: z.number().int().min(0).max(5000).default(0),
  lines: z.array(BudgetLine).max(300).default([]),
  /** Your own split by category (share of the total, 0 to 1); categories not here use the usual split. */
  split: z.record(z.string().max(60), z.number().min(0).max(1)).default({}),
  /** Saving up: what's been put away for it (none until you start). */
  savings: Savings.optional(),
});
export type Budget = z.infer<typeof Budget>;

/**
 * The standard budget: each category's usual lines and their share of the whole budget (Australian
 * weddings). Per-guest lines (catering, drinks) are priced per head from the guest count.
 */
export const BUDGET_TEMPLATE: { category: string; item: string; share: number; perHead?: boolean }[] = [
  { category: 'Venue and catering', item: 'Venue hire', share: 0.14 },
  { category: 'Venue and catering', item: 'Catering', share: 0.2, perHead: true },
  { category: 'Venue and catering', item: 'Drinks package', share: 0.08, perHead: true },
  { category: 'Venue and catering', item: 'Ceremony venue and fees', share: 0.02 },
  { category: 'Photography and video', item: 'Photographer', share: 0.08 },
  { category: 'Photography and video', item: 'Videographer', share: 0.04 },
  { category: 'Attire and rings', item: 'Wedding dress', share: 0.04 },
  { category: 'Attire and rings', item: 'Suit', share: 0.015 },
  { category: 'Attire and rings', item: 'Alterations', share: 0.005 },
  { category: 'Attire and rings', item: 'Wedding rings', share: 0.04 },
  { category: 'Attire and rings', item: 'Shoes and accessories', share: 0.02 },
  { category: 'Flowers and styling', item: 'Florist', share: 0.05 },
  { category: 'Flowers and styling', item: 'Styling and hire', share: 0.03 },
  { category: 'Music and entertainment', item: 'Band or DJ', share: 0.05 },
  { category: 'Music and entertainment', item: 'Ceremony music', share: 0.01 },
  { category: 'Hair and makeup', item: 'Hair and makeup', share: 0.03 },
  { category: 'Cake', item: 'Wedding cake', share: 0.02 },
  { category: 'Stationery', item: 'Invitations and stationery', share: 0.012 },
  { category: 'Stationery', item: 'Signage', share: 0.008 },
  { category: 'Celebrant', item: 'Celebrant', share: 0.015 },
  { category: 'Celebrant', item: 'Marriage certificate and fees', share: 0.005 },
  { category: 'Transport', item: 'Wedding cars', share: 0.012 },
  { category: 'Transport', item: 'Guest shuttle', share: 0.008 },
  { category: 'Accommodation and extras', item: 'Accommodation', share: 0.02 },
  { category: 'Accommodation and extras', item: 'Favours and gifts', share: 0.015 },
  { category: 'Accommodation and extras', item: 'Wedding party gifts', share: 0.01 },
  { category: 'Accommodation and extras', item: 'Contingency (for surprises)', share: 0.025 },
];

/** Each category's share of the budget: your own where you've set one, else the usual. */
export const splitOf = (b: Pick<Budget, 'split'>) => BUDGET_SPLIT.map((x) => ({ category: x.category, share: b.split?.[x.category] ?? x.share }));

/**
 * The standard lines for a budget: each line's amount from your total and your split (a category's
 * share is divided among its lines as usual); per-guest lines priced per head. Lines you already have
 * (same item in the same category) are left out.
 */
export function standardLines(b: Pick<Budget, 'total' | 'split' | 'lines'>, guests: number): BudgetLine[] {
  const shares = new Map(splitOf(b).map((x) => [x.category, x.share]));
  const have = new Set(b.lines.map((l) => `${l.category}|${l.item}`.toLowerCase()));
  return BUDGET_TEMPLATE.filter((t) => !have.has(`${t.category}|${t.item}`.toLowerCase())).map((t) => {
    const usual = BUDGET_SPLIT.find((x) => x.category === t.category)?.share ?? t.share;
    const amount = Math.round((b.total * t.share * (shares.get(t.category) ?? usual)) / usual);
    const perHead = t.perHead && guests > 0 ? Math.round((amount / guests) * 100) / 100 : 0;
    return { category: t.category, item: t.item, estimate: perHead ? Math.round(perHead * guests * 100) / 100 : amount, quote: 0, paid: 0, due: '', vendor: '', note: '', payer: '', perHead };
  });
}

/** How Australian couples usually split the budget (a starting point, by share of the total). */
export const BUDGET_SPLIT: { category: string; share: number }[] = [
  { category: 'Venue and catering', share: 0.44 },
  { category: 'Photography and video', share: 0.12 },
  { category: 'Attire and rings', share: 0.12 },
  { category: 'Flowers and styling', share: 0.08 },
  { category: 'Music and entertainment', share: 0.06 },
  { category: 'Hair and makeup', share: 0.03 },
  { category: 'Cake', share: 0.02 },
  { category: 'Stationery', share: 0.02 },
  { category: 'Celebrant', share: 0.02 },
  { category: 'Transport', share: 0.02 },
  { category: 'Accommodation and extras', share: 0.07 },
];

/** Where a vendor is at: an idea, contacted, asked for a quote (pricing), quote in, booked, or not going ahead. */
export const VENDOR_STATUS = ['idea', 'contacted', 'requested', 'quoted', 'booked', 'declined'] as const;

/** A vendor's virtual samples on a quote (images are ids of small stored photos: /api/p/:slug/rfq/media/:id). */
export const QuoteSamples = z.object({
  photos: z.array(z.string().max(40)).max(12).default([]),
  /** Photos taken in a circle around the piece (a cake, a bouquet), shown as a view you turn with a finger. */
  spin: z.array(z.string().max(40)).max(24).default([]),
  /** Short videos on their own site or a video site, opened from the quote. */
  videos: z.array(z.object({ url: z.string().max(500), label: z.string().max(80).default('') })).max(6).default([]),
  /** What's in the sample box they post, and how to ask for one. */
  box: z.string().max(1000).default(''),
});
export type QuoteSamples = z.infer<typeof QuoteSamples>;

/** A video tasting or consult time a vendor offers on a quote; the couple book one. */
export const Tasting = z.object({
  id: z.string().max(40),
  /** yyyy-mm-ddThh:mm, in the wedding's time zone. */
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  mins: z.number().int().min(10).max(180).default(30),
  /** Their video call link (opened at the time). */
  link: z.string().max(500).default(''),
  /** Booked by the couple (the day they booked it). */
  bookedOn: z.string().max(10).default(''),
});
export type Tasting = z.infer<typeof Tasting>;

/**
 * A web address a vendor gave us, made safe to open: https only (http is upgraded), no spaces, no logins in it.
 * '' when it isn't a web address.
 */
export function safeLink(raw: string | undefined): string {
  const t = (raw ?? '').trim();
  if (!t || /\s/.test(t)) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (u.username || u.password || !u.hostname.includes('.')) return '';
    u.protocol = 'https:';
    const out = u.toString();
    return out.length <= 500 ? out : '';
  } catch {
    return '';
  }
}
/** The site a link opens, as people read it (www. dropped): shown on the button so couples know where they're going. */
export const linkHost = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** A quote from a vendor: the numbers, what's in and out, and the file it came in (if filed). */
export const Quote = z.object({
  id: z.string().max(40),
  amount: money,
  deposit: money,
  date: s(10), // yyyy-mm-dd, when it was given
  validUntil: s(10),
  includes: s(1500),
  excludes: s(1500),
  notes: s(1500),
  fileId: s(40),
  fileName: s(160),
  /** What the assistant read from the file (kept so quotes can be compared later). */
  extract: s(6000),
  /** The quote request it answers, and its price for each line of that request (null: not included). */
  rfq: s(40),
  lines: z.array(z.object({ id: z.string().max(40), amount: z.number().min(0).max(10_000_000).nullable() })).max(40).default([]),
  /** One price for everything asked (a package): no line-by-line prices, nothing counted as left out. */
  package: z.boolean().optional(),
  /** Their first price, kept when it changed (after you negotiated): what you saved. */
  before: z.number().min(0).max(10_000_000).optional(),
  /**
   * The vendor's own payment or booking page (their site, their booking portal): the couple get a "Pay or book
   * with …" button that opens it, showing its address. The Yes List never handles the money.
   */
  payLink: z.string().max(500).optional(),
  /** Their virtual samples: photos, a spin view, short videos, and the sample box. */
  samples: QuoteSamples.optional(),
  /** Video tasting or consult times the couple can book one of. */
  tastings: z.array(Tasting).max(12).optional(),
  /** The couple's own rating of the samples or tasting (1 to 5), and a note to themselves. */
  rating: z.number().int().min(1).max(5).optional(),
  ratingNote: z.string().max(500).optional(),
});
export type Quote = z.infer<typeof Quote>;
/** Something to do with a booked vendor (send the shot list, final numbers…), by a date. */
export const VendorTask = z.object({ id: z.string().max(40), text: z.string().max(200), due: s(10), done: z.boolean().default(false) });
export type VendorTask = z.infer<typeof VendorTask>;
/** A note about a vendor: a call, an email, a meeting, anything agreed. */
export const VendorNote = z.object({ id: z.string().max(40), on: s(10), kind: z.enum(['note', 'call', 'email', 'meeting']).default('note'), text: z.string().max(1000) });
export type VendorNote = z.infer<typeof VendorNote>;

export const Vendor = z.object({
  id: z.string().max(40),
  name: z.string().max(120),
  category: s(60),
  status: z.enum(VENDOR_STATUS).default('idea'),
  contact: s(120),
  phone: s(40),
  email: s(120),
  website: s(300),
  address: s(300),
  km: z.number().min(0).max(100_000).nullable().default(null), // from the venue
  quote: money,
  deposit: money,
  depositPaid: z.boolean().default(false),
  balanceDue: s(10), // yyyy-mm-dd
  arrival: s(20), // on the day
  notes: s(1500),
  quotes: z.array(Quote).max(12).default([]),
  /** The quote you accepted (its id): its amount and deposit are this vendor's commitment. */
  accepted: s(40),
  /** The contract: when it was signed, the cancellation terms, whether the deposit comes back, the file. */
  contractSigned: s(10),
  cancellation: s(600),
  depositRefundable: z.boolean().default(false),
  contractFileId: s(40),
  contractFileName: s(160),
  /** Or where the contract lives (a signing site, a shared drive), for one too big to upload. */
  contractLink: z.string().max(500).optional(),
  /** Meals for this vendor's team on the day (tell the caterer). */
  meals: z.number().int().min(0).max(50).default(0),
  /** Their page also shows the seating: each table, and who has a special meal at which seat (for the caterer). */
  shareSeating: z.boolean().optional(),
  /** Their page also shows the song list (must play, maybe, don't play, guests' requests). Unset: on for a band or DJ. */
  shareSongs: z.boolean().optional(),
  /** The quote: when you asked for it, when they said it would come (or when to chase), when you last chased. */
  askedOn: s(10),
  quoteBy: s(10),
  chasedOn: s(10),
  /** Not going ahead: why (too dear, booked out, went with someone else). */
  declinedWhy: s(200),
  /** Where it came from in the shared vendor directory (its id there), if it did. */
  dirId: s(80),
  /** When they confirmed the final details (the check-in before the day). */
  confirmedOn: z.string().max(10).optional(),
  /** Booked vendors: what to do with them, by when (Manage), and notes of calls and what was agreed. */
  tasks: z.array(VendorTask).max(60).optional(),
  log: z.array(VendorNote).max(200).optional(),
  /** After the day: the final balance settled, a review left, hired items back. */
  wrapped: z.boolean().optional(),
  /** The payment schedule (deposit, instalments, balance), once you've set one; until then it comes from the quote. */
  payments: z.array(Payment).max(12).default([]),
  /** On the day: how this vendor gets in (loading dock, gate code, where to unload), shown on their pass. */
  access: z.string().max(600).optional(),
  /** On the day: they checked in, or they're running late (by about how long), from their pass. */
  day: z.object({ state: z.enum(['here', 'late']), at: z.string().max(30), mins: z.number().int().min(0).max(600).default(0), note: z.string().max(200).default('') }).optional(),
});
export type Vendor = z.infer<typeof Vendor>;

/** The contract is sorted: uploaded, linked, or marked signed. (Vendors send their own; we keep it.) */
export const hasContract = (v: Pick<Vendor, 'contractSigned' | 'contractFileId' | 'contractLink'>) => !!(v.contractSigned || v.contractFileId || v.contractLink);

/** How a vendor's confirmation from their own page starts in their notes (the planner shows a note that follows it). */
export const VENDOR_PAGE_NOTE = 'Confirmed the details on their page';

/**
 * Whether a line of the day's timeline is this vendor's moment: it names them (or their contact), or it's
 * the kind of moment their kind of vendor looks after (the first dance for the band, the ceremony for the
 * celebrant, dinner for the caterer).
 */
const MOMENTS: Record<string, RegExp> = {
  Venue: /arriv|ceremony|reception|dinner|pack ?down|bump|close|last drinks/i,
  Celebrant: /ceremony|vows|ring|kiss|sign|register|processional|aisle/i,
  Catering: /canap|entr[eé]e|\bmains?\b|dessert|dinner|lunch|meal|food|grazing|cake|supper|served/i,
  Photographer: /photo|portrait|getting ready|first look|ceremony|entrance|speech|first dance|cake|send ?off|sparkler/i,
  Videographer: /video|film|getting ready|ceremony|entrance|speech|first dance|send ?off/i,
  'Band or DJ': /music|song|dance|band|dj|entrance|march|speech|toast|last song|send ?off|mc\b/i,
  'Hair and makeup': /hair|make-?up|getting ready|touch ?up/i,
  Florist: /flower|bouquet|florist|styl|bump|set ?up/i,
  Transport: /transport|car|bus|shuttle|coach|depart|leave|arriv|pick ?up/i,
  'Styling and hire': /styl|set ?up|bump|pack ?down|hire/i,
  Cake: /cake|dessert/i,
};
export function isVendorMoment(v: Pick<Vendor, 'name' | 'category' | 'contact'>, text: string): boolean {
  const t = text.toLowerCase();
  const own = [v.name, v.contact.split(' ')[0] ?? ''].map((x) => x.trim().toLowerCase()).filter((x) => x.length > 2);
  if (own.some((x) => t.includes(x))) return true;
  const kind = vendorKind({ category: v.category, name: v.name });
  return !!kind && !!MOMENTS[kind]?.test(text);
}

/** What a vendor's own page shows beyond the basics: the seating (for the caterer), the song list (for the band or DJ). */
export function vendorShares(v: Pick<Vendor, 'shareSeating' | 'shareSongs' | 'category' | 'name'>) {
  return { seating: !!v.shareSeating, songs: v.shareSongs ?? vendorKind(v) === 'Band or DJ' };
}

/** A booked vendor's commitment: the accepted quote (or the quote entered by hand). */
export function commitmentOf(v: Vendor): { amount: number; deposit: number } {
  // The accepted quote; else the amount entered by hand; else (booked without choosing) the lowest quote in.
  const q = v.quotes.find((x) => x.id === v.accepted) ?? (v.quote ? undefined : v.quotes.filter((x) => x.amount > 0).sort((a, b) => a.amount - b.amount)[0]);
  return { amount: q?.amount ?? v.quote, deposit: q?.deposit ?? v.deposit };
}
/**
 * When couples usually book each supplier (months before the day), and the words that say a supplier is one.
 * A supplier can be more than one kind ("Celebrant and MC" is the celebrant and the entertainment): every kind
 * its words name counts. `weak` words only count when nothing else matches ("hair stylist" is hair, not
 * styling; a "Ceremony" category alone is the celebrant, but "ceremony music" is music).
 */
export const BOOKING_TIMELINE: { what: string; months: number; match: RegExp; weak?: RegExp }[] = [
  { what: 'Venue', months: 15, match: /venue|reception|estate|winery|homestead|ballroom|function (?:centre|room)|\bchapel\b|\bchurch\b/i },
  { what: 'Band or DJ', months: 9, match: /\bband\b|\bdj\b|music|singer|string|entertain|photo ?booth|musician|quartet|\btrio\b|ensemble|\bharp|violin|cellist|guitar|acoustic|\bmc\b|master of ceremonies/i },
  { what: 'Photographer', months: 12, match: /photog|\bphotos?\b(?!\s*booth)/i },
  { what: 'Videographer', months: 10, match: /video|film/i },
  {
    what: 'Celebrant',
    months: 10,
    match: /celebrant|officiant|officiat|minister|priest|\bvicar\b|\brabbi\b|\bimam\b|pastor|reverend|\brev\b|chaplain|clergy|\bjp\b|justice of the peace|married by|marriage (?:cert|fee|licen)|registry office|\bnoim?\b/i,
    weak: /\bceremony\b|marriage|wedding vows/i,
  },
  { what: 'Catering', months: 10, match: /cater|\bfood\b|\bchef\b|canap|grazing|\bbbq\b|banquet|\bdinner\b/i },
  { what: 'Hair and makeup', months: 6, match: /\bhair|make-?up|beauty|\bhmu\b|\bmua\b/i },
  { what: 'Attire', months: 9, match: /dress|gown|bridal(?! suite)|\bsuits?\b|tailor|attire|tux|menswear|\bveil\b/i },
  { what: 'Florist', months: 8, match: /flor|flower|bouquet|bloom/i },
  { what: 'Accommodation', months: 8, match: /accommodation|hotel|motel|lodg|suite|\bairbnb\b|cottage|\bstay\b/i },
  { what: 'Transport', months: 5, match: /transport|\bcars?\b|\bbus(es)?\b|coach|limo|shuttle|transfer|chauffeur|\bdriver\b/i },
  { what: 'Styling and hire', months: 7, match: /decor|marquee|\bfurniture\b|lighting/i, weak: /styl|hire/i },
  { what: 'Stationery', months: 6, match: /station|invit/i, weak: /print/i },
  { what: 'Cake', months: 5, match: /cake|dessert|patisserie|cupcake|sweets/i },
  { what: 'Rings', months: 3, match: /\brings?\b|jewel/i },
];

/** Every kind of supplier some words name (the strong words first; the weak ones only if nothing else). */
export function kindsOf(text: string): string[] {
  const t = text ?? '';
  const strong = BOOKING_TIMELINE.filter((b) => b.match.test(t)).map((b) => b.what);
  if (strong.length) return strong;
  return BOOKING_TIMELINE.filter((b) => b.weak?.test(t)).map((b) => b.what);
}
/** Every kind a supplier is: from what they do, and from their name ("Married by…" is a celebrant). */
export const kindsOfVendor = (v: { category: string; name: string }) => [...new Set([...kindsOf(v.category), ...kindsOf(v.name)])];
export type BookingRow = { what: string; months: number; bookBy: string; state: 'booked' | 'looking' | 'none'; vendor: string; late: boolean };
/** Something booked outside the vendors list: what it is (a budget line's category and item) and who with. */
export type BookedElsewhere = { what: string; name: string };

/**
 * What the budget says is booked: every line with who it's with (the couple only name a supplier once they've
 * chosen them), or with money already paid. The vendor's name helps match it ("Married by…" is the celebrant).
 */
export const bookedInBudget = (lines: BudgetLine[]): BookedElsewhere[] =>
  lines.filter((l) => l.vendor.trim() || l.paid > 0).map((l) => ({ what: `${l.category} ${l.item}`.trim(), name: l.vendor.trim() || l.item || l.category }));

/**
 * Each supplier type against when couples usually book it: booked (and who), looking (on your list, not
 * booked), or not started; `late` once the usual time has passed without a booking. Earliest first.
 * `day`: the wedding's date (midnight UTC of its local date). `venueSet`: the wedding already has a venue
 * (counts as booked without a supplier for it).
 */
export function bookingTimeline(list: Vendor[], day: number, now: number, venueSet = false, alsoBooked: BookedElsewhere[] = []): BookingRow[] {
  // A supplier counts for every kind its words name: a celebrant filed as "Celebrant and MC", or named
  // "Married by…" under "Ceremony music", is the celebrant (it was only ever the first match: the celebrant
  // stayed "to book").
  const found = new Map<string, Vendor[]>();
  for (const v of list) for (const k of kindsOfVendor(v)) found.set(k, [...(found.get(k) ?? []), v]);
  // Booked but not on the vendors list: a budget line with who it's with, the celebrant in the wedding party
  // or on the Ceremony page…
  const elsewhere = new Map<string, string>();
  for (const a of alsoBooked) for (const k of new Set([...kindsOf(a.what), ...kindsOf(a.name)])) if (!elsewhere.has(k)) elsewhere.set(k, a.name);
  return BOOKING_TIMELINE.map((b) => {
    const vs = found.get(b.what) ?? [];
    const booked = vs.find((v) => v.status === 'booked') ?? (elsewhere.has(b.what) ? ({ name: elsewhere.get(b.what)! } as Vendor) : undefined);
    // The same day so many months before (the month's last day when it's shorter: 31 Oct less 8 months is 28 Feb).
    const d = new Date(day);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - b.months + 1, 0)).getUTCDate();
    const by = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - b.months, Math.min(d.getUTCDate(), last)));
    const state: BookingRow['state'] = booked || (b.what === 'Venue' && venueSet) ? 'booked' : vs.length ? 'looking' : 'none';
    return { what: b.what, months: b.months, bookBy: by.toISOString().slice(0, 10), state, vendor: booked?.name ?? '', late: state !== 'booked' && by.getTime() <= now };
  }).sort((a, b) => b.months - a.months);
}

/** The main kind of supplier a vendor is (a BOOKING_TIMELINE "what"), from what they do, then their name. */
export const vendorKind = (v: Pick<Vendor, 'category' | 'name'>): string | undefined => kindsOf(v.category)[0] ?? kindsOf(v.name)[0];

/**
 * Which "Book the…" checklist items a booking has done for the couple: an item whose words name kinds of
 * supplier ("Book the photographer and videographer") is covered once every one of them is booked. Trials,
 * tastings and fittings are their own jobs and never covered.
 */
export function coveredByBooking(text: string, booked: ReadonlySet<string>): boolean {
  // An aside in brackets is only advice ("(with a trial)", "(if the venue doesn't cater)").
  const t = text.replace(/\([^)]*\)/g, ' ');
  if (!/^\s*(?:choose and |find and )?book\b/i.test(t) || /trial|tasting|fitting|rehears|\btest/i.test(t)) return false;
  const kinds = BOOKING_TIMELINE.filter((b) => b.match.test(t) || b.weak?.test(t)).map((b) => b.what);
  return kinds.length > 0 && kinds.every((k) => booked.has(k));
}
/** The kinds of supplier booked (the "booked" rows of bookingTimeline), as a set. */
export const bookedKinds = (rows: BookingRow[]) => new Set(rows.filter((r) => r.state === 'booked').map((r) => r.what));

/**
 * The usual things to do with each kind of booked vendor, and how many weeks before the day (a negative
 * number is after it). Manage offers them as a vendor's task list, dated from the wedding day.
 */
export const VENDOR_TASKS: Record<string, [string, number][]> = {
  Venue: [['Send the final guest numbers', 3], ['Send the floor plan and seating', 2], ['Confirm set-up and pack-down times', 2], ['Settle the final balance', 1]],
  'Band or DJ': [['Send must-play and do-not-play songs', 4], ['Send the first dance and entrance songs', 3], ['Share the timeline and MC notes', 2]],
  Photographer: [['Send the shot list', 4], ['Send the family group list', 3], ['Share the timeline and locations', 2]],
  Videographer: [['Tell them the songs you like for the film', 3], ['Share the timeline and the speeches order', 2]],
  Celebrant: [['Lodge the Notice of Intended Marriage (at least a month before)', 8], ['Approve the ceremony script', 4], ['Rehearsal', 1]],
  Catering: [['Menu tasting', 10], ['Send final numbers and dietary needs', 3], ['Share the seating plan and special meals', 2], ['Confirm meals for vendor teams', 2]],
  'Hair and makeup': [['Trial', 8], ['Send the getting-ready schedule', 3], ['Confirm the address and parking', 2]],
  Attire: [['Final fitting', 3], ['Pick up and steam', 1]],
  Florist: [['Approve the final design', 6], ['Send delivery addresses and times', 2], ['Return hired vases and stands', -1]],
  Accommodation: [['Confirm the room list', 4], ['Send check-in details to guests', 2]],
  Transport: [['Send pick-up addresses and times', 3], ['Get the driver’s mobile', 1]],
  'Styling and hire': [['Confirm the item list', 4], ['Confirm delivery and pack-down times', 2], ['Return hired items', -1]],
  Stationery: [['Approve the proofs', 10], ['Send the final seating for place cards', 2]],
  Cake: [['Tasting and design', 12], ['Confirm delivery time and the cake table', 2]],
  Rings: [['Engraving', 6], ['Pick up the rings', 2]],
};
/** For every booked vendor, whatever they are. */
const EVERY_VENDOR: [string, number][] = [['Leave them a review', -1]];

/**
 * The usual tasks for this vendor not on their list yet (matched by wording), each due so many weeks
 * before the day (`weddingDay` yyyy-mm-dd; no date when it isn't set).
 */
export function suggestedTasks(v: Pick<Vendor, 'category' | 'name' | 'tasks'>, weddingDay: string): { text: string; due: string }[] {
  const kind = vendorKind(v);
  const have = new Set((v.tasks ?? []).map((t) => t.text.trim().toLowerCase()));
  return [...(kind ? (VENDOR_TASKS[kind] ?? []) : []), ...EVERY_VENDOR]
    .filter(([text]) => !have.has(text.toLowerCase()))
    .map(([text, weeks]) => ({ text, due: weddingDay ? plusDays(weddingDay, -weeks * 7) : '' }));
}

const same = (a: string, b: string) => !!a.trim() && a.trim().toLowerCase() === b.trim().toLowerCase();
/** The budget lines that track this vendor (their "vendor" is the vendor's name). */
export const linesFor = (v: Vendor, lines: BudgetLine[]) => lines.filter((l) => same(l.vendor, v.name));
/** This vendor's budget, as one line: all its lines together (a venue on both "Venue hire" and "Catering"), if any. */
export function lineFor(v: Vendor, lines: BudgetLine[]): BudgetLine | undefined {
  const mine = linesFor(v, lines);
  if (mine.length <= 1) return mine[0];
  const due = mine.map((l) => l.due).filter(Boolean).sort()[0] ?? '';
  return { ...mine[0]!, quote: mine.reduce((a, l) => a + (l.quote || l.estimate), 0), estimate: 0, paid: mine.reduce((a, l) => a + l.paid, 0), due };
}

/**
 * Where a booked vendor sits in the budget: the lines that name them (`linked`), or, when none do, the
 * best line for their kind that names nobody yet (`suggest`, -1 for none: the photographer goes on
 * "Photographer"); what you budgeted (those lines' estimates), what you've committed (the contract), what's
 * paid and owing, and the difference (`diff`, over budget when positive; null with nothing budgeted).
 */
export function budgetFit(v: Vendor, lines: BudgetLine[]) {
  const linked = lines.map((l, i) => ({ l, i })).filter((x) => same(x.l.vendor, v.name));
  const kind = vendorKind(v);
  const lineKind = (l: BudgetLine) => vendorKind({ category: l.item, name: l.category });
  const free = lines.map((l, i) => ({ l, i })).filter((x) => !x.l.vendor.trim() && kind && lineKind(x.l) === kind);
  const suggest = linked.length ? -1 : (free.find((x) => same(x.l.item, v.category))?.i ?? free[0]?.i ?? -1);
  const budgeted = linked.reduce((a, x) => a + (x.l.estimate || x.l.quote), 0);
  const m = moneyOf(v, lineFor(v, lines));
  return { linked: linked.map((x) => x.i), suggest, budgeted, committed: m.total, paid: m.paid, owing: m.owing, diff: budgeted ? Math.round((m.total - budgeted) * 100) / 100 : null };
}

/** Each kind of supplier's budget category (BUDGET_SPLIT's). */
const KIND_CATEGORY: Record<string, string> = {
  Venue: 'Venue and catering',
  Catering: 'Venue and catering',
  'Band or DJ': 'Music and entertainment',
  Photographer: 'Photography and video',
  Videographer: 'Photography and video',
  Celebrant: 'Celebrant',
  'Hair and makeup': 'Hair and makeup',
  Attire: 'Attire and rings',
  Rings: 'Attire and rings',
  Florist: 'Flowers and styling',
  'Styling and hire': 'Flowers and styling',
  Accommodation: 'Accommodation and extras',
  Transport: 'Transport',
  Stationery: 'Stationery',
  Cake: 'Cake',
};

/** The budget category for a kind of supplier (a BOOKING_TIMELINE "what"); 'Other' when unknown. */
export const budgetCategoryOf = (kind: string) => KIND_CATEGORY[kind] ?? 'Other';

/**
 * Put a booked vendor in the budget: on line `at` (their name on it, and their contract as its quote), or,
 * with `at` -1, on a line of their own (its estimate is what they cost, in their kind's category).
 */
export function linkToBudget(v: Vendor, lines: BudgetLine[], at: number): BudgetLine[] {
  const cost = commitmentOf(v).amount;
  if (at >= 0 && lines[at]) return lines.map((l, i) => (i === at ? { ...l, vendor: v.name, quote: cost || l.quote } : l));
  const category = budgetCategoryOf(vendorKind(v) ?? '');
  return [...lines, { category, item: v.category || v.name, estimate: cost, quote: cost, paid: 0, due: '', vendor: v.name, note: '', payer: '', perHead: 0 }];
}

/**
 * A vendor's payment schedule: the one you set; or, until then, what's known already (from its budget line:
 * paid so far and the rest; or from the accepted quote: the deposit and the balance).
 */
export function scheduleOf(v: Vendor, line?: BudgetLine): Payment[] {
  if (v.payments.length) return v.payments;
  const out: Payment[] = [];
  if (line) {
    const total = line.quote || line.estimate;
    if (line.paid > 0) out.push({ id: 'paid', label: 'Paid so far', amount: Math.min(line.paid, total || line.paid), due: '', paid: true, paidOn: '' });
    if (total > line.paid) out.push({ id: 'balance', label: line.paid > 0 ? 'Balance' : 'Payment', amount: Math.round((total - line.paid) * 100) / 100, due: line.due, paid: false, paidOn: '' });
    return out;
  }
  const c = commitmentOf(v);
  if (c.deposit > 0) out.push({ id: 'deposit', label: 'Deposit', amount: Math.min(c.deposit, c.amount || c.deposit), due: '', paid: v.depositPaid, paidOn: '' });
  if (c.amount > c.deposit) out.push({ id: 'balance', label: c.deposit > 0 ? 'Balance' : 'Payment', amount: Math.round((c.amount - c.deposit) * 100) / 100, due: v.balanceDue, paid: false, paidOn: '' });
  return out;
}

/** What a booked vendor costs (the contract: its line or quote, or the schedule if that adds to more), what's paid, what's owing. */
export function moneyOf(v: Vendor, line?: BudgetLine) {
  const sched = scheduleOf(v, line);
  const scheduled = sched.reduce((a, p) => a + p.amount, 0);
  const contract = line ? line.quote || line.estimate : commitmentOf(v).amount;
  const total = Math.max(contract, scheduled);
  const paid = sched.filter((p) => p.paid).reduce((a, p) => a + p.amount, 0);
  const next = sched.filter((p) => !p.paid).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))[0];
  return { total, paid, owing: Math.max(0, total - paid), unscheduled: Math.max(0, contract - scheduled), schedule: sched, next };
}

/**
 * Budget lines with their vendor's schedule applied (once a schedule is set, it says what's paid and when
 * the rest is due). A vendor on several lines has its schedule shared between them, in proportion.
 */
export function withSchedules(lines: BudgetLine[], vendors: Vendor[]): BudgetLine[] {
  return lines.map((l) => {
    const v = vendors.find((x) => x.status === 'booked' && x.payments.length && same(l.vendor, x.name));
    if (!v) return l;
    const all = linesFor(v, lines);
    const m = moneyOf(v, lineFor(v, lines));
    const contract = all.reduce((a, x) => a + (x.quote || x.estimate), 0);
    const share = contract > 0 ? (l.quote || l.estimate) / contract : 1 / all.length;
    const round = (n: number) => Math.round(n * 100) / 100;
    return { ...l, quote: round(m.total * share), paid: round(m.paid * share), due: m.next?.due ?? '' };
  });
}

/** One payment in the whole-wedding schedule. `vendorId` is '' for a budget line with no booked vendor (`line` is its index). */
export type DuePayment = { key: string; vendorId: string; line: number; who: string; label: string; amount: number; due: string; paid: boolean; paidOn: string };

/** Every payment for the wedding: each booked vendor's schedule, and each budget line that isn't a booked vendor's. */
export function allPayments(lines: BudgetLine[], vendors: Vendor[]): DuePayment[] {
  const booked = vendors.filter((v) => v.status === 'booked');
  const out: DuePayment[] = [];
  for (const v of booked) {
    const line = lineFor(v, lines);
    for (const p of scheduleOf(v, line)) out.push({ key: `${v.id}:${p.id}`, vendorId: v.id, line: line ? lines.indexOf(line) : -1, who: v.name, label: p.label, amount: p.amount, due: p.due, paid: p.paid, paidOn: p.paidOn });
  }
  lines.forEach((l, i) => {
    if (booked.some((v) => same(l.vendor, v.name))) return;
    // Only what's actually agreed: a quote, a payment made, or a due date. An estimate is a plan, not a bill.
    if (!l.quote && !l.paid && !l.due) return;
    const total = l.quote || l.estimate;
    const who = l.item || l.vendor || l.category;
    if (l.paid > 0) out.push({ key: `line${i}:paid`, vendorId: '', line: i, who, label: 'Paid so far', amount: Math.min(l.paid, total || l.paid), due: '', paid: true, paidOn: '' });
    if (total > l.paid) out.push({ key: `line${i}:rest`, vendorId: '', line: i, who, label: l.paid > 0 ? 'Balance' : 'Payment', amount: Math.round((total - l.paid) * 100) / 100, due: l.due, paid: false, paidOn: '' });
  });
  return out.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.who.localeCompare(b.who));
}

/** Something a vendor needs from you, for the checklist: a payment, a contract to sign, a quote running out. */
export type VendorAction = { key: string; kind: 'payment' | 'contract' | 'quote' | 'chase'; text: string; due: string; done: boolean; vendorId: string; payment?: DuePayment };

/**
 * The checklist's vendor items, worked out from the vendors and the budget (nothing to keep in step):
 * every payment (done once paid), each booked vendor's contract to sign, and quotes that run out while
 * the vendor isn't booked yet.
 */
export function vendorActions(lines: BudgetLine[], vendors: Vendor[]): VendorAction[] {
  const out: VendorAction[] = allPayments(lines, vendors)
    .filter((p) => p.amount > 0 && (p.due || !p.paid))
    .map((p) => ({ key: `pay:${p.key}`, kind: 'payment' as const, text: `Pay ${p.who}${p.label === 'Payment' ? '' : ` · ${p.label.toLowerCase()}`} (${aud0(p.amount)})`, due: p.due, done: p.paid, vendorId: p.vendorId, payment: p }));
  for (const v of vendors) {
    if (v.status === 'booked') out.push({ key: `contract:${v.id}`, kind: 'contract', text: `Keep ${v.name}’s signed contract`, due: '', done: hasContract(v), vendorId: v.id });
    else if (v.status !== 'declined') for (const q of v.quotes.filter((x) => x.validUntil)) out.push({ key: `quote:${q.id}`, kind: 'quote', text: `Decide on ${v.name}’s quote (it runs out)`, due: q.validUntil, done: false, vendorId: v.id });
    // A quote you're waiting on: chase it when it's due (or a week after asking, or after the last chase).
    if (v.status === 'requested') out.push({ key: `chase:${v.id}:${v.chasedOn}`, kind: 'chase', text: `Chase ${v.name} for their quote`, due: chaseDue(v), done: false, vendorId: v.id });
  }
  return out;
}

const plusDays = (d: string, n: number) => (d ? new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10) : '');
/** When to chase a quote you've asked for: the day it was due; else a week after asking or after the last chase. */
export const chaseDue = (v: Pick<Vendor, 'askedOn' | 'quoteBy' | 'chasedOn'>) => {
  if (v.chasedOn) return plusDays(v.chasedOn, 5);
  return v.quoteBy || plusDays(v.askedOn, 7);
};
/** The quote tracker's columns, in order. */
export const QUOTE_STAGES = [
  ['ask', 'To ask'],
  ['pricing', 'Pricing'],
  ['in', 'Quote in'],
  ['booked', 'Booked'],
  ['out', 'Not going ahead'],
] as const;
export type QuoteStage = (typeof QUOTE_STAGES)[number][0];
/** Where a vendor's quote is at, how long it's taken, and whether it's time to chase. `today` is yyyy-mm-dd. */
export function quoteStatus(v: Vendor, today: string) {
  const stage: QuoteStage = v.status === 'booked' ? 'booked' : v.status === 'declined' ? 'out' : v.status === 'quoted' || v.quotes.length || v.quote > 0 ? 'in' : v.status === 'requested' ? 'pricing' : 'ask';
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  const waiting = stage === 'pricing' && v.askedOn ? Math.max(0, days(v.askedOn, today)) : null;
  const due = stage === 'pricing' ? chaseDue(v) : '';
  const best = v.quotes.length ? v.quotes.reduce((a, q) => (q.amount && (!a.amount || q.amount < a.amount) ? q : a), v.quotes[0]!) : null;
  const firstQuote = v.quotes.map((q) => q.date).filter(Boolean).sort()[0] ?? '';
  return {
    stage,
    /** Days since you asked (pricing only). */
    waiting,
    /** Time to chase: the quote was due, or it's been a week (pricing only). */
    chase: stage === 'pricing' && !!due && due <= today,
    chaseOn: due,
    /** The lowest quote in, and how many days it took to come (from asking). */
    amount: best?.amount || v.quote || 0,
    took: v.askedOn && firstQuote ? Math.max(0, days(v.askedOn, firstQuote)) : null,
    expires: v.status !== 'booked' ? (best?.validUntil ?? '') : '',
  };
}
const aud0 = (n: number) => `$${Math.round(n).toLocaleString('en-AU')}`;

/**
 * A quote request (like a tender): what you want priced, line by line, sent to several vendors. Each gets
 * a private link to price every line (or say it isn't included); the answers come back as their quotes,
 * side by side, with gaps levelled so the totals compare like for like.
 */
export const RfqLine = z.object({ id: z.string().max(40), label: z.string().max(160), detail: s(400) });
export const RfqVendor = z.object({
  vendorId: z.string().max(40),
  /** The vendor's private link key (never shown to viewers). */
  key: s(40),
  sentOn: s(10),
  openedOn: s(10),
  answeredOn: s(10),
  quoteId: s(40),
  /** Last reminded (by the site's email), and when they said they can't quote, and why. */
  remindedOn: s(10),
  /** When you asked them for a better price (Negotiate). */
  negotiatedOn: s(10),
  /** Reminders sent so far (by you or automatically): automatic ones stop at FOLLOW_UP.max. */
  followUps: z.number().int().min(0).max(20).default(0),
  declinedOn: s(10),
  declinedWhy: s(200),
  /** The couple's own ratings, 1 to 5 (unset: not rated), for the weighted score. */
  scores: z.object({ quality: z.number().int().min(1).max(5), service: z.number().int().min(1).max(5), fit: z.number().int().min(1).max(5) }).partial().default({}),
});
export const Rfq = z.object({
  id: z.string().max(40),
  title: s(120),
  /** A key of VENDOR_SEARCH (florist, photographer...), or '' for anything else. */
  service: s(40),
  lines: z.array(RfqLine).max(40).default([]),
  /** What the couple has to spend on this (0: not set), to compare each quote with. */
  budget: z.number().min(0).max(100_000_000).default(0),
  /** Quotes wanted by (yyyy-mm-dd). */
  due: s(10),
  /** The email (or text) that goes with the link, as you wrote it. */
  subject: s(200),
  message: s(4000),
  vendors: z.array(RfqVendor).max(20).default([]),
  createdOn: s(10),
  /** Decided: the vendor chosen (or closed without one). */
  closed: z.boolean().default(false),
  /** Filled in by the couple themselves (quotes they already have): nothing is sent unless they choose to. */
  manual: z.boolean().optional(),
  /** Remind vendors who haven't quoted, by email from the site, on their own (see nextFollowUp). */
  autoFollow: z.boolean().optional(),
  /** The vendor you'd most like to book (Negotiate builds its plan around them). */
  preferred: s(40),
});
export type Rfq = z.infer<typeof Rfq>;
export type RfqLine = z.infer<typeof RfqLine>;
export type RfqVendor = z.infer<typeof RfqVendor>;

export const Vendors = z.object({ list: z.array(Vendor).max(200).default([]), rfqs: z.array(Rfq).max(30).default([]) });
export type Vendors = z.infer<typeof Vendors>;

/** What usually gets priced for each kind of supplier: the starting lines of a quote request. */
export const RFQ_LINES: Record<string, string[]> = {
  venue: ['Venue hire (ceremony)', 'Venue hire (reception)', 'Food and beverage minimum spend', 'Furniture and linen', 'Staff and security', 'Cleaning and bump-out', 'Late finish'],
  celebrant: ['Ceremony and legal paperwork', 'Rehearsal', 'PA system and microphone', 'Travel'],
  florist: ['Bridal bouquet', 'Bridesmaid bouquets', 'Buttonholes and corsages', 'Ceremony arbour or arch', 'Aisle flowers', 'Table centrepieces', 'Delivery, set-up and pack-down'],
  photographer: ['Coverage (hours)', 'Second photographer', 'Engagement shoot', 'Online gallery and downloads', 'Printed album', 'Travel'],
  videographer: ['Coverage (hours)', 'Highlights film', 'Full ceremony and speeches', 'Drone footage', 'Raw footage', 'Travel'],
  caterer: ['Canapés (per guest)', 'Entrée (per guest)', 'Main (per guest)', 'Dessert (per guest)', 'Children’s meals', 'Vendor meals', 'Staff', 'Equipment and crockery hire', 'Cake cutting and service'],
  cake: ['Wedding cake', 'Tasting', 'Delivery and set-up', 'Stand hire'],
  hair: ['Bride: trial', 'Bride: on the day', 'Bridesmaids (each)', 'Mothers (each)', 'Travel and early start'],
  makeup: ['Bride: trial', 'Bride: on the day', 'Bridesmaids (each)', 'Mothers (each)', 'Lashes', 'Travel and early start'],
  bridal: ['Gown', 'Alterations', 'Veil and accessories', 'Steaming and pressing'],
  suits: ['Suit (each)', 'Alterations', 'Shirts and ties', 'Shoes'],
  jewellery: ['Engagement ring', 'Wedding bands', 'Engraving', 'Resizing'],
  accommodation: ['Room block (per night)', 'Bridal suite', 'Getting-ready room', 'Late checkout'],
  transport: ['Bridal car', 'Guest shuttle (each run)', 'Waiting time', 'Decorations'],
  hire: ['Marquee or tent', 'Tables and chairs', 'Linen', 'Lighting', 'Styling and set-up', 'Delivery and pack-down'],
  print: ['Invitations', 'Save the dates', 'Menus', 'Place cards', 'Signage', 'Postage'],
  music: ['Ceremony music', 'Reception band or DJ (hours)', 'PA and lighting', 'MC services', 'Extra hour', 'Travel'],
  '': ['Package price', 'Extras', 'Travel'],
};

/**
 * What a couple can tick on a tender request (build-specs-04 Job 31, build-specs-05 Job 36): three to six plain items
 * per kind of vendor, trimmed from RFQ_LINES above (the same lines, not a second checklist). Ids are stable
 * ({category}.{slug}): requests store them, and vendors answer each with Yes, No or Extra cost. Edit the labels here.
 */
export const TENDER_INCLUSIONS: Record<string, { id: string; label: string }[]> = {
  venue: [{ id: 'venue.ceremony-hire', label: 'Ceremony hire' }, { id: 'venue.reception-hire', label: 'Reception hire' }, { id: 'venue.tables-and-chairs', label: 'Tables and chairs' }, { id: 'venue.cleanup', label: 'Cleanup' }, { id: 'venue.alcohol-licence', label: 'Alcohol licence' }, { id: 'venue.staff-and-security', label: 'Staff and security' }],
  celebrant: [{ id: 'celebrant.ceremony', label: 'Ceremony' }, { id: 'celebrant.rehearsal', label: 'Rehearsal' }, { id: 'celebrant.microphone-and-speaker', label: 'Microphone and speaker' }, { id: 'celebrant.travel', label: 'Travel' }],
  florist: [{ id: 'florist.bridal-bouquet', label: 'Bridal bouquet' }, { id: 'florist.bridesmaids-posies', label: 'Bridesmaids’ posies' }, { id: 'florist.ceremony-arch', label: 'Ceremony arch' }, { id: 'florist.table-centrepieces', label: 'Table centrepieces' }, { id: 'florist.buttonholes-and-corsages', label: 'Buttonholes and corsages' }, { id: 'florist.delivery-and-set-up', label: 'Delivery and set-up' }],
  photographer: [{ id: 'photographer.hours-of-coverage', label: 'Hours of coverage' }, { id: 'photographer.second-shooter', label: 'Second shooter' }, { id: 'photographer.album', label: 'Album' }, { id: 'photographer.raw-files', label: 'Raw files' }, { id: 'photographer.online-gallery', label: 'Online gallery' }, { id: 'photographer.engagement-shoot', label: 'Engagement shoot' }],
  videographer: [{ id: 'videographer.hours-of-coverage', label: 'Hours of coverage' }, { id: 'videographer.highlights-film', label: 'Highlights film' }, { id: 'videographer.full-ceremony-and-speeches', label: 'Full ceremony and speeches' }, { id: 'videographer.raw-footage', label: 'Raw footage' }, { id: 'videographer.drone-footage', label: 'Drone footage' }, { id: 'videographer.travel', label: 'Travel' }],
  caterer: [{ id: 'caterer.canap-s', label: 'Canapés' }, { id: 'caterer.entr-e', label: 'Entrée' }, { id: 'caterer.main', label: 'Main' }, { id: 'caterer.dessert', label: 'Dessert' }, { id: 'caterer.staff', label: 'Staff' }, { id: 'caterer.equipment-hire', label: 'Equipment hire' }],
  cake: [{ id: 'cake.wedding-cake', label: 'Wedding cake' }, { id: 'cake.tasting', label: 'Tasting' }, { id: 'cake.delivery-and-set-up', label: 'Delivery and set-up' }, { id: 'cake.stand-hire', label: 'Stand hire' }],
  hair: [{ id: 'hair.bride-trial', label: 'Bride: trial' }, { id: 'hair.bride-on-the-day', label: 'Bride: on the day' }, { id: 'hair.bridal-party', label: 'Bridal party' }, { id: 'hair.travel', label: 'Travel' }],
  makeup: [{ id: 'makeup.bride-trial', label: 'Bride: trial' }, { id: 'makeup.bride-on-the-day', label: 'Bride: on the day' }, { id: 'makeup.bridal-party', label: 'Bridal party' }, { id: 'makeup.lashes', label: 'Lashes' }, { id: 'makeup.travel', label: 'Travel' }],
  bridal: [{ id: 'bridal.gown', label: 'Gown' }, { id: 'bridal.alterations', label: 'Alterations' }, { id: 'bridal.veil-and-accessories', label: 'Veil and accessories' }, { id: 'bridal.steaming-and-pressing', label: 'Steaming and pressing' }],
  suits: [{ id: 'suits.suit-hire-or-purchase', label: 'Suit hire or purchase' }, { id: 'suits.alterations', label: 'Alterations' }, { id: 'suits.shirts-and-ties', label: 'Shirts and ties' }, { id: 'suits.shoes', label: 'Shoes' }],
  jewellery: [{ id: 'jewellery.engagement-ring', label: 'Engagement ring' }, { id: 'jewellery.wedding-bands', label: 'Wedding bands' }, { id: 'jewellery.engraving', label: 'Engraving' }, { id: 'jewellery.resizing', label: 'Resizing' }],
  accommodation: [{ id: 'accommodation.room-block', label: 'Room block' }, { id: 'accommodation.bridal-suite', label: 'Bridal suite' }, { id: 'accommodation.getting-ready-room', label: 'Getting-ready room' }, { id: 'accommodation.late-checkout', label: 'Late checkout' }],
  transport: [{ id: 'transport.bridal-car', label: 'Bridal car' }, { id: 'transport.guest-shuttle', label: 'Guest shuttle' }, { id: 'transport.waiting-time', label: 'Waiting time' }, { id: 'transport.decorations', label: 'Decorations' }],
  hire: [{ id: 'hire.marquee', label: 'Marquee' }, { id: 'hire.tables-and-chairs', label: 'Tables and chairs' }, { id: 'hire.linen', label: 'Linen' }, { id: 'hire.lighting', label: 'Lighting' }, { id: 'hire.styling-and-set-up', label: 'Styling and set-up' }, { id: 'hire.delivery-and-pack-down', label: 'Delivery and pack-down' }],
  print: [{ id: 'print.invitations', label: 'Invitations' }, { id: 'print.save-the-dates', label: 'Save the dates' }, { id: 'print.menus', label: 'Menus' }, { id: 'print.place-cards', label: 'Place cards' }, { id: 'print.signage', label: 'Signage' }],
  music: [{ id: 'music.ceremony-music', label: 'Ceremony music' }, { id: 'music.reception-band-or-dj', label: 'Reception band or DJ' }, { id: 'music.speakers-and-lighting', label: 'Speakers and lighting' }, { id: 'music.mc', label: 'MC' }, { id: 'music.extra-hour', label: 'Extra hour' }, { id: 'music.travel', label: 'Travel' }],
};
/** The label of a ticked item, by id ("" if it is no longer in the list). */
export const inclusionLabel = (id: string) => TENDER_INCLUSIONS[id.split('.')[0] ?? '']?.find((x) => x.id === id)?.label ?? '';

/** The usual email for a quote request, by service: {couple}, {date}, {venue}, {guests}, {due}, {link} are filled in when sent. */
export function rfqDraft(service: string): { subject: string; message: string } {
  const what = (VENDOR_SEARCH[service]?.label ?? 'your services').toLowerCase().replace(/s$/, '');
  const ask: Record<string, string> = {
    venue: 'We’d love to know your availability and pricing for our ceremony and reception, including any minimum spend.',
    celebrant: 'We’re looking for a celebrant for our ceremony and would love to know your availability and fees.',
    florist: 'We’d love a quote for our wedding flowers: bouquets, buttonholes, ceremony and table flowers.',
    photographer: 'We’d love to know your availability and packages to photograph our wedding.',
    videographer: 'We’d love to know your availability and packages to film our wedding.',
    caterer: 'We’d love a quote to cater our reception, including staff and equipment.',
    cake: 'We’d love a quote for our wedding cake.',
    hair: 'We’d love a quote for hair on the morning of our wedding, including a trial.',
    makeup: 'We’d love a quote for makeup on the morning of our wedding, including a trial.',
    transport: 'We’d love a quote for transport on our wedding day.',
    hire: 'We’d love a quote for hire and styling for our wedding.',
    music: 'We’d love to know your availability and pricing for music at our wedding.',
    accommodation: 'We’d love a quote for accommodation for us and our guests.',
    print: 'We’d love a quote for our wedding stationery.',
  };
  return {
    subject: `Quote request: {couple}'s wedding, {date}`,
    message: [
      'Hi,',
      '',
      `We're {couple} and we're getting married on {date} at {venue}, with about {guests} guests. ${ask[service] ?? `We'd love a quote for ${what}.`}`,
      '',
      'To make it easy, we\'ve listed what we need on this page. Price each item, or just give one total and attach your own quote. It takes a couple of minutes:',
      '{link}',
      '',
      'If you could send it by {due}, that would be wonderful.',
      '',
      'Thank you!',
      '{couple}',
    ].join('\n'),
  };
}

/**
 * Quotes for one request side by side: each line's price per vendor (the lowest marked), and each vendor's
 * total "levelled": a line they left out is counted at the middle price of those who included it, so a
 * cheap quote that leaves things out doesn't look cheaper than it is.
 */
export function compareRfq(rfq: Rfq, list: Vendor[]) {
  const cols = rfq.vendors
    .map((rv) => {
      const v = list.find((x) => x.id === rv.vendorId);
      const q = v?.quotes.find((x) => x.id === rv.quoteId) ?? v?.quotes.find((x) => x.rfq === rfq.id);
      return v ? { v, rv, q: q ?? null } : null;
    })
    .filter((x): x is { v: Vendor; rv: RfqVendor; q: Quote | null } => !!x);
  // A package quote has no line prices: it covers every line, so nothing is "left out".
  const priceOf = (q: Quote | null, line: string) => (q && !q.package ? (q.lines.find((l) => l.id === line)?.amount ?? null) : null);
  const mid = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
  };
  const rows = rfq.lines.map((l) => {
    const prices = cols.map((c) => priceOf(c.q, l.id));
    const given = prices.filter((p): p is number => p !== null);
    const low = given.length > 1 ? Math.min(...given) : null;
    return { line: l, prices, low, mid: mid(given) };
  });
  const totals = cols.map((c, i) => {
    if (!c.q) return { quoted: null as number | null, levelled: null as number | null, missing: rfq.lines.length };
    if (c.q.package) return { quoted: c.q.amount as number | null, levelled: c.q.amount as number | null, missing: 0 };
    const missing = rows.filter((r) => r.prices[i] === null).length;
    const quoted = c.q.amount;
    const levelled = quoted + rows.reduce((a, r) => a + (r.prices[i] === null ? r.mid : 0), 0);
    return { quoted, levelled, missing };
  });
  const done = totals.map((t) => t.levelled).filter((x): x is number => x !== null);
  const best = done.length > 1 ? Math.min(...done) : null;
  return { cols, rows, totals, best };
}

/** How the weighted score is made up (out of 100): the price, and the couple's own ratings. */
export const TENDER_WEIGHTS = { price: 40, quality: 20, service: 20, fit: 20 } as const;
export type TenderRating = 'quality' | 'service' | 'fit';
export const TENDER_RATINGS: { key: TenderRating; label: string; hint: string }[] = [
  { key: 'quality', label: 'Quality', hint: 'Their work: portfolio, reviews, what you’ve seen' },
  { key: 'service', label: 'Service', hint: 'How quickly and clearly they’ve answered' },
  { key: 'fit', label: 'Feel', hint: 'How much you liked them, and your style' },
];

/**
 * A tender comparison, the way builders level bids: each line's low, median and high and how far every
 * price sits from the median; for each vendor, how many lines they're lowest on, how far their like-for-like
 * total is from the best and from the budget, and a weighted score out of 10 (price 40%, and the couple's
 * ratings for quality, service and feel 20% each; a rating left out doesn't count). Ranked by score.
 */
export function tenderAnalysis(rfq: Rfq, list: Vendor[]) {
  const cmp = compareRfq(rfq, list);
  const rows = cmp.rows.map((row) => {
    const given = row.prices.filter((p): p is number => p !== null);
    const lo = given.length ? Math.min(...given) : null;
    const hi = given.length ? Math.max(...given) : null;
    const variance = row.prices.map((p) => (p === null || !row.mid ? null : Math.round(((p - row.mid) / row.mid) * 100)));
    return { ...row, lo, hi, variance, spread: lo && hi && given.length > 1 ? Math.round(((hi - lo) / lo) * 100) : null };
  });
  const levelled = cmp.totals.map((t) => t.levelled).filter((x): x is number => x !== null && x > 0);
  const cheapest = levelled.length ? Math.min(...levelled) : null;
  const vendors = cmp.cols.map((c, i) => {
    const t = cmp.totals[i]!;
    const lowestOn = c.q?.package ? 0 : rows.filter((row) => row.low !== null && row.prices[i] === row.low).length;
    const vsBest = t.levelled !== null && cmp.best !== null ? t.levelled - cmp.best : null;
    const vsBestPct = vsBest !== null && cmp.best ? Math.round((vsBest / cmp.best) * 100) : null;
    const vsBudget = t.levelled !== null && rfq.budget > 0 ? t.levelled - rfq.budget : null;
    const priceScore = t.levelled !== null && t.levelled > 0 && cheapest ? (cheapest / t.levelled) * 10 : null;
    const sc = c.rv.scores ?? {};
    let num = 0;
    let den = 0;
    if (priceScore !== null) {
      num += priceScore * TENDER_WEIGHTS.price;
      den += TENDER_WEIGHTS.price;
    }
    for (const k of ['quality', 'service', 'fit'] as const) {
      const v = sc[k];
      if (v) {
        num += v * 2 * TENDER_WEIGHTS[k];
        den += TENDER_WEIGHTS[k];
      }
    }
    const score = priceScore === null || !den ? null : Math.round((num / den) * 10) / 10;
    return { id: c.v.id, name: c.v.name, lowestOn, vsBest, vsBestPct, vsBudget, priceScore, score, rank: 0 };
  });
  const ranked = vendors.filter((v) => v.score !== null).sort((a, b) => b.score! - a.score!);
  ranked.forEach((v, k) => {
    v.rank = k + 1;
  });
  const bestValue = vendors.find((v, i) => cmp.totals[i]!.levelled !== null && cmp.totals[i]!.levelled === cmp.best) ?? null;
  return { ...cmp, rows, vendors, bestValue, topScore: ranked[0] ?? null };
}

/** "What" plus a column per vendor: every line, the totals and the scores, as CSV rows. */
export function tenderRows(t: ReturnType<typeof tenderAnalysis>): (string | number)[][] {
  const money = (n: number | null) => (n === null ? '' : Math.round(n));
  return [
    ['What', ...t.cols.map((c) => c.v.name), 'Low', 'Median', 'High'],
    ...t.rows.map((row) => [row.line.label, ...row.prices.map((p, i) => (!t.cols[i]!.q ? '' : t.cols[i]!.q!.package ? 'In their total' : p === null ? 'Not included' : Math.round(p))), money(row.lo), money(row.mid), money(row.hi)]),
    ['Their total', ...t.totals.map((x) => money(x.quoted))],
    ['Like for like', ...t.totals.map((x) => money(x.levelled))],
    ['Lowest on (lines)', ...t.vendors.map((v) => v.lowestOn)],
    ['Above the best', ...t.vendors.map((v) => money(v.vsBest))],
    ['Score (out of 10)', ...t.vendors.map((v) => (v.score === null ? '' : v.score))],
    ['Rank', ...t.vendors.map((v) => v.rank || '')],
  ];
}

/**
 * Following up: vendors who haven't quoted are reminded automatically (when the request has it on): four
 * days after it was sent (sooner when the date you asked for is close), then the day after that date; two
 * at most. A vendor asked for a better price with no answer after four days is one for you to chase.
 */
export const FOLLOW_UP = { first: 4, gap: 3, max: 2, chaseAfter: 4 } as const;

/** When the next automatic reminder goes to this vendor (yyyy-mm-dd), or '' when none will. */
export function nextFollowUp(rfq: Pick<Rfq, 'closed' | 'manual' | 'autoFollow' | 'due'>, rv: Pick<RfqVendor, 'sentOn' | 'answeredOn' | 'declinedOn' | 'followUps' | 'remindedOn'>): string {
  if (rfq.closed || rfq.manual || !rfq.autoFollow || !rv.sentOn || rv.answeredOn || rv.declinedOn || rv.followUps >= FOLLOW_UP.max) return '';
  const max = (a: string, b: string) => (a > b ? a : b);
  if (rv.followUps === 0) {
    const d = plusDays(rv.sentOn, FOLLOW_UP.first);
    return rfq.due && plusDays(rfq.due, -1) < d ? max(plusDays(rv.sentOn, 2), plusDays(rfq.due, -1)) : d;
  }
  const last = rv.remindedOn || rv.sentOn;
  return max(plusDays(last, FOLLOW_UP.gap), rfq.due ? plusDays(rfq.due, 1) : plusDays(last, 5));
}

/** Vendors you asked for a better price who haven't come back in FOLLOW_UP.chaseAfter days: who, and how long. */
export function awaitingReply(rfq: Rfq, list: Vendor[], today: string) {
  if (rfq.closed) return [];
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  return rfq.vendors
    .map((rv) => {
      const v = list.find((x) => x.id === rv.vendorId);
      const q = v?.quotes.find((x) => x.id === rv.quoteId);
      if (!v || !rv.negotiatedOn || (q && q.date > rv.negotiatedOn)) return null;
      const waited = days(rv.negotiatedOn, today);
      return waited >= FOLLOW_UP.chaseAfter ? { vendorId: v.id, name: v.name, days: waited } : null;
    })
    .filter((x): x is { vendorId: string; name: string; days: number } => !!x);
}

/** A quote's first price, kept when a new one replaces it (what negotiating saved). */
export const beforeOf = (was: Pick<Quote, 'amount' | 'before'> | undefined, amount: number) =>
  was ? (was.before ?? (was.amount && was.amount !== amount ? was.amount : undefined)) : undefined;

/** Where a quote request is at: 1 asking, 2 comparing (a quote is in), 3 negotiating, 4 locked in (booked or decided). */
export function rfqStage(rfq: Rfq, list: Vendor[]): 1 | 2 | 3 | 4 {
  const booked = rfq.vendors.some((rv) => list.find((v) => v.id === rv.vendorId)?.status === 'booked');
  if (rfq.closed || booked) return 4;
  if (rfq.vendors.some((rv) => rv.negotiatedOn)) return 3;
  return rfq.vendors.some((rv) => rv.answeredOn || rv.quoteId) ? 2 : 1;
}

/** Ways to ask any vendor for a better deal (shown with each vendor's own points). */
export const NEGOTIATION_TIPS = [
  'Be warm and specific: say you love their work, then name the one or two things you’d like to change.',
  'Ask for more, not just less: an extra hour, delivery, a second shooter or set-up included can be worth more than a discount.',
  'Flexible on the date or time? Fridays, Sundays and off-season dates are often cheaper.',
  'Ask about a smaller deposit or paying in instalments if the deposit is the hard part.',
  'Ask them to hold the price while you decide, so it doesn’t run out on you.',
];

export type NegotiationPoint = { kind: 'price' | 'budget' | 'lines' | 'missing' | 'deposit' | 'expiry'; text: string; ask: string };

/**
 * What to raise with each vendor who has quoted, worked out from the comparison: how far they are above
 * the best like-for-like quote (or your budget), the items they priced well above the middle price, items
 * they left out, a deposit bigger than the others ask, and a price that runs out soon. Each point comes
 * with the line to ask it, and a ready message joins them up ({couple} is filled in when it's sent).
 * `today` is yyyy-mm-dd.
 */
export function negotiationPoints(rfq: Rfq, list: Vendor[], today: string) {
  const t = tenderAnalysis(rfq, list);
  const deposits = t.cols.map((c) => (c.q ? c.q.deposit : null));
  return t.cols
    .map((c, i) => {
      const q = c.q;
      if (!q) return null;
      const a = t.vendors[i]!;
      const points: NegotiationPoint[] = [];
      if (a.vsBest !== null && a.vsBest > 0) {
        points.push({ kind: 'price', text: `${aud0(a.vsBest)} (${a.vsBestPct}%) above the best like-for-like quote.`, ask: `We have another quote that comes in about ${aud0(a.vsBest)} lower for the same things. Is there any room to move on your price?` });
      } else if (a.vsBudget !== null && a.vsBudget > 0) {
        points.push({ kind: 'budget', text: `${aud0(a.vsBudget)} over your budget of ${aud0(rfq.budget)}.`, ask: `Our budget for this is ${aud0(rfq.budget)}. Is there an option or package that could get closer to that?` });
      }
      if (!q.package) {
        const high = t.rows
          .map((r) => ({ label: r.line.label, p: r.prices[i], mid: r.mid, v: r.variance[i] ?? null, n: r.prices.filter((x) => x !== null).length }))
          .filter((x) => x.p !== null && x.v !== null && x.v >= 15 && x.n > 1)
          .sort((x, y) => y.v! - x.v!)
          .slice(0, 3);
        if (high.length) {
          points.push({
            kind: 'lines',
            text: high.map((x) => `${x.label}: ${aud0(x.p!)}, ${x.v}% above the middle price (${aud0(x.mid)})`).join('; ') + '.',
            ask: `Could you look again at ${high.map((x) => x.label.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}? Others have priced ${high.length === 1 ? 'it' : 'them'} a little lower.`,
          });
        }
        const missing = t.rows.filter((r) => r.prices[i] === null).map((r) => r.line.label);
        if (missing.length) {
          const list = missing.slice(0, 4).map((x) => x.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
          points.push({ kind: 'missing', text: `Left out: ${missing.join(', ')}.`, ask: `Could you include ${list} in your price, or let us know what ${missing.length === 1 ? 'it' : 'they'} would add?` });
        }
      }
      const others = deposits.filter((d, j): d is number => j !== i && d !== null && d > 0);
      if (q.deposit > 0 && others.length && Math.min(...others) <= q.deposit * 0.75) {
        points.push({ kind: 'deposit', text: `Deposit ${aud0(q.deposit)}; others ask from ${aud0(Math.min(...others))}.`, ask: `Would a smaller deposit, or paying it in instalments, be possible?` });
      }
      if (q.validUntil && q.validUntil >= today && Date.parse(q.validUntil) - Date.parse(today) <= 21 * 86_400_000) {
        points.push({ kind: 'expiry', text: `The price holds only until ${q.validUntil.split('-').reverse().join('/')}.`, ask: `Could you hold this price for a few more weeks while we decide?` });
      }
      const hi = c.v.contact.trim().split(/\s+/)[0] || '';
      const message = [
        `Hi${hi ? ` ${hi}` : ''},`,
        '',
        `Thank you so much for your quote${rfq.title ? ` for our ${rfq.title.toLowerCase().replace(/ quotes?$/, '')}` : ''}. We really like what you offer and would love to make it work.`,
        '',
        ...(points.length ? points.map((p) => p.ask) : ['Is there any flexibility on the price, or anything extra you could include?']),
        '',
        'Thanks so much,',
        '{couple}',
      ].join('\n');
      return { vendorId: c.v.id, name: c.v.name, email: c.v.email, phone: c.v.phone, quote: q, levelled: t.totals[i]!.levelled, best: t.bestValue?.id === c.v.id, points, message, askedOn: c.rv.negotiatedOn };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
}

/** One way to get a better deal from your preferred vendor: what it is, why it should work here, what to say. */
export type Lever = { key: string; title: string; why: string; say: string };

/**
 * A plan to get your preferred vendor's price down, from the quotes you have:
 * - the numbers: what to open with, what to aim for, and your limit (your budget, else their price now);
 * - the levers, strongest first: a cheaper like-for-like quote to point to, items priced well above the
 *   others, asking for things included rather than money off, committing quickly, the deposit, paying
 *   early, and a quieter date (a Saturday in spring or autumn has least room; a weekday or winter, most);
 * - the messages, in order: the opening ask, a follow-up when they go quiet, and a counter for when they
 *   come part of the way.
 * `weddingDate` is yyyy-mm-dd (the first event), for the date lever. Southern-hemisphere seasons.
 */
export function negotiationPlan(rfq: Rfq, list: Vendor[], vendorId: string, weddingDate = '') {
  const t = tenderAnalysis(rfq, list);
  const i = t.cols.findIndex((c) => c.v.id === vendorId);
  const col = t.cols[i];
  if (!col?.q) return null;
  const q = col.q;
  const price = q.amount;
  const round = (n: number) => Math.round(n / 50) * 50;
  // Cheaper like-for-like quotes from others: the strongest lever there is.
  const rivals = t.cols
    .map((c, j) => ({ c, lv: t.totals[j]!.levelled }))
    .filter((x) => x.c.v.id !== vendorId && x.c.q && x.lv !== null && x.lv < (t.totals[i]!.levelled ?? price))
    .sort((a, b) => a.lv! - b.lv!);
  const rival = rivals[0];
  const gap = rival ? (t.totals[i]!.levelled ?? price) - rival.lv! : 0;
  // Aim: meet the cheaper quote (or 10% off when there's none), never below 80% of their price.
  const target = round(Math.max(price * 0.8, rival ? price - gap : price * 0.9));
  const opening = round(Math.max(price * 0.75, target - (price - target) * 0.5));
  const limit = rfq.budget > 0 ? rfq.budget : price;
  const levers: Lever[] = [];
  if (rival) {
    levers.push({
      key: 'match',
      title: 'Ask them to match a cheaper quote',
      why: `You have a quote ${aud0(gap)} lower for the same things. Vendors would rather match than lose a booking.`,
      say: `We’d love to go with you, but we have another quote that comes in about ${aud0(gap)} lower for the same things. Could you get closer to ${aud0(price - gap)}?`,
    });
  }
  if (!q.package) {
    const high = t.rows
      .map((r) => ({ label: r.line.label, p: r.prices[i] ?? null, mid: r.mid, v: r.variance[i] ?? null, n: r.prices.filter((x) => x !== null).length }))
      .filter((x) => x.p !== null && x.v !== null && x.v >= 15 && x.n > 1)
      .sort((a, b) => b.v! - a.v!)
      .slice(0, 2);
    if (high.length) {
      const save = high.reduce((a, x) => a + (x.p! - x.mid), 0);
      levers.push({
        key: 'lines',
        title: 'Question the items priced high',
        why: `${high.map((x) => `${x.label} is ${x.v}% above the typical price`).join('; ')}: about ${aud0(save)} between them.`,
        say: `Could you look again at ${high.map((x) => x.label.toLowerCase()).join(' and ')}? Others have quoted around ${high.map((x) => aud0(x.mid)).join(' and ')}.`,
      });
    }
    const missing = t.rows.filter((r) => r.prices[i] === null).map((r) => r.line.label.toLowerCase());
    if (missing.length) {
      levers.push({
        key: 'include',
        title: 'Ask for what’s missing to be included',
        why: `Their price leaves out ${missing.join(', ')}. Getting it included is worth about ${aud0(t.totals[i]!.levelled! - price)} and is easier for them to say yes to than a discount.`,
        say: `Would you be able to include ${missing.slice(0, 3).join(', ')} at that price?`,
      });
    }
  }
  if (!levers.some((l) => l.key === 'include')) {
    levers.push({
      key: 'extras',
      title: 'Ask for more instead of less',
      why: 'Extras (an extra hour, delivery, set-up, a second person) cost them little and are easier to give than money off.',
      say: 'If the price has to stay where it is, is there anything you could add, like extra time or set-up included?',
    });
  }
  levers.push({
    key: 'commit',
    title: 'Offer to book quickly',
    why: 'A firm yes this week saves them chasing other couples: a fair trade for a better price.',
    say: `If we can get to ${aud0(target)}, we’re ready to sign and pay the deposit this week.`,
  });
  const deposits = t.cols.filter((c) => c.v.id !== vendorId && c.q && c.q.deposit > 0).map((c) => c.q!.deposit);
  if (q.deposit > 0 && deposits.length && Math.min(...deposits) <= q.deposit * 0.75) {
    levers.push({
      key: 'deposit',
      title: 'Ask for a smaller deposit',
      why: `Their deposit is ${aud0(q.deposit)}; others ask from ${aud0(Math.min(...deposits))}.`,
      say: 'Would a smaller deposit, or paying it in two parts, be possible?',
    });
  }
  levers.push({
    key: 'early',
    title: 'Offer to pay more up front',
    why: 'Money sooner is worth something to a small business. Only if you’re comfortable, and only with a contract.',
    say: 'Would there be any saving if we paid more of it up front?',
  });
  if (weddingDate) {
    const d = new Date(`${weddingDate}T12:00:00Z`);
    const day = d.getUTCDay();
    const month = d.getUTCMonth() + 1;
    const peakSeason = [3, 4, 9, 10, 11].includes(month);
    const quiet = day !== 6 || [5, 6, 7, 8].includes(month);
    levers.push(
      quiet
        ? {
            key: 'date',
            title: 'Use your quieter date',
            why: `${day !== 6 ? 'Not a Saturday' : 'Winter'}: there are fewer bookings that day, so they have more room to move.`,
            say: `As it’s a ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]} in ${d.toLocaleDateString('en-AU', { month: 'long', timeZone: 'UTC' })}, is there an off-peak rate?`,
          }
        : {
            key: 'date',
            title: peakSeason ? 'A peak date: lean on the other levers' : 'A Saturday: lean on the other levers',
            why: 'Saturdays in spring and autumn are their busiest: a discount is less likely, extras and a quick booking work better.',
            say: '',
          },
    );
  }
  const hi = col.v.contact.trim().split(/\s+/)[0] || '';
  const greet = `Hi${hi ? ` ${hi}` : ''},`;
  const asks = levers.filter((l) => l.say && ['match', 'lines', 'include', 'extras', 'commit'].includes(l.key)).slice(0, 3).map((l) => l.say);
  const opener = [greet, '', `Thank you so much for your quote. We really love your work and you’re our first choice.`, '', ...asks, '', 'Thanks so much,', '{couple}'].join('\n');
  const followUp = [greet, '', `Just following up on our message about your quote. We’d love to book you and are keen to decide this week. Is there any room to move on the price, or anything extra you could include?`, '', 'Thanks again,', '{couple}'].join('\n');
  const counter = [
    greet,
    '',
    `Thank you for coming back to us, we really appreciate it. Could we meet at ${aud0(target)}${!q.package && t.rows.some((r) => r.prices[i] === null) ? ', or keep your new price and include what was left out' : ''}? If so, we’re ready to sign and pay the deposit.`,
    '',
    'Thanks so much,',
    '{couple}',
  ].join('\n');
  return { vendorId, name: col.v.name, price, levelled: t.totals[i]!.levelled, target, opening, limit, rival: rival ? { name: rival.c.v.name, levelled: rival.lv! } : null, levers, messages: { opener, followUp, counter } };
}

/** What "Find vendors" can search for near the venue (OpenStreetMap tags). */
export const VENDOR_SEARCH: Record<string, { label: string; tags: string[] }> = {
  venue: { label: 'Venues', tags: ['amenity=events_venue', 'amenity=conference_centre', 'leisure=resort', 'craft=winery'] },
  celebrant: { label: 'Celebrants', tags: [] },
  florist: { label: 'Florists', tags: ['shop=florist'] },
  videographer: { label: 'Videographers', tags: [] },
  photographer: { label: 'Photographers', tags: ['craft=photographer', 'shop=photo'] },
  caterer: { label: 'Caterers', tags: ['craft=caterer'] },
  cake: { label: 'Cakes and bakeries', tags: ['shop=pastry', 'shop=bakery', 'shop=confectionery'] },
  hair: { label: 'Hairdressers', tags: ['shop=hairdresser'] },
  makeup: { label: 'Makeup and beauty', tags: ['shop=beauty', 'shop=cosmetics'] },
  bridal: { label: 'Bridal wear', tags: ['shop=wedding'] },
  suits: { label: 'Suits and tailors', tags: ['shop=tailor', 'craft=tailor'] },
  jewellery: { label: 'Jewellers and rings', tags: ['shop=jewelry'] },
  accommodation: { label: 'Accommodation', tags: ['tourism=hotel', 'tourism=motel', 'tourism=guest_house', 'tourism=apartment'] },
  transport: { label: 'Cars, buses and taxis', tags: ['amenity=car_rental', 'amenity=taxi', 'office=taxi', 'amenity=bus_station'] },
  hire: { label: 'Party hire and styling', tags: ['shop=party', 'shop=interior_decoration'] },
  print: { label: 'Printing and stationery', tags: ['shop=stationery', 'shop=copyshop', 'craft=printer'] },
  music: { label: 'Bands, DJs and music', tags: ['shop=musical_instrument', 'amenity=music_venue'] },
};
/** Which directory category a vendor's "what they do" belongs to ('' when none fits). */
export function searchKeyOf(what: string): string {
  const t = what.toLowerCase();
  const rules: [string, RegExp][] = [
    ['videographer', /video|film/],
    ['photographer', /photo(?!\s*booth)/],
    ['celebrant', /celebrant|officiant|minister/],
    ['venue', /venue|reception|estate|winery/],
    ['florist', /flor|flower/],
    ['caterer', /cater/],
    ['cake', /cake|bak|patisserie|dessert/],
    ['hair', /\bhair/],
    ['makeup', /make-?up|beauty/],
    ['bridal', /dress|gown|bridal/],
    ['suits', /\bsuits?\b|tailor/],
    ['jewellery', /\brings?\b|jewel/],
    ['accommodation', /hotel|motel|accommodation|lodg/],
    ['transport', /\bcars?\b|\bbus(es)?\b|transport|limo|coach|shuttle|taxi/],
    ['hire', /hire|styl|decor|marquee/],
    ['print', /print|station|invit/],
    ['music', /\bband\b|\bdj\b|music|singer|string/],
  ];
  return rules.find(([, re]) => re.test(t))?.[0] ?? '';
}

// ---------------------------------------------------------------- the planning checklist

/** One thing to do before the wedding: `before` is how many days before the day it's due. */
export const PlanTask = z.object({
  id: z.string().max(40),
  text: z.string().max(200),
  before: z.number().int().min(-60).max(800),
  done: z.boolean().default(false),
  note: s(600),
  /** A legal deadline (the Notice of Intended Marriage): shown in red when close. */
  legal: z.boolean().default(false),
  /** Whose job it is: one of you, both, or not decided yet (''). */
  owner: z.enum(['', 'p1', 'p2', 'both']).default(''),
  /** Or someone helping (a helper's id): they see it on their own task list. */
  helper: s(40),
  /** Where it's at: to do, under way, done ("done" above is kept in step). */
  status: z.enum(['todo', 'doing', 'done']).default('todo'),
  /** The day it was done (yyyy-mm-dd), for "done per week". */
  doneOn: s(10),
});
export type PlanTask = z.infer<typeof PlanTask>;
/** Someone helping with the plan (a parent, a bridesmaid, a friend): their own task list on a private link. */
export const Helper = z.object({ id: z.string().max(40), name: z.string().trim().min(1).max(80), mobile: s(20), key: z.string().max(40) });
export type Helper = z.infer<typeof Helper>;
export const PlanChecklist = z.object({ tasks: z.array(PlanTask).max(300).default([]), helpers: z.array(Helper).max(40).default([]) });
export type PlanChecklist = z.infer<typeof PlanChecklist>;

/** A task's status (older lists only had "done"). */
export const statusOf = (t: Pick<PlanTask, 'done' | 'status'>): PlanTask['status'] => (t.done ? 'done' : t.status === 'done' ? 'todo' : t.status);
/** Set a task's status, keeping "done" and the day it was done in step. */
export const withStatus = (t: PlanTask, status: PlanTask['status'], today: string): PlanTask => ({ ...t, status, done: status === 'done', doneOn: status === 'done' ? t.doneOn || today : '' });
/** Who a task is with, as one id: 'p1', 'p2', 'both', 'h:<helper id>', or '' (no one yet). */
export const assigneeOf = (t: Pick<PlanTask, 'owner' | 'helper'>) => (t.helper ? `h:${t.helper}` : t.owner);

const DAY_MS = 86_400_000;
/** A task's due date (yyyy-mm-dd), counted back from the wedding's date (yyyy-mm-dd). */
export const taskDue = (t: Pick<PlanTask, 'before'>, weddingDate: string) => new Date(Date.parse(`${weddingDate}T00:00:00Z`) - t.before * DAY_MS).toISOString().slice(0, 10);

/**
 * The task figures for the overview: by status, overdue and due soon, by person, done per week (the last
 * 12 weeks, Mondays), and the next open tasks. `weddingDate` and `today` are yyyy-mm-dd where the wedding is.
 */
export function taskTotals(list: PlanChecklist, weddingDate: string, today: string, names: { p1: string; p2: string }) {
  const due = (t: PlanTask) => (weddingDate ? taskDue(t, weddingDate) : '');
  const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
  const open = list.tasks.filter((t) => statusOf(t) !== 'done');
  const overdue = (t: PlanTask) => statusOf(t) !== 'done' && !!due(t) && due(t) < today;
  const people = new Map<string, { id: string; name: string; todo: number; doing: number; done: number; overdue: number }>();
  const nameOf = (id: string) => (id === 'p1' ? names.p1 : id === 'p2' ? names.p2 : id === 'both' ? 'Both of you' : id ? list.helpers.find((h) => `h:${h.id}` === id)?.name ?? 'Someone removed' : 'Not assigned');
  for (const t of list.tasks) {
    const id = assigneeOf(t);
    const row = people.get(id) ?? { id, name: nameOf(id), todo: 0, doing: 0, done: 0, overdue: 0 };
    row[statusOf(t)]++;
    if (overdue(t)) row.overdue++;
    people.set(id, row);
  }
  // Mondays, oldest first: the week each task was done in.
  const monday = (d: string) => {
    const t = new Date(`${d}T00:00:00Z`);
    return new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
  };
  const thisWeek = monday(today);
  const weeks = Array.from({ length: 12 }, (_, i) => new Date(Date.parse(`${thisWeek}T00:00:00Z`) - (11 - i) * 7 * DAY_MS).toISOString().slice(0, 10));
  const perWeek = new Map(weeks.map((w) => [w, 0]));
  for (const t of list.tasks) if (statusOf(t) === 'done' && t.doneOn && perWeek.has(monday(t.doneOn))) perWeek.set(monday(t.doneOn), perWeek.get(monday(t.doneOn))! + 1);
  return {
    total: list.tasks.length,
    byStatus: { todo: list.tasks.filter((t) => statusOf(t) === 'todo').length, doing: list.tasks.filter((t) => statusOf(t) === 'doing').length, done: list.tasks.filter((t) => statusOf(t) === 'done').length },
    overdue: open.filter(overdue).length,
    due7: open.filter((t) => due(t) && due(t) >= today && due(t) <= plus(7)).length,
    due30: open.filter((t) => due(t) && due(t) >= today && due(t) <= plus(30)).length,
    byPerson: [...people.values()].sort((a, b) => (a.id === '' ? 1 : b.id === '' ? -1 : b.todo + b.doing - (a.todo + a.doing))),
    donePerWeek: weeks.map((week) => ({ week, n: perWeek.get(week) ?? 0 })),
    next: open
      .slice()
      .sort((a, b) => b.before - a.before)
      .slice(0, 8)
      .map((t) => ({ id: t.id, text: t.text, due: due(t), who: nameOf(assigneeOf(t)), status: statusOf(t) as 'todo' | 'doing' })),
  };
}
export type TaskTotals = ReturnType<typeof taskTotals>;

/** The usual Australian wedding plan, by days before the day (everything editable). */
export const PLAN_TEMPLATE: Omit<PlanTask, 'id' | 'done' | 'note' | 'owner' | 'helper' | 'status' | 'doneOn'>[] = [
  { text: 'Set the budget and guest numbers together', before: 450, legal: false },
  { text: 'Book the venue and lock in the date', before: 420, legal: false },
  { text: 'Book the celebrant', before: 400, legal: false },
  { text: 'Book the photographer and videographer', before: 365, legal: false },
  { text: 'Book the caterer (if the venue doesn’t cater)', before: 330, legal: false },
  { text: 'Send save-the-dates', before: 300, legal: false },
  { text: 'Book the band or DJ and the florist', before: 300, legal: false },
  { text: 'Choose the wedding party and tell them', before: 270, legal: false },
  { text: 'Find the dress and book fittings', before: 270, legal: false },
  { text: 'Book hair and makeup (with a trial)', before: 240, legal: false },
  { text: 'Book accommodation blocks for guests', before: 240, legal: false },
  { text: 'Book cars or a shuttle bus', before: 210, legal: false },
  { text: 'Order the cake', before: 180, legal: false },
  { text: 'Lodge the Notice of Intended Marriage (NOI) with your celebrant', before: 180, legal: true },
  { text: 'Send invitations', before: 120, legal: false },
  { text: 'Buy the rings', before: 120, legal: false },
  { text: 'Suits: choose and order', before: 120, legal: false },
  { text: 'Plan the ceremony with the celebrant (readings, vows)', before: 90, legal: false },
  { text: 'Book the honeymoon', before: 90, legal: false },
  { text: 'Last day to lodge the NOI: one month before (it can’t be later)', before: 31, legal: true },
  { text: 'RSVPs due: chase anyone who hasn’t replied', before: 56, legal: false },
  { text: 'Final numbers and dietary needs to the caterer', before: 21, legal: false },
  { text: 'Seating plan done', before: 14, legal: false },
  { text: 'Final payments to vendors', before: 14, legal: false },
  { text: 'Run sheet to the venue, MC and wedding party', before: 10, legal: false },
  { text: 'Vendor envelopes (final payments, tips) ready', before: 3, legal: false },
  { text: 'Sign the Declaration of No Legal Impediment with the celebrant', before: 3, legal: true },
  { text: 'Rehearsal', before: 1, legal: false },
  { text: 'Send thank-you notes', before: -42, legal: false },
  { text: 'Order the official marriage certificate (Births, Deaths and Marriages)', before: -30, legal: true },
  { text: 'Change of name (if you are): passport, Medicare, bank, licence, ATO', before: -45, legal: false },
];

// ---------------------------------------------------------------- gifts and thank-yous

export const Gift = z.object({
  id: z.string().max(40),
  from: z.string().max(160), // who gave it (as you'd write it on the card)
  invitationId: s(40), // the guest it came from, when picked from the list
  gift: s(300), // what it was ("Wishing well", "Dinner set")
  amount: money, // for cash or wishing-well gifts
  received: s(10), // yyyy-mm-dd
  thanked: z.boolean().default(false),
  note: s(1500), // the thank-you note, or a draft of it
});
export type Gift = z.infer<typeof Gift>;
export const Gifts = z.object({ list: z.array(Gift).max(500).default([]) });
export type Gifts = z.infer<typeof Gifts>;

// ---------------------------------------------------------------- shuttles

/** A shuttle run for one event: guests book seats on it from their invitation. */
export const Shuttle = z.object({
  id: z.string().max(40),
  time: z.string().max(20), // "2:15pm"
  from: z.string().max(160),
  to: z.string().max(160),
  seats: z.number().int().min(1).max(500),
  note: s(400),
});
export type Shuttle = z.infer<typeof Shuttle>;
export const Shuttles = z.object({ list: z.array(Shuttle).max(20).default([]) });
export type Shuttles = z.infer<typeof Shuttles>;

/**
 * Seating rules per event. Presets (on unless turned off): people on one invitation sit together, each
 * group stays at the same tables, the wedding party at the head table, fill tables before starting new
 * ones. Plus your own pairs of people (person ids) to keep apart or together. Auto-seat follows them all.
 */
export const SeatPresets = z.object({
  invite: z.boolean().default(true),
  groups: z.boolean().default(true),
  head: z.boolean().default(true),
  fill: z.boolean().default(true),
  /** People sharing a circle (who knows who) at the same or neighbouring tables. */
  circles: z.boolean().default(true),
  /** Family at the tables nearest the head table. */
  family: z.boolean().default(true),
  /** Work and ex-work colleagues together. */
  colleagues: z.boolean().default(true),
});
export type SeatPresets = z.infer<typeof SeatPresets>;
export const SeatRules = z.object({
  presets: SeatPresets.default({}),
  pairs: z.array(z.object({ a: z.string().max(40), b: z.string().max(40), kind: z.enum(['apart', 'together']) })).max(200).default([]),
  /** The two sides: mixed at tables, kept together, or no preference (''). */
  sides: z.enum(['', 'mix', 'keep']).default(''),
  /** Which wedding party roles sit at the head table (unset: HEAD_ROLES, the bridal party). */
  headRoles: z.array(z.string().max(60)).max(40).optional(),
});
export type SeatRules = z.infer<typeof SeatRules>;
/**
 * Who sits at the head table unless the couple choose otherwise: the bridal party. Partners, parents,
 * grandparents and everyone else in the wedding party sit at guest tables (each can be ticked on).
 */
export const HEAD_ROLES = ['Maid of honour', 'Bridesmaid', 'Best man', 'Groomsman'];


// ---------------------------------------------------------------- signage

export const SIGN_FONTS = ['pinyon', 'vibes', 'parisienne', 'playfair', 'cormorant', 'cormorant-italic', 'sans'] as const;
export const SIGN_SIZES = ['A6', 'A5', 'A4', 'A3', 'A2', 'A1'] as const;
export const SIGN_BORDERS = ['none', 'line', 'double', 'corners', 'arch', 'dots', 'ornate', 'deco'] as const;
const hex = z.string().regex(/^#[0-9a-f]{6}$/i).or(z.literal(''));
/** One piece of a sign, top to bottom: a small heading, a big script line, text, a rule, a list, a QR code, a gap. */
export const SignBlock = z.object({
  id: z.string().max(40),
  kind: z.enum(['small', 'heading', 'text', 'rule', 'list', 'qr', 'space']),
  /** The words ({name1}, {name2}, {couple}, {date}, {venue}, {table}, {website} are filled in); a list is one item per line; a QR code is a link. */
  text: s(1200),
  /** Bigger or smaller than usual (1 is usual). */
  size: z.number().min(0.3).max(4).default(1),
  /** '' is the sign's own font for this kind of block. */
  font: z.union([z.literal(''), z.enum(SIGN_FONTS)]).default(''),
  /** '' is the sign's ink colour; 'accent' its accent. */
  colour: z.enum(['', 'accent', 'soft']).default(''),
  italic: z.boolean().default(false),
});
export type SignBlock = z.infer<typeof SignBlock>;
/** A sign's look: paper size and way round, colours, fonts, border, alignment. */
export const SignLook = z.object({
  size: z.enum(SIGN_SIZES).default('A3'),
  landscape: z.boolean().default(false),
  /** Empty colours follow the invitation's theme. */
  paper: hex.default(''),
  ink: hex.default(''),
  accent: hex.default(''),
  heading: z.enum(SIGN_FONTS).default('pinyon'),
  body: z.enum(SIGN_FONTS).default('cormorant'),
  border: z.enum(SIGN_BORDERS).default('line'),
  align: z.enum(['center', 'left']).default('center'),
  /** Where the words sit: middle, or from the top. */
  valign: z.enum(['middle', 'top']).default('middle'),
});
export type SignLook = z.infer<typeof SignLook>;
export const SignDesign = z.object({ look: SignLook.default({}), blocks: z.array(SignBlock).max(40).default([]) });
export type SignDesign = z.infer<typeof SignDesign>;
/** A copy saved to the couple's linked storage (or kept here): the planning file it is. */
export const SavedSign = z.object({ id: z.string().max(60), sign: z.string().max(40), name: z.string().max(160), at: z.string().max(40), where: s(20) });
/** Wedding planner → Print → signs: each sign's design (by template), your own signs, and the copies saved. */
export const Signage = z.object({
  designs: z.record(z.string().max(40), SignDesign).default({}),
  /** Your own signs (beyond the templates): their names; designs are kept under their ids. */
  own: z.array(z.object({ id: z.string().max(40), name: z.string().max(80) })).max(30).default([]),
  saved: z.array(SavedSign).max(100).default([]),
});
export type Signage = z.infer<typeof Signage>;

/** The planner documents and their shapes (the API validates every save against these). */
// ---------------------------------------------------------------- speeches, who holds what, the photo list

/** A speech: who gives it, how long, how ready it is, whether they need the microphone. In speaking order. */
export const Speech = z.object({
  id: z.string().max(40),
  who: z.string().max(80),
  minutes: z.number().int().min(1).max(20).default(4),
  status: z.enum(['not started', 'drafting', 'ready']).default('not started'),
  mic: z.boolean().default(true),
  notes: s(400),
});
export type Speech = z.infer<typeof Speech>;
/** Something precious on the day and who has it (the rings, the envelopes, the paperwork). */
export const Hold = z.object({ id: z.string().max(40), what: z.string().max(120), who: s(80) });
export type Hold = z.infer<typeof Hold>;
export const DayRoles = z.object({ speeches: z.array(Speech).max(20).default([]), holds: z.array(Hold).max(40).default([]) });
export type DayRoles = z.infer<typeof DayRoles>;
export const HOLD_TEMPLATE: Omit<Hold, 'id'>[] = [
  { what: 'The rings', who: 'Best man' },
  { what: 'Vendor envelopes (final payments and tips)', who: 'Best man' },
  { what: 'ID and the marriage paperwork for the celebrant', who: '' },
  { what: 'Emergency kit', who: 'Maid of honour' },
  { what: 'The bride’s phone and lipstick', who: 'Maid of honour' },
  { what: 'Speech notes', who: 'Each speaker' },
  { what: 'Guest book and pens', who: 'Usher' },
  { what: 'Run sheet and vendors’ phone numbers', who: 'MC' },
];

/** One photo on the photographer's list: the shot and who to gather for it. */
export const Shot = z.object({ id: z.string().max(40), shot: z.string().max(160), who: s(300), done: z.boolean().default(false) });
export type Shot = z.infer<typeof Shot>;
export const ShotList = z.object({ shots: z.array(Shot).max(120).default([]) });
export type ShotList = z.infer<typeof ShotList>;

/**
 * The usual photo list, made from your names and your wedding party: the moments, then the groups
 * (smallest to largest, so people can leave as they're done).
 */
export function shotTemplate(o: { p1: string; p2: string; side1: string; side2: string; party1: string[]; party2: string[] }): Omit<Shot, 'id'>[] {
  const both = `${o.p1} & ${o.p2}`;
  const shot = (s: string, who = ''): Omit<Shot, 'id'> => ({ shot: s, who, done: false });
  return [
    shot('Details: rings, invitation, shoes, perfume, flowers'),
    shot(`${o.p1} getting ready`),
    shot(`${o.p2} getting ready`),
    shot('First look (if you’re having one)', both),
    shot('Walking down the aisle'),
    shot('Exchanging rings'),
    shot('First kiss'),
    shot('Signing the register', `${both}, two witnesses`),
    shot('Confetti or bubbles exit', 'Everyone'),
    shot(`${both} together`, both),
    shot(`With ${o.p1}’s parents`, `${both}, ${o.p1}’s parents`),
    shot(`With ${o.p1}’s immediate family`, `${both}, ${o.p1}’s parents, brothers and sisters`),
    shot(`With ${o.p2}’s parents`, `${both}, ${o.p2}’s parents`),
    shot(`With ${o.p2}’s immediate family`, `${both}, ${o.p2}’s parents, brothers and sisters`),
    shot('With grandparents', `${both}, all grandparents`),
    shot('Both families together', 'Both families'),
    shot(`With ${o.side1.toLowerCase()}’s side`, [o.p1, ...o.party1].join(', ')),
    shot(`With ${o.side2.toLowerCase()}’s side`, [o.p2, ...o.party2].join(', ')),
    shot('The whole wedding party', 'Both sides'),
    shot('Everyone (the big group photo)', 'All guests'),
    shot('Cutting the cake'),
    shot('First dance'),
    shot('Sunset portraits', both),
  ];
}


// ---------------------------------------------------------------- the coordinator's log

/** Something the day-of coordinator noted (a late supplier, a missing chair), ticked off when sorted. */
export const LogEntry = z.object({ id: z.string().max(40), at: z.string().max(40), text: z.string().max(300), done: z.boolean().default(false) });
export const CoordLog = z.object({ entries: z.array(LogEntry).max(200).default([]) });
export type CoordLog = z.infer<typeof CoordLog>;

// ---------------------------------------------------------------- the ideas board

/** A pinned idea: a photo (kept with the planning files) or just a note, under a category. */
export const Pin = z.object({ id: z.string().max(40), fileId: s(40), cat: z.string().max(40).default('Styling'), note: s(300), love: z.boolean().default(false) });
export type Pin = z.infer<typeof Pin>;
export const Ideas = z.object({
  pins: z.array(Pin).max(150).default([]),
  /** The wedding's colours, for vendors (florist, stylist, cake). */
  palette: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(8).default([]),
});
export type Ideas = z.infer<typeof Ideas>;
export const IDEA_CATEGORIES = ['Flowers', 'Attire', 'Hair and makeup', 'Styling', 'Cake', 'Stationery', 'Venue', 'Other'];

// ---------------------------------------------------------------- menus

/** A menu, course by course. */
export const Menu = z.object({
  id: s(40),
  name: s(80),
  /** Who it's for, as the guests write it ("vegan, dairy free"): guests are matched to it by these words. */
  suits: s(200),
  entree: s(200),
  main: s(200),
  dessert: s(200),
});
export type Menu = z.infer<typeof Menu>;
/** An event's menus: the set menu everyone has, the special ones, and the caterer's menus as files. */
export const Menus = z.object({
  set: Menu.default({}),
  special: z.array(Menu).max(20).default([]),
  files: z.array(z.object({ id: z.string().max(40), name: z.string().max(160) })).max(12).default([]),
});
export type Menus = z.infer<typeof Menus>;

/** The words a menu was marked with also appear in what the guest wrote ("no onion" on a "no onion" menu). */
const wordsMatch = (diet: string, suits: string) => {
  const d = diet.toLowerCase().replace(/-/g, ' ');
  return suits
    .toLowerCase()
    .replace(/-/g, ' ')
    .split(/[,;/]|\band\b/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2)
    .some((w) => d.includes(w));
};
const marks = (m: Pick<Menu, 'name' | 'suits'>) => safeFor(`${m.suits}, ${m.name}`);

/**
 * How a menu fits what a guest told you: their needs (vegan, gluten free, nut allergy…) and the ones the
 * menu isn't marked as safe for. A menu fits when nothing is missing. `menu` undefined: nothing is marked.
 */
export function menuFit(diet: string, menu: Pick<Menu, 'name' | 'suits'> | undefined): { needs: string[]; missing: string[] } {
  const needs = dietNeeds(diet);
  const safe = menu ? marks(menu) : new Set<string>();
  return { needs, missing: needs.filter((n) => !safe.has(n)) };
}

/**
 * The special menu that suits what a guest told you: one safe for every need they have (vegan and gluten
 * free needs a menu marked with both), the most specific first. A note with no kitchen heading ("no
 * onion") matches a menu marked with the same words. Undefined when no single menu covers them all.
 */
export function suggestMenu(diet: string, special: Menu[]): Menu | undefined {
  if (!diet.trim()) return undefined;
  const { needs } = menuFit(diet, undefined);
  if (!needs.length) return special.find((m) => wordsMatch(diet, m.suits));
  const fits = special.filter((m) => !menuFit(diet, m).missing.length);
  return fits.sort((a, b) => marks(a).size - marks(b).size)[0];
}

/** What a guest is given at one event: a special menu (by id; '' is the set menu) and any course changed just for them. */
export const MealChoice = z.object({ menu: s(40), entree: s(200), main: s(200), dessert: s(200) });
export type MealChoice = z.infer<typeof MealChoice>;
export const NO_MEAL: MealChoice = { menu: '', entree: '', main: '', dessert: '' };

/**
 * What the kitchen serves them, course by course: a course changed for them, else their menu's, else the
 * set menu's, so editing a menu reaches everyone given it. `menu` names it ("Set menu", "Vegan"), or
 * "Their own" when the courses were written for them.
 */
export function servedMeal(choice: MealChoice | undefined, menus: Menus | undefined) {
  const c = choice ?? NO_MEAL;
  const menu = c.menu ? menus?.special.find((m) => m.id === c.menu) : undefined;
  const set = menus?.set;
  const course = (k: 'entree' | 'main' | 'dessert') => c[k] || menu?.[k] || set?.[k] || '';
  const own = !menu && !!(c.entree || c.main || c.dessert);
  return { menu: menu?.name || (own ? 'Their own' : 'Set menu'), menuId: menu?.id ?? '', entree: course('entree'), main: course('main'), dessert: course('dessert') };
}

const needWord = (n: string) => (n === 'Nut allergy' ? 'nut free' : n === 'Seafood' ? 'seafood free' : n === 'Egg' ? 'egg free' : n.toLowerCase());

/**
 * Anything to check: a need their meal isn't marked safe for ("The set menu isn't marked nut free: check
 * with the caterer" for a serious one). '' when fine, or when their courses were written for them.
 * The set menu counts as safe for whatever it's marked with (Menus.set.suits).
 */
export function mealWarning(diet: string, choice: MealChoice | undefined, menus: Menus | undefined): string {
  const c = choice ?? NO_MEAL;
  const menu = c.menu ? menus?.special.find((m) => m.id === c.menu) : undefined;
  if (!menu && (c.entree || c.main || c.dessert)) return '';
  const { needs, missing } = menuFit(diet, menu ?? menus?.set);
  if (!needs.length || !missing.length) return '';
  return `${menu ? menu.name : 'The set menu'} isn’t marked ${missing.map(needWord).join(', ')}${isSerious(diet) ? ': check with the caterer' : ''}`;
}

export const PLANNER_DOCS = {
  'party-runsheet': PartyRunsheet,
  'day-checklist': DayChecklist,
  budget: Budget,
  vendors: Vendors,
  'party-setup': PartySetup,
  checklist: PlanChecklist,
  gifts: Gifts,
  shuttles: Shuttles,
  'seat-rules': SeatRules,
  'party-p1': PartySide,
  'party-p2': PartySide,
  'party-help': PartySide, // helpers (MC, ushers): their own to-dos and packing
  'event-checklist': EventChecklist,
  menus: Menus,
  'day-roles': DayRoles,
  shots: ShotList,
  ideas: Ideas,
  'coord-log': CoordLog,
  signage: Signage,
  ceremony: Ceremony,
} as const;
export type PlannerKind = keyof typeof PLANNER_DOCS;
