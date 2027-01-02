import { autoSeat, cleanCircles, dietCategories, zonedToUtc, localParts, type RulePerson, type SeatRules } from '@wp/shared';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { D1SmsStore } from '../../apps/api/src/db/smsStore';
import type { Env } from '../../apps/api/src/env';
import { createApp } from '../../apps/api/src/index';
import { ownedRows, runRetention } from '../../apps/api/src/lib/retention';
import { receiveEmail } from '../../apps/api/src/routes/inbox';
import { testD1 } from '../../apps/api/test/support/d1';
import { FakeProvider } from '../../apps/api/test/support/fakes';

/**
 * The stress run: randomised, realistic weddings (1,000 by default) pushed through the real API routes and app
 * logic on a real local database (Miniflare D1), with texting, email, card payments, Google Drive, OneDrive and
 * the AI assistant mocked. Every wedding is made from its own seeded random numbers, so any failure replays:
 *   STRESS_SEED=<seed> STRESS_ONLY=<wedding numbers> pnpm stress
 *
 * Checked on every wedding: no 5xx anywhere; what was written reads back; headcounts and dietary totals agree
 * on every page that shows them (overview, each event, events list, insights, guest list, seating, the
 * vendor's day-of brief and their couples list); guests can't reach other weddings; calendar files are valid.
 * Each route's speed is recorded and reported (p95), but only correctness fails the run.
 *
 * Settings (environment): STRESS_WEDDINGS (1000), STRESS_SEED, STRESS_BATCH (weddings per database, 20),
 * STRESS_PARALLEL (weddings at once per database, 4), STRESS_ONLY (comma-separated wedding numbers).
 */

const HERE = dirname(fileURLToPath(import.meta.url));
// Tonight's date in Sydney (e.g. 20261118) unless set: each night covers new weddings, and the seed in the
// report replays any failure.
const SEED = Number(process.env.STRESS_SEED || new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date()).replace(/-/g, '')) >>> 0;
const TOTAL = Number(process.env.STRESS_WEDDINGS ?? 1000);
const BATCH = Number(process.env.STRESS_BATCH ?? 20);
const PARALLEL = Number(process.env.STRESS_PARALLEL ?? 4);
const ONLY = (process.env.STRESS_ONLY ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map(Number);

const PLATFORM = 'platform@example.com';
const PASSCODE = 'stress-test-passcode';
const BASE = 'https://example.com';
const enc = new TextEncoder();

// ------------------------------------------------------------------------------------------------ random

/** mulberry32: small, fast, seeded. */
function rngOf(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof rngOf>;
const seedFor = (i: number) => (Math.imul(SEED ^ 0x9e3779b9, 2654435761) ^ Math.imul(i + 1, 40503)) >>> 0;

// ------------------------------------------------------------------------------------------------ names

const FIRST = [
  'Olivia', 'Jack', 'Charlotte', 'William', 'Amelia', 'Noah', 'Isla', 'Thomas', 'Mia', 'James', 'Ava', 'Lucas', 'Grace', 'Henry', 'Chloe',
  'Oliver', 'Matilda', 'Leo', 'Zoe', 'Hugo', 'Ruby', 'Archie', 'Harper', 'Lachlan', 'Sienna', 'Zoë', 'Siobhán', 'José', 'Renée', 'Ngọc',
  'Mạnh', 'Søren', 'Łukasz', 'Ana-María', 'Aroha', 'Tāne', 'Priya', 'Arjun', 'Mei', '李小龍', 'Wiremu', 'Fatima', 'Yusuf', 'Chiara', 'Björn',
  'Élodie', 'Inès', 'Kai', 'Ngaio', 'Darcy', 'Frankie', 'Te Aroha', 'Đức', 'Nikolaos', 'Saoirse',
];
const EMOJI = ['🌸', '🎉', '😀', '💍', '🦘'];
const LAST = [
  'Smith', 'Nguyen', 'Williams', 'Brown', 'Wilson', 'Taylor', 'Anderson', 'Martin', 'Kelly', 'Murphy', 'O’Brien', 'Ó Briain', 'García',
  'Müller', 'Kowalski', 'Tanaka', 'Ngata', 'Papadopoulos', 'van der Berg', 'MacDonald', 'Đặng', 'Singh', 'Al-Masri', 'Chen', 'Kim',
  'Fitzgerald', 'Rossi', 'Haddad', 'Walker', 'Okafor',
];
const COUPLE = ['Mia', 'Theo', 'Zoë 🌸', 'Siobhán', 'José', 'Ngọc Anh', 'Aroha', 'Priya', 'Sam', 'Alex', 'Jordan', '李', 'Renée', 'Kai', 'Björn', '💍 Frankie'];
const LONG_COUPLE = 'Maximiliana Alexandrina Theodora Wilhelmina Featherstonehaugh'.slice(0, 60);
/** Needs written the way guests write them. None contains another guest's first name, '.', or ';'. */
const NEEDS = ['Vegetarian', 'Vegan', 'Coeliac', 'Gluten free', 'Severe nut allergy', 'Shellfish allergy', 'No pork', 'Dairy free', 'Halal', 'Kosher', 'Pregnant, no soft cheese', 'Anaphylactic to peanuts', 'Low FODMAP'];
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const first = (s: string) => s.trim().split(/\s+/)[0] ?? s;

// ------------------------------------------------------------------------------------------------ time zones and dates

const ZONES = ['Australia/Sydney', 'Australia/Perth', 'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Lord_Howe', 'Pacific/Auckland', 'Europe/London'] as const;
/** Days where the clocks change (2027 and 2028) and a wall time that exists on them (twice, when the clocks go back). */
const DST: Record<string, { day: string; time: string }[]> = {
  'Australia/Sydney': [{ day: '2027-04-04', time: '02:30' }, { day: '2027-10-03', time: '15:00' }, { day: '2028-04-02', time: '02:30' }],
  'Australia/Adelaide': [{ day: '2027-04-04', time: '02:30' }, { day: '2027-10-03', time: '16:00' }],
  'Australia/Lord_Howe': [{ day: '2027-04-04', time: '01:45' }, { day: '2027-10-03', time: '15:00' }],
  'Pacific/Auckland': [{ day: '2027-04-04', time: '02:30' }, { day: '2027-09-26', time: '15:00' }],
  'Europe/London': [{ day: '2027-03-28', time: '15:00' }, { day: '2027-10-31', time: '01:30' }],
  'Australia/Perth': [{ day: '2027-04-04', time: '15:00' }],
  'Australia/Brisbane': [{ day: '2027-10-03', time: '15:00' }],
};
const ymdIn = (tz: string, d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// ------------------------------------------------------------------------------------------------ the model of one wedding

type Plan = 'basic' | 'essentials' | 'complete';
interface EvModel {
  key: string;
  id: string;
  version: number;
  name: string;
  local: string;
  startsAt: string;
  catered: boolean;
  hasSeating: boolean;
  venue: string;
  address: string;
  birthday: boolean;
}
interface Reply {
  attending: boolean | null;
  count: number;
}
interface House {
  n: number;
  people: string[];
  seats: number;
  phone: string | null;
  email: string;
  kids: boolean[];
  /** Event indexes (0 = the wedding). */
  invited: number[];
  id: string;
  token: string;
  personIds: string[];
  version: number;
  rsvp: Record<string, Reply>;
  diet: string[];
}
interface Wed {
  i: number;
  rng: Rng;
  name1: string;
  name2: string;
  email: string;
  tz: string;
  plan: Plan;
  isPublic: boolean;
  id: string;
  slug: string;
  cookie: string;
  ip: string;
  events: EvModel[];
  houses: House[];
  /** eventKey -> personId -> table name (the saved plan: who sits where). */
  seats: Record<string, Record<string, string>>;
  /** eventKey -> table id -> name. */
  tables: Record<string, Record<string, string>>;
  /** eventKey -> what guests were shown when it was published (personId -> table name), and its tables. */
  published: Record<string, { seats: Record<string, string>; tables: number }>;
  /** eventKey -> personId -> courses given to them. */
  meals: Record<string, Record<string, { e: string; m: string; d: string }>>;
  /** Each guest photo and the event it was sent from (its album). */
  photos: { id: string; bytes: Uint8Array; ev: string }[];
  vendor: { k: number; entryId: string; proposalId: string; total1: number; total2: number } | null;
  /** A vendor's private quote link key (step 12i), for the cross-wedding probe. */
  quoteKey?: string;
  /** A wedding party member's portal cookie (step 12j), for the cross-wedding probe. */
  partyCookie?: string;
  /** A helper's task-list key and the coordinator's key (step 12k), for the cross-wedding probe. */
  helperKey?: string;
  coordKey?: string;
  /** Setup's reply-by date (step 12d; '' for none), when it was saved. */
  rsvpClose?: string;
  /** The photo wall's code, a guest's album link and the planner calendar's key (step 12m), for the cross-wedding probe. */
  liveCode?: string;
  albumToken?: string;
  calKey?: string;
  /** Someone the couple shared the wedding with (step 12n): their sign-in, for the cross-wedding probe. */
  memberCookie?: string;
  /** A message ready to send from the couple's own phone (step 12o), for the cross-wedding probe. */
  phoneMsg?: string;
  /** The couple's own venue's name and whether they have a Home banner photo (step 12p), for the cross-wedding probe. */
  ownVenue?: string;
  banner?: boolean;
  /** The wedding's own email address and an email in it (step 12q), for the cross-wedding probe. */
  inboxAddr?: string;
  inboxMail?: string;
  done: boolean;
}

const evKeys = (w: Wed, h: House) => h.invited.map((x) => w.events[x]!.key);
const isInvited = (w: Wed, h: House, key: string) => evKeys(w, h).includes(key);
const placesOf = (h: House) => Math.max(1, h.seats, h.people.length);
const heldOf = (h: House) => Math.max(h.seats, h.people.length);
const answerOf = (w: Wed, h: House, key: string): boolean | null => (isInvited(w, h, key) ? (h.rsvp[key]?.attending ?? null) : null);
const comingN = (w: Wed, h: House, key: string) => (isInvited(w, h, key) && h.rsvp[key]?.attending === true ? Math.max(1, h.rsvp[key]!.count) : 0);
/** The people coming (by index): on a yes, the first N named. */
const namedComing = (w: Wed, h: House, key: string) => (comingN(w, h, key) ? h.people.map((_, i) => i).slice(0, Math.max(1, h.rsvp[key]!.count)) : []);
/** Can have a seat: invited, not a no, and (on a yes) among the first N. */
const seatable = (w: Wed, h: House, key: string, idx: number) =>
  isInvited(w, h, key) && h.rsvp[key]?.attending !== false && !(h.rsvp[key]?.attending === true && idx >= Math.max(1, h.rsvp[key]!.count));

/** After any reply: seats and meals the app frees (declined, not invited, beyond the number coming). */
function settle(w: Wed) {
  for (const e of w.events) {
    const seats = w.seats[e.key];
    for (const h of w.houses)
      h.personIds.forEach((pid, idx) => {
        if (seats && seats[pid] && !seatable(w, h, e.key, idx)) delete seats[pid];
        if (h.rsvp[e.key]?.attending === false) delete w.meals[e.key]?.[pid];
      });
  }
  // Declined everything they're invited to: dietary notes cleared.
  for (const h of w.houses) if (h.invited.length && evKeys(w, h).every((k) => h.rsvp[k]?.attending === false)) h.diet = h.people.map(() => '');
}

// ------------------------------------------------------------------------------------------------ calendar files

/** Everything wrong with a calendar file (RFC 5545: CRLF, folded lines of at most 75 octets, balanced blocks, UTC times, escaped text). */
function icsProblems(text: string): { problems: string[]; props: { name: string; params: string; value: string }[] } {
  const problems: string[] = [];
  if (!text.endsWith('\r\n')) problems.push('does not end with CRLF');
  if (/\r(?!\n)|(?<!\r)\n/.test(text)) problems.push('bare CR or LF');
  if (text.includes('�')) problems.push('a character was broken (U+FFFD)');
  const phys = text.replace(/\r\n$/, '').split('\r\n');
  for (const l of phys) {
    const n = enc.encode(l).length;
    if (n > 75) problems.push(`line of ${n} octets: ${l.slice(0, 30)}`);
  }
  const logical: string[] = [];
  for (const l of phys) {
    if (l.startsWith(' ') || l.startsWith('\t')) {
      if (!logical.length) problems.push('starts with a folded line');
      else logical[logical.length - 1] += l.slice(1);
    } else logical.push(l);
  }
  const props: { name: string; params: string; value: string }[] = [];
  const stack: string[] = [];
  for (const l of logical) {
    const m = /^([A-Z][A-Z0-9-]*)((?:;[^:]*)?):(.*)$/.exec(l);
    if (!m) {
      problems.push(`unreadable line: ${l.slice(0, 30)}`);
      continue;
    }
    const [, name, params, value] = m as unknown as [string, string, string, string];
    props.push({ name, params, value });
    if (name === 'BEGIN') stack.push(value);
    else if (name === 'END') {
      const open = stack.pop();
      if (open !== value) problems.push(`END:${value} closes ${open ?? 'nothing'}`);
    } else if (name === 'DTSTART' || name === 'DTEND' || name === 'DTSTAMP') {
      // A UTC time, a date, a time in a named zone (TZID, with its VTIMEZONE), or a zone's own rule start.
      const inZoneRule = ['STANDARD', 'DAYLIGHT'].includes(stack[stack.length - 1] ?? '');
      const ok =
        params === ';VALUE=DATE'
          ? /^\d{8}$/.test(value)
          : /^;TZID=[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(params) || (inZoneRule && params === '')
            ? /^\d{8}T\d{6}$/.test(value)
            : params === '' && /^\d{8}T\d{6}Z$/.test(value);
      if (!ok) problems.push(`${name}${params} is not a valid time: ${value}`);
    } else if (['SUMMARY', 'LOCATION', 'DESCRIPTION', 'X-WR-CALNAME'].includes(name)) {
      for (let i = 0; i < value.length; i++) {
        const ch = value[i]!;
        if (ch === '\\') {
          if (!'\\;,nN'.includes(value[i + 1] ?? '')) problems.push(`${name}: a bad escape`);
          i++;
        } else if (ch === ';' || ch === ',') {
          problems.push(`${name}: an unescaped "${ch}"`);
          break;
        }
      }
    }
  }
  if (stack.length) problems.push(`not closed: ${stack.join(', ')}`);
  if (logical[0] !== 'BEGIN:VCALENDAR' || logical[logical.length - 1] !== 'END:VCALENDAR') problems.push('not one VCALENDAR');
  return { problems, props };
}
const unescapeIcs = (v: string) => v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));

// ------------------------------------------------------------------------------------------------ results

interface Failure {
  wedding: number;
  check: string;
  detail: string;
}
interface ServerError {
  wedding: number;
  route: string;
  status: number;
  body: string;
  logged: string;
}
const lat = new Map<string, number[]>();
/** Miniflare's Node-to-workerd proxy losing track of a message: "AssertionError ... (message?.id === id)". */
const TRANSPORT = /message\?\.id === id/;
/** The local database bridge dropping (a direct database call, outside Batch.call). */
const BRIDGE = /fetch failed|other side closed|UND_ERR_SOCKET|ECONNRESET/;
let rerunBatches = 0;
/** Local databases made again because Miniflare's bridge dropped while making one. */
let reopened = 0;
const failures: Failure[] = [];
const serverErrors: ServerError[] = [];
let checks = 0;
const weddingResults = new Map<number, boolean>();
/** What the server logged (console.error) lately: shown beside a 5xx. */
const logged: string[] = [];

const p95 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] ?? 0;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * Plain ASCII for the job log and its annotations: anything else written as \u{…}. (Half an emoji, cut by a
 * slice, crashes the CI runner's own logging.)
 */
const ascii = (s: string) =>
  s
    .replace(/[’‘]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7e\n]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);

// ------------------------------------------------------------------------------------------------ one database, several weddings

interface Res {
  status: number;
  text: string;
  headers: Headers;
  json: <T>() => T;
}

class Batch {
  t!: Awaited<ReturnType<typeof testD1>>;
  env!: Env;
  provider = new FakeProvider();
  bucket = new Map<string, Uint8Array>();
  app = createApp((env) => ({ store: new D1SmsStore(env.DB, env.PUBLIC_BASE_URL), provider: this.provider, now: () => new Date(), uuid: () => crypto.randomUUID() }));
  ctx = { waitUntil: (p: Promise<unknown>) => void p.catch(() => undefined), passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
  ipN = 0;
  platform = '';
  vendors: { slug: string; email: string; name: string; category: string; cookie: string; id: string }[] = [];
  outbound: string[] = [];
  lat = new Map<string, number[]>();
  transport = false;

  ip() {
    const n = ++this.ipN;
    return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
  }

  async open(b: number) {
    // A fresh local database; if Miniflare's bridge drops while it's being made ("fetch failed / other side
    // closed", or its sync call answering the wrong message: the test's plumbing, before any wedding runs), it's
    // made again.
    for (let k = 0; ; k++) {
      try {
        this.t = await testD1();
        break;
      } catch (e) {
        const why = `${String(e)} ${String((e as { cause?: unknown })?.cause ?? '')}`;
        if (k >= 3 || !/fetch failed|other side closed|UND_ERR_SOCKET|ECONNRESET|message\?\.id === id/.test(why)) throw e;
        reopened++;
        await sleep(2000 * (k + 1));
      }
    }
    const bucket = this.bucket;
    this.env = {
      DB: this.t.db,
      PUBLIC_BASE_URL: BASE,
      SESSION_SECRET: `stress-secret-${b}-000000000000000000`,
      SUPER_ADMINS: PLATFORM,
      RESEND_API_KEY: 're_test_stress',
      EMAIL_FROM: 'The Yes List <hello@example.com>',
      GOOGLE_CLIENT_ID: 'google-id',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      MS_CLIENT_ID: 'ms-id',
      MS_CLIENT_SECRET: 'ms-secret',
      MEDIA: {
        put: async (k: string, v: Uint8Array | ArrayBuffer) => void bucket.set(k, v instanceof Uint8Array ? v : new Uint8Array(v)),
        get: async (k: string) => (bucket.has(k) ? { body: new Blob([bucket.get(k)!]).stream(), size: bucket.get(k)!.byteLength } : null),
        head: async (k: string) => (bucket.has(k) ? { size: bucket.get(k)!.byteLength } : null),
        delete: async (k: string | string[]) => void (Array.isArray(k) ? k : [k]).forEach((x) => bucket.delete(x)),
        list: async ({ prefix = '' }: { prefix?: string }) => ({ objects: [...bucket.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
      } as unknown as R2Bucket,
      STRIPE_SECRET_KEY: 'sk_test_stress_only',
      STRIPE_WEBHOOK_SECRET: 'whsec_stress_only',
      AI: { run: async () => ({ response: 'Start with the venue and the date, then the guest list.' }) },
    };
  }

  /** One request through the real app; a "busy, try again" (503) is retried as the pages do. */
  async call(w: number, label: string, method: string, path: string, o: { cookie?: string; ip?: string; body?: unknown; bytes?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Res> {
    const headers: Record<string, string> = { 'CF-Connecting-IP': o.ip ?? 'local', ...(o.cookie ? { cookie: o.cookie } : {}), ...o.headers };
    let body: BodyInit | undefined;
    if (o.bytes) body = o.bytes;
    else if (o.body !== undefined) {
      body = JSON.stringify(o.body);
      headers['content-type'] ??= 'application/json';
    } else if (method !== 'GET') headers['content-type'] ??= 'application/json';
    // A save carries one Idempotency-Key, sent again on each retry, as the pages do (YL-19).
    if (method !== 'GET' && !o.bytes) headers['Idempotency-Key'] ??= crypto.randomUUID();
    for (let attempt = 0; ; attempt++) {
      const t0 = performance.now();
      const r = await this.app.request(`/api${path}`, { method, headers, ...(body !== undefined ? { body } : {}) }, this.env, this.ctx);
      const text = await r.text();
      const ms = performance.now() - t0;
      if (r.status === 503 && attempt < 8) {
        await sleep(100 + attempt * 150);
        continue;
      }
      let arr = this.lat.get(label);
      if (!arr) this.lat.set(label, (arr = []));
      arr.push(ms);
      // The local database bridge itself breaking under load (Miniflare's proxy losing track of its messages):
      // the test's own plumbing, not the app. The whole batch is run again on a fresh database.
      if (r.status >= 500 && logged.slice(-3).some((l) => TRANSPORT.test(l))) this.transport = true;
      if (r.status >= 500) serverErrors.push({ wedding: w, route: label, status: r.status, body: text.slice(0, 300), logged: logged.slice(-2).join(' | ').slice(0, 300) });
      return {
        status: r.status,
        text,
        headers: r.headers,
        json: <T>() => {
          try {
            return JSON.parse(text) as T;
          } catch {
            throw new Error(`${label}: not JSON (${r.status}): ${text.slice(0, 120)}`);
          }
        },
      };
    }
  }

  async close() {
    await this.t.dispose();
  }
}

type Mail = { to: string[]; subject: string; reply_to?: string[]; text?: string };
/** Every email sent through the fake Resend (who to, the subject, Reply-To), for step 12q. */
const MAILS: Mail[] = [];

/** Fake outside services: Resend, Stripe, Google (sign-in and Drive), Microsoft (sign-in and OneDrive). Nothing leaves the machine. */
function fakeFetch(outbound: string[]) {
  const ok = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const jwt = (email: string) => `x.${btoa(JSON.stringify({ email })).replace(/=+$/, '')}.y`;
  return async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    outbound.push(`${method} ${url.split('?')[0]}`);
    if (url.startsWith('https://api.resend.com')) {
      try {
        const m = JSON.parse(String(init?.body ?? '{}')) as Mail;
        MAILS.push({ to: ([] as string[]).concat(m.to ?? []), subject: m.subject ?? '', reply_to: m.reply_to, text: m.text });
      } catch {
        /* not an email */
      }
      return ok({ id: crypto.randomUUID() });
    }
    if (url.startsWith('https://api.stripe.com')) return ok({ id: `cs_test_${crypto.randomUUID()}`, url: 'https://checkout.stripe.com/pay/test' });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return ok({ access_token: 'g-access', refresh_token: 'g-refresh', id_token: jwt('couple@example.com'), expires_in: 3600 });
    if (url.startsWith('https://www.googleapis.com/drive/v3/files') && method === 'GET') return ok({ files: [] });
    if (url.startsWith('https://www.googleapis.com/drive/v3/files')) return ok({ id: `folder-${crypto.randomUUID().slice(0, 8)}` });
    if (url.startsWith('https://www.googleapis.com/upload/drive')) return ok({ id: `file-${crypto.randomUUID().slice(0, 8)}` });
    if (url.startsWith('https://login.microsoftonline.com')) return ok({ access_token: 'm-access', refresh_token: 'm-refresh', expires_in: 3600 });
    if (url.startsWith('https://graph.microsoft.com/v1.0/me/drive/special/approot') && url.includes('createUploadSession')) return ok({ uploadUrl: 'https://upload.onedrive.example/session' });
    if (url.startsWith('https://graph.microsoft.com/v1.0/me/drive/special/approot')) return ok({}, 201);
    if (url.startsWith('https://graph.microsoft.com/v1.0/me')) return ok({ mail: 'couple@example.com' });
    if (url.startsWith('https://upload.onedrive.example')) return ok({ id: `od-${crypto.randomUUID().slice(0, 8)}` });
    if (url.startsWith('https://api.open-meteo.com')) return ok({});
    return ok({});
  };
}

// ------------------------------------------------------------------------------------------------ making a wedding

function generate(i: number): Wed {
  const rng = rngOf(seedFor(i));
  const r = rng.next();
  const people = r < 0.08 ? rng.int(2, 39) : r < 0.85 ? rng.int(40, 150) : r < 0.97 ? rng.int(151, 299) : rng.int(300, 500);
  const roll = rng.next();
  const plan: Plan = people <= 48 && roll < 0.3 ? 'basic' : roll < 0.45 ? 'essentials' : 'complete';
  const tz = rng.chance(0.4) ? 'Australia/Sydney' : rng.pick(ZONES);
  const name1 = rng.chance(0.05) ? LONG_COUPLE : rng.pick(COUPLE);
  let name2 = rng.pick(COUPLE);
  while (first(name2) === first(name1)) name2 = rng.pick(COUPLE);
  const w: Wed = {
    i, rng, name1, name2, email: `couple${i}@example.com`, tz, plan, isPublic: rng.chance(0.4), id: '', slug: '', cookie: '', ip: '',
    events: [], houses: [], seats: {}, tables: {}, published: {}, meals: {}, photos: [], vendor: null, done: false,
  };

  // When: yesterday, tomorrow, two years out, a weekend the clocks change, or any time in the next two years.
  const today = ymdIn(tz, new Date());
  const d = rng.next();
  const dst = DST[tz]!;
  let day: string;
  let time = rng.pick(['15:00', '16:30', '11:00', '17:45', '13:15']);
  if (d < 0.04) day = addDays(today, -1);
  else if (d < 0.08) day = addDays(today, 1);
  else if (d < 0.12) day = addDays(today, 730);
  else if (d < 0.32) {
    const x = rng.pick(dst);
    // The wedding on the day the clocks change, or the day before (the next event then crosses the change).
    if (rng.chance(0.5)) {
      day = x.day;
      time = x.time;
    } else day = addDays(x.day, -1);
  } else day = addDays(today, rng.int(20, 700));

  const nEvents = plan === 'basic' ? 1 : (() => {
    const e = rng.next();
    return e < 0.55 ? 1 : e < 0.8 ? 2 : e < 0.93 ? 3 : 4;
  })();
  const weddingSeating = plan !== 'basic' && rng.chance(0.75);
  w.events.push({
    key: 'wedding', id: '', version: 0, name: 'The wedding', local: `${day}T${time}`, startsAt: '', catered: true, hasSeating: weddingSeating,
    venue: rng.pick(['The Boathouse, Palm Beach', 'St Mary’s; then the Gardens', 'Glasshouse — Rooftop 🌿', 'Old Coach House, Kangaroo Valley']),
    address: rng.pick(['Lot 7, Old Coach Rd, Kangaroo Valley NSW 2577', '1 Harbour St, Sydney NSW 2000', '12 Rue de la Paix; Level 2, Perth WA 6000', '']),
    birthday: false,
  });
  const extras = [
    { name: `${first(name1)}’s 30th 🎂`, birthday: true, offset: rng.int(-40, 40), time: '19:00' },
    { name: 'Welcome drinks; sunset, canapés & a long, long table 🍸', birthday: false, offset: -1, time: '18:00' },
    { name: 'Recovery brunch', birthday: false, offset: 1, time: '10:30' },
    { name: 'Día dos — ceremonia y fiesta ✨ with a very long name to fill the line up', birthday: false, offset: 2, time: '12:00' },
  ];
  const chosen = extras.slice(0, nEvents - 1);
  if (chosen.length && rng.chance(0.3)) chosen.reverse();
  for (const x of chosen) {
    w.events.push({
      key: '', id: '', version: 0, name: x.name.slice(0, 80), local: `${addDays(day, x.offset)}T${x.time}`, startsAt: '', catered: rng.chance(0.6), hasSeating: rng.chance(0.5),
      venue: x.birthday ? 'Bar Luca, Surry Hills' : 'The Terrace', address: x.birthday ? '52 Riley St, Surry Hills NSW 2010' : '', birthday: x.birthday,
    });
  }
  // Sometimes only the birthday has a seating plan (the wedding's caterer must still see the wedding).
  if (plan !== 'basic' && w.events.some((e) => e.birthday) && rng.chance(0.3)) {
    w.events[0]!.hasSeating = false;
    for (const e of w.events) if (e.birthday) e.hasSeating = true;
  }
  if (plan === 'basic') for (const e of w.events) e.hasSeating = false;

  // Households: singles, couples, a named or unnamed plus-one, families with children, big households.
  const birthdayIdx = w.events.findIndex((e) => e.birthday);
  const mains = new Set<string>();
  const phones = new Set<string>();
  let total = 0;
  let n = 0;
  const personName = (fn: string, ln: string) => {
    const long = rng.chance(0.015);
    const emoji = rng.chance(0.02) ? `${rng.pick(EMOJI)} ` : '';
    const name = long ? `${fn} ${'Featherstonehaugh-Montgomery '.repeat(5)}${ln}`.slice(0, 118).trim() : `${emoji}${fn} ${ln}`;
    return name.replace(/\s+/g, ' ').trim();
  };
  while (total < people) {
    const t = rng.next();
    const size = t < 0.3 ? 1 : t < 0.65 ? 2 : t < 0.77 ? 1 : t < 0.9 ? rng.int(3, 6) : t < 0.92 ? rng.int(7, 12) : 3;
    const plusOne = t >= 0.65 && t < 0.77;
    const ln = rng.pick(LAST);
    const names = Array.from({ length: size }, () => personName(rng.pick(FIRST), ln));
    for (let k = 0; mains.has(norm(names[0]!)); k++) names[0] = personName(rng.pick(FIRST), `${rng.pick(LAST)}${k > 3 ? ` ${String.fromCharCode(65 + (k % 26))}.` : ''}`);
    // Each person's first name is their own in the household (a dietary note names them by it).
    const firsts = names.map((x) => first(x).toLowerCase());
    if (new Set(firsts).size !== firsts.length) continue;
    mains.add(norm(names[0]!));
    let phone: string | null = null;
    if (rng.chance(0.85)) {
      do phone = `04${String(rng.int(10_000_000, 99_999_999))}`;
      while (phones.has(phone));
      phones.add(phone);
    }
    const kids = names.map((_, k) => size >= 3 && size <= 6 && k >= 2 && rng.chance(0.8));
    let invited: number[] = [0];
    if (birthdayIdx > 0 && rng.chance(0.15)) invited = [birthdayIdx];
    else for (let e = 1; e < w.events.length; e++) if (rng.chance(w.events[e]!.birthday ? 0.4 : 0.6)) invited.push(e);
    w.houses.push({
      n: n++, people: names, seats: plusOne ? 2 : size, phone, email: rng.chance(0.2) ? `guest${i}-${n}@example.com` : '', kids, invited,
      id: '', token: '', personIds: [], version: 0, rsvp: {}, diet: names.map(() => ''),
    });
    total += Math.max(names.length, plusOne ? 2 : size);
    if (plan === 'basic' && total >= 46) break;
  }
  return w;
}

// ------------------------------------------------------------------------------------------------ running one wedding

type Check = (ok: boolean, name: string, detail?: () => string) => void;

async function runWedding(b: Batch, w: Wed, check: Check) {
  const { rng } = w;
  const call = (label: string, method: string, path: string, o: Parameters<Batch['call']>[4] = {}) => b.call(w.i, label, method, path, o);
  const admin = (label: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
    call(`${method} /a/w/:wid${label}`, method, `/a/w/${w.id}${path}`, { cookie: w.cookie, ...(body !== undefined ? { body } : {}), ...(headers ? { headers } : {}) });
  const must = async (r: Promise<Res> | Res, status: number, what: string) => {
    const res = await r;
    if (res.status !== status) throw new Error(`${what}: ${res.status} ${res.text.slice(0, 200)}`);
    return res;
  };

  // 1. Sign up from the front page, then the platform switches the plan on once paid.
  w.ip = b.ip();
  const su = await must(
    call('POST /a/signup', 'POST', '/a/signup', { ip: w.ip, body: { firstName: w.name1, partnerName: w.name2, email: w.email, passcode: PASSCODE, date: w.events[0]!.local.slice(0, 10), plan: w.plan === 'basic' ? 'free' : w.plan, marketing: false, website: '' } }),
    200,
    'sign up',
  );
  const sj = su.json<{ weddingId: string; weddings: { id: string; slug: string }[] }>();
  w.id = sj.weddingId;
  w.slug = sj.weddings.find((x) => x.id === w.id)!.slug;
  w.cookie = (su.headers.get('set-cookie') ?? '').split(';')[0]!;
  // Couples can't choose a time zone in the app yet (every sign-up is Sydney): set as the platform would.
  await b.t.db.prepare(`UPDATE wedding SET timezone = ? WHERE id = ?`).bind(w.tz, w.id).run();
  // Some pay by card (Stripe mocked): the card page opens; the plan is switched on below, as the webhook would.
  if (rng.chance(0.2)) {
    const pay = await call('POST /a/w/:wid/plan/checkout', 'POST', `/a/w/${w.id}/plan/checkout`, { cookie: w.cookie, body: { what: w.plan, textsAck: true } });
    check(pay.status === 200 && pay.json<{ url: string }>().url.startsWith('https://'), 'paying by card opens the card page', () => `${pay.status} ${pay.text.slice(0, 150)}`);
  }
  const included = w.plan === 'complete' ? 2 : 1;
  await must(call('PUT /a/super/plan', 'PUT', '/a/super/plan', { cookie: b.platform, body: { slug: w.slug, plan: w.plan, extraEvents: Math.max(0, w.events.length - included) } }), 200, 'plan');
  if (w.isPublic) await must(call('PUT /a/w/:wid/privacy', 'PUT', `/a/w/${w.id}/privacy`, { cookie: w.cookie, body: { private: false } }), 200, 'privacy');

  // 2. Events: the wedding's real time and place (in the wedding's own time zone), then the other events.
  const evs = (await must(admin('/events', 'GET', '/events'), 200, 'events')).json<{ events: { id: string; key: string; version: number }[] }>().events;
  const wed = w.events[0]!;
  wed.id = evs[0]!.id;
  wed.startsAt = zonedToUtc(wed.local, w.tz).toISOString();
  await must(
    admin('/events/:id', 'PUT', `/events/${wed.id}`, { startsAt: wed.startsAt, venue: wed.venue, address: wed.address, catered: true, hasSeating: wed.hasSeating }, { 'If-Match': String(evs[0]!.version) }),
    200,
    'wedding event',
  );
  for (const e of w.events.slice(1)) {
    e.startsAt = zonedToUtc(e.local, w.tz).toISOString();
    const r = await must(admin('/events', 'POST', '/events', { name: e.name, startsAt: e.startsAt, venue: e.venue, address: e.address, catered: e.catered, hasSeating: e.hasSeating }), 201, 'add event');
    e.key = r.json<{ added: string }>().added;
  }
  const listed = (await must(admin('/events', 'GET', '/events'), 200, 'events')).json<{ events: { id: string; key: string; name: string; startsAt: string; version: number; catered: boolean; hasSeating: boolean }[] }>().events;
  for (const e of w.events) {
    const got = listed.find((x) => x.key === e.key);
    check(!!got && got.name === e.name && got.startsAt === e.startsAt && got.catered === e.catered, 'events read back', () => `${e.key}: ${JSON.stringify(got)} vs ${e.name} ${e.startsAt}`);
    if (got) {
      e.id = got.id;
      e.version = got.version;
    }
    // The wall time survives the trip through UTC, across clock changes.
    const p = localParts(new Date(e.startsAt), w.tz);
    const back = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
    check(back === e.local, 'time zone round trip', () => `${w.tz} ${e.local} -> ${e.startsAt} -> ${back}`);
  }

  // 3. The guest list, imported in pieces; then the same rows again (nobody doubled).
  const rowOf = (h: House) => ({ people: h.people, seats: h.seats, ...(h.phone ? { phone: rng.chance(0.3) ? `${h.phone.slice(0, 4)} ${h.phone.slice(4, 7)} ${h.phone.slice(7)}` : h.phone } : {}), ...(h.email ? { email: h.email } : {}), invited: evKeys(w, h) });
  const late = w.houses.length > 6 ? w.houses.slice(-Math.min(5, Math.floor(w.houses.length / 10) + 1)) : [];
  const early = w.houses.slice(0, w.houses.length - late.length);
  for (let s = 0; s < early.length; ) {
    const size = rng.int(20, 220);
    const rows = early.slice(s, s + size);
    const r = await must(admin('/guests/import', 'POST', '/guests/import', { rows: rows.map(rowOf) }), 200, 'import');
    const j = r.json<{ added: number; skipped: unknown[]; problems: unknown[] }>();
    check(j.added === rows.length && j.problems.length === 0, 'import adds every row', () => `added ${j.added} of ${rows.length}, skipped ${JSON.stringify(j.skipped).slice(0, 200)}`);
    s += size;
  }
  if (early.length) {
    const again = early.filter(() => rng.chance(0.3)).slice(0, 150);
    if (again.length) {
      const j = (await must(admin('/guests/import', 'POST', '/guests/import', { rows: again.map(rowOf) }), 200, 're-import')).json<{ added: number; skipped: unknown[] }>();
      check(j.added === 0 && j.skipped.length === again.length, 're-import adds nobody', () => `added ${j.added}, skipped ${j.skipped.length} of ${again.length}`);
    }
  }
  // A row that can't be read: the whole file is refused, nobody added.
  const bad = await admin('/guests/import', 'POST', '/guests/import', { rows: [{ people: ['Not Added Anyone'] }, { people: ['Bad Mobile'], phone: '12345' }] });
  check(bad.status === 400, 'import with a bad mobile is refused', () => `${bad.status}`);
  // Late additions with two duplicates (the same name typed differently, and someone already on the list's mobile).
  if (late.length) {
    const dupName = early[0]!;
    const dupPhone = early.find((h) => h.phone);
    const rows = [...late.map(rowOf), { people: [`  ${dupName.people[0]!.toUpperCase()}  `] }, ...(dupPhone ? [{ people: ['Somebody Else Entirely'], phone: dupPhone.phone! }] : [])];
    const j = (await must(admin('/guests/import', 'POST', '/guests/import', { rows }), 200, 'late import')).json<{ added: number; skipped: unknown[] }>();
    check(j.added === late.length && j.skipped.length === rows.length - late.length, 'duplicates are skipped', () => `added ${j.added} (want ${late.length}), skipped ${j.skipped.length}`);
  }

  // 4. Read the list back: every name exactly as typed, the places held and the events.
  type GPerson = { id: string; idx: number; name: string; diet: string; tables: Record<string, string>; child: boolean };
  type GGuest = { id: string; seatsHeld: number; version: number; people: GPerson[]; invited: string[]; rsvp: Record<string, { attending: boolean | null; count: number }> };
  const guests = async () => (await must(admin('/guests', 'GET', '/guests'), 200, 'guest list')).json<{ guests: GGuest[]; links: Record<string, string> }>();
  {
    const g = await guests();
    const byMain = new Map(g.guests.map((x) => [x.people[0]?.name ?? '', x]));
    check(g.guests.length === w.houses.length, 'guest list has everyone once', () => `${g.guests.length} on the list, ${w.houses.length} imported`);
    for (const h of w.houses) {
      const x = byMain.get(h.people[0]!);
      if (!x) {
        check(false, 'imported guest reads back', () => `missing ${h.people[0]}`);
        continue;
      }
      h.id = x.id;
      h.version = x.version;
      h.token = new URL(g.links[x.id]!).searchParams.get('g') ?? '';
      h.personIds = [...x.people].sort((a, b) => a.idx - b.idx).map((p) => p.id);
      check(
        JSON.stringify(x.people.map((p) => p.name)) === JSON.stringify(h.people) && x.seatsHeld === heldOf(h) && [...x.invited].sort().join() === [...evKeys(w, h)].sort().join(),
        'imported guest reads back',
        () => `${JSON.stringify(x.people.map((p) => p.name))} held ${x.seatsHeld} ${x.invited} vs ${JSON.stringify(h.people)} ${heldOf(h)} ${evKeys(w, h)}`,
      );
    }
  }
  if (w.houses.some((h) => !h.id)) throw new Error('guests missing after import');

  // 5. Children marked on the family invitations.
  for (const h of w.houses.filter((x) => x.kids.some(Boolean))) {
    const r = await must(admin('/guests/:id', 'PATCH', `/guests/${h.id}`, { children: h.kids }, { 'If-Match': String(h.version) }), 200, 'children');
    h.version = r.json<{ guest: { version: number } }>().guest.version;
  }

  // 6. Replies from each guest's own link: yes or no per event, how many, dietary needs, a note. Then changes of mind.
  const reply = async (h: House, opts: { flip?: boolean; decline?: boolean } = {}) => {
    const events: Record<string, { attending: boolean }> = {};
    for (const k of evKeys(w, h)) {
      const was = h.rsvp[k]?.attending;
      const yes = opts.decline ? false : opts.flip && was !== undefined && was !== null ? (rng.chance(0.5) ? !was : was) : rng.chance(0.78);
      events[k] = { attending: yes };
    }
    if (rng.chance(0.05) && w.events.length > 1) {
      const other = w.events.find((e) => !isInvited(w, h, e.key));
      if (other) events[other.key] = { attending: true }; // not invited to it: ignored
    }
    const held = heldOf(h);
    const asked = rng.chance(0.1) ? held + 1 : rng.int(1, held);
    // Dietary needs: one note for the invitation, each part naming its person.
    let diet: string | undefined;
    let perPerson: string[] | undefined;
    if (rng.chance(0.85)) {
      perPerson = h.people.map(() => (rng.chance(0.18) ? rng.pick(NEEDS) : ''));
      diet = h.people.length === 1 ? perPerson[0]! : perPerson.map((d, k) => (d ? `${first(h.people[k]!)}: ${d}` : '')).filter(Boolean).join('; ');
    }
    const message = rng.chance(0.15) ? rng.pick(['Can’t wait! 🎉', 'So happy for you both, see you there', 'Ngā mihi — we’ll be there!', '']) : undefined;
    const r = await call('POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: h.token, events, count: asked, ...(diet !== undefined ? { diet } : {}), ...(message !== undefined ? { message } : {}) } });
    check(r.status === 200, 'a guest reply is saved', () => `${r.status} ${r.text.slice(0, 150)}`);
    if (r.status !== 200) return;
    const count = Math.max(1, Math.min(held, asked));
    for (const k of evKeys(w, h)) h.rsvp[k] = { attending: events[k]!.attending, count };
    if (perPerson) h.diet = perPerson;
    settle(w);
    const got = r.json<{ invitation: { rsvp: Record<string, { attending: boolean | null; count: number }>; people: { name: string; diet: string }[] } }>().invitation;
    check(
      evKeys(w, h).every((k) => got.rsvp[k]?.attending === h.rsvp[k]!.attending && got.rsvp[k]?.count === count),
      'a reply reads back',
      () => `${JSON.stringify(got.rsvp)} vs ${JSON.stringify(h.rsvp)}`,
    );
    check(JSON.stringify(got.people.map((p) => p.diet)) === JSON.stringify(h.diet), 'dietary needs go to the right person', () => `"${diet}" for ${JSON.stringify(h.people)} gave ${JSON.stringify(got.people.map((p) => p.diet))}`);
  };
  const waves = async <T>(xs: T[], size: number, fn: (x: T) => Promise<unknown>) => {
    for (let s = 0; s < xs.length; s += size) await Promise.all(xs.slice(s, s + size).map(fn));
  };
  const repliers = w.houses.filter(() => rng.chance(0.9));
  await waves(repliers, 10, (h) => reply(h));
  await waves(repliers.filter(() => rng.chance(0.15)), 10, (h) => reply(h, { flip: true }));

  // The couple records a few replies themselves (by phone, in person).
  for (const h of w.houses.filter((x) => !x.rsvp[evKeys(w, x)[0]!] && rng.chance(0.3)).slice(0, 5)) {
    const events = Object.fromEntries(evKeys(w, h).map((k) => [k, { attending: rng.chance(0.7) }]));
    const count = rng.int(1, heldOf(h));
    const r = await admin('/guests/:id/rsvp', 'PUT', `/guests/${h.id}/rsvp`, { events, count }, { 'If-Match': String(h.version) });
    check(r.status === 200, 'the couple records a reply', () => `${r.status} ${r.text.slice(0, 150)}`);
    if (r.status === 200) {
      for (const k of evKeys(w, h)) h.rsvp[k] = { attending: events[k]!.attending, count };
      h.version = r.json<{ guest: { version: number } }>().guest.version;
      settle(w);
    }
  }
  // Wrong links: refused, never a crash.
  check((await call('POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: 'x'.repeat(24), events: { wedding: { attending: true } } } })).status === 404, 'a made-up link is refused');
  check((await call('POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: w.houses[0]!.token, events: { 'not-an-event': { attending: true } } } })).status === 400, 'a reply to no event is refused');

  // 7. Meals: what the kitchen serves some of the people coming (and a no can't be given one).
  if (w.plan !== 'basic') {
    for (const e of w.events) {
      const people = w.houses.flatMap((h) => namedComing(w, h, e.key).map((idx) => ({ h, idx })));
      for (const { h, idx } of people.filter(() => rng.chance(0.12)).slice(0, 25)) {
        const meal = { e: rng.pick(['Burrata', 'Soup', '']), m: rng.pick(['Beef', 'Fish', 'Risotto (vegan)']), d: rng.pick(['Pavlova', 'Sorbet']) };
        const r = await admin('/people/:pid/meal', 'PUT', `/people/${h.personIds[idx]}/meal`, { event: e.key, menu: '', entree: meal.e, main: meal.m, dessert: meal.d });
        check(r.status === 200, 'a meal is saved', () => `${r.status} ${r.text.slice(0, 120)}`);
        if (r.status === 200) (w.meals[e.key] ??= {})[h.personIds[idx]!] = meal;
      }
      const no = w.houses.find((h) => isInvited(w, h, e.key) && h.rsvp[e.key]?.attending === false);
      if (no) check((await admin('/people/:pid/meal', 'PUT', `/people/${no.personIds[0]}/meal`, { event: e.key, menu: '', entree: '', main: 'Beef', dessert: '' })).status === 400, 'no meal for someone who said no');
    }
  }

  // 8. Seating: tables (some over capacity), everyone placed, people moved, a table with people on it removed, published.
  type SeatTable = { id: string; name: string; shape: 'round' | 'long' | 'square'; dir: 'h' | 'v'; len: number; x: number; y: number; seats: number };
  type SeatView = { version: number; event: { key: string; name: string }; tables: SeatTable[]; people: { id: string; tableId: string | null; coming: boolean }[]; couple: { id: string }[] };
  const seatView = async (key: string) => (await must(admin('/seating', 'GET', `/seating?event=${encodeURIComponent(key)}`), 200, 'seating')).json<SeatView>();
  for (const e of w.events.filter((x) => x.hasSeating)) {
    let v = await seatView(e.key);
    const pool = v.people.map((p) => p.id);
    const n = Math.max(1, Math.ceil(pool.length / 10) + rng.int(0, 1));
    const tables: SeatTable[] = Array.from({ length: n }, (_, k) => ({ id: crypto.randomUUID(), name: `Table ${k + 1}`, shape: rng.pick(['round', 'long', 'square'] as const), dir: 'h' as const, len: 30, x: 10 + (k % 5) * 18, y: Math.min(95, 10 + Math.floor(k / 5) * 15), seats: rng.int(8, 12) }));
    const seats: Record<string, string> = {};
    let k = 0;
    for (const pid of pool) {
      if (rng.chance(0.88)) seats[pid] = tables[Math.min(n - 1, Math.floor(k++ / 10))]!.id; // ten a table: some over capacity
    }
    if (v.couple.length && rng.chance(0.7)) for (const c of v.couple) seats[c.id] = tables[0]!.id;
    const save = async (tbls: typeof tables, s: Record<string, string | null>) => {
      const r = await admin('/seating', 'PUT', '/seating', { event: e.key, aspect: '4 / 3', tables: tbls, areas: [{ label: 'Dance floor', x: 40, y: 80, w: 20, h: 10 }], seats: s }, { 'If-Match': String(v.version) });
      check(r.status === 200, 'seating saves', () => `${r.status} ${r.text.slice(0, 150)}`);
      if (r.status === 200) v = r.json<SeatView>();
      return r.status === 200;
    };
    if (!(await save(tables, seats))) continue;
    const name = Object.fromEntries(tables.map((t) => [t.id, t.name]));
    w.tables[e.key] = { ...name };
    const ppl = new Set(pool);
    w.seats[e.key] = Object.fromEntries(Object.entries(seats).filter(([pid]) => ppl.has(pid)).map(([pid, tid]) => [pid, name[tid]!]));
    // Move a few people.
    const moved: Record<string, string | null> = {};
    for (const pid of Object.keys(w.seats[e.key]!).filter(() => rng.chance(0.08)).slice(0, 6)) {
      const t = rng.pick(tables);
      moved[pid] = t.id;
      w.seats[e.key]![pid] = t.name;
    }
    // Someone taken off their table.
    const off = Object.keys(w.seats[e.key]!)[0];
    if (off && rng.chance(0.5)) {
      moved[off] = null;
      delete w.seats[e.key]![off];
    }
    if (Object.keys(moved).length && !(await save(tables, moved))) continue;
    // A table removed with people still at it: they're no longer seated.
    if (tables.length > 1 && rng.chance(0.5)) {
      const gone = tables[tables.length - 1]!;
      const kept = tables.slice(0, -1);
      if (await save(kept, {})) {
        for (const [pid, t] of Object.entries(w.seats[e.key]!)) if (t === gone.name) delete w.seats[e.key]![pid];
        delete w.tables[e.key]![gone.id];
      }
    }
    // What the plan says now, person by person.
    const want = w.seats[e.key]!;
    const wrong = v.people.filter((p) => (p.tableId ? w.tables[e.key]![p.tableId] : undefined) !== want[p.id]);
    check(!wrong.length, 'seating reads back', () => `${wrong.length} people at the wrong table, e.g. ${JSON.stringify(wrong[0])} want ${want[wrong[0]!.id]}`);
    // Somebody who isn't in this wedding can't be seated in it.
    const r = await admin('/seating', 'PUT', '/seating', { event: e.key, aspect: '4 / 3', tables: v.tables.map(({ id, name, shape, dir, len, x, y, seats }) => ({ id, name, shape, dir, len, x, y, seats })), areas: [], seats: { [crypto.randomUUID()]: v.tables[0]?.id ?? null } }, { 'If-Match': String(v.version) });
    check(r.status === 400, 'a stranger can’t be seated', () => `${r.status}`);
    if (rng.chance(0.7)) {
      const p = await admin('/seating/publish', 'POST', '/seating/publish', { event: e.key }, { 'If-Match': String(v.version) });
      check(p.status === 200, 'seating publishes', () => `${p.status} ${p.text.slice(0, 120)}`);
      if (p.status === 200) {
        const shown: Record<string, string> = {};
        for (const h of w.houses) for (const idx of namedComing(w, h, e.key)) if (want[h.personIds[idx]!]) shown[h.personIds[idx]!] = want[h.personIds[idx]!]!;
        w.published[e.key] = { seats: shown, tables: Object.keys(w.tables[e.key]!).length };
      }
    }
  }

  // 9. Photos from guests' phones (some couples link their Google Drive or OneDrive too).
  if (rng.chance(0.3)) {
    if (w.plan !== 'basic' && rng.chance(0.35)) {
      const provider = rng.pick(['gdrive', 'onedrive'] as const);
      const c = await admin('/photo-links/connect', 'POST', '/photo-links/connect', { provider });
      check(c.status === 200, 'photo storage link starts', () => `${c.status} ${c.text.slice(0, 120)}`);
      if (c.status === 200) {
        const state = new URL(c.json<{ url: string }>().url).searchParams.get('state') ?? '';
        const cb = await call('GET /oauth/callback', 'GET', `/oauth/callback?code=abc&state=${state}`, { cookie: w.cookie });
        check(cb.status === 302 && (cb.headers.get('location') ?? '').includes(`linked=${provider}`), 'photo storage links', () => `${cb.status} ${cb.headers.get('location')} | ${logged.filter((l) => /^(link setup|photo link)/.test(l)).slice(-1)[0] ?? 'nothing logged'}`);
      }
    }
    for (const h of w.houses.filter(() => rng.chance(0.1)).slice(0, 5)) {
      for (let p = 0; p < rng.int(1, 3); p++) {
        const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...enc.encode(`${w.i}-${h.n}-${p}-`), ...Array.from({ length: rng.int(10, 200) }, () => rng.int(0, 255))]);
        const ev = w.events[h.invited[0]!]!;
        const r = await call('PUT /p/:slug/photos', 'PUT', `/p/${w.slug}/photos?g=${h.token}&event=${encodeURIComponent(ev.key)}`, { ip: b.ip(), bytes, headers: { 'content-type': 'image/jpeg', 'X-Photo-By': encodeURIComponent(h.people[0]!) } });
        check(r.status === 200, 'a guest photo is saved', () => `${r.status} ${r.text.slice(0, 120)}`);
        if (r.status === 200) w.photos.push({ id: r.json<{ id: string }>().id, bytes, ev: ev.key });
      }
    }
    const list = (await must(admin('/photos', 'GET', '/photos'), 200, 'photos')).json<{ items: { id: string; url: string }[] }>();
    check(list.items.length === w.photos.length, 'every photo is in the album', () => `${list.items.length} of ${w.photos.length}`);
    for (const ph of w.photos.slice(0, 2)) {
      const item = list.items.find((x) => x.id === ph.id);
      const r = item ? await call('GET /a/w/:wid/photos/:id', 'GET', item.url.replace(/^\/api/, ''), { cookie: w.cookie }) : null;
      check(!!r && r.status === 200 && r.text.length > 0, 'a photo opens', () => `${r?.status}`);
    }
  }

  // 10. Texts: a message to everyone coming, sent now (texting mocked), and a reminder for later.
  if (w.plan !== 'basic' && rng.chance(0.4)) {
    const s = (await must(admin('/settings', 'GET', '/settings'), 200, 'settings')).json<{ version: number }>();
    await must(admin('/settings', 'PUT', '/settings', { sender: '0400 000 999', adminMobile: '0412 000 777' }, { 'If-Match': String(s.version) }), 200, 'settings save');
    const id = (await must(admin('/texts', 'POST', '/texts', { name: 'Stress check', audience: { attending: 'wedding' }, body: rng.pick(['Hi {first}, see you soon!', 'Hi {first}, from {couple}: replies close {rsvp_by}.', 'Hi {first}! {partner1} & {partner2}']) }), 200, 'new text')).json<{ id: string }>().id;
    // A blank that can't be filled for each guest is refused when saved (it would never send).
    const blank = await admin('/texts', 'POST', '/texts', { name: 'Where', audience: { attending: 'wedding' }, body: `See you at ${rng.pick(['{venue}', '{date}', '{event}', '{arrive_by}', '{Venue}'])}!` });
    check(blank.status === 400, 'a text with a blank that can’t be filled is refused when saved', () => `${blank.status} ${blank.text.slice(0, 120)}`);
    const sent = await admin('/texts/:cid/send', 'POST', `/texts/${id}/send`, {});
    check(sent.status === 200, 'a text sends', () => `${sent.status} ${sent.text.slice(0, 150)}`);
    const want = w.houses.filter((h) => h.phone && comingN(w, h, 'wedding') > 0).length;
    const got = await b.t.db.prepare(`SELECT COUNT(*) AS n, COUNT(DISTINCT invitation_id) AS d FROM sms_out WHERE campaign_id = ?`).bind(id).first<{ n: number; d: number }>();
    check(got?.n === want && got?.d === want, 'a text goes to everyone coming, once', () => `${got?.n} texts (${got?.d} guests), want ${want}`);
    // Every placeholder filled in: no guest ever gets "Hi {first}".
    const raw = await b.t.db.prepare(`SELECT body FROM sms_out WHERE campaign_id = ? AND body LIKE '%{%'`).bind(id).all<{ body: string }>();
    check(!raw.results.some((x) => /\{[a-z]+\}/i.test(x.body)), 'a text never goes out with a placeholder left in', () => raw.results[0]?.body.slice(0, 120) ?? '');
    const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const rem = (await must(admin('/texts', 'POST', '/texts', { name: 'Last call', audience: { awaitingAny: true }, body: 'Hi {first}, please reply: {link}', dates: [at] }), 200, 'reminder')).json<{ id: string }>().id;
    const ov = (await must(admin('/overview', 'GET', '/overview'), 200, 'overview')).json<{ nextUp: { campaignId: string; sendAt: string }[] }>();
    check(ov.nextUp.some((x) => x.campaignId === rem && x.sendAt === at), 'a reminder is scheduled', () => JSON.stringify(ov.nextUp));
  }

  // 11. A vendor: the couple enquires, adds them to the planner, the vendor sends a fee proposal, the couple asks
  //     for changes, the vendor revises, the couple accepts (booked), and the vendor reads the day-of brief.
  if (w.plan !== 'basic' && rng.chance(0.55)) {
    const k = rng.int(0, b.vendors.length - 1);
    const v = b.vendors[k]!;
    const enq = await call('POST /directory/v/:slug/enquire', 'POST', `/directory/v/${v.slug}/enquire`, { ip: b.ip(), body: { name: w.name1, email: w.email, date: wed.local.slice(0, 10), guests: w.houses.length, message: 'We’d love a quote for our wedding, please.' } });
    check(enq.status === 200, 'an enquiry is sent', () => `${enq.status} ${enq.text.slice(0, 120)}`);
    const doc = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/vendors'), 200, 'vendors doc')).json<{ version: number; data: { list: unknown[] } }>();
    const entryId = `v${w.i}-${k}`;
    const entry = { id: entryId, name: v.name, category: v.category === 'caterer' ? 'Caterer' : 'Photographer', status: 'contacted', email: v.email, meals: 2, arrival: '14:00', shareSeating: v.category === 'caterer' };
    await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/vendors', { list: [...doc.data.list, entry] }, { 'If-Match': String(doc.version) }), 200, 'add vendor');
    const link = (await must(admin('/vendor-chat/invite/vendor', 'POST', '/vendor-chat/invite/vendor', { vendorId: entryId }), 200, 'invite vendor')).json<{ linked: boolean }>();
    check(link.linked, 'the vendor is linked to the couple');
    const lines1 = [{ what: 'The package', amount: rng.int(2, 12) * 500 }, { what: 'Travel, set-up; pack-down', amount: rng.int(1, 6) * 50 }];
    const total1 = lines1.reduce((a, l) => a + l.amount, 0);
    const pr = await must(call('POST /a/vendor/proposals', 'POST', '/a/vendor/proposals', { cookie: v.cookie, body: { to: { couple: w.id }, title: 'Your wedding', lines: lines1, deposit: 500, validUntil: '', note: 'Thanks for asking!' } }), 200, 'proposal');
    const p = pr.json<{ id: string; link: string }>();
    const token = p.link.split('/proposal/')[1]!;
    const ans = (body: unknown) => call('POST /directory/proposal/:token/answer', 'POST', `/directory/proposal/${token}/answer`, { ip: w.ip, body });
    check((await ans({ answer: 'changes', revision: 1, message: 'Could you do it for a little less?' })).status === 200, 'the couple asks for changes');
    const lines2 = [{ what: 'The package', amount: lines1[0]!.amount - 250 }, lines1[1]!];
    const total2 = lines2.reduce((a, l) => a + l.amount, 0);
    const rv = await call('POST /a/vendor/proposals/:id/revise', 'POST', `/a/vendor/proposals/${p.id}/revise`, { cookie: v.cookie, body: { title: 'Your wedding', lines: lines2, deposit: 500, validUntil: '', note: 'Revised as asked.' } });
    check(rv.status === 200 && rv.json<{ revision: number }>().revision === 2, 'the vendor revises', () => `${rv.status} ${rv.text.slice(0, 120)}`);
    check((await ans({ answer: 'accept', revision: 1 })).status === 409, 'an old revision can’t be accepted');
    const acc = await ans({ answer: 'accept', revision: 2 });
    check(acc.status === 200, 'the couple accepts', () => `${acc.status} ${acc.text.slice(0, 120)}`);
    const view = (await must(call('GET /directory/proposal/:token', 'GET', `/directory/proposal/${token}`, { ip: w.ip }), 200, 'proposal page')).json<{ status: string; total: number; versions: unknown[] }>();
    check(view.status === 'accepted' && view.total === total2 && view.versions.length === 1, 'the proposal reads back', () => JSON.stringify(view).slice(0, 200));
    const after = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/vendors'), 200, 'vendors doc')).json<{ data: { list: { id: string; status: string; accepted: string; quotes: { id: string; amount: number; before?: number }[] }[] } }>();
    const mine = after.data.list.find((x) => x.id === entryId);
    const q = mine?.quotes.find((x) => x.id === p.id);
    check(mine?.status === 'booked' && mine.accepted === p.id && q?.amount === total2 && q.before === total1, 'the planner has the vendor booked at the agreed price', () => JSON.stringify(mine).slice(0, 300));
    w.vendor = { k, entryId, proposalId: p.id, total1, total2 };
    // A proposal to the enquiry too, accepted: the enquiry is booked.
    if (rng.chance(0.3)) {
      const mineL = (await must(call('GET /a/vendor', 'GET', '/a/vendor', { cookie: v.cookie }), 200, 'vendor listing')).json<{ enquiries: { id: string; email: string }[] }>();
      const e = mineL.enquiries.find((x) => x.email === w.email);
      check(!!e, 'the vendor sees the enquiry');
      if (e) {
        const ep = (await must(call('POST /a/vendor/proposals', 'POST', '/a/vendor/proposals', { cookie: v.cookie, body: { to: { enquiry: e.id }, title: 'For your enquiry', lines: lines1, deposit: 0, validUntil: '', note: '' } }), 200, 'enquiry proposal')).json<{ link: string }>();
        const r = await call('POST /directory/proposal/:token/answer', 'POST', `/directory/proposal/${ep.link.split('/proposal/')[1]}/answer`, { ip: w.ip, body: { answer: 'decline' } });
        check(r.status === 200, 'an enquiry proposal can be declined', () => `${r.status}`);
      }
    }
  }

  // The planning assistant (the AI mocked).
  if (w.plan !== 'basic' && rng.chance(0.1)) {
    const ask = await admin('/planner/ask', 'POST', '/planner/ask', { question: 'What should we book first?' });
    check(ask.status === 200 && !!ask.json<{ answer: string }>().answer, 'the planning assistant answers', () => `${ask.status} ${ask.text.slice(0, 120)}`);
  }

  // 12. Late changes, after the seating, meals and vendor are set: a few say no, change how many, change their needs.
  await waves(w.houses.filter((h) => Object.keys(h.rsvp).length && rng.chance(0.08)), 10, (h) => reply(h, rng.chance(0.4) ? { decline: true } : { flip: true }));

  // 12b. Guests removed (by mistake, or for good) and put back: their link stops working while removed, their
  //      seats are freed, and every count below leaves them out (or counts them again once restored).
  if (w.houses.length > 4 && rng.chance(0.5)) {
    const gone = w.houses.filter((h) => h.id && rng.chance(0.05)).slice(0, 4);
    for (const h of gone) {
      const r = await admin('/guests/:id', 'DELETE', `/guests/${h.id}`);
      check(r.status === 200, 'a guest is removed', () => `${r.status} ${r.text.slice(0, 120)}`);
      if (r.status !== 200) continue;
      for (const e of w.events) for (const pid of h.personIds) delete w.seats[e.key]?.[pid];
      const ev = w.events[h.invited[0]!]!;
      const after = await call('POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: h.token, events: { [ev.key]: { attending: true } }, count: 1 } });
      check(after.status === 404, 'a removed guest’s link no longer replies', () => `${after.status} ${after.text.slice(0, 120)}`);
      check((await admin('/guests/:id', 'DELETE', `/guests/${h.id}`)).status === 404, 'removing twice is a clean not-found');
      if (rng.chance(0.5)) {
        const back = await admin('/guests/:id/restore', 'POST', `/guests/${h.id}/restore`, {});
        check(back.status === 200, 'a removed guest is put back', () => `${back.status} ${back.text.slice(0, 120)}`);
        if (back.status === 200) {
          h.version = back.json<{ guest: { version: number } }>().guest.version;
          check((await admin('/guests/:id/restore', 'POST', `/guests/${h.id}/restore`, {})).status === 404, 'putting back twice is a clean not-found');
          continue;
        }
      }
      // Gone for good: out of the model (and out of what guests and the caterer see on the published plan).
      w.houses.splice(w.houses.indexOf(h), 1);
      for (const e of w.events) for (const pid of h.personIds) delete w.published[e.key]?.seats[pid];
    }
    check((await admin('/guests/:id/restore', 'POST', `/guests/${crypto.randomUUID()}/restore`, {})).status === 404, 'restoring a stranger is a clean not-found');
  }

  // 12c. Seating rules and auto-seat (as the Seating page's Auto-seat button): a few people kept apart and a pair
  //      kept together, then auto-seat fills the empty seats. The rules read back as saved; auto-seat never puts
  //      anyone at a full table, beside someone they're kept apart from, or in a seat when they aren't coming; it
  //      never moves anyone already seated; and every seat it gave reads back.
  const ruled = w.events.find((e) => e.hasSeating && Object.keys(w.tables[e.key] ?? {}).length);
  if (ruled && rng.chance(0.6)) {
    const key = ruled.key;
    type RV = { version: number; tables: { id: string; name: string; shape: 'round' | 'long' | 'square'; dir: 'h' | 'v'; len: number; x: number; y: number; seats: number }[]; people: (RulePerson & { tableId: string | null })[]; couple: (RulePerson & { tableId: string | null })[] };
    const view = async () => (await must(admin('/seating', 'GET', `/seating?event=${encodeURIComponent(key)}`), 200, 'seating')).json<RV>();
    let v = await view();
    const yes = v.people.filter((p) => p.coming);
    const pairOf = () => {
      const a = rng.pick(yes);
      const b2 = rng.pick(yes);
      return a && b2 && a.invitationId !== b2.invitationId ? { a: a.id, b: b2.id } : null;
    };
    const pairs: SeatRules['pairs'] = [];
    if (yes.length > 3) {
      for (let k = 0; k < rng.int(1, 3); k++) {
        const p = pairOf();
        if (p) pairs.push({ ...p, kind: 'apart' });
      }
      const t = pairOf();
      if (t && rng.chance(0.6)) pairs.push({ ...t, kind: 'together' });
    }
    const rules: SeatRules = { presets: { invite: true, groups: rng.chance(0.8), head: true, fill: rng.chance(0.7), circles: true, family: true, colleagues: true }, pairs, sides: rng.pick(['', 'mix', 'keep'] as const) };
    const doc = (await must(admin('/planner/doc/seat-rules/:ev', 'GET', `/planner/doc/seat-rules/${encodeURIComponent(key)}`), 200, 'seat rules')).json<{ version: number }>();
    const saved = await admin('/planner/doc/seat-rules/:ev', 'PUT', `/planner/doc/seat-rules/${encodeURIComponent(key)}`, rules, { 'If-Match': String(doc.version) });
    check(saved.status === 200, 'seating rules save', () => `${saved.status} ${saved.text.slice(0, 150)}`);
    const back = (await must(admin('/planner/doc/seat-rules/:ev', 'GET', `/planner/doc/seat-rules/${encodeURIComponent(key)}`), 200, 'seat rules')).json<{ data: SeatRules }>();
    check(JSON.stringify(back.data.pairs) === JSON.stringify(pairs) && back.data.sides === rules.sides, 'seating rules read back', () => JSON.stringify(back.data).slice(0, 200));
    // Auto-seat, the way the Seating page runs it: the couple and the guests, anyone already seated counted in.
    const everyone = [...v.couple, ...v.people].map((p) => ({ ...p, coming: p.coming || !!p.tableId }));
    const before = Object.fromEntries(everyone.map((p) => [p.id, p.tableId]));
    const res = autoSeat(everyone, v.tables, before, rules);
    const given = Object.fromEntries(Object.entries(res.seats).filter(([id, t]) => t && !before[id])) as Record<string, string>;
    const moved = Object.entries(res.seats).filter(([id, t]) => before[id] && t !== before[id]);
    check(!moved.length, 'auto-seat never moves anyone already seated', () => JSON.stringify(moved.slice(0, 3)));
    const notComing = Object.keys(given).filter((id) => !everyone.find((p) => p.id === id)?.coming);
    check(!notComing.length, 'auto-seat only seats people coming', () => notComing.slice(0, 3).join(', '));
    const tableOf = (id: string) => res.seats[id] ?? null;
    const clash = pairs.filter((r) => r.kind === 'apart' && tableOf(r.a) && tableOf(r.a) === tableOf(r.b) && (given[r.a] || given[r.b]));
    check(!clash.length, 'auto-seat never seats people kept apart together', () => JSON.stringify(clash));
    for (const t of v.tables) {
      const added = Object.values(given).filter((x) => x === t.id).length;
      const filled = Object.values(res.seats).filter((x) => x === t.id).length;
      check(!added || filled <= t.seats, 'auto-seat never fills a table past its seats', () => `${t.name}: ${filled} at ${t.seats} seats (${added} added)`);
    }
    if (Object.keys(given).length) {
      const r = await admin('/seating', 'PUT', '/seating', { event: key, aspect: '4 / 3', tables: v.tables.map(({ id, name, shape, dir, len, x, y, seats }) => ({ id, name, shape, dir, len, x, y, seats })), areas: [], seats: given }, { 'If-Match': String(v.version) });
      check(r.status === 200, 'the auto-seated plan saves', () => `${r.status} ${r.text.slice(0, 150)}`);
      if (r.status === 200) {
        const names = Object.fromEntries(v.tables.map((t) => [t.id, t.name]));
        const ppl = new Set(v.people.map((p) => p.id));
        for (const [id, t] of Object.entries(given)) if (ppl.has(id)) w.seats[key]![id] = names[t]!;
        v = await view();
        const wrong = [...v.couple, ...v.people].filter((p) => given[p.id] && p.tableId !== given[p.id]);
        check(!wrong.length, 'auto-seat’s seats read back', () => `${wrong.length} not where auto-seat put them`);
      }
    }
  }

  // 12d. Setup: the names edited, a design picked, the couple's own wording, and the reply-by date (already past,
  //      today, later, or none). The guest's own page shows them, with the reply-by date filled in. After the
  //      closing day a guest can't change a reply online (a first, late reply still counts) and the couple can
  //      still record one; on the closing day itself replies are still open.
  if (rng.chance(0.5)) {
    const pg = (await must(admin('/pages', 'GET', '/pages'), 200, 'pages')).json<{ version: number; theme: string }>();
    const today = ymdIn(w.tz, new Date());
    const closeKind = rng.pick(['past', 'today', 'later', ''] as const);
    const close = closeKind === 'past' ? addDays(today, -rng.int(1, 30)) : closeKind === 'today' ? today : closeKind === 'later' ? addDays(today, rng.int(1, 200)) : '';
    const theme = rng.pick(['gallery', 'vineyard', 'arch', 'coastal', pg.theme]);
    let renamed: string | null = null;
    if (rng.chance(0.3)) {
      renamed = rng.pick(['Mary-Kate O’Brien', 'Zoë Ngata', 'Jean-Luc Moreau', 'Ali']);
      if (first(renamed) === first(w.name1)) renamed = null;
    }
    const own: Record<string, string> = rng.chance(0.4) ? { 'inv.5fb81f2d': 'Saturday — our day, at last 💍; bring a jumper' } : {};
    const put = await admin('/pages', 'PUT', '/pages', { theme, invitation: { rsvpClose: close, rsvpEmail: 'replies@example.com' }, texts: own, ...(renamed ? { names: { name1: w.name1, name2: renamed, monogram: '' } } : {}) }, { 'If-Match': String(pg.version) });
    check(put.status === 200, 'Setup saves', () => `${put.status} ${put.text.slice(0, 150)}`);
    if (put.status === 200) {
      if (renamed) w.name2 = renamed;
      w.rsvpClose = close;
      const h = w.houses.find((x) => x.invited.includes(0)) ?? w.houses[0]!;
      const page = await call('GET /p/:slug/invite', 'GET', `/p/${w.slug}/invite?g=${h.token}&preview=1`, { ip: b.ip() });
      const j = page.status === 200 ? page.json<{ wedding: { name1: string; name2: string; theme: string }; content: { rsvpClose?: string }; texts: Record<string, string> }>() : null;
      check(!!j && j.wedding.name2 === w.name2 && j.wedding.theme === theme && (j.content.rsvpClose ?? '') === close, 'Setup shows on the guest’s page', () => `${page.status} ${JSON.stringify(j?.wedding)} close ${j?.content.rsvpClose} want ${w.name2} ${theme} ${close}`);
      if (j && h.invited.includes(0)) {
        const day = close ? new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${close}T12:00:00Z`)) : '[RSVP date]';
        check(j.texts['inv.ddbb7763'] === day, 'the reply-by date is filled in for guests', () => `"${j.texts['inv.ddbb7763']}" want "${day}"`);
        const wd = new Date(w.events[0]!.startsAt);
        const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: w.tz, ...o }).format(wd);
        const want = own['inv.5fb81f2d'] ?? `${f({ weekday: 'long' })} ${f({ day: 'numeric' })} ${f({ month: 'long' })} ${f({ year: 'numeric' })}`;
        check(j.texts['inv.5fb81f2d'] === want, 'the couple’s own wording (or the date) shows', () => `"${j.texts['inv.5fb81f2d']}" want "${want}"`);
      }
      // Replies after the closing day.
      const replied = w.houses.find((x) => evKeys(w, x).some((k) => x.rsvp[k]?.attending != null));
      const fresh = w.houses.find((x) => x.invited.length && !evKeys(w, x).some((k) => x.rsvp[k]?.attending != null));
      if (closeKind === 'past') {
        if (replied) {
          const k = evKeys(w, replied)[0]!;
          const r = await call('POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: replied.token, events: { [k]: { attending: !replied.rsvp[k]?.attending } }, count: 1 } });
          check(r.status === 403 && r.text.includes('closed'), 'after the closing day a reply can’t be changed online', () => `${r.status} ${r.text.slice(0, 150)}`);
          // The couple can still record it (by phone, in person).
          const cur = (await guests()).guests.find((x) => x.id === replied.id);
          if (cur) {
            const events = Object.fromEntries(evKeys(w, replied).map((key) => [key, { attending: rng.chance(0.6) }]));
            const count = rng.int(1, heldOf(replied));
            const rr = await admin('/guests/:id/rsvp', 'PUT', `/guests/${replied.id}/rsvp`, { events, count }, { 'If-Match': String(cur.version) });
            check(rr.status === 200, 'after the closing day the couple can still record a reply', () => `${rr.status} ${rr.text.slice(0, 150)}`);
            if (rr.status === 200) {
              for (const key of evKeys(w, replied)) replied.rsvp[key] = { attending: events[key]!.attending, count };
              replied.version = rr.json<{ guest: { version: number } }>().guest.version;
              settle(w);
            }
          }
        }
        if (fresh) await reply(fresh); // a first, late reply still counts (reply() checks it's saved)
      } else if (closeKind === 'today' || closeKind === 'later') {
        if (replied) await reply(replied, { flip: true }); // still open (reply() checks it's saved)
      }
    }
  }

  // 12e. The wedding party: roles given from the guest list (one taken away again), Who's who on the invitation
  //      (when switched on). Roles are the wedding's only: another event's seating (a birthday) never shows them.
  if (w.plan !== 'basic' && rng.chance(0.5)) {
    const party = (await must(admin('/planner/party', 'GET', '/planner/party'), 200, 'party')).json<{ roles: { role: string }[] }>();
    const wedHouses = w.houses.filter((h) => h.invited.includes(0));
    const picks = wedHouses.filter(() => rng.chance(0.1)).slice(0, rng.int(1, 8));
    const given = new Map<string, { name: string; role: string }>();
    for (const h of picks) {
      const idx = rng.int(0, h.people.length - 1);
      const role = rng.chance(0.9) ? rng.pick(party.roles).role : 'Ring bearer’s helper 🐶';
      const r = await admin('/planner/people/:pid/role', 'PUT', `/planner/people/${h.personIds[idx]}/role`, { role });
      check(r.status === 200, 'a wedding party role saves', () => `${r.status} ${r.text.slice(0, 120)}`);
      if (r.status === 200) given.set(h.personIds[idx]!, { name: h.people[idx]!, role });
    }
    // Someone given a role by mistake: taken away again.
    const undo = [...given.keys()][0];
    if (undo && rng.chance(0.3)) {
      const r = await admin('/planner/people/:pid/role', 'PUT', `/planner/people/${undo}/role`, { role: '' });
      check(r.status === 200, 'a wedding party role is taken away', () => `${r.status}`);
      if (r.status === 200) given.delete(undo);
    }
    // A role for someone from another wedding: refused.
    check((await admin('/planner/people/:pid/role', 'PUT', `/planner/people/${crypto.randomUUID()}/role`, { role: 'Bridesmaid' })).status === 404, 'no role for a stranger');
    const members = (await must(admin('/planner/party', 'GET', '/planner/party'), 200, 'party')).json<{ members: { personId: string; role: string }[] }>().members;
    check(members.length === given.size && members.every((m) => given.get(m.personId)?.role === m.role), 'the wedding party reads back', () => `${JSON.stringify(members).slice(0, 200)} want ${given.size}`);
    const show = rng.chance(0.7);
    const sd = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/party-setup'), 200, 'party setup')).json<{ version: number; data: Record<string, unknown> }>();
    await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/party-setup', { ...sd.data, showOnInvite: show }, { 'If-Match': String(sd.version) }), 200, 'party setup save');
    const guest = rng.pick(wedHouses);
    if (guest) {
      const page = await call('GET /p/:slug/invite', 'GET', `/p/${w.slug}/invite?g=${guest.token}&preview=1`, { ip: b.ip() });
      const j = page.status === 200 ? page.json<{ party: { people: { name: string; role: string }[] } | null; invitation: { party: boolean } }>() : null;
      const want = [...given.values()].map((x) => `${x.name}|${x.role}`).sort();
      const got = (j?.party?.people ?? []).map((x) => `${x.name}|${x.role}`).sort();
      check(!!j && JSON.stringify(got) === JSON.stringify(show ? want : []), 'Who’s who on the invitation', () => `${JSON.stringify(got).slice(0, 200)} want ${JSON.stringify(show ? want : []).slice(0, 200)}`);
      check(!!j && j.invitation.party === guest.personIds.some((pid) => given.has(pid)), 'a party member’s own page knows they’re in the party', () => `${j?.invitation.party}`);
    }
    for (const e of w.events.filter((x) => x.hasSeating)) {
      const sv = (await must(admin('/seating', 'GET', `/seating?event=${encodeURIComponent(e.key)}`), 200, 'seating')).json<{ people: { id: string; role: string }[] }>();
      const roled = sv.people.filter((p) => p.role);
      if (e.key === w.events[0]!.key) check(roled.every((p) => given.get(p.id)?.role === p.role), 'the wedding’s seating shows the party’s roles', () => JSON.stringify(roled.slice(0, 3)));
      else check(!roled.length, 'another event’s seating never shows wedding party roles', () => `${e.name}: ${JSON.stringify(roled.slice(0, 3))}`);
    }
  }

  // 12f. The budget, the booked suppliers and the checklist. The budget reads back exactly as saved (amounts to
  //      the cent); a save from a stale copy is "Changed elsewhere" (never a crash, never lost); the same save
  //      sent twice is a success. A celebrant booked under any of the names couples give the category ticks
  //      "Book the celebrant" (and only what's booked: "Book the florist" stays to do unless a florist is).
  //      A free plan can open the budget but can't save it.
  if (rng.chance(0.6)) {
    type Doc<T> = { version: number; data: T };
    const bud = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/budget'), 200, 'budget')).json<Doc<{ lines: unknown[] }>>();
    const cats = ['Venue', 'Catering', 'Photography', 'Flowers', 'Attire', 'Music', 'Stationery', 'Other'];
    const lines = Array.from({ length: rng.int(1, 30) }, (_, k) => {
      const estimate = rng.int(0, 2_000_000) / 100;
      const paid = rng.chance(0.4) ? rng.int(0, Math.round(estimate * 100)) / 100 : 0;
      return {
        category: rng.pick(cats), item: `${rng.pick(['Deposit', 'Balance', 'Hire', 'Extras — late night', 'Grazing table 🧀'])} ${k + 1}`,
        estimate, quote: rng.chance(0.5) ? estimate : 0, paid, due: rng.chance(0.5) ? addDays(ymdIn(w.tz, new Date()), rng.int(-30, 300)) : '',
        vendor: rng.chance(0.3) ? rng.pick(['Harbour Lights Band', 'J. Ng Photography', 'The Terrace Kitchen']) : '', note: '', payer: rng.chance(0.2) ? 'Her parents' : '', perHead: 0,
      };
    });
    const body = { total: rng.int(0, 120_000), guests: 0, lines, split: {} };
    const saved = await admin('/planner/doc/:kind', 'PUT', '/planner/doc/budget', body, { 'If-Match': String(bud.version) });
    // One plan: every wedding saves its budget (nothing is behind a plan).
    {
      check(saved.status === 200, 'the budget saves', () => `${saved.status} ${saved.text.slice(0, 160)}`);
      const back = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/budget'), 200, 'budget')).json<Doc<{ total: number; lines: typeof lines }>>();
      const sum = (xs: typeof lines, k: 'estimate' | 'paid') => Math.round(xs.reduce((a, l) => a + l[k], 0) * 100);
      check(back.data.lines.length === lines.length && sum(back.data.lines, 'paid') === sum(lines, 'paid') && sum(back.data.lines, 'estimate') === sum(lines, 'estimate') && back.data.total === body.total, 'the budget reads back to the cent', () => `${back.data.lines.length}/${lines.length} lines, paid ${sum(back.data.lines, 'paid')} vs ${sum(lines, 'paid')}`);
      // The same save again (a retry after a dropped connection): fine. From the copy before: Changed elsewhere.
      const retry = await admin('/planner/doc/:kind', 'PUT', '/planner/doc/budget', body, { 'If-Match': String(bud.version) });
      check(retry.status === 200, 'a budget save sent twice is a success', () => `${retry.status} ${retry.text.slice(0, 120)}`);
      const stale = await admin('/planner/doc/:kind', 'PUT', '/planner/doc/budget', { ...body, total: body.total + 1 }, { 'If-Match': String(bud.version) });
      check(stale.status === 409, 'a budget save from a stale copy is Changed elsewhere', () => `${stale.status} ${stale.text.slice(0, 120)}`);

      // The checklist with two "Book the…" items, then a celebrant booked (and sometimes a florist).
      const cl = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/checklist'), 200, 'checklist')).json<Doc<{ tasks: { id: string; text: string; done: boolean }[]; helpers: unknown[] }>>();
      const mine = [
        { id: `st-cel-${w.i}`, text: 'Book the celebrant', before: 400, done: false, status: 'todo' },
        { id: `st-flo-${w.i}`, text: 'Book the florist', before: 240, done: false, status: 'todo' },
      ];
      const keep = cl.data.tasks.filter((t) => !/^book the (celebrant|florist)\b/i.test(t.text));
      await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/checklist', { ...cl.data, tasks: [...keep, ...mine] }, { 'If-Match': String(cl.version) }), 200, 'checklist save');
      const vd = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/vendors'), 200, 'vendors doc')).json<Doc<{ list: { category: string; status: string; name: string }[] }>>();
      const florist = rng.chance(0.4);
      const add = [
        { id: `st-c${w.i}`, name: rng.pick(['Ruth Okafor', 'Celebrations by Jo', 'M. Tran JP']), category: rng.pick(['Celebrant', 'Celebrant & MC', 'Officiant', 'JP / celebrant', 'Ceremony — celebrant']), status: 'booked' },
        ...(florist ? [{ id: `st-f${w.i}`, name: 'Petal & Stem', category: rng.pick(['Florist', 'Flowers', 'Florals & styling']), status: 'booked' }] : []),
      ];
      await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/vendors', { list: [...vd.data.list, ...add] }, { 'If-Match': String(vd.version) }), 200, 'vendors booked');
      const after = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/checklist'), 200, 'checklist')).json<Doc<{ tasks: { id: string; done: boolean; status: string }[] }>>();
      const cel = after.data.tasks.find((t) => t.id === mine[0]!.id);
      const flo = after.data.tasks.find((t) => t.id === mine[1]!.id);
      check(!!cel?.done && cel.status === 'done', 'a booked celebrant ticks “Book the celebrant”', () => `${add[0]!.category}: ${JSON.stringify(cel)}`);
      // Anything that could count as a florist (a Flowers budget line with a supplier or money paid, any vendor
      // filed as flowers): only assert "still to do" when there's none of it.
      const maybeFlorist = vd.data.list.some((v) => /flor|flower|bouquet|styl/i.test(`${v.category} ${v.name}`)) || lines.some((l) => l.category === 'Flowers');
      if (florist) check(!!flo?.done, 'a booked florist ticks “Book the florist”', () => `${add[1]!.category}: ${JSON.stringify(flo)}`);
      else if (!maybeFlorist) check(!!flo && !flo.done, '“Book the florist” stays to do while no florist is booked', () => JSON.stringify(flo));
      check(after.data.tasks.length === keep.length + 2, 'the checklist keeps every task through the ticking', () => `${after.data.tasks.length} vs ${keep.length + 2}`);
    }
  }

  // 12g. The message board and song requests, from guests' own links. With "approve first" on, a new post waits:
  //      other guests don't see it (its writer does, marked waiting) until the couple shows it. Hearts toggle
  //      (tap again to take back) and the count agrees for the couple. A reply sits under its post. A guest can
  //      only remove their own post (its replies go with it). A made-up link can't post. With the board off,
  //      posting is refused and guests see nothing. Songs a guest asks for reach the couple, each with who asked.
  if (rng.chance(0.5) && w.houses.length >= 2) {
    type GPost = { id: string; body: string; mine: boolean; pending: boolean; likes: number; liked: boolean; replies: GPost[] };
    type APost = { id: string; body: string; status: string; likes: number; replies: APost[] };
    const hs = w.houses.filter((h) => h.token).slice(0, rng.int(2, 6));
    const approve = rng.chance(0.4);
    const pub = (label: string, method: string, path: string, body?: unknown) => call(`${method} /p/:slug/${label}`, method, `/p/${w.slug}/${path}`, { ip: b.ip(), ...(body !== undefined ? { body } : {}) });
    const seenBy = async (h: House) => (await must(pub('board', 'GET', `board?g=${h.token}`), 200, 'board (guest)')).json<{ on: boolean; posts: GPost[] }>();
    const couple = async () => (await must(admin('/board', 'GET', '/board'), 200, 'board (couple)')).json<{ pending: number; posts: APost[] }>();
    await must(admin('/board/settings', 'PUT', '/board/settings', { on: true, approve }), 200, 'board settings');
    const posted: { h: House; body: string }[] = [];
    for (const h of hs) {
      const body = `${rng.pick(['Congratulations, you two! 🥂', 'So happy for you both', 'Can’t wait to dance — save us a spot ✨', 'Love you heaps xx'])} (${h.n})`;
      const r = await pub('board', 'POST', 'board', { token: h.token, body });
      check(r.status === 200 && r.json<{ pending: boolean }>().pending === approve, 'a guest posts on the board', () => `${r.status} ${r.text.slice(0, 120)}`);
      if (r.status === 200) posted.push({ h, body });
    }
    const [p0, p1] = posted;
    if (p0 && p1) {
      const other = await seenBy(p1.h);
      check(other.posts.some((x) => x.body === p0.body) === !approve, approve ? 'a post waiting for approval is hidden from other guests' : 'a post shows to other guests at once', () => `${other.posts.length} posts`);
      const own = other.posts.find((x) => x.body === p1.body);
      check(!!own && own.mine && own.pending === approve, 'a guest always sees their own post (marked waiting when it is)', () => JSON.stringify(own ?? null));
    }
    let adm = await couple();
    check(adm.pending === (approve ? posted.length : 0), 'the couple sees how many posts are waiting', () => `${adm.pending} waiting, ${posted.length} posted`);
    if (approve) for (const p of adm.posts) await must(admin('/board/:id', 'PATCH', `/board/${p.id}`, { status: 'shown' }), 200, 'show a post');
    adm = await couple();
    const target = adm.posts.find((x) => x.body === p0?.body);
    if (p0 && p1 && target) {
      // Hearts from every guest here, one taken back again.
      let n = 0;
      for (const h of hs) {
        const r = await pub('board/:id/like', 'POST', `board/${target.id}/like`, { token: h.token, liked: true });
        if (r.status === 200 && r.json<{ liked: boolean }>().liked) n++;
      }
      // The same heart sent again (a page's retry after "busy") is still one heart.
      const again = await pub('board/:id/like', 'POST', `board/${target.id}/like`, { token: hs[0]!.token, liked: true });
      check(again.status !== 200 || again.json<{ liked: boolean }>().liked, 'a heart sent twice is still one heart', () => again.text.slice(0, 120));
      const undo = await pub('board/:id/like', 'POST', `board/${target.id}/like`, { token: hs[0]!.token, liked: false });
      if (undo.status === 200 && !undo.json<{ liked: boolean }>().liked) n--;
      check((await couple()).posts.find((x) => x.id === target.id)?.likes === n, 'hearts on a post agree for the couple (a second tap takes one back)', () => `${n} expected`);
      // A reply under it; then someone else can't remove it, its writer can (and the reply goes with it).
      const rep = await pub('board', 'POST', 'board', { token: p1.h.token, body: 'Same here!', parent: target.id });
      check(rep.status === 200, 'a guest replies to a post', () => `${rep.status} ${rep.text.slice(0, 120)}`);
      // Its writer sees it under the post (marked waiting when "approve first" is on: a guest's reply waits too);
      // the others see it once it's shown.
      const under = (await seenBy(p1.h)).posts.find((x) => x.id === target.id);
      check(under?.replies.some((r) => r.body === 'Same here!' && r.mine && r.pending === approve) === true, 'a reply shows under its post', () => JSON.stringify(under ?? null).slice(0, 160));
      const others = (await seenBy(p0.h)).posts.find((x) => x.id === target.id);
      check(others?.replies.some((r) => r.body === 'Same here!') === !approve, approve ? 'a reply waiting for approval is hidden from others' : 'a reply shows to others at once', () => JSON.stringify(others ?? null).slice(0, 160));
      check((await pub('board/:id', 'DELETE', `board/${target.id}`, { token: p1.h.token })).status === 404, 'a guest can’t remove someone else’s post');
      check((await pub('board/:id', 'DELETE', `board/${target.id}`, { token: p0.h.token })).status === 200, 'a guest removes their own post');
      check(!(await couple()).posts.some((x) => x.id === target.id), 'a removed post is gone for the couple too, replies and all');
    }
    check((await pub('board', 'POST', 'board', { token: 'x'.repeat(24), body: 'Hello' })).status === 404, 'a made-up link can’t post on the board');
    if (rng.chance(0.3)) {
      await must(admin('/board/settings', 'PUT', '/board/settings', { on: false, approve }), 200, 'board off');
      check((await pub('board', 'POST', 'board', { token: hs[0]!.token, body: 'Still here?' })).status === 403, 'with the board off, posting is refused');
      const off = await seenBy(hs[0]!);
      check(!off.on && off.posts.length === 0, 'with the board off, guests see no posts', () => `${off.posts.length} posts`);
    }
    // Song requests.
    let asked = 0;
    for (const h of hs.slice(0, 3)) {
      const r = await pub('songs', 'POST', 'songs', { token: h.token, title: rng.pick(['Our Song', 'First Dance', 'Golden Hour (slow version)', 'Ünïcode Wälz']), artist: rng.chance(0.5) ? 'The Band' : '' });
      check(r.status === 200, 'a guest asks for a song', () => `${r.status} ${r.text.slice(0, 120)}`);
      if (r.status === 200) asked++;
    }
    const songs = (await must(admin('/songs', 'GET', '/songs'), 200, 'songs')).json<{ songs: { by: string }[] }>().songs;
    check(songs.length === asked, 'every song asked for reaches the couple', () => `${songs.length} of ${asked}`);
    check(songs.every((s) => s.by.trim() !== '' && !/^\s*&|&\s*$|&\s*&/.test(s.by)), 'each song says who asked (no blank names)', () => songs.map((s) => s.by).join(' | '));
  }

  // 12h. Shuttle seats (Planner → Transport), from guests' own links. The couple sets up one to three runs to the
  //      wedding; guests coming book seats all at once (a small bus fills). Never more booked than a run holds;
  //      what guests see left agrees with who the couple sees on board, and with Insights. A guest who says no
  //      gives their seats back; a removed guest does too (and put back, holds none until they book again).
  //      A made-up link books nothing; a run to an event a guest isn't invited to can't be booked.
  if (rng.chance(0.5)) {
    const wk = w.events[0]!.key; // the wedding (Insights reads its runs)
    type GView = { party: number; events: { key: string; runs: { id: string; left: number; mine: number }[] }[] };
    const runs = Array.from({ length: rng.int(1, 3) }, (_, k) => ({ id: `run${k}`, time: rng.pick(['1:15pm', '2:00pm', '11:30pm']), from: rng.pick(['Central station', 'The Grand Hotel', 'Ünïcode Lodge']), to: k % 2 ? 'Home' : 'The ceremony', seats: rng.int(2, 14), note: '' }));
    const sd = (await must(admin('/planner/doc/shuttles/:ev', 'GET', `/planner/doc/shuttles/${encodeURIComponent(wk)}`), 200, 'shuttles doc')).json<{ version: number }>();
    await must(admin('/planner/doc/shuttles/:ev', 'PUT', `/planner/doc/shuttles/${encodeURIComponent(wk)}`, { list: runs }, { 'If-Match': String(sd.version) }), 200, 'shuttles save');
    const pub = (method: string, path: string, body?: unknown) => call(`${method} /p/:slug/shuttles`, method, `/p/${w.slug}/shuttles${path}`, { ip: b.ip(), ...(body !== undefined ? { body } : {}) });
    const removed = new Set<House>(); // while removed, their link opens nothing
    const stillComing = (h: House) => !!h.token && w.houses.includes(h) && !removed.has(h) && isInvited(w, h, wk) && answerOf(w, h, wk) !== false;
    const coming = w.houses.filter(stillComing);
    const riders = coming.slice(0, rng.int(2, 12));
    const want = new Map<string, number>();
    const sumWant = () => [...want.values()].reduce((a, n) => a + n, 0);
    await waves(riders, 6, async (h) => {
      const run = rng.pick(runs);
      const seats = rng.int(1, Math.min(4, heldOf(h)));
      const r = await pub('POST', '', { token: h.token, shuttleId: run.id, seats });
      check(r.status === 200 || r.status === 409, 'a guest books shuttle seats (or is told it is full)', () => `${r.status} ${r.text.slice(0, 120)}`);
      if (r.status === 200) want.set(h.id, seats); // never more than the invitation holds (seats <= heldOf)
    });
    const onBoard = async () => (await must(admin('/shuttles', 'GET', '/shuttles'), 200, 'shuttle bookings')).json<{ bookings: Record<string, { names: string; seats: number }[]> }>().bookings;
    const agree = async (what: string) => {
      const who = await onBoard();
      const booked = (id: string) => (who[id] ?? []).reduce((a, x) => a + x.seats, 0);
      check(runs.every((r) => booked(r.id) <= r.seats), `${what}: no shuttle has more booked than it holds`, () => runs.map((r) => `${booked(r.id)}/${r.seats}`).join(' '));
      check(Object.values(who).flat().every((x) => x.names.trim() !== '' && !/^\s*&|&\s*$/.test(x.names)), `${what}: everyone on a shuttle has a name`, () => JSON.stringify(who).slice(0, 200));
      const viewer = coming.find(stillComing);
      if (viewer) {
        const v = (await must(pub('GET', `?g=${viewer.token}`), 200, 'shuttles (guest)')).json<GView>();
        const seen = v.events.find((e) => e.key === wk)?.runs ?? [];
        check(runs.every((r) => seen.find((x) => x.id === r.id)?.left === Math.max(0, r.seats - booked(r.id))), `${what}: seats left for guests agree with who is on board`, () => runs.map((r) => `${seen.find((x) => x.id === r.id)?.left} vs ${r.seats}-${booked(r.id)}`).join(' '));
      }
      const ins = (await must(admin('/insights', 'GET', '/insights'), 200, 'insights')).json<{ shuttles: { runs: number; capacity: number; booked: number } }>();
      const total = runs.reduce((a, r) => a + booked(r.id), 0);
      check(ins.shuttles.runs === runs.length && ins.shuttles.capacity === runs.reduce((a, r) => a + r.seats, 0) && ins.shuttles.booked === total, `${what}: Insights shuttle figures agree`, () => `${JSON.stringify(ins.shuttles)} want ${runs.length} runs, ${total} booked`);
      return total;
    };
    const first = await agree('shuttles booked');
    check(first === sumWant(), 'every shuttle booking that was accepted is on board', () => `${first} vs ${[...want.values()].join('+')}`);
    const bookers = riders.filter((h) => want.has(h.id));
    // One says no: their seats come back.
    // From their own link; once replies have closed (Setup's reply-by date, step 12d), the couple records it.
    const decline = async (h: House) => {
      const events = Object.fromEntries(evKeys(w, h).map((k) => [k, { attending: false }]));
      let r = await call('POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: h.token, events, count: 1 } });
      if (r.status === 403) {
        // The couple's page holds the guest's latest version (a guest's own replies move it on).
        const g = await must(admin('/guests/:id', 'GET', `/guests/${h.id}`), 200, 'guest');
        const j = g.json<{ version?: number; guest?: { version: number } }>();
        h.version = j.version ?? j.guest?.version ?? h.version;
        r = await admin('/guests/:id/rsvp', 'PUT', `/guests/${h.id}/rsvp`, { events, count: 1 }, { 'If-Match': String(h.version) });
      }
      check(r.status === 200, 'a guest on a shuttle says no (the couple records it once replies close)', () => `${r.status} ${r.text.slice(0, 150)}`);
      if (r.status !== 200) return;
      for (const k of evKeys(w, h)) h.rsvp[k] = { attending: false, count: 1 };
      const g = r.json<{ guest?: { version: number } }>().guest;
      if (g) h.version = g.version;
      settle(w);
    };
    const decliner = bookers[0];
    if (decliner) {
      await decline(decliner);
      if (answerOf(w, decliner, wk) === false) {
        want.delete(decliner.id);
        const n = await agree('after a no');
        check(n === sumWant(), 'a guest who says no gives their shuttle seats back', () => `${n} vs ${sumWant()}`);
      }
    }
    // One is removed and put back: their seats are freed and stay free.
    const gone = bookers[1];
    if (gone && (await admin('/guests/:id', 'DELETE', `/guests/${gone.id}`)).status === 200) {
      for (const e of w.events) for (const pid of gone.personIds) delete w.seats[e.key]?.[pid];
      want.delete(gone.id);
      removed.add(gone);
      const n = await agree('after a removal');
      check(n === sumWant(), 'a removed guest gives their shuttle seats back', () => `${n} vs ${sumWant()}`);
      const back = await admin('/guests/:id/restore', 'POST', `/guests/${gone.id}/restore`, {});
      if (back.status === 200) {
        removed.delete(gone);
        gone.version = back.json<{ guest: { version: number } }>().guest.version;
        const v = (await must(pub('GET', `?g=${gone.token}`), 200, 'shuttles (put back)')).json<GView>();
        check(v.events.flatMap((e) => e.runs).every((r) => r.mine === 0), 'a guest put back holds no shuttle seats until they book again');
      } else {
        w.houses.splice(w.houses.indexOf(gone), 1);
        for (const e of w.events) for (const pid of gone.personIds) delete w.published[e.key]?.seats[pid];
      }
    }
    check((await pub('POST', '', { token: 'x'.repeat(24), shuttleId: runs[0]!.id, seats: 1 })).status === 404, 'a made-up link books no shuttle seats');
    const other = w.events.find((e) => e.key !== wk);
    const rider = other && w.houses.find((h) => stillComing(h) && !isInvited(w, h, other.key));
    if (other && rider) {
      const od = (await must(admin('/planner/doc/shuttles/:ev', 'GET', `/planner/doc/shuttles/${encodeURIComponent(other.key)}`), 200, 'other shuttles doc')).json<{ version: number }>();
      await must(admin('/planner/doc/shuttles/:ev', 'PUT', `/planner/doc/shuttles/${encodeURIComponent(other.key)}`, { list: [{ id: 'elsewhere', time: '6:00pm', from: 'Town', to: other.name.slice(0, 100), seats: 30, note: '' }] }, { 'If-Match': String(od.version) }), 200, 'other shuttles save');
      check((await pub('POST', '', { token: rider.token, shuttleId: 'elsewhere', seats: 1 })).status === 404, 'a guest can’t book a shuttle to an event they’re not invited to');
      await agree('with another event’s shuttle');
    }
  }

  // 12i. A quote request (Planner → Vendors → Request quotes), priced from each vendor's private link. Two to six
  //      vendors open it and answer at the same moment: line by line (some lines not included), one total for
  //      the lot, or "can't quote"; a few change their answer. Each answer is exactly one quote under its vendor,
  //      its total its lines added up, a change keeps the first price, and nobody's answer is lost to another's.
  //      A made-up key opens nothing (another wedding's key is tried in crossProbes); the couple's old copy can't
  //      wipe the answers; once the couple decide, the links take no more.
  if (w.plan !== 'basic' && rng.chance(0.5)) {
    type RV = { vendorId: string; key: string; openedOn: string; answeredOn: string; quoteId: string; declinedOn: string };
    type Q = { id: string; rfq: string; amount: number; before?: number; package?: boolean; lines: { id: string; amount: number | null }[] };
    type VDoc = { version: number; data: { list: { id: string; status: string; quotes: Q[] }[]; rfqs: { id: string; closed: boolean; vendors: RV[] }[] } };
    const vdoc = async () => (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/vendors'), 200, 'vendors doc')).json<VDoc>();
    const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
    const keyOf = () => Array.from({ length: 24 }, () => ABC[rng.int(0, ABC.length - 1)]).join('');
    const rid = `rfq${w.i}`;
    const lines = Array.from({ length: rng.int(1, 6) }, (_, k) => ({ id: `l${k}`, label: rng.pick(['Bridal bouquet', 'Table centres', 'Arbour', 'Buttonholes; corsages', 'Delivery & set-up', 'Ünïcode posies']), detail: '' }));
    const quoters = Array.from({ length: rng.int(2, 6) }, (_, k) => ({ id: `q${w.i}-${k}`, key: keyOf(), plan: rng.pick(['lines', 'lines', 'package', 'decline'] as const), change: rng.chance(0.3) }));
    const d0 = await vdoc();
    const entries = quoters.map((q, k) => ({ id: q.id, name: `Quoter ${k + 1}`, category: 'Florist', status: 'requested', email: `quoter${k}@example.com`, quotes: [] }));
    const rfq = { id: rid, title: 'Wedding flowers', service: 'florist', lines, vendors: quoters.map((q) => ({ vendorId: q.id, key: q.key, sentOn: '2026-11-01' })), createdOn: '2026-11-01' };
    const mineOnly = (d: VDoc) => JSON.stringify(d.data.list.filter((x) => x.id.startsWith(`q${w.i}-`)));
    const saved = (await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/vendors', { list: [...d0.data.list, ...entries], rfqs: [...d0.data.rfqs, rfq] }, { 'If-Match': String(d0.version) }), 200, 'quote request saved')).json<VDoc>();
    w.quoteKey = quoters[0]!.key;
    const rq = (method: string, path: string, body?: unknown) => call(`${method} /p/:slug/rfq${path.startsWith('/') ? path : ''}`, method, `/p/${w.slug}/rfq${path}`, { ip: b.ip(), ...(body !== undefined ? { body } : {}) });
    const expect = new Map<string, { amount: number; first: number; package: boolean } | 'declined'>();
    const answer = async (q: (typeof quoters)[number], changed: boolean) => {
      if (q.plan === 'decline') {
        const r = await rq('POST', '/decline', { k: q.key, why: 'Booked that day' });
        check(r.status === 200, 'a vendor says they can’t quote while others answer', () => `${r.status} ${r.text.slice(0, 120)}`);
        if (r.status === 200) expect.set(q.id, 'declined');
        return;
      }
      const pkg = q.plan === 'package';
      const ls = pkg ? [] : lines.map((l) => ({ id: l.id, amount: rng.chance(0.2) ? null : rng.int(1, 40) * 25 }));
      const total = pkg ? rng.int(4, 60) * 100 : 0;
      const amount = pkg ? total : ls.reduce((a, l) => a + (l.amount ?? 0), 0);
      const r = await rq('POST', '', { k: q.key, lines: ls, package: pkg, total, deposit: 0 });
      check(r.status === 200, `a vendor’s ${changed ? 'changed ' : ''}quote saves while others answer`, () => `${r.status} ${r.text.slice(0, 120)}`);
      if (r.status !== 200) return;
      const was = expect.get(q.id);
      expect.set(q.id, { amount, first: was && was !== 'declined' ? was.first : amount, package: pkg });
    };
    await waves(quoters, 6, async (q) => {
      const g = await rq('GET', `?k=${q.key}`);
      check(g.status === 200 && g.json<{ lines: unknown[] }>().lines.length === lines.length, 'a vendor opens their quote link and sees every line', () => `${g.status} ${g.text.slice(0, 120)}`);
      await answer(q, false);
    });
    await waves(quoters.filter((q) => q.change && q.plan !== 'decline'), 6, (q) => answer(q, true));
    const d1 = await vdoc();
    const r1 = d1.data.rfqs.find((r) => r.id === rid);
    check(r1?.vendors.length === quoters.length, 'the quote request reads back with every vendor', () => JSON.stringify(r1).slice(0, 200));
    for (const q of quoters) {
      const v = d1.data.list.find((x) => x.id === q.id);
      const rv = r1?.vendors.find((x) => x.vendorId === q.id);
      const mine = v?.quotes.filter((x) => x.rfq === rid) ?? [];
      const want = expect.get(q.id);
      check(!!rv?.openedOn, 'a vendor who opened their link is marked opened', () => JSON.stringify(rv).slice(0, 200));
      if (want === 'declined') {
        check(v?.status === 'declined' && !!rv?.declinedOn && mine.length === 0, 'a vendor who can’t quote is marked so, with no quote', () => `${v?.status} ${JSON.stringify(rv).slice(0, 150)} ${mine.length}`);
      } else if (want) {
        const qq = mine[0];
        const sum = qq ? (qq.package ? qq.amount : qq.lines.reduce((a, l) => a + (l.amount ?? 0), 0)) : -1;
        check(mine.length === 1 && rv?.quoteId === qq?.id && !!rv?.answeredOn && v?.status === 'quoted', 'each answer is exactly one quote under its vendor, marked quoted', () => `${mine.length} quotes, ${v?.status}, quoteId ${rv?.quoteId}`);
        check(qq?.amount === want.amount && sum === want.amount && !!qq?.package === want.package, 'a quote’s total is its lines added up (or its one price)', () => `${qq?.amount} sum ${sum} want ${want.amount}`);
        // The first price is kept once it changes (a $0 first answer, every line left out, isn't a price).
        const before = want.first && want.first !== want.amount ? want.first : undefined;
        check(qq?.before === before, 'a changed quote keeps the first price', () => `before ${qq?.before} first ${want.first} now ${want.amount}`);
      }
    }
    check((await rq('GET', `?k=${keyOf()}`)).status === 404, 'a made-up quote link opens nothing');
    // The couple's page still holds the copy from before the vendors answered: saving it is refused, not a wipe.
    const stale = await admin('/planner/doc/:kind', 'PUT', '/planner/doc/vendors', saved.data, { 'If-Match': String(saved.version) });
    check(d1.version === saved.version ? stale.status === 200 : stale.status === 409, 'saving an old copy of the vendors doesn’t wipe the quotes', () => `${stale.status} (doc ${saved.version} → ${d1.version})`);
    const d2 = await vdoc();
    check(mineOnly(d2) === mineOnly(d1), 'the quotes are still there after an old copy is saved');
    await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/vendors', { ...d2.data, rfqs: d2.data.rfqs.map((r) => (r.id === rid ? { ...r, closed: true } : r)) }, { 'If-Match': String(d2.version) }), 200, 'quote request decided');
    const late = quoters.find((q) => q.plan !== 'decline') ?? quoters[0]!;
    const lr = await rq('POST', '', { k: late.key, lines: [], package: true, total: 999, deposit: 0 });
    check(lr.status === 409 && lr.json<{ error: { code: string } }>().error.code === 'closed', 'once the couple decide, a quote link takes no more answers', () => `${lr.status} ${lr.text.slice(0, 120)}`);
    check(mineOnly(await vdoc()) === mineOnly(d2), 'a late answer changes nothing');
  }

  // 12j. Wedding party sign-ins (Planner → Wedding party → Sign-ins, the Complete plan). The couple invites one to
  //      four members; each opens their link and chooses a password, two at the same moment (sometimes both typing
  //      the same email: one gets it, the other is told it's taken, never a crash). A link works once. Signed in,
  //      they see only their own page. Six wrong passwords at the same moment lock the sign-in (as five in a row
  //      do), until the couple sends a reset link. Pausing a member shuts their page and their sign-in; signing
  //      them out everywhere ends their sessions; removing their sign-in stops it working. Their cookie opens
  //      nothing at another wedding (crossProbes).
  if (w.plan === 'complete' && rng.chance(0.4)) {
    type PA = { members: { personId: string; name: string; role: string; account: { status: string; email: string; locked: boolean } | null }[] };
    const accounts = async () => (await must(admin('/party-accounts', 'GET', '/party-accounts'), 200, 'party sign-ins')).json<PA>();
    let list = (await accounts()).members;
    if (!list.length) {
      const wedHouses = w.houses.filter((h) => h.invited.includes(0));
      for (const h of wedHouses.filter(() => rng.chance(0.2)).slice(0, rng.int(1, 4))) {
        await must(admin('/planner/people/:pid/role', 'PUT', `/planner/people/${h.personIds[0]}/role`, { role: rng.pick(['Bridesmaid', 'Groomsman', 'Best man', 'Maid of honour']) }), 200, 'a wedding party role');
      }
      list = (await accounts()).members;
    }
    const crew = list.slice(0, 4);
    const portal = (method: string, path: string, o: { body?: unknown; cookie?: string } = {}) => call(`${method} /p/:slug/portal${path.split('?')[0]}`, method, `/p/${w.slug}/portal${path}`, { ip: b.ip(), ...o });
    const cookieOf = (r: Res) => /wp_party=[^;]+/.exec(r.headers.get('set-cookie') ?? '')?.[0] ?? '';
    const emailOf = (k: number) => `party${w.i}-${k}@example.com`;
    const invites: { pid: string; name: string; t: string; email: string; password: string; cookie: string }[] = [];
    for (const [k, m] of crew.entries()) {
      const r = await must(admin('/party-accounts/:pid/invite', 'POST', `/party-accounts/${m.personId}/invite`, {}), 200, 'a party invite');
      const t = new URL(r.json<{ link: string }>().link).searchParams.get('t') ?? '';
      const l = await portal('GET', `/link?t=${t}`);
      check(l.status === 200 && l.json<{ name: string; setUp: boolean }>().name === m.name && !l.json<{ setUp: boolean }>().setUp, 'an invite link greets its own member', () => `${l.status} ${l.text.slice(0, 120)}`);
      invites.push({ pid: m.personId, name: m.name, t, email: emailOf(k), password: `party-pass-${w.i}-${k}`, cookie: '' });
    }
    // Choosing a password, two at the same moment; sometimes the first two type the same email.
    const clash = invites.length >= 2 && rng.chance(0.4);
    if (clash) invites[1]!.email = invites[0]!.email;
    const results = new Map<string, Res>();
    await waves(invites, 2, async (v) => void results.set(v.pid, await portal('POST', '/password-link', { body: { t: v.t, email: v.email, password: v.password } })));
    if (clash) {
      const [a0, a1] = [results.get(invites[0]!.pid)!, results.get(invites[1]!.pid)!];
      const codes = [a0, a1].map((r) => (r.status === 200 ? 'ok' : r.status === 409 ? r.json<{ error: { code: string } }>().error.code : String(r.status))).sort();
      check(JSON.stringify(codes) === JSON.stringify(['email_taken', 'ok']), 'two members choosing the same email at once: one gets it, the other is told it’s taken', () => `${a0.status} ${a0.text.slice(0, 80)} | ${a1.status} ${a1.text.slice(0, 80)}`);
      const loser = a0.status === 200 ? invites[1]! : invites[0]!;
      loser.email = `${loser.email.replace('@', '-2@')}`;
      results.set(loser.pid, await portal('POST', '/password-link', { body: { t: loser.t, email: loser.email, password: loser.password } }));
    }
    for (const v of invites) {
      const r = results.get(v.pid)!;
      check(r.status === 200, 'a member chooses a password from their invite', () => `${r.status} ${r.text.slice(0, 120)}`);
      v.cookie = cookieOf(r);
      const again = await portal('POST', '/password-link', { body: { t: v.t, password: 'another-password' } });
      check(again.status === 404, 'an invite link works once', () => `${again.status}`);
      const me = await portal('GET', '/me', { cookie: v.cookie });
      const mj = me.status === 200 ? me.json<{ signedIn: boolean; name: string; email: string }>() : null;
      check(!!mj?.signedIn && mj.name === v.name && mj.email === v.email, 'signed in, the portal knows who they are', () => `${me.status} ${me.text.slice(0, 160)}`);
      const page = await call('GET /p/:slug/party', 'GET', `/p/${w.slug}/party`, { ip: b.ip(), cookie: v.cookie });
      const pj = page.status === 200 ? page.json<{ me: { name: string }[] }>() : null;
      check(!!pj && pj.me.length === 1 && pj.me[0]!.name === v.name, 'signed in, a member sees only their own page', () => `${page.status} ${page.text.slice(0, 160)}`);
    }
    const ok = invites.filter((v) => v.cookie);
    w.partyCookie = ok[0]?.cookie;
    const v0 = ok[0];
    if (v0) {
      // Six wrong passwords at the same moment lock the sign-in, as five in a row would.
      const wrong = await Promise.all(Array.from({ length: 6 }, (_, k) => portal('POST', '/login', { body: { email: v0.email, password: `wrong-${k}-password` } })));
      check(wrong.every((r) => r.status === 401 || r.status === 429), 'wrong passwords are refused', () => wrong.map((r) => r.status).join(','));
      const right = await portal('POST', '/login', { body: { email: v0.email.toUpperCase(), password: v0.password } });
      check(right.status === 429 && right.json<{ error: { code: string } }>().error.code === 'locked', 'six wrong passwords at once lock the sign-in', () => `${right.status} ${right.text.slice(0, 120)}`);
      const listed = (await accounts()).members.find((m) => m.personId === v0.pid);
      check(!!listed?.account?.locked, 'the couple sees the sign-in is locked', () => JSON.stringify(listed?.account));
      // The couple sends a reset link: it unlocks, the new password works and the old one doesn't.
      const reset = await must(admin('/party-accounts/:pid/reset', 'POST', `/party-accounts/${v0.pid}/reset`, {}), 200, 'party reset link');
      const rt = new URL(reset.json<{ link: string }>().link).searchParams.get('t') ?? '';
      const np = `${v0.password}-new`;
      const set = await portal('POST', '/password-link', { body: { t: rt, password: np } });
      check(set.status === 200, 'a reset link sets a new password', () => `${set.status} ${set.text.slice(0, 120)}`);
      check((await portal('GET', '/me', { cookie: v0.cookie })).json<{ signedIn: boolean }>().signedIn === false, 'a new password signs out their other devices');
      check((await portal('POST', '/login', { body: { email: v0.email, password: v0.password } })).status === 401, 'the old password no longer works');
      const back = await portal('POST', '/login', { body: { email: v0.email, password: np } });
      check(back.status === 200, 'the new password signs in', () => `${back.status} ${back.text.slice(0, 120)}`);
      v0.cookie = cookieOf(back);
      w.partyCookie = v0.cookie;
      // Paused: their page and their sign-in are shut; back on, both work again.
      const sd = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/party-setup'), 200, 'party setup')).json<{ version: number; data: { access: Record<string, boolean> } & Record<string, unknown> }>();
      const paused = await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/party-setup', { ...sd.data, access: { ...sd.data.access, [v0.pid]: false } }, { 'If-Match': String(sd.version) }), 200, 'pause a member').then((r) => r.json<{ version: number; data: typeof sd.data }>());
      check((await call('GET /p/:slug/party', 'GET', `/p/${w.slug}/party`, { ip: b.ip(), cookie: v0.cookie })).status === 403, 'a paused member’s page is shut');
      check((await portal('POST', '/login', { body: { email: v0.email, password: np } })).status === 403, 'a paused member can’t sign in');
      await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/party-setup', { ...paused.data, access: { ...paused.data.access, [v0.pid]: true } }, { 'If-Match': String(paused.version) }), 200, 'unpause a member');
      check((await call('GET /p/:slug/party', 'GET', `/p/${w.slug}/party`, { ip: b.ip(), cookie: v0.cookie })).status === 200, 'back on, their page opens again');
    }
    const v1 = ok[1];
    if (v1) {
      await must(admin('/party-accounts/:pid/signout', 'POST', `/party-accounts/${v1.pid}/signout`, {}), 200, 'sign out everywhere');
      check((await portal('GET', '/me', { cookie: v1.cookie })).json<{ signedIn: boolean }>().signedIn === false, 'signed out everywhere ends their session');
      await must(admin('/party-accounts/:pid', 'DELETE', `/party-accounts/${v1.pid}`), 200, 'remove a sign-in');
      check((await portal('POST', '/login', { body: { email: v1.email, password: v1.password } })).status === 401, 'a removed sign-in no longer works');
      const after = (await accounts()).members.find((m) => m.personId === v1.pid);
      check(!!after && after.account === null, 'a removed sign-in shows as none', () => JSON.stringify(after?.account));
    }
  }

  // 12k. People helping and the day-of coordinator (Planner → Checklist → People helping; Wedding party →
  //      Coordinator). The couple adds one to four helpers, each with a private task-list link, and hands them
  //      tasks (a free plan can add the helpers but not save tasks). Each helper sees only their own tasks and
  //      calendar, and all of them marking tasks at the same moment all save (the couple's checklist agrees,
  //      "done" in step with the status). A helper can't mark another's task; a removed helper's link opens
  //      nothing. The coordinator link shows the booked suppliers and only wedding party members still on the
  //      list; several notes added at once are all kept, ticked and unticked; a new link stops the old one and
  //      switching it off stops both. Payment reminders: on needs a mobile, the planner, and off always works.
  if (rng.chance(0.5)) {
    type Doc<T> = { version: number; data: T };
    type Task = { id: string; text: string; before: number; done: boolean; helper: string; status: string; note: string };
    type Hlp = { id: string; name: string; mobile: string; key: string };
    const hex = () => Array.from({ length: 32 }, () => '0123456789abcdef'[rng.int(0, 15)]).join('');
    const cl = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/checklist'), 200, 'checklist')).json<Doc<{ tasks: Task[]; helpers: Hlp[] }>>();
    const helpers: Hlp[] = Array.from({ length: rng.int(1, 4) }, (_, k) => ({ id: `h${w.i}-${k}`, name: `${rng.pick(FIRST)} ${rng.pick(['(Mum)', '(Dad)', 'Aunty', 'Bridesmaid', ''])}`.trim(), mobile: '', key: hex() }));
    // Every plan includes the planner today; if one ever doesn't, its helpers can still be added (tasks as they were).
    const handed: Task[] = Array.from({ length: rng.int(helpers.length, helpers.length * 4) }, (_, k) => ({ id: `ht${w.i}-${k}`, text: `${rng.pick(['Pick up the cake', 'Collect the arch', 'Ring the bus company', 'Print the menus; 3 copies', 'Iron the tablecloths'])} ${k + 1}`, before: rng.int(-1, 120), done: false, helper: helpers[k % helpers.length]!.id, status: 'todo', note: rng.chance(0.3) ? 'From the shed, back by Sunday' : '' }));
    const put = await admin('/planner/doc/:kind', 'PUT', '/planner/doc/checklist', { ...cl.data, helpers: [...cl.data.helpers, ...helpers], tasks: [...cl.data.tasks, ...handed] }, { 'If-Match': String(cl.version) });
    const canPlan = put.status === 200;
    if (!canPlan) {
      check(put.status === 402, 'helpers and their tasks save, or the plan says it needs the planner', () => `${put.status} ${put.text.slice(0, 120)}`);
      handed.length = 0;
      const cur = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/checklist'), 200, 'checklist')).json<Doc<{ tasks: Task[]; helpers: Hlp[] }>>();
      await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/checklist', { ...cur.data, helpers: [...cur.data.helpers, ...helpers] }, { 'If-Match': String(cur.version) }), 200, 'a free plan adds people helping');
    }
    const tasksOf = (h: Hlp) => handed.filter((t) => t.helper === h.id);
    const page = (h: Hlp, k = h.key) => call('GET /p/:slug/tasks', 'GET', `/p/${w.slug}/tasks?k=${k}`, { ip: b.ip() });
    for (const h of helpers) {
      const r = await page(h);
      const v = r.status === 200 ? r.json<{ name: string; tasks: { id: string; status: string }[]; calendar: string }>() : null;
      check(!!v && v.name === h.name && JSON.stringify(v.tasks.map((t) => t.id).sort()) === JSON.stringify(tasksOf(h).map((t) => t.id).sort()), 'a helper sees exactly their own tasks', () => `${r.status} ${r.text.slice(0, 200)}`);
      const cal = await call('GET /p/:slug/tasks/cal/:key.ics', 'GET', `/p/${w.slug}/tasks/cal/${h.key}.ics`, { ip: b.ip() });
      const ics = cal.status === 200 ? icsProblems(cal.text) : null;
      check(!!ics && !ics.problems.length, 'a helper’s calendar is a valid calendar', () => `${cal.status} ${ics?.problems.join('; ') ?? cal.text.slice(0, 120)}`);
      if (ics) check(ics.props.filter((p) => p.name === 'BEGIN' && p.value === 'VEVENT').length === tasksOf(h).length, 'a helper’s calendar holds each of their jobs once', () => `${ics.props.filter((p) => p.name === 'BEGIN' && p.value === 'VEVENT').length} vs ${tasksOf(h).length}`);
    }
    if (canPlan && put.status === 200) {
      // Every helper marks every one of their tasks, all at the same moment.
      const want = new Map(handed.map((t) => [t.id, rng.pick(['todo', 'doing', 'done', 'done'] as const)]));
      const marks = await Promise.all(
        handed.map(async (t) => {
          const h = helpers.find((x) => x.id === t.helper)!;
          for (let tries = 0; ; tries++) {
            const r = await call('POST /p/:slug/tasks', 'POST', `/p/${w.slug}/tasks`, { ip: b.ip(), body: { k: h.key, id: t.id, status: want.get(t.id) } });
            // "Busy, try again" is what the page does on its own; anything else is the answer.
            if (r.status !== 409 || tries >= 3) return r;
          }
        }),
      );
      check(marks.every((r) => r.status === 200), 'helpers marking tasks at the same moment all save', () => marks.map((r) => `${r.status}`).join(','));
      const after = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/checklist'), 200, 'checklist')).json<Doc<{ tasks: Task[]; helpers: Hlp[] }>>();
      const off = handed.filter((t) => {
        const got = after.data.tasks.find((x) => x.id === t.id);
        return !got || got.status !== want.get(t.id) || got.done !== (want.get(t.id) === 'done');
      });
      check(!off.length, 'the couple’s checklist shows what each helper marked (done in step)', () => off.map((t) => `${t.id} want ${want.get(t.id)} got ${JSON.stringify(after.data.tasks.find((x) => x.id === t.id))}`).join(' | ').slice(0, 300));
      // Someone else's task: not theirs to mark.
      const [h0, h1] = helpers;
      const other = h1 && tasksOf(h1)[0];
      if (h0 && other) {
        const r = await call('POST /p/:slug/tasks', 'POST', `/p/${w.slug}/tasks`, { ip: b.ip(), body: { k: h0.key, id: other.id, status: 'done' } });
        check(r.status === 404, 'a helper can’t mark another helper’s task', () => `${r.status} ${r.text.slice(0, 120)}`);
      }
      // A removed helper's link opens nothing.
      if (h1) {
        await must(admin('/planner/doc/:kind', 'PUT', '/planner/doc/checklist', { ...after.data, helpers: after.data.helpers.filter((x) => x.id !== h1.id) }, { 'If-Match': String(after.version) }), 200, 'remove a helper');
        check((await page(h1)).status === 404, 'a removed helper’s link opens nothing');
      }
    }
    check((await page(helpers[0]!, hex())).status === 404, 'a made-up task-list key opens nothing');
    w.helperKey = helpers[0]!.key;

    // The day-of coordinator.
    const name = rng.pick(['Aunty Mel', 'Jo from the venue', 'Sam (MC)', 'Ngaio']);
    const on = await must(admin('/coordinator', 'PUT', '/coordinator', { on: true, name }), 200, 'coordinator on');
    const key1 = new URL(on.json<{ url: string }>().url).searchParams.get('k') ?? '';
    const coord = (k: string) => call('GET /p/:slug/coordinator', 'GET', `/p/${w.slug}/coordinator?k=${k}`, { ip: b.ip() });
    const cr = await coord(key1);
    const cj = cr.status === 200 ? cr.json<{ name: string; vendors: { name: string }[]; party: { name: string; role: string }[]; log: { id: string; text: string; done: boolean }[] }>() : null;
    check(!!cj && cj.name === name, 'the coordinator link opens with their name', () => `${cr.status} ${cr.text.slice(0, 160)}`);
    if (cj) {
      const vd = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/vendors'), 200, 'vendors doc')).json<Doc<{ list: { status: string }[] }>>();
      check(cj.vendors.length === vd.data.list.filter((v) => v.status === 'booked').length, 'the coordinator sees every booked supplier', () => `${cj.vendors.length} vs ${vd.data.list.filter((v) => v.status === 'booked').length}`);
      const onList = new Set(w.houses.flatMap((h) => h.people));
      const stray = cj.party.filter((p) => !onList.has(p.name) || !p.role);
      check(!stray.length, 'the coordinator’s wedding party is only people still on the guest list', () => JSON.stringify(stray).slice(0, 200));
      // Several notes at the same moment: every one is kept.
      const notes = Array.from({ length: rng.int(2, 8) }, (_, k) => `Note ${k + 1}: ${rng.pick(['Mic battery low', 'Bus 10 min late', 'Rain plan: under the verandah', 'Cake knife missing'])}`);
      const adds = await Promise.all(notes.map(async (text) => {
        for (let tries = 0; ; tries++) {
          const r = await call('POST /p/:slug/coordinator', 'POST', `/p/${w.slug}/coordinator`, { ip: b.ip(), body: { k: key1, action: 'add', text } });
          if (r.status !== 409 || tries >= 3) return r;
        }
      }));
      check(adds.every((r) => r.status === 200), 'coordinator notes added at the same moment all save', () => adds.map((r) => `${r.status} ${r.text.slice(0, 60)}`).join(' | '));
      const log = (await coord(key1)).json<{ log: { id: string; text: string; done: boolean }[] }>().log;
      check(notes.every((t) => log.filter((e) => e.text === t).length === 1), 'every coordinator note is kept, once', () => `${log.length} notes for ${notes.length}`);
      const first = log[0];
      if (first) {
        const d = await call('POST /p/:slug/coordinator', 'POST', `/p/${w.slug}/coordinator`, { ip: b.ip(), body: { k: key1, action: 'done', id: first.id } });
        check(d.status === 200 && !!d.json<{ log: { id: string; done: boolean }[] }>().log.find((e) => e.id === first.id)?.done, 'a coordinator note ticks off');
        const u = await call('POST /p/:slug/coordinator', 'POST', `/p/${w.slug}/coordinator`, { ip: b.ip(), body: { k: key1, action: 'undo', id: first.id } });
        check(u.status === 200 && u.json<{ log: { id: string; done: boolean }[] }>().log.find((e) => e.id === first.id)?.done === false, 'a ticked note unticks');
      }
    }
    const fresh = await must(admin('/coordinator', 'PUT', '/coordinator', { on: true, fresh: true }), 200, 'coordinator new link');
    const key2 = new URL(fresh.json<{ url: string }>().url).searchParams.get('k') ?? '';
    check(fresh.json<{ name: string }>().name === name && key2 !== key1, 'a new coordinator link keeps their name');
    check((await coord(key1)).status === 404 && (await coord(key2)).status === 200, 'a new coordinator link stops the old one');
    const wrongKey = await call('POST /p/:slug/coordinator', 'POST', `/p/${w.slug}/coordinator`, { ip: b.ip(), body: { k: key1, action: 'add', text: 'From an old link' } });
    check(wrongKey.status === 404, 'an old coordinator link can’t add notes');
    if (rng.chance(0.5)) {
      await must(admin('/coordinator', 'PUT', '/coordinator', { on: false }), 200, 'coordinator off');
      check((await coord(key2)).status === 404, 'switched off, the coordinator link opens nothing');
    } else w.coordKey = key2;

    // Payment reminders by text.
    const pr = (await must(admin('/pay-reminders', 'GET', '/pay-reminders'), 200, 'pay reminders')).json<{ on: boolean; days: number; hasMobile: boolean }>();
    const days = rng.int(1, 30);
    const turnOn = await admin('/pay-reminders', 'PUT', '/pay-reminders', { on: true, days });
    const want = !canPlan ? 402 : !pr.hasMobile ? 400 : 200;
    check(turnOn.status === want || (want === 402 && turnOn.status === 403), 'payment reminders switch on only with the planner and a mobile', () => `want ${want}, got ${turnOn.status} ${turnOn.text.slice(0, 120)}`);
    if (turnOn.status === 200) check((await admin('/pay-reminders', 'GET', '/pay-reminders')).json<{ on: boolean; days: number }>().days === days, 'payment reminders keep their days');
    const turnOff = await admin('/pay-reminders', 'PUT', '/pay-reminders', { on: false, days: 3 });
    check(turnOff.status === 200 && turnOff.json<{ on: boolean }>().on === false, 'payment reminders can always be switched off', () => `${turnOff.status} ${turnOff.text.slice(0, 120)}`);
  }

  // 12l. Bulk edits and the backup (Guests → tick some → Set side / relationship / circles; Settings → Backup →
  //      Download). The ticked guests take the side, relationship and circles (circles tidied, each once, at most
  //      eight), and nobody else changes; the same change sent again (the page retrying) changes nothing more. A
  //      made-up guest id changes nothing. Then the owner's backup holds exactly this wedding: every guest and name
  //      on the list, every row its own (people, replies and seats hang off its own invitations and events), and no
  //      sign-in secrets.
  if (rng.chance(0.6)) {
    type Tie = { id: string; side: string; relation: string; circles: string[]; people: { name: string }[] };
    const ties = async () => (await must(admin('/guests', 'GET', '/guests'), 200, 'guest list')).json<{ guests: Tie[] }>().guests;
    const before = await ties();
    if (before.length) {
      const ticked = before.filter(() => rng.chance(0.3)).slice(0, rng.int(1, 60));
      if (!ticked.length) ticked.push(before[0]!);
      const CIRCLES = ['Uni crew', 'Netball', 'Work mates', 'Book club', 'uni CREW', ' Surf  club ', 'School, year 12', 'A very long circle name that goes on and on past forty letters'];
      const change = {
        ids: [...ticked.map((g) => g.id), ...(rng.chance(0.3) ? [`nobody-${w.i}`] : [])],
        ...(rng.chance(0.7) ? { side: rng.pick(['p1', 'p2', 'both', ''] as const) } : {}),
        ...(rng.chance(0.6) ? { relation: rng.pick(['', 'friend_uni', 'family_extended', 'work', 'neighbour'] as const) } : {}),
        ...(rng.chance(0.8) ? { addCircles: Array.from({ length: rng.int(1, 4) }, () => rng.pick(CIRCLES)) } : {}),
        ...(rng.chance(0.4) ? { removeCircles: [rng.pick(CIRCLES)] } : {}),
      } as { ids: string[]; side?: string; relation?: string; addCircles?: string[]; removeCircles?: string[] };
      const drop = new Set((change.removeCircles ?? []).map((x) => x.trim().toLowerCase()));
      // Sent twice (as the page may), so a circle both taken away and added ends up last, as it would by hand.
      const once = (cs: string[]) => (change.addCircles || change.removeCircles ? cleanCircles([...cs.filter((x) => !drop.has(x.toLowerCase())), ...(change.addCircles ?? [])]) : cs);
      const want = (g: Tie) => ({ side: change.side ?? g.side, relation: change.relation ?? g.relation, circles: once(once(g.circles)) });
      const r = await admin('/guests/bulk', 'POST', '/guests/bulk', change);
      check(r.status === 200 && r.json<{ updated: number }>().updated === ticked.length, 'a bulk change updates exactly the ticked guests', () => `${r.status} ${r.text.slice(0, 160)} (ticked ${ticked.length})`);
      const again = await admin('/guests/bulk', 'POST', '/guests/bulk', change);
      check(again.status === 200, 'the same bulk change sent again is fine', () => `${again.status} ${again.text.slice(0, 120)}`);
      const after = new Map((await ties()).map((g) => [g.id, g]));
      const tickedIds = new Set(ticked.map((g) => g.id));
      let wrong = '';
      for (const g of before) {
        const a = after.get(g.id);
        const exp = tickedIds.has(g.id) ? want(g) : { side: g.side, relation: g.relation, circles: g.circles };
        const got = a ? { side: a.side, relation: a.relation, circles: a.circles } : null;
        if (JSON.stringify(got) !== JSON.stringify(exp)) wrong ||= `${g.people[0]?.name}: ${JSON.stringify(got)} want ${JSON.stringify(exp)}`;
      }
      check(!wrong, 'after a bulk change, the ticked guests have it and nobody else changed', () => wrong);
      check([...after.values()].every((g) => g.circles.length <= 8 && g.circles.every((c) => c.length <= 40 && !c.includes(','))), 'circles stay tidy: at most eight, short, no commas');
      check((await admin('/guests/bulk', 'POST', '/guests/bulk', { ids: [`nobody-${w.i}`], side: 'p1' })).status === 404, 'a bulk change for nobody on the list changes nothing');
    }

    const bk = await admin('/settings/backup', 'GET', '/settings/backup');
    type Rows = Record<string, unknown>[];
    const j = bk.status === 200 ? bk.json<{ format: string; wedding: { id: string; slug: string }; events: Rows; invitations: Rows; people: Rows; rsvps: Rows; seating: { seats: Rows }; more: Record<string, Rows> }>() : null;
    check(!!j && j.format === 'wedding-backup' && j.wedding.id === w.id && j.wedding.slug === w.slug, 'the owner downloads their backup', () => `${bk.status} ${bk.text.slice(0, 160)}`);
    if (j) {
      const list = await ties();
      const live = j.invitations.filter((i) => !i.deleted_at);
      check(live.length === list.length, 'the backup has every guest on the list', () => `${live.length} in the backup, ${list.length} on the list`);
      const invIds = new Set(j.invitations.map((i) => String(i.id)));
      const evIds = new Set(j.events.map((e) => String(e.id)));
      const names = new Set(j.people.filter((p) => !p.deleted_at).map((p) => String(p.name)));
      const missing = list.flatMap((g) => g.people.map((p) => p.name)).filter((n) => !names.has(n));
      check(!missing.length, 'the backup has every name on the list', () => missing.slice(0, 3).join(', '));
      const rows = [j.events, j.invitations, ...Object.values(j.more).filter(Array.isArray)].flat();
      const foreign = rows.find((row) => row && typeof row === 'object' && 'wedding_id' in row && row.wedding_id !== w.id);
      check(!foreign, 'a backup holds only its own wedding’s rows', () => JSON.stringify(foreign).slice(0, 160));
      const stray = [...j.people.filter((p) => !invIds.has(String(p.invitation_id))), ...j.rsvps.filter((x) => !invIds.has(String(x.invitation_id))), ...j.seating.seats.filter((s) => !evIds.has(String(s.event_id)))];
      check(!stray.length, 'people, replies and seats in the backup are all its own', () => JSON.stringify(stray[0]).slice(0, 160));
      // Column names only (snake_case keys); a planner note that mentions a wifi password is the couple's own words.
      const secret = [...bk.text.matchAll(/"([a-z_]*(?:_hash|secret|refresh_enc)[a-z_]*)"\s*:/g)].map((m) => m[1]);
      check(!secret.length, 'a backup holds no sign-in secrets', () => secret.slice(0, 3).join(', '));
    }
  }

  // 12m. The photo wall, the shared album and the planner on the couple's phone calendar (Photos → Photo wall;
  //      Photos → Share the album; Planner → Add to my calendar). The wall starts off; switched on from two or three
  //      pages at the same moment it has one code, which shows this wedding's photos and opens them; a made-up code
  //      opens nothing; off stops the code, and on again makes a new one. The album starts closed to guests; once
  //      shared, each guest sees exactly the photos from the events they're invited to (a wedding guest never sees
  //      the 30th's, and the other way round), and can't open one from an event they're not invited to; closed
  //      again, it shows nothing. The calendar feed: a valid calendar with each event on its own day (in the
  //      wedding's time zone), every task not yet done once, "Replies close" when there's a reply-by date, and each
  //      entry once; a new link stops the old one, and off stops it.
  if (rng.chance(0.6)) {
    // The wall.
    const wall0 = await must(admin('/live', 'GET', '/live'), 200, 'photo wall');
    check(wall0.json<{ on: boolean }>().on === false, 'the photo wall starts off', () => wall0.text.slice(0, 120));
    const ons = await Promise.all(Array.from({ length: rng.int(2, 3) }, () => admin('/live', 'PUT', '/live', { on: true })));
    const codes = new Set(ons.filter((r) => r.status === 200).map((r) => r.json<{ code: string | null }>().code));
    check(ons.every((r) => r.status === 200) && codes.size === 1 && !codes.has(null), 'the photo wall switched on at the same moment has one code', () => `${ons.map((r) => r.status).join(',')} ${[...codes].join(' | ')}`);
    const code = [...codes][0] ?? '';
    const screen = (k: string, slug = w.slug) => call('GET /p/:slug/live', 'GET', `/p/${slug}/live?k=${encodeURIComponent(k)}`, { ip: b.ip() });
    const sc = await screen(code);
    const sj = sc.status === 200 ? sc.json<{ photos: { id: string; url: string }[]; posts: { id: string }[] }>() : null;
    const want = w.photos.map((p) => p.id).sort();
    check(!!sj && (want.length > 80 ? sj.photos.length === 80 : JSON.stringify(sj.photos.map((p) => p.id).sort()) === JSON.stringify(want)), 'the photo wall shows this wedding’s photos', () => `${sc.status} ${sj?.photos.length} of ${want.length} ${sc.text.slice(0, 120)}`);
    check(!!sj && sj.posts.length <= 30, 'the photo wall shows at most 30 posts', () => `${sj?.posts.length}`);
    const one = sj?.photos[0];
    if (one) {
      const r = await call('GET /p/:slug/live/photo/:id', 'GET', one.url.replace(/^\/api/, ''), { ip: b.ip() });
      check(r.status === 200 && r.text.length > 0, 'a photo on the wall opens', () => `${r.status}`);
    }
    check((await screen(`made-up-${w.i}-code-1234`)).status === 404, 'a made-up photo wall code opens nothing');
    if (rng.chance(0.6)) {
      const off = await admin('/live', 'PUT', '/live', { on: false });
      check(off.status === 200 && off.json<{ on: boolean }>().on === false, 'the photo wall switches off', () => `${off.status} ${off.text.slice(0, 120)}`);
      check((await screen(code)).status === 404, 'once off, the photo wall’s code opens nothing');
      if (one) check((await call('GET /p/:slug/live/photo/:id', 'GET', one.url.replace(/^\/api/, ''), { ip: b.ip() })).status === 404, 'once off, the wall’s photos don’t open');
      if (rng.chance(0.5)) {
        const again = await admin('/live', 'PUT', '/live', { on: true });
        const k2 = again.status === 200 ? again.json<{ code: string | null }>().code : null;
        check(!!k2 && k2 !== code, 'on again, the photo wall has a new code', () => `${again.status} ${k2}`);
        if (k2) {
          check((await screen(k2)).status === 200, 'the new photo wall code opens');
          w.liveCode = k2;
        }
      }
    } else w.liveCode = code;

    // The album.
    const al0 = await must(admin('/album', 'GET', '/album'), 200, 'album');
    check(al0.json<{ on: boolean }>().on === false, 'the album starts closed to guests', () => al0.text.slice(0, 120));
    const guestsNow = w.houses.filter((h) => h.token && h.invited.length);
    const lookers = guestsNow.filter(() => rng.chance(0.2)).slice(0, 3);
    if (!lookers.length && guestsNow[0]) lookers.push(guestsNow[0]);
    const album = (h: House) => call('GET /p/:slug/album', 'GET', `/p/${w.slug}/album?g=${h.token}`, { ip: b.ip() });
    for (const h of lookers.slice(0, 1)) {
      const r = await album(h);
      check(r.status === 404 && r.json<{ error: { code: string } }>().error.code === 'not_yet', 'before it’s shared, guests see no album', () => `${r.status} ${r.text.slice(0, 120)}`);
    }
    const shared = await admin('/album', 'PUT', '/album', { on: true });
    check(shared.status === 200 && shared.json<{ on: boolean }>().on === true, 'the album is shared', () => `${shared.status} ${shared.text.slice(0, 120)}`);
    for (const h of lookers) {
      const r = await album(h);
      const j = r.status === 200 ? r.json<{ photos: { id: string; url: string }[]; events: { key: string }[] }>() : null;
      const mine = w.photos.filter((p) => isInvited(w, h, p.ev)).map((p) => p.id).sort();
      check(!!j && JSON.stringify(j.photos.map((p) => p.id).sort()) === JSON.stringify(mine), 'a guest’s album has exactly the photos from their own events', () => `${r.status} ${j?.photos.length} want ${mine.length} (events ${evKeys(w, h).join(',')}) ${r.text.slice(0, 100)}`);
      check(!!j && JSON.stringify(j.events.map((e) => e.key).sort()) === JSON.stringify(evKeys(w, h).slice().sort()), 'a guest’s album lists only their own events', () => `${JSON.stringify(j?.events)} want ${evKeys(w, h).join(',')}`);
      const p = j?.photos[0];
      if (p) {
        const o = await call('GET /p/:slug/album/:id', 'GET', p.url.replace(/^\/api/, ''), { ip: b.ip() });
        check(o.status === 200 && o.text.length > 0, 'a photo in the album opens', () => `${o.status}`);
      }
      const notMine = w.photos.find((x) => !isInvited(w, h, x.ev));
      if (notMine) {
        const o = await call('GET /p/:slug/album/:id', 'GET', `/p/${w.slug}/album/${notMine.id}?g=${h.token}`, { ip: b.ip() });
        check(o.status === 404, 'a guest can’t open a photo from an event they’re not invited to', () => `${o.status} (photo from ${notMine.ev}, guest invited to ${evKeys(w, h).join(',')})`);
      }
    }
    check((await call('GET /p/:slug/album', 'GET', `/p/${w.slug}/album?g=NotAToken${w.i}`, { ip: b.ip() })).status === 404, 'a made-up link opens no album');
    if (rng.chance(0.4)) {
      const closed = await admin('/album', 'PUT', '/album', { on: false });
      check(closed.status === 200 && closed.json<{ on: boolean }>().on === false, 'the album is closed again', () => `${closed.status} ${closed.text.slice(0, 120)}`);
      for (const h of lookers.slice(0, 1)) check((await album(h)).status === 404, 'once closed, guests see no album');
      const p = w.photos.find((x) => lookers[0] && isInvited(w, lookers[0], x.ev));
      if (p && lookers[0]) check((await call('GET /p/:slug/album/:id', 'GET', `/p/${w.slug}/album/${p.id}?g=${lookers[0].token}`, { ip: b.ip() })).status === 404, 'once closed, the album’s photos don’t open');
    } else if (lookers[0]) w.albumToken = lookers[0].token;

    // The planner's calendar feed.
    const cal0 = await must(admin('/planner-calendar', 'GET', '/planner-calendar'), 200, 'planner calendar');
    check(cal0.json<{ url: string }>().url === '', 'the planner’s calendar link starts off', () => cal0.text.slice(0, 120));
    const keyIn = (url: string) => /\/api\/cal\/([^/]+)\/([^/]+)\.ics$/.exec(url);
    const feed = (key: string, wid = w.id) => call('GET /cal/:wid/:key.ics', 'GET', `/cal/${wid}/${key}.ics`, { ip: b.ip() });
    const on1 = await admin('/planner-calendar', 'PUT', '/planner-calendar', { on: true });
    const m1 = on1.status === 200 ? keyIn(on1.json<{ url: string }>().url) : null;
    check(!!m1 && m1[1] === w.id, 'the planner’s calendar link is made', () => `${on1.status} ${on1.text.slice(0, 160)}`);
    if (m1) {
      let key = m1[2]!;
      if (rng.chance(0.4)) {
        const on2 = await admin('/planner-calendar', 'PUT', '/planner-calendar', { on: true });
        const m2 = on2.status === 200 ? keyIn(on2.json<{ url: string }>().url) : null;
        check(!!m2 && m2[2] !== key, 'a new planner calendar link is different', () => `${on2.status} ${on2.text.slice(0, 120)}`);
        if (m2) {
          check((await feed(key)).status === 404, 'the old planner calendar link stops working');
          key = m2[2]!;
        }
      }
      const r = await feed(key);
      const ics = r.status === 200 ? icsProblems(r.text) : null;
      check(!!ics && !ics.problems.length, 'the planner’s calendar is a valid calendar', () => `${r.status} ${ics?.problems.slice(0, 3).join('; ') ?? r.text.slice(0, 120)}`);
      if (ics) {
        // Each VEVENT's own properties, in order.
        const vevents: Record<string, string>[] = [];
        let cur: Record<string, string> | null = null;
        for (const p of ics.props) {
          if (p.name === 'BEGIN' && p.value === 'VEVENT') cur = {};
          else if (p.name === 'END' && p.value === 'VEVENT' && cur) {
            vevents.push(cur);
            cur = null;
          } else if (cur && !(p.name in cur)) cur[p.name] = p.value;
        }
        const uids = vevents.map((v) => v.UID ?? '');
        const dup = uids.find((u, k) => uids.indexOf(u) !== k);
        check(!dup, 'each entry in the planner’s calendar is there once', () => `${dup} twice`);
        const unesc = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
        for (const e of w.events) {
          const v = vevents.find((x) => x.UID === `event-${e.key}-${w.id}@wedding-platform`);
          const day = ymdIn(w.tz, new Date(e.startsAt)).replace(/-/g, '');
          check(!!v && v.DTSTART === day && unesc(v.SUMMARY ?? '') === e.name, 'each event is in the planner’s calendar on its own day', () => `${e.key}: ${JSON.stringify(v)} want ${day} "${e.name}"`);
        }
        type Task = { id: string; done: boolean };
        const cl = (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/checklist'), 200, 'checklist')).json<{ data: { tasks: Task[] } }>();
        const open = cl.data.tasks.filter((t) => !t.done).map((t) => `task-${t.id}-${w.id}@wedding-platform`).sort();
        const got = uids.filter((u) => u.startsWith('task-')).sort();
        check(JSON.stringify(got) === JSON.stringify(open), 'every task not yet done is in the planner’s calendar, once', () => `${got.length} in the calendar, ${open.length} not done`);
        if (w.rsvpClose !== undefined) {
          const rc = vevents.find((x) => x.UID === `rsvp-close-${w.id}@wedding-platform`);
          check(w.rsvpClose ? !!rc && rc.DTSTART === w.rsvpClose.replace(/-/g, '') : !rc, 'the reply-by date is in the planner’s calendar (when there is one)', () => `${JSON.stringify(rc)} want "${w.rsvpClose}"`);
        }
      }
      if (rng.chance(0.4)) {
        const off = await admin('/planner-calendar', 'PUT', '/planner-calendar', { on: false });
        check(off.status === 200 && off.json<{ url: string }>().url === '', 'the planner’s calendar link switches off', () => `${off.status} ${off.text.slice(0, 120)}`);
        check((await feed(key)).status === 404, 'once off, the planner’s calendar link stops working');
      } else w.calKey = key;
    }
  }

  // 12n. Sharing the wedding (Settings → People who can sign in). The couple invites one to three people: their
  //      partner as an owner, a planner as an editor, family as a viewer. An invitation sent again stops the old
  //      link; a cancelled one stops its link. Each joins from their link, some tapping Join twice at the same
  //      moment (joined once, never a crash), and the link works once. A viewer reads the guest list without
  //      anyone's invitation link and can't change a guest, invite anyone or see emails; an editor sees the links
  //      but can't invite or remove anyone. The partner leaving while the main account steps down, at the same
  //      moment, still leaves the wedding an owner. Someone removed can't open the wedding again, and a member
  //      opens no other wedding (crossProbes).
  if (rng.chance(0.35)) {
    type Members = { members: { id: string; email: string; role: string; relation: string }[]; invites: { id: string; email: string; role: string }[] };
    const asMember = (label: string, method: string, path: string, cookie: string, body?: unknown) =>
      call(`${method} /a/w/:wid${label}`, method, `/a/w/${w.id}${path}`, { cookie, ...(body !== undefined ? { body } : {}) });
    const members = async (cookie = w.cookie) => asMember('/members', 'GET', '/members', cookie);
    const tokenOf = (r: Res) => new URL(r.json<{ link: string }>().link).searchParams.get('t') ?? '';
    const invitePage = (t: string) => call('GET /a/invite/:token', 'GET', `/a/invite/${t}`, { ip: b.ip() });
    const roster = [
      { role: 'owner', relation: 'partner' },
      { role: 'editor', relation: rng.pick(['planner', 'celebrant', 'venue']) },
      { role: 'viewer', relation: rng.pick(['family', 'friend', 'party']) },
    ].filter((_, k) => k === 0 || rng.chance(0.7));
    const people = roster.map((r, k) => ({ ...r, email: `helper${w.i}-${k}@example.com`, pass: `helper-pass-${w.i}-${k}`, t: '', cookie: '', id: '' }));
    const invite = async (p: (typeof people)[number]) =>
      (p.t = tokenOf(await must(admin('/members/invite', 'POST', '/members/invite', { email: p.email, role: p.role, relation: p.relation }), 200, 'invite someone to the wedding')));
    for (const p of people) await invite(p);
    if (rng.chance(0.5)) {
      const p = rng.pick(people);
      const old = p.t;
      await invite(p);
      check((await invitePage(old)).status === 410, 'an invitation sent again stops the old link');
    }
    if (rng.chance(0.3)) {
      const p = rng.pick(people);
      const inv = (await must(members(), 200, 'people who can sign in')).json<Members>().invites.find((x) => x.email === p.email);
      check(!!inv && inv.role === p.role, 'a sent invitation is listed, with its role', () => JSON.stringify(inv));
      if (inv) {
        await must(admin('/members/invites/:id', 'DELETE', `/members/invites/${inv.id}`), 200, 'cancel an invitation');
        check((await invitePage(p.t)).status === 410, 'a cancelled invitation’s link stops');
        await invite(p);
      }
    }
    for (const p of people) {
      const g = await invitePage(p.t);
      const gj = g.status === 200 ? g.json<{ email: string; role: string; hasAccount: boolean }>() : null;
      check(!!gj && gj.email === p.email && gj.role === p.role && !gj.hasAccount, 'an invitation link shows who it’s for and as what', () => `${g.status} ${g.text.slice(0, 120)}`);
      const body = { passcode: p.pass, firstName: rng.pick(FIRST), lastName: rng.pick(LAST) };
      const twice = rng.chance(0.3);
      const rs = await Promise.all(Array.from({ length: twice ? 2 : 1 }, () => call('POST /a/invite/:token', 'POST', `/a/invite/${p.t}`, { ip: b.ip(), body })));
      const joined = rs.filter((r) => r.status === 200);
      check(joined.length === 1 && rs.every((r) => r.status === 200 || r.status === 410), twice ? 'Join tapped twice at the same moment joins once' : 'joining the wedding from an invitation', () =>
        rs.map((r) => `${r.status} ${r.text.slice(0, 100)}`).join(' | '),
      );
      if (!joined[0]) continue;
      p.cookie = (joined[0].headers.get('set-cookie') ?? '').split(';')[0]!;
      const ws = joined[0].json<{ weddings: { id: string; role: string }[] }>().weddings;
      check(ws.length === 1 && ws[0]!.id === w.id && ws[0]!.role === p.role, 'once joined, they have this wedding only, with their role', () => JSON.stringify(ws));
      check((await call('POST /a/invite/:token', 'POST', `/a/invite/${p.t}`, { ip: b.ip(), body })).status === 410, 'an invitation link works once');
    }
    const joined = people.filter((p) => p.cookie);
    const list = (await must(members(), 200, 'people who can sign in')).json<Members>();
    for (const p of joined) {
      const m = list.members.filter((x) => x.email === p.email);
      check(m.length === 1 && m[0]!.role === p.role && m[0]!.relation === p.relation, 'everyone who joined is listed once, with their role and who they are', () => JSON.stringify(m));
      p.id = m[0]?.id ?? '';
    }
    check(list.members.length === 1 + joined.length && list.invites.length === 0, 'the couple and each person who joined, with no invitation left waiting', () => `${list.members.length} people, ${list.invites.length} waiting`);
    const mainId = list.members.find((m) => m.email === w.email)?.id ?? '';
    const mine = await guests();
    const viewer = joined.find((p) => p.role === 'viewer');
    if (viewer) {
      const g = await asMember('/guests', 'GET', '/guests', viewer.cookie);
      const gj = g.status === 200 ? g.json<{ guests: unknown[]; links: Record<string, string> }>() : null;
      check(!!gj && gj.guests.length === mine.guests.length && Object.keys(gj.links).length === 0, 'a viewer sees the guest list but nobody’s invitation link', () => `${g.status} ${gj?.guests.length} of ${mine.guests.length}, ${Object.keys(gj?.links ?? {}).length} links`);
      const h = w.houses.find((x) => x.id);
      if (h) check((await asMember('/guests/:id', 'PATCH', `/guests/${h.id}`, viewer.cookie, { party: 'Changed by a viewer' })).status === 403, 'a viewer can’t change a guest');
      check((await asMember('/members/invite', 'POST', '/members/invite', viewer.cookie, { email: `nope${w.i}@example.com`, role: 'owner', relation: 'other' })).status === 403, 'a viewer can’t invite anyone');
      const vm = (await members(viewer.cookie)).json<Members>();
      check(vm.members.every((m) => m.email === '' || m.email === viewer.email) && vm.invites.length === 0, 'a viewer sees who’s who, not their emails');
    }
    const editor = joined.find((p) => p.role === 'editor');
    if (editor) {
      const g = await asMember('/guests', 'GET', '/guests', editor.cookie);
      check(g.status === 200 && Object.keys(g.json<{ links: Record<string, string> }>().links).length === Object.keys(mine.links).length, 'an editor sees the guest list with everyone’s invitation link', () => `${g.status}`);
      check((await asMember('/members/invite', 'POST', '/members/invite', editor.cookie, { email: `nope${w.i}@example.com`, role: 'owner', relation: 'other' })).status === 403, 'an editor can’t invite anyone');
      check((await asMember('/members/:uid', 'DELETE', `/members/${mainId}`, editor.cookie)).status === 403, 'an editor can’t remove anyone');
    }
    const partner = joined.find((p) => p.role === 'owner');
    if (partner && mainId && rng.chance(0.6)) {
      // The partner leaves while the main account steps down to editor, at the same moment.
      const [a, d] = await Promise.all([asMember('/members/:uid', 'PATCH', `/members/${mainId}`, w.cookie, { role: 'editor' }), asMember('/members/:uid', 'DELETE', `/members/${partner.id}`, partner.cookie)]);
      const owners = (await b.t.db.prepare(`SELECT COUNT(*) AS n FROM membership WHERE wedding_id = ? AND role = 'owner'`).bind(w.id).first<{ n: number }>())?.n ?? 0;
      check(owners >= 1 && [a.status, d.status].sort().join() === '200,409', 'the partner leaving as the main account steps down still leaves the wedding an owner', () => `step down ${a.status}, leave ${d.status}, ${owners} owners`);
      // Back as it was for the rest of the run: the main account an owner.
      if (a.status === 200) {
        if (d.status === 200) await b.t.db.prepare(`UPDATE membership SET role = 'owner' WHERE wedding_id = ? AND user_id = ?`).bind(w.id, mainId).run();
        else await must(asMember('/members/:uid', 'PATCH', `/members/${mainId}`, partner.cookie, { role: 'owner' }), 200, 'the partner makes the main account an owner again');
      }
      if (d.status === 200) {
        check((await members(partner.cookie)).status === 404, 'someone who left can’t open the wedding');
        partner.cookie = '';
      }
    }
    const gone = joined.find((p) => p.cookie && p.role !== 'owner' && rng.chance(0.4));
    if (gone) {
      await must(admin('/members/:uid', 'DELETE', `/members/${gone.id}`), 200, 'remove someone from the wedding');
      check((await asMember('/overview', 'GET', '/overview', gone.cookie)).status === 404, 'someone removed can’t open the wedding');
      gone.cookie = '';
    }
    w.memberCookie = joined.find((p) => p.cookie)?.cookie;
  }

  // 12o. Sending from the couple's own phone (Settings → Texting → My own phone, free; Texts → Ready to send from your
  //      phone). Chosen, a Send now to everyone coming texts nobody from the server: each guest coming with a mobile
  //      gets one message ready, to their own number, in the text's words with every blank filled, and the batch and
  //      Overview's "Needs you" agree. The same Send now retried (same key) gives the first answer and adds nothing.
  //      The couple steps through: Sent, next (some tapped twice at the same moment: marked once) or Skip; the counts
  //      follow, and a message already done can't be marked again. A guest removed with a message waiting drops off
  //      the list (and isn't counted), and stays off when put back. Another wedding can't mark them (crossProbes).
  if (w.plan !== 'basic' && rng.chance(0.35)) {
    type Own = {
      via: string;
      chosen: boolean;
      ready: { id: string; invitationId: string | null; campaignId: string | null; name: string; phone: string; message: string; body: string }[];
      batches: { message: string; count: number }[];
      sent: number;
    };
    const own = async () => (await must(admin('/own-phone', 'GET', '/own-phone'), 200, 'ready to send from your phone')).json<Own>();
    const needsYou = async () => (await must(admin('/overview', 'GET', '/overview'), 200, 'overview')).json<{ needsYou: { kind: string; title: string }[] }>().needsYou.find((n) => n.kind === 'own-phone')?.title ?? '';
    const before = await own();
    const via = await admin('/own-phone/send-via', 'PUT', '/own-phone/send-via', { sendVia: 'phone' });
    check(via.status === 200 && via.json<{ via: string }>().via === 'phone', 'choosing “my own phone” saves', () => `${via.status} ${via.text.slice(0, 120)}`);
    check((await admin('/own-phone/send-via', 'PUT', '/own-phone/send-via', { sendVia: 'pigeon' })).status === 400, 'a made-up way of sending is refused');
    const now = await own();
    check(now.via === 'phone' && now.chosen, 'the way of sending reads back as chosen', () => `${now.via} ${now.chosen}`);
    const name = `From my phone ${w.i}`;
    const words = rng.pick(['Hi {first}, see you soon!', 'Hi {first}, from {couple}: replies close {rsvp_by}.', 'Hi {first}! {partner1} & {partner2}', 'Hi {first}, your invitation: {link}']);
    const id = (await must(admin('/texts', 'POST', '/texts', { name, audience: { attending: 'wedding' }, body: words }), 200, 'new text')).json<{ id: string }>().id;
    const coming = w.houses.filter((h) => h.id && h.phone && comingN(w, h, 'wedding') > 0);
    const key = { 'Idempotency-Key': crypto.randomUUID() };
    const s1 = await admin('/texts/:cid/send', 'POST', `/texts/${id}/send`, {}, key);
    check(s1.status === 200 && s1.json<{ phone: number }>().phone === coming.length, 'Send now readies one message for each guest coming with a mobile', () => `${s1.status} ${s1.text.slice(0, 160)}, want ${coming.length}`);
    const s2 = await admin('/texts/:cid/send', 'POST', `/texts/${id}/send`, {}, key);
    check(s2.status === 200 && s2.text === s1.text, 'Send now retried (same key) gives the first answer', () => `${s2.status} ${s2.text.slice(0, 160)} vs ${s1.text.slice(0, 160)}`);
    const texted = (await b.t.db.prepare(`SELECT COUNT(*) AS n FROM sms_out WHERE campaign_id = ?`).bind(id).first<{ n: number }>())?.n ?? -1;
    check(texted === 0, 'with my own phone chosen, the server texts nobody', () => `${texted} texts`);
    const after = await own();
    const mine = after.ready.filter((m) => m.campaignId === id);
    const byInv = new Map(mine.map((m) => [m.invitationId, m]));
    const digits = (x: string) => x.replace(/\D/g, '').slice(-9);
    check(
      mine.length === coming.length && byInv.size === coming.length && coming.every((h) => digits(byInv.get(h.id)?.phone ?? '') === digits(h.phone!)),
      'one message ready for each guest coming, to their own mobile, once',
      () => `${mine.length} ready (${byInv.size} guests), want ${coming.length}; ${coming.filter((h) => digits(byInv.get(h.id)?.phone ?? '') !== digits(h.phone!)).length} on the wrong number`,
    );
    check(mine.every((m) => m.message === name && m.name !== 'A guest' && !/\{[a-z_0-9]+\}/i.test(m.body)), 'each ready message names its guest and has every blank filled', () => String(JSON.stringify(mine.find((m) => m.message !== name || m.name === 'A guest' || /\{[a-z_0-9]+\}/i.test(m.body)))).slice(0, 200));
    check((after.batches.find((x) => x.message === name)?.count ?? 0) === coming.length, 'the batch counts them', () => JSON.stringify(after.batches));
    const nyTitle = await needsYou();
    check(after.ready.length ? nyTitle.startsWith(`${after.ready.length} `) : nyTitle === '', 'Overview’s Needs you counts what’s ready', () => `“${nyTitle}” vs ${after.ready.length} ready`);

    // Sent, next and Skip: a few at once, some tapped twice at the same moment.
    const picked = mine.slice(0, rng.int(0, Math.min(mine.length, 12)));
    let sent = 0;
    await Promise.all(
      picked.map(async (m) => {
        const what = rng.chance(0.75) ? 'sent' : 'skip';
        const twice = rng.chance(0.25);
        if (what === 'sent') sent++;
        const rs = await Promise.all(Array.from({ length: twice ? 2 : 1 }, () => admin('/own-phone/:id/:what', 'POST', `/own-phone/${m.id}/${what}`, {})));
        check(rs.filter((r) => r.status === 200).length === 1 && rs.every((r) => r.status === 200 || r.status === 404), twice ? '“Sent, next” tapped twice at the same moment marks it once' : 'a ready message is marked', () =>
          rs.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '),
        );
      }),
    );
    const end = await own();
    const gone = new Set(picked.map((m) => m.id));
    check(end.sent === before.sent + sent && end.ready.length === after.ready.length - picked.length && !end.ready.some((m) => gone.has(m.id)), 'sent and skipped messages leave the list, and the sent count follows', () =>
      `${end.sent} sent (want ${before.sent + sent}), ${end.ready.length} ready (want ${after.ready.length - picked.length})`,
    );
    if (picked[0]) check((await admin('/own-phone/:id/:what', 'POST', `/own-phone/${picked[0].id}/sent`, {})).status === 404, 'a message already done can’t be marked again');

    // A guest removed with a message waiting: off the list and the count, and still off once put back.
    const left = end.ready.filter((m) => m.campaignId === id);
    const target = left.length && rng.chance(0.5) ? rng.pick(left) : null;
    const h = target ? w.houses.find((x) => x.id === target.invitationId) : undefined;
    if (target && h) {
      check((await admin('/guests/:id', 'DELETE', `/guests/${h.id}`)).status === 200, 'a guest is removed');
      for (const e of w.events) for (const pid of h.personIds) delete w.seats[e.key]?.[pid];
      const x = await own();
      check(!x.ready.some((m) => m.invitationId === h.id) && x.ready.length === end.ready.length - 1, 'a removed guest’s ready message leaves the list', () => `${x.ready.length} ready, want ${end.ready.length - 1}`);
      const t2 = await needsYou();
      check(x.ready.length ? t2.startsWith(`${x.ready.length} `) : t2 === '', 'Needs you doesn’t count a removed guest’s message', () => `“${t2}” vs ${x.ready.length}`);
      check((await admin('/own-phone/:id/:what', 'POST', `/own-phone/${target.id}/sent`, {})).status === 404, 'a removed guest’s message can’t be marked sent');
      const back = await admin('/guests/:id/restore', 'POST', `/guests/${h.id}/restore`, {});
      check(back.status === 200, 'a removed guest is put back', () => `${back.status} ${back.text.slice(0, 120)}`);
      if (back.status === 200) {
        h.version = back.json<{ guest: { version: number } }>().guest.version;
        check(!(await own()).ready.some((m) => m.invitationId === h.id), 'put back, their old message stays off the list');
      } else {
        w.houses.splice(w.houses.indexOf(h), 1);
        for (const e of w.events) for (const pid of h.personIds) delete w.published[e.key]?.seats[pid];
      }
    }
    w.phoneMsg = (await own()).ready[0]?.id;
  }

  // 12p. Their own venue and the Home banner photo (send-19, merged 27 Dec). Own venue: none at first; half a pin,
  //      a one-letter name and a venue not on the list are refused; added by hand (some first saves sent two to
  //      four at once, as a double tap or two tabs: one venue, never two), it reads back and never shows in the
  //      shared list's search; chosen from the list when there is one; taken away (twice is fine). Banner: not a
  //      photo is refused; one to three photos chosen at the same moment leave one banner and nothing else in
  //      storage; the same photo twice is one; served to the couple only; removed (and Remove with a photo at the
  //      same moment leaves storage tidy). Another wedding can't read, change or remove either (crossProbes).
  if (rng.chance(0.4)) {
    type V = { venue: { name: string; address: string; lat: number | null; lon: number | null; listedId: string } | null };
    const venue = async () => (await must(admin('/own-venue', 'GET', '/own-venue'), 200, 'own venue')).json<V>().venue;
    const privateRows = async () => (await b.t.db.prepare(`SELECT COUNT(*) AS n FROM venues WHERE visibility = 'private' AND wedding_id = ?`).bind(w.id).first<{ n: number }>())?.n ?? -1;
    check((await venue()) === null, 'no venue of their own at first');
    check((await admin('/own-venue', 'PUT', '/own-venue', { name: 'Our place', lat: -33.4 })).status === 400, 'half a pin is refused');
    check((await admin('/own-venue', 'PUT', '/own-venue', { name: 'X' })).status === 400, 'a one-letter venue name is refused');
    check((await admin('/own-venue', 'PUT', '/own-venue', { listedId: 'vs_not_a_venue' })).status === 404, 'a venue not on the list is refused');
    const names = Array.from({ length: rng.chance(0.5) ? rng.int(2, 4) : 1 }, (_, k) => `${rng.pick(['Gran’s farm', 'The back paddock', 'Uncle’s shed', 'Te Aroha hall', 'Ngọc’s garden 🌸'])} ${w.i}-${k}`);
    const pin = rng.chance(0.7) ? { lat: -(rng.int(1200, 4300) / 100), lon: rng.int(11300, 15300) / 100 } : { lat: null, lon: null };
    const puts = await Promise.all(names.map((name) => admin('/own-venue', 'PUT', '/own-venue', { name, address: rng.chance(0.5) ? `${rng.int(1, 999)} Example Road` : '', ...pin })));
    check(puts.every((r) => r.status === 200), 'their own venue saves', () => puts.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
    const rows = await privateRows();
    check(rows === 1, names.length > 1 ? `${names.length} first saves at the same moment leave one venue` : 'one venue of their own', () => `${rows} rows`);
    const mine = await venue();
    check(!!mine && names.includes(mine.name) && mine.lat === pin.lat && mine.lon === pin.lon && mine.listedId === '', 'their own venue reads back', () => JSON.stringify(mine));
    if (mine) {
      const q = encodeURIComponent(mine.name.split(' ').slice(0, 2).join(' '));
      const hits = await admin('/own-venue/search', 'GET', `/own-venue/search?q=${q}`);
      check(hits.status === 200 && !hits.text.includes(mine.name), 'their own venue is never in the shared list’s search', () => `${hits.status} ${hits.text.slice(0, 160)}`);
      w.ownVenue = mine.name;
    }
    const listed = (await must(admin('/own-venue/search', 'GET', `/own-venue/search?q=${rng.pick(['estate', 'hall', 'garden', 'house', 'park'])}`), 200, 'venue search')).json<{ venues: { id: string; name: string }[] }>().venues;
    if (listed.length && rng.chance(0.5)) {
      const pick = rng.pick(listed);
      const ch = await admin('/own-venue', 'PUT', '/own-venue', { listedId: pick.id });
      const got = ch.status === 200 ? ch.json<V>().venue : null;
      check(got?.listedId === pick.id && got.name === pick.name, 'a venue chosen from the list reads back', () => `${ch.status} ${ch.text.slice(0, 120)}`);
      check((await privateRows()) === 1, 'choosing from the list changes their one venue, no second');
      w.ownVenue = got?.name ?? w.ownVenue;
    }
    if (rng.chance(0.3)) {
      check((await admin('/own-venue', 'DELETE', '/own-venue')).status === 200, 'their own venue is taken away');
      check((await admin('/own-venue', 'DELETE', '/own-venue')).status === 200, 'taking it away twice is fine');
      check((await venue()) === null && (await privateRows()) === 0, 'taken away, it’s gone');
      w.ownVenue = undefined;
    }

    // The Home banner photo.
    const photo = (fill: number, n = 300 + fill) => {
      const x = new Uint8Array(n).fill(fill);
      x.set([0xff, 0xd8, 0xff, 0xe0]);
      return x;
    };
    const putPhoto = (bytes: Uint8Array) => call('PUT /a/w/:wid/home-banner', 'PUT', `/a/w/${w.id}/home-banner`, { cookie: w.cookie, bytes, headers: { 'content-type': 'image/jpeg', 'X-Photo-Upload': '1' } });
    const stored = () => [...b.bucket.keys()].filter((k) => k.startsWith(`w/${w.id}/home-banner/`));
    const pointed = async () => (await b.t.db.prepare(`SELECT home_banner_key AS k FROM wedding WHERE id = ?`).bind(w.id).first<{ k: string | null }>())?.k ?? null;
    check((await putPhoto(new TextEncoder().encode('<svg>not a photo</svg>'))).status === 400, 'a banner that isn’t a photo is refused');
    const fills = Array.from({ length: rng.int(1, 3) }, () => rng.int(1, 250));
    const bs = await Promise.all(fills.map((f) => putPhoto(photo(f))));
    check(bs.every((r) => r.status === 200), 'the banner photo saves', () => bs.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
    const k1 = await pointed();
    check(!!k1 && JSON.stringify(stored()) === JSON.stringify([k1]), fills.length > 1 ? `${fills.length} banner photos at the same moment leave one, nothing else stored` : 'one banner photo stored', () => `${k1} vs ${JSON.stringify(stored())}`);
    const again = await putPhoto(photo(fills[0]!));
    check(again.status === 200 && stored().length === 1, 'the same banner photo again is one', () => `${again.status} ${stored().length}`);
    const seen = await call('GET /a/w/:wid/home-banner', 'GET', `/a/w/${w.id}/home-banner`, { cookie: w.cookie });
    check(seen.status === 200, 'the couple sees their banner photo', () => `${seen.status}`);
    check((await call('GET /a/w/:wid/home-banner', 'GET', `/a/w/${w.id}/home-banner`)).status === 401, 'signed out, there’s no banner photo');
    w.banner = true;
    if (rng.chance(0.4)) {
      const race = rng.chance(0.5);
      const rs = await Promise.all([admin('/home-banner', 'DELETE', '/home-banner'), ...(race ? [putPhoto(photo(251))] : [])]);
      check(rs.every((r) => r.status === 200), 'the banner photo is removed', () => rs.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
      const k2 = await pointed();
      check(JSON.stringify(stored()) === JSON.stringify(k2 ? [k2] : []), race ? 'Remove and a new banner photo at the same moment leave storage tidy' : 'removed, the banner photo is gone from storage', () => `${k2} vs ${JSON.stringify(stored())}`);
      w.banner = !!k2;
    }
  }

  // 12q. The wedding's own email (Messages → Email; Settings → Email). Their own address (a bad one refused; one
  //      to three saves at the same moment, the same address, all fine); emails arriving: from a guest's email (on
  //      their invitation: sorted to them, sometimes the same email delivered two or three times at once, kept
  //      once), a stranger's quote (sorted as a vendor), a hello (other), and one to an address no wedding has
  //      (dropped). "Email everyone their invitation" pressed one to three times at the same moment: each guest
  //      with an email gets one invitation, never two, up to the day's 40, and the allowance counts each once;
  //      pressed again, nobody gets a second. Writing to a guest; 21 people at once is refused; over the day's
  //      allowance is refused, not half-sent. Archived: off the inbox, in Archived. Another wedding can't read the
  //      inbox, take the address, or get its emails (crossProbes; two weddings choosing one address at once: one
  //      gets it).
  if (rng.chance(0.45)) {
    type Settings = { address: string; canSend: boolean; left: number; perDay: number };
    type Inbox = { address: string; emails: { id: string; from: string; subject: string; kind: string; invitationId: string | null; guest: string | null; sent: boolean; to: string }[] };
    const settings = async () => (await must(admin('/inbox/settings', 'GET', '/inbox/settings'), 200, 'email settings')).json<Settings>();
    const inbox = async (q = '') => (await must(admin('/inbox', 'GET', `/inbox${q}`), 200, 'email inbox')).json<Inbox>();
    const s0 = await settings();
    check(s0.address === '' && !s0.canSend && s0.left === s0.perDay, 'no address of their own at first, nothing sent yet', () => JSON.stringify(s0));
    check((await admin('/inbox/settings/address', 'PUT', '/inbox/settings/address', { address: 'not an email' })).status === 400, 'an address that isn’t an email is refused');
    const addr = `w${w.i}-inbox@ourwedding.example`;
    const saves = await Promise.all(Array.from({ length: rng.int(1, 3) }, () => admin('/inbox/settings/address', 'PUT', '/inbox/settings/address', { address: rng.chance(0.3) ? addr.toUpperCase() : addr })));
    check(saves.every((r) => r.status === 200), saves.length > 1 ? `${saves.length} saves of their address at the same moment all save` : 'their own address saves', () => saves.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
    const s1 = await settings();
    check(s1.address === addr && s1.canSend, 'their address reads back, and email can go', () => JSON.stringify(s1));
    w.inboxAddr = addr;

    // Emails arriving.
    let n = 0;
    const deliver = async (to: string, from: string, name: string, subject: string, body: string, id = `<m${w.i}-${++n}@stress.example>`) => {
      const raw = `From: ${name ? `${name} <${from}>` : from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nMessage-ID: ${id}\r\n\r\n${body}`;
      try {
        return await receiveEmail({ from, to, raw: new Blob([enc.encode(raw)]).stream(), headers: new Headers() }, b.env);
      } catch (e) {
        if (BRIDGE.test(`${String(e)} ${String((e as { cause?: unknown })?.cause ?? '')}`) || TRANSPORT.test(String((e as Error)?.stack ?? e))) b.transport = true;
        throw e;
      }
    };
    const { guests: gl } = (await must(admin('/guests', 'GET', '/guests'), 200, 'guest list')).json<{ guests: { id: string; email: string | null; people: { idx: number; name: string }[] }[] }>();
    const emailed = gl.filter((g) => (g.email ?? '').trim());
    let stored = 0;
    const guest = emailed.length ? rng.pick(emailed) : null;
    if (guest) {
      const times = rng.chance(0.4) ? rng.int(2, 3) : 1;
      const mid = `<parking${w.i}@stress.example>`;
      const rs = await Promise.all(Array.from({ length: times }, () => deliver(addr, guest.email!, '', 'Parking?', 'Is there parking near the venue?', mid)));
      check(rs.filter((r) => r.stored).length === 1, times > 1 ? `the same email delivered ${times} times at once is kept once` : 'a guest’s email arrives', () => JSON.stringify(rs));
      stored++;
    }
    const stranger = `stranger${w.i}@gmail.com`;
    check((await deliver(addr, stranger, 'Pat Florist', 'Quote for your flowers', 'Our package price list is attached.')).stored, 'a stranger’s quote arrives');
    check((await deliver(addr, `hello${w.i}@example.org`, '', 'Hello', 'Congratulations!')).stored, 'a hello arrives');
    stored += 2;
    check(!(await deliver(`nobody-${w.i}@ourwedding.example`, stranger, '', 'Hi', 'Anyone there?')).stored, 'an email to an address no wedding has is dropped');
    const box = await inbox();
    const got = box.emails;
    check(got.length === stored, `${stored} emails arrived, ${stored} in the inbox`, () => got.map((e) => `${e.from} ${e.kind}`).join(' | '));
    if (guest) {
      const ge = got.find((e) => e.from === guest.email!.toLowerCase());
      const first = [...guest.people].sort((a, b2) => a.idx - b2.idx)[0]?.name ?? null;
      check(!!ge && ge.kind === 'guest' && ge.invitationId === guest.id && ge.guest === first, 'a guest’s email is sorted to them', () => JSON.stringify(ge));
    }
    check(got.find((e) => e.from === stranger)?.kind === 'vendor', 'a stranger’s quote is sorted as a vendor');
    check(got.find((e) => e.from === `hello${w.i}@example.org`)?.kind === 'other', 'a hello from someone unknown is sorted as other');

    // Email everyone their invitation.
    type Inv = { ready: number; already: number; without: string[]; left: number; canSend: boolean };
    const inv0 = (await must(admin('/inbox/invitations', 'GET', '/inbox/invitations'), 200, 'email everyone')).json<Inv>();
    const left0 = (await settings()).left;
    check(inv0.ready + inv0.already === emailed.length && inv0.without.length === gl.length - emailed.length, 'Email everyone counts who has an email and who hasn’t', () => `${JSON.stringify({ ...inv0, without: inv0.without.length })} vs ${emailed.length}/${gl.length}`);
    // Only emails sent from here on (a batch run again after a database bridge break sends from the same address).
    const m0 = MAILS.length;
    const mine = () => MAILS.slice(m0).filter((m) => (m.reply_to ?? []).includes(addr) && /you’re invited/.test(m.subject)).map((m) => m.to[0]!);
    const presses = rng.chance(0.5) ? rng.int(2, 3) : 1;
    const ps = await Promise.all(Array.from({ length: presses }, () => admin('/inbox/invitations', 'POST', '/inbox/invitations', {})));
    check(ps.every((r) => r.status === 200), 'Email everyone sends', () => ps.map((r) => `${r.status} ${r.text.slice(0, 100)}`).join(' | '));
    // Busy for a moment part-way: it says how many went and to press again, as the couple would.
    const busy = (r: Res) => /busy for a moment/i.test(r.text);
    if (ps.some(busy))
      for (let k = 0; k < 4; k++) {
        const r = await admin('/inbox/invitations', 'POST', '/inbox/invitations', {});
        ps.push(r);
        if (!busy(r)) break;
      }
    const want = Math.min(inv0.ready, left0);
    const to = mine();
    check(to.length === want && new Set(to).size === to.length, presses > 1 ? `Email everyone pressed ${presses} times at once: each guest one invitation, never two` : 'each guest with an email gets one invitation', () => `${to.length} sent (${new Set(to).size} people), wanted ${want}`);
    const sentN = ps.reduce((a, r) => a + (r.status === 200 ? r.json<{ sent: number }>().sent : 0), 0);
    check(sentN === want, 'what Email everyone says it sent is what went', () => `${sentN} vs ${want}`);
    if (inv0.ready > left0) check(ps.some((r) => /tomorrow/.test(r.text)), 'past the day’s emails, it says the rest go tomorrow', () => ps.map((r) => r.text.slice(0, 120)).join(' | '));
    const s2 = await settings();
    check(s2.left === left0 - want, 'the day’s allowance counts each invitation once', () => `${s2.left} left, was ${left0}, sent ${want}`);
    const again = (await must(admin('/inbox/invitations', 'POST', '/inbox/invitations', {}), 200, 'email everyone again')).json<{ sent: number }>();
    check(mine().length === want && (again.sent === 0 || want < inv0.ready), 'pressed again, nobody gets a second invitation', () => `${mine().length} vs ${want}, again ${again.sent}`);
    const sentBox = (await inbox('?sent=1')).emails.filter((e) => e.kind === 'guest' && e.sent);
    check(sentBox.length >= want && sentBox.every((e) => e.to), 'each invitation is in Sent, with who it went to', () => `${sentBox.length} vs ${want}`);

    // Writing to people.
    const left2 = (await settings()).left;
    const many = Array.from({ length: 21 }, (_, k) => `many${w.i}-${k}@example.com`);
    check((await admin('/inbox/send', 'POST', '/inbox/send', { to: many, body: 'Hello all' })).status === 400, 'writing to 21 people at once is refused');
    if (guest && left2 > 0) {
      const r = await admin('/inbox/send', 'POST', '/inbox/send', { guests: [guest.id], subject: 'Parking', body: 'Yes, there’s plenty of parking.' });
      check(r.status === 200 && r.json<{ sent: number }>().sent === 1, 'writing to a guest sends', () => `${r.status} ${r.text.slice(0, 120)}`);
    }
    const left3 = (await settings()).left;
    if (left3 < 20) {
      const over = Array.from({ length: left3 + 1 }, (_, k) => `over${w.i}-${k}@example.com`);
      const before = MAILS.length;
      const r = await admin('/inbox/send', 'POST', '/inbox/send', { to: over, body: 'Hello' });
      check(r.status === 429 && !MAILS.slice(before).some((m) => over.includes(m.to[0]!)), 'more than the day’s emails left is refused, nothing half-sent', () => `${r.status} ${r.text.slice(0, 120)}`);
    }

    // Archived.
    const hello = got.find((e) => e.from === `hello${w.i}@example.org`);
    if (hello) {
      check((await admin('/inbox/:id', 'PUT', `/inbox/${hello.id}`, { archived: true })).status === 200, 'an email is archived');
      check(!(await inbox()).emails.some((e) => e.id === hello.id) && (await inbox('?archived=1')).emails.some((e) => e.id === hello.id), 'archived, it’s off the inbox and in Archived');
      w.inboxMail = hello.id;
    }
  }

  // 12r. Save the date cards and the D-Day rehearsal (nightly 31 Dec 2026). Settings → What you're using: Save the
  //      date on, sometimes tapped at the same moment as another switch (both stay as tapped). Each invitation
  //      ticked off as its card arrives (some as a double tap: one date, the first); a few unticked; a removed and
  //      restored guest keeps their tick; the guest list's ticks match exactly. Switched off, the ticks are kept.
  //      Then the rehearsal (Plan → D-Day rehearsal) at every moment, a bad date and years away: it always opens,
  //      sends nothing, marks nobody as opened, names only this wedding's guests and links, and any words it shows
  //      have no {placeholder} left unless it says so. Signed out it's closed; another wedding can't open it (crossProbes).
  if (w.houses.length && rng.chance(0.45)) {
    type T = { chosen: Record<string, boolean> };
    const other = rng.pick(['photos', 'party', 'thankYou', 'nightBefore'] as const);
    const before = (await must(admin('/tools', 'PUT', '/tools', { saveTheDate: true }), 200, 'save the date on')).json<T>().chosen;
    const flip = rng.chance(0.5);
    const ts = await Promise.all([admin('/tools', 'PUT', '/tools', { saveTheDate: true }), ...(flip ? [admin('/tools', 'PUT', '/tools', { [other]: !before[other] })] : [])]);
    check(ts.every((r) => r.status === 200), 'the switches save', () => ts.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
    const now = (await must(admin('/tools', 'PUT', '/tools', { saveTheDate: true }), 200, 'tools')).json<T>().chosen;
    check(now.saveTheDate === true && now[other] === (flip ? !before[other] : before[other]), flip ? 'two switches tapped at the same moment both stay as tapped' : 'Save the date is on', () => JSON.stringify({ before, now, other }));

    type G = { id: string; saveTheDateAt: string | null; openedAt: string | null };
    const list = async () => (await must(admin('/guests', 'GET', '/guests'), 200, 'guest list')).json<{ guests: G[] }>().guests;
    const ticked = new Map<string, string>();
    const mark = (id: string, received: boolean) => admin('/guests/:id/save-the-date', 'PUT', `/guests/${id}/save-the-date`, { received });
    check((await mark(w.houses[0]!.id, 'yes' as unknown as boolean)).status === 400, 'a save the date tick that isn’t yes or no is refused');
    check((await mark(crypto.randomUUID(), true)).status === 404, 'a save the date tick for nobody is a clean not-found');
    for (const h of w.houses.filter(() => rng.chance(0.6)).slice(0, 40)) {
      const rs = await Promise.all(Array.from({ length: rng.chance(0.3) ? rng.int(2, 3) : 1 }, () => mark(h.id, true)));
      const ats = rs.map((r) => (r.status === 200 ? (r.json<{ saveTheDateAt: string | null }>().saveTheDateAt ?? 'null') : `!${r.status}`));
      check(ats.every((a) => typeof a === 'string' && /^\d{4}-/.test(a)), 'a save the date card is ticked off', () => ats.join(' | '));
      const again = await mark(h.id, true);
      const at = again.status === 200 ? again.json<{ saveTheDateAt: string | null }>().saveTheDateAt : null;
      check(!!at && ats.includes(at), rs.length > 1 ? `${rs.length} ticks at the same moment keep one date` : 'ticked again, it keeps its first date', () => `${at} vs ${ats.join(',')}`);
      if (at) ticked.set(h.id, at);
      if (rng.chance(0.15)) {
        const off = await mark(h.id, false);
        check(off.status === 200 && off.json<{ saveTheDateAt: string | null }>().saveTheDateAt === null, 'a save the date tick is taken off', () => `${off.status} ${off.text.slice(0, 80)}`);
        ticked.delete(h.id);
      }
    }
    const kept = [...ticked.keys()];
    // (Not with a message set aside for the couple's own phone (12o): a removed guest's stays off when put back.)
    if (kept.length && !w.phoneMsg && rng.chance(0.3)) {
      const id = rng.pick(kept);
      if ((await admin('/guests/:id', 'DELETE', `/guests/${id}`)).status === 200) {
        // Removing frees their seats (put back, they're seated again by hand), as in 12b.
        const gone = w.houses.find((x) => x.id === id);
        if (gone) for (const e of w.events) for (const pid of gone.personIds) delete w.seats[e.key]?.[pid];
        check((await mark(id, true)).status === 404, 'a removed guest can’t be ticked');
        const back = await admin('/guests/:id/restore', 'POST', `/guests/${id}/restore`, {});
        check(back.status === 200, 'a removed guest is put back', () => `${back.status} ${back.text.slice(0, 120)}`);
        const h = w.houses.find((x) => x.id === id);
        if (back.status === 200 && h) h.version = back.json<{ guest: { version: number } }>().guest.version;
      }
    }
    const opened0 = new Map((await list()).map((g) => [g.id, g.openedAt]));
    const seen = (await list()).filter((g) => g.saveTheDateAt).map((g) => `${g.id}=${g.saveTheDateAt}`).sort();
    const want = [...ticked].map(([id, at]) => `${id}=${at}`).sort();
    check(JSON.stringify(seen) === JSON.stringify(want), 'the guest list’s save the date ticks match exactly', () => `${seen.length} seen, ${want.length} ticked`);
    if (rng.chance(0.3)) {
      check((await admin('/tools', 'PUT', '/tools', { saveTheDate: false })).status === 200, 'Save the date is switched off');
      const still = (await list()).filter((g) => g.saveTheDateAt).length;
      check(still === ticked.size, 'switched off, the ticks are kept', () => `${still} vs ${ticked.size}`);
    }

    // The rehearsal.
    type R = { asOf: string; steps: { key: string; at: string; messages: { gets: { text: string | null; why: string }[] }[]; guests: { name: string; standIn: boolean; page: { path: string } }[] }[] };
    const sms0 = (await b.t.db.prepare(`SELECT COUNT(*) AS n FROM sms_out WHERE wedding_id = ?`).bind(w.id).first<{ n: number }>())?.n ?? -1;
    // This wedding's own emails (the fake mail log is shared by every wedding running at once).
    const ourMails = async () => (await b.t.db.prepare(`SELECT COUNT(*) AS n FROM email_out WHERE wedding_id = ?`).bind(w.id).first<{ n: number }>())?.n ?? -1;
    const mails0 = await ourMails();
    const rh = (asOf?: string) => admin('/rehearsal', 'GET', `/rehearsal${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}`);
    const first = await rh();
    check(first.status === 200, 'the rehearsal opens', () => `${first.status} ${first.text.slice(0, 160)}`);
    if (first.status === 200) {
      const r0 = first.json<R>();
      const tries = ['not-a-date', '2000-01-01T00:00:00Z', '2100-06-30T12:00:00Z', ...r0.steps.filter(() => rng.chance(0.4)).map((s) => s.at)];
      const all = [r0];
      for (const at of tries) {
        const r = await rh(at);
        check(r.status === 200, `the rehearsal opens at ${at.slice(0, 10)}`, () => `${r.status} ${r.text.slice(0, 160)}`);
        if (r.status === 200) all.push(r.json<R>());
      }
      const tokens = new Set(w.houses.map((h) => h.token));
      for (const r of all)
        for (const s of r.steps) {
          for (const g of s.guests) {
            const tok = /[?&]g=([^&]+)/.exec(g.page.path)?.[1];
            check(g.page.path.startsWith(`/w/${w.slug}/`) && (!tok || tokens.has(decodeURIComponent(tok))), 'the rehearsal links only this wedding’s pages and guests', () => g.page.path);
          }
          for (const m of s.messages)
            for (const g of m.gets) if (g.text && /\{[a-z_.]+\}/i.test(g.text)) check(/left unfilled/.test(g.why), 'the rehearsal says when words have a {placeholder} left', () => `${g.text?.slice(0, 120)} / ${g.why}`);
        }
      const sms1 = (await b.t.db.prepare(`SELECT COUNT(*) AS n FROM sms_out WHERE wedding_id = ?`).bind(w.id).first<{ n: number }>())?.n ?? -1;
      const mails1 = await ourMails();
      check(sms1 === sms0 && mails1 === mails0, 'the rehearsal sends nothing', () => `${sms1 - sms0} texts, ${mails1 - mails0} emails`);
      const opened1 = (await list()).filter((g) => g.openedAt !== (opened0.get(g.id) ?? null)).length;
      check(opened1 === 0, 'the rehearsal marks nobody as opened', () => `${opened1} changed`);
    }
    check((await call('GET /a/w/:wid/rehearsal', 'GET', `/a/w/${w.id}/rehearsal`)).status === 401, 'signed out, there’s no rehearsal');
  }

  // 12s. The invitation's quick menu (nightly 1 Jan 2027; Guest pages → Extras). Off to begin with, and guests get
  //      none of it, its words included. Anything but yes or no is refused. Switched on, guests get it with its
  //      words; switched off again it's gone from their page, and the rest of the invitation is as it was.
  if (w.houses.length && rng.chance(0.4)) {
    type Pg = { version: number; invitation: { quickMenu?: { enabled: boolean } } };
    type Inv = { content: Record<string, unknown>; texts: Record<string, string> };
    const h = rng.pick(w.houses);
    const page = async () => (await must(call('GET /p/:slug/invite', 'GET', `/p/${w.slug}/invite?g=${h.token}&preview=1`, { ip: b.ip() }), 200, 'the invitation')).json<Inv>();
    const words = (p: Inv) => Object.keys(p.texts).filter((k) => k.startsWith('inv.ie.'));
    const put = async (enabled: unknown) => {
      const at = (await must(admin('/pages', 'GET', '/pages'), 200, 'pages')).json<Pg>();
      return admin('/pages', 'PUT', '/pages', { invitation: { quickMenu: { enabled } } }, { 'If-Match': String(at.version) });
    };
    const p0 = await page();
    check(!('quickMenu' in p0.content) && !words(p0).length, 'no quick menu until it’s switched on', () => words(p0).join());
    const bad = await put(rng.pick(['yes', 1, null]));
    check(bad.status === 400, 'a quick menu switch that isn’t yes or no is refused', () => `${bad.status} ${bad.text.slice(0, 120)}`);
    check((await put(true)).status === 200, 'the quick menu switches on');
    const p1 = await page();
    check((p1.content.quickMenu as { enabled?: boolean } | undefined)?.enabled === true && words(p1).length > 0 && words(p1).every((k) => !!p1.texts[k]?.trim()), 'guests get the quick menu and its words', () => JSON.stringify({ q: p1.content.quickMenu, words: words(p1) }));
    if (rng.chance(0.6)) {
      check((await put(false)).status === 200, 'the quick menu switches off');
      const p2 = await page();
      check(JSON.stringify(p2.content) === JSON.stringify(p0.content) && JSON.stringify(p2.texts) === JSON.stringify(p0.texts), 'switched off, the invitation is exactly as it was');
    }
  }

  // 12u. The couple's own account and a listed vendor (nightly 2 Jan 2027; Settings → Your details; Wedding planner →
  //      Vendors). Their details read back; a bad postcode is refused. A "set a new passcode" link works once (two
  //      taps at the same moment: one), signs out everywhere else, and an older one dies with it. A wrong passcode
  //      changes nothing; a new sign-in email works and the old one doesn't. Another couple's email is refused.
  if (rng.chance(0.3)) {
    const me = (method: string, path: string, body?: unknown, cookie = w.cookie) => call(`${method} /a${path}`, method, `/a${path}`, { cookie, ip: b.ip(), ...(body !== undefined ? { body } : {}) });
    const mine = { firstName: first(w.name1).slice(0, 60), lastName: rng.pick(LAST), mobile: '0400 555 666', state: rng.pick(['NSW', 'WA', 'Overseas', '']), postcode: rng.pick(['2000', '0800', '']), marketingOptIn: rng.chance(0.5) };
    check((await me('PUT', '/me/profile', mine)).status === 200, 'their details save');
    check((await me('PUT', '/me/profile', { postcode: '20' })).status === 400, 'a bad postcode is refused');
    const got = (await must(me('GET', '/me/profile'), 200, 'profile')).json<{ profile: { firstName: string; lastName: string; mobile: string; state: string; postcode: string; marketing: { optIn: boolean } } }>().profile;
    check(got.firstName === mine.firstName && got.lastName === mine.lastName && got.mobile === '+61400555666' && got.state === mine.state && got.postcode === mine.postcode && got.marketing.optIn === mine.marketingOptIn, 'their details read back', () => JSON.stringify(got));

    const login = (email: string, passcode: string) => call('POST /a/auth/login', 'POST', '/a/auth/login', { ip: b.ip(), body: { email, passcode } });
    const cookieOf = (r: Res) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;
    const links = () => MAILS.filter((m) => m.to.includes(w.email)).flatMap((m) => /\/admin\/reset\?t=([\w-]+)/.exec(m.text ?? '')?.[1] ?? []);
    for (let k = 0; k < 2; k++) check((await call('POST /a/auth/forgot', 'POST', '/a/auth/forgot', { ip: b.ip(), body: { email: w.email } })).status === 200, 'a new passcode link is asked for');
    const [older, newer] = links().slice(-2);
    check(!!older && !!newer, 'the new passcode links are emailed', () => `${links().length}`);
    const next = `new-passcode-${w.i}`;
    const set = (token: string, passcode: string) => call('POST /a/auth/reset', 'POST', '/a/auth/reset', { ip: b.ip(), body: { token, passcode } });
    const taps = await Promise.all([set(newer!, next), set(newer!, `${next}-other`)]);
    const won = taps.findIndex((r) => r.status === 200);
    check(taps.map((r) => r.status).sort().join() === '200,400', 'two taps on one link set one passcode', () => taps.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
    if (won >= 0) {
      const pass = won === 0 ? next : `${next}-other`;
      check((await me('GET', '/me')).status === 401, 'a new passcode signs out everywhere else');
      check((await set(older!, 'someone-else-1')).status === 400, 'an older link stops working too');
      check((await login(w.email, PASSCODE)).status === 401, 'the old passcode no longer signs in');
      w.cookie = cookieOf(taps[won]!);
      const second = await login(w.email, pass);
      check(second.status === 200, 'the new passcode signs in', () => `${second.status} ${second.text.slice(0, 120)}`);
      const email = `moved${w.i}@example.com`;
      check((await me('POST', '/me/email', { email, passcode: 'not-it-at-all' })).status === 400, 'a wrong passcode changes no email');
      check((await me('POST', '/me/email', { email: b.vendors[0]!.email, passcode: pass })).status === 409, 'someone else’s email is refused');
      const moved = await me('POST', '/me/email', { email, passcode: pass });
      check(moved.status === 200, 'the sign-in email changes', () => `${moved.status} ${moved.text.slice(0, 120)}`);
      if (moved.status === 200) {
        check((await login(w.email, pass)).status === 401 && (await login(email, pass)).status === 200, 'the new email signs in and the old one doesn’t');
        check((await me('GET', '/me', undefined, cookieOf(second))).status === 401, 'changing the email signs out their other devices');
        w.email = email;
      }
      check((await me('GET', '/me')).status === 200, 'this device stays signed in');
      const out = cookieOf(await login(w.email, pass));
      check((await me('POST', '/auth/logout', {}, out)).status === 200 && (await me('GET', '/me', undefined, out)).status === 401, 'signing out ends that sign-in');
    }

    // Two businesses with one name joining at the same moment: each gets its own page. One email joins once.
    if (rng.chance(0.3)) {
      const join = (email: string) => call('POST /directory/join', 'POST', '/directory/join', { ip: b.ip(), body: { name: `Banksia Events ${w.i}`, category: 'music', region: 'sydney', regions: [], contactName: 'Pat Vendor', phone: '', email, passcode: PASSCODE, about: '', priceFrom: 0 } });
      const pair = await Promise.all([join(`twin-a${w.i}@example.com`), join(`twin-b${w.i}@example.com`)]);
      const slugs = pair.map((r) => (r.status === 200 ? r.json<{ slug: string }>().slug : `!${r.status} ${r.text.slice(0, 80)}`));
      check(pair.every((r) => r.status === 200) && slugs[0] !== slugs[1], 'two businesses with one name join at the same moment', () => slugs.join(' | '));
      const same = await Promise.all([1, 2].map(() => join(`twin-c${w.i}@example.com`)));
      check(same.map((r) => r.status).sort().join() === '200,409', 'one email joining twice at the same moment joins once', () => same.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
    }

    // A request to a listed vendor from the plan (tapped twice, no words: one), booked by the vendor (two taps: one
    // note), recommended by the couple, then lost: the plan, the thread and the recommend follow each time.
    if (w.plan !== 'basic') {
      const ks = b.vendors.map((_, k) => k).filter((k) => k !== w.vendor?.k);
      const v = b.vendors[rng.pick(ks)]!;
      const ask = () => admin('/requests', 'POST', '/requests', { slug: v.slug, kind: 'callback' });
      const r1 = await ask();
      const r2 = await ask();
      check(r1.status === 200 && r2.status === 200 && r1.json<{ id: string }>().id === r2.json<{ id: string }>().id, 'a request tapped twice is one', () => `${r1.status} ${r1.text.slice(0, 80)} | ${r2.status} ${r2.text.slice(0, 80)}`);
      if (r1.status === 200) {
        const id = r1.json<{ id: string }>().id;
        const lead = (stage: string) => call('PUT /a/vendor/enquiries/:id', 'PUT', `/a/vendor/enquiries/${id}`, { cookie: v.cookie, body: { stage, quoteAmount: 3000, depositAmount: 500 } });
        const status = async () => (await must(admin('/planner/doc/:kind', 'GET', '/planner/doc/vendors'), 200, 'vendors doc')).json<{ data: { list: { name: string; dirId: string; status: string }[] } }>().data.list.filter((x) => x.name === v.name).map((x) => x.status).join();
        const notes = async () => (await must(admin('/requests', 'GET', '/requests'), 200, 'requests')).json<{ requests: { id: string; thread: { body: string }[] }[] }>().requests.find((x) => x.id === id)?.thread.length ?? -1;
        const recommend = () => admin('/vendor-recs/recommends', 'POST', '/vendor-recs/recommends', { slug: v.slug });
        check((await recommend()).status === 403, 'a vendor they haven’t booked can’t be recommended');
        const bk = await Promise.all([lead('booked'), lead('booked')]);
        check(bk.every((r) => r.status === 200), 'the vendor marks the lead booked', () => bk.map((r) => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
        check((await status()).split(',').includes('booked'), 'booked by the vendor is booked on the couple’s plan', await status().then((x) => () => x));
        const n = await notes();
        check(n === 1, 'two taps on Booked leave one note', () => `${n}`);
        check((await recommend()).status === 200, 'a booked vendor can be recommended');
        check((await lead('lost')).status === 200 && (await notes()) === 2, 'lost leaves its own note');
        const recs = (await must(admin('/vendor-recs/recommends', 'GET', '/vendor-recs/recommends'), 200, 'recommends')).json<{ recommended: string[]; booked: { slug: string }[] }>();
        check(!recs.recommended.length && !recs.booked.some((x) => x.slug === v.slug), 'no longer booked, their recommend goes', () => JSON.stringify(recs));
      }
    }
  }

  // 13. Everything agrees everywhere.
  await checkAll(b, w, check, guests);
  w.done = true;
}

async function checkAll(
  b: Batch,
  w: Wed,
  check: Check,
  guests: () => Promise<{ guests: { id: string; seatsHeld: number; people: { id: string; idx: number; name: string; diet: string; tables: Record<string, string>; child: boolean }[]; invited: string[]; rsvp: Record<string, { attending: boolean | null; count: number }> }[] }>,
) {
  const call = (label: string, method: string, path: string, o: Parameters<Batch['call']>[4] = {}) => b.call(w.i, label, method, path, o);
  const get = async <T>(label: string, path: string, cookie = w.cookie) => {
    const r = await call(`GET ${label}`, 'GET', path, { cookie, ip: b.ip() });
    if (r.status !== 200) throw new Error(`${label}: ${r.status} ${r.text.slice(0, 200)}`);
    return r.json<T>();
  };
  const H = w.houses;
  const sum = (f: (h: House) => number, hs = H) => hs.reduce((a, h) => a + f(h), 0);
  const wedKey = 'wedding';

  // The guest list (and the dietary page, made from it): every person, reply, dietary note, table and child.
  const g = await guests();
  const byId = new Map(g.guests.map((x) => [x.id, x]));
  let wrong = 0;
  let example = '';
  for (const h of H) {
    const x = byId.get(h.id);
    const people = x ? [...x.people].sort((a, b) => a.idx - b.idx) : [];
    const bad = !x
      ? 'missing'
      : JSON.stringify(people.map((p) => p.name)) !== JSON.stringify(h.people)
        ? 'names'
        : evKeys(w, h).some((k) => (x.rsvp[k]?.attending ?? null) !== answerOf(w, h, k) || (h.rsvp[k] && x.rsvp[k]?.count !== h.rsvp[k]!.count))
          ? `replies ${JSON.stringify(x.rsvp)} vs ${JSON.stringify(h.rsvp)}`
          : JSON.stringify(people.map((p) => p.diet)) !== JSON.stringify(h.diet)
            ? `diet ${JSON.stringify(people.map((p) => p.diet))} vs ${JSON.stringify(h.diet)}`
            : people.some((p, idx) => p.child !== (idx > 0 && h.kids[idx] === true))
              ? 'children'
              : w.events.some((e) => people.some((p) => (p.tables[e.key] ?? undefined) !== (w.seats[e.key]?.[p.id] ?? undefined)))
                ? `tables ${JSON.stringify(people.map((p) => p.tables))} vs ${JSON.stringify(h.personIds.map((pid) => Object.fromEntries(w.events.map((e) => [e.key, w.seats[e.key]?.[pid]]))))}`
                : '';
    if (bad) {
      wrong++;
      example ||= `${h.people[0]}: ${bad}`;
    }
  }
  check(!wrong, 'the guest list reads back exactly', () => `${wrong} guests differ, e.g. ${example}`.slice(0, 400));

  // The overview (all events, and each event on its own).
  type PerEvent = { key: string; invited: number; yes: number; no: number; awaiting: number; coming: number; diet: number; seated: number; counts: { coming: number; cantCome: number; awaiting: number; guests: number; children: number } };
  type Ov = { total: number; replied: number; awaiting: number; yesInv: number; noInv: number; seatsHeld: number; daysToGo: number | null; events: { key: string; coming: number }[]; diet: { people: number; serious: number }; nav: { guests: number; dietary: number }; perEvent: PerEvent[] };
  const ov = await get<Ov>('/a/w/:wid/overview', `/a/w/${w.id}/overview`);
  const awaitingAny = (h: House) => evKeys(w, h).some((k) => answerOf(w, h, k) === null);
  const yesAny = (h: House) => evKeys(w, h).some((k) => answerOf(w, h, k) === true);
  const dietOf = (key: string) => H.flatMap((h) => namedComing(w, h, key).map((idx) => h.diet[idx]!)).filter((d) => d.trim());
  const want = {
    total: H.length,
    awaiting: H.filter(awaitingAny).length,
    yesInv: H.filter(yesAny).length,
    seatsHeld: sum(placesOf),
  };
  check(
    ov.total === want.total && ov.awaiting === want.awaiting && ov.replied === want.total - want.awaiting && ov.yesInv === want.yesInv && ov.noInv === want.total - want.awaiting - want.yesInv && ov.seatsHeld === want.seatsHeld && ov.nav.guests === want.seatsHeld,
    'overview totals',
    () => `${JSON.stringify({ total: ov.total, awaiting: ov.awaiting, yesInv: ov.yesInv, seatsHeld: ov.seatsHeld, nav: ov.nav.guests })} want ${JSON.stringify(want)}`,
  );
  const wedDiet = dietOf(wedKey);
  check(ov.diet.people === wedDiet.length && ov.nav.dietary === wedDiet.length, 'overview dietary total', () => `${ov.diet.people}/${ov.nav.dietary} want ${wedDiet.length}`);
  const today = ymdIn(w.tz, new Date());
  const days = Math.max(0, Math.round((Date.parse(ymdIn(w.tz, new Date(w.events[0]!.startsAt))) - Date.parse(today)) / 86_400_000));
  check(ov.daysToGo === days, 'days to go, in the wedding’s time zone', () => `${ov.daysToGo} want ${days} (${w.tz}, ${w.events[0]!.local})`);
  const evList = await get<{ events: { key: string; invited: number; coming: number }[] }>('/a/w/:wid/events', `/a/w/${w.id}/events`);
  for (const e of w.events) {
    const inv = H.filter((h) => isInvited(w, h, e.key));
    const coming = sum((h) => comingN(w, h, e.key));
    const cant = sum((h) => (answerOf(w, h, e.key) === false ? placesOf(h) : answerOf(w, h, e.key) === true ? Math.max(0, placesOf(h) - comingN(w, h, e.key)) : 0), inv);
    const waiting = sum((h) => (answerOf(w, h, e.key) === null ? placesOf(h) : 0), inv);
    const seated = H.flatMap((h) => namedComing(w, h, e.key).filter((idx) => w.seats[e.key]?.[h.personIds[idx]!])).length;
    const kids = sum((h) => h.kids.filter((k, idx) => k && idx > 0).length, inv);
    const pe = ov.perEvent.find((x) => x.key === e.key);
    const exp = {
      invited: inv.length, yes: inv.filter((h) => answerOf(w, h, e.key) === true).length, no: inv.filter((h) => answerOf(w, h, e.key) === false).length,
      awaiting: inv.filter((h) => answerOf(w, h, e.key) === null).length, coming, diet: e.catered ? dietOf(e.key).length : 0, seated,
    };
    const gotPe = pe ? { invited: pe.invited, yes: pe.yes, no: pe.no, awaiting: pe.awaiting, coming: pe.coming, diet: pe.diet, seated: pe.seated } : null;
    check(JSON.stringify(gotPe) === JSON.stringify(exp), `overview per event`, () => `${e.key}: ${JSON.stringify(gotPe)} want ${JSON.stringify(exp)}`);
    check(!!pe && pe.counts.coming === coming && pe.counts.cantCome === cant && pe.counts.awaiting === waiting && pe.counts.guests === sum(placesOf, inv) && pe.counts.children === kids, 'guests add up per event', () => `${e.key}: ${JSON.stringify(pe?.counts)} want coming ${coming} cant ${cant} waiting ${waiting} guests ${sum(placesOf, inv)} kids ${kids}`);
    check(ov.events.find((x) => x.key === e.key)?.coming === coming, 'overview coming per event', () => `${e.key}: ${ov.events.find((x) => x.key === e.key)?.coming} want ${coming}`);
    const el = evList.events.find((x) => x.key === e.key);
    check(el?.invited === sum(placesOf, inv) && el.coming === coming, 'events list counts', () => `${e.key}: ${JSON.stringify(el)} want invited ${sum(placesOf, inv)} coming ${coming}`);
    // The overview focused on this event: only its guests.
    const fo = await get<Ov>('/a/w/:wid/overview?event', `/a/w/${w.id}/overview?event=${encodeURIComponent(e.key)}`);
    check(fo.total === inv.length && fo.awaiting === exp.awaiting && fo.yesInv === exp.yes && fo.diet.people === (e.catered ? dietOf(e.key).length : 0), 'each event counted on its own', () => `${e.key}: ${JSON.stringify({ total: fo.total, awaiting: fo.awaiting, yes: fo.yesInv, diet: fo.diet.people })} want ${JSON.stringify(exp)}`);
    // The seating page: who can be seated and who is.
    if (w.seats[e.key] || e.hasSeating) {
      const sv = await get<{ people: { id: string; tableId: string | null }[]; couple: unknown[] }>('/a/w/:wid/seating', `/a/w/${w.id}/seating?event=${encodeURIComponent(e.key)}`);
      const able = H.flatMap((h) => h.personIds.filter((_, idx) => seatable(w, h, e.key, idx)));
      const ids = new Set(sv.people.map((p) => p.id));
      check(sv.people.length === able.length && able.every((pid) => ids.has(pid)), 'seating lists exactly who can be seated', () => `${e.key}: ${sv.people.length} listed, want ${able.length}`);
      check(sv.people.filter((p) => p.tableId).length === Object.keys(w.seats[e.key] ?? {}).length, 'seating keeps who sits where', () => `${e.key}: ${sv.people.filter((p) => p.tableId).length} seated, want ${Object.keys(w.seats[e.key] ?? {}).length}`);
      check(e.key === wedKey ? sv.couple.length === 2 : sv.couple.length === 0, 'the couple are only in the wedding’s seating', () => `${e.key}: ${sv.couple.length}`);
    }
  }

  // Insights (the planner's numbers).
  type Ins = { events: { key: string; invited: number; yes: number; no: number; people: number; guests: number; cantCome: number; awaitingGuests: number }[]; catering: { people: number; withNeeds: number; diets: [string, number][] }; seating: { seated: number; people: number } };
  const ins = await get<Ins>('/a/w/:wid/insights', `/a/w/${w.id}/insights`);
  for (const e of w.events) {
    const inv = H.filter((h) => isInvited(w, h, e.key));
    const x = ins.events.find((y) => y.key === e.key);
    const coming = sum((h) => comingN(w, h, e.key));
    check(
      !!x && x.invited === inv.length && x.yes === inv.filter((h) => answerOf(w, h, e.key) === true).length && x.no === inv.filter((h) => answerOf(w, h, e.key) === false).length && x.people === coming,
      'insights per event',
      () => `${e.key}: ${JSON.stringify(x)} want invited ${inv.length} coming ${coming}`,
    );
  }
  const cats = new Map<string, number>();
  for (const d of wedDiet) for (const c of dietCategories(d)) cats.set(c, (cats.get(c) ?? 0) + 1);
  check(ins.catering.people === sum((h) => comingN(w, h, wedKey)) && ins.catering.withNeeds === wedDiet.length, 'insights catering numbers', () => `${JSON.stringify(ins.catering).slice(0, 200)} want ${sum((h) => comingN(w, h, wedKey))} / ${wedDiet.length}`);
  check(JSON.stringify(Object.fromEntries([...ins.catering.diets].sort())) === JSON.stringify(Object.fromEntries([...cats].sort())), 'insights dietary headings', () => `${JSON.stringify(ins.catering.diets)} want ${JSON.stringify([...cats])}`);

  // The vendor: their couples list and the day-of brief match the couple's latest data.
  if (w.vendor) {
    const v = b.vendors[w.vendor.k]!;
    const list = await get<{ couples: { id: string; coming: number; invited: number; status: string }[] }>('/a/vendor/couples', '/a/vendor/couples', v.cookie);
    const mine = list.couples.find((x) => x.id === w.id);
    const wedInv = H.filter((h) => isInvited(w, h, wedKey));
    const coming = sum((h) => comingN(w, h, wedKey));
    check(!!mine && mine.coming === coming && mine.invited === sum(placesOf, wedInv) && mine.status === 'booked', 'the vendor’s couples list', () => `${JSON.stringify(mine)} want coming ${coming} invited ${sum(placesOf, wedInv)} booked`);
    type Brief = {
      guests: { coming: number; waiting: number } | null;
      dietary: { diet: string; n: number }[];
      meals: { course: string; choice: string; n: number }[];
      seating: { event: string; published: boolean; tables: unknown[]; special: unknown[]; notSeated: unknown[] } | null;
      vendorMeals: { name: string; meals: number }[];
      vendor: { name: string; arrival: string };
      event: { name: string; startsAt: string } | null;
      files: { dietary: string; day: string };
    };
    const d = await get<{ inPlanner: boolean; details: Brief | null }>('/a/vendor/couples/:wid/details', `/a/vendor/couples/${w.id}/details`, v.cookie);
    const brief = d.details;
    check(!!brief, 'the vendor’s day-of brief opens');
    if (brief) {
      const waiting = sum((h) => (answerOf(w, h, wedKey) === null ? placesOf(h) : 0), wedInv);
      check(brief.guests?.coming === coming && brief.guests.waiting === waiting, 'the brief’s guest numbers', () => `${JSON.stringify(brief.guests)} want coming ${coming} waiting ${waiting}`);
      const tally = new Map<string, number>();
      for (const dd of wedDiet) for (const part of dd.split(/[;,]\s*/).map((x) => x.trim()).filter(Boolean)) tally.set(part, (tally.get(part) ?? 0) + 1);
      const gotTally = Object.fromEntries(brief.dietary.map((x) => [x.diet, x.n]).sort());
      check(JSON.stringify(gotTally) === JSON.stringify(Object.fromEntries([...tally].sort())), 'the brief’s dietary needs', () => `${JSON.stringify(gotTally)} want ${JSON.stringify(Object.fromEntries(tally))}`);
      check(brief.event?.name === w.events[0]!.name && brief.event.startsAt === w.events[0]!.startsAt, 'the brief is for the wedding', () => JSON.stringify(brief.event));
      // Meal choices at the wedding (people coming, with a meal set).
      const meals = new Map<string, number>();
      for (const h of H)
        for (const idx of namedComing(w, h, wedKey)) {
          const m = w.meals[wedKey]?.[h.personIds[idx]!];
          if (!m) continue;
          for (const [course, c] of [['Entrée', m.e], ['Main', m.m], ['Dessert', m.d]] as const) if (c) meals.set(`${course}|${c}`, (meals.get(`${course}|${c}`) ?? 0) + 1);
        }
      const gotMeals = Object.fromEntries(brief.meals.map((m) => [`${m.course}|${m.choice}`, m.n]).sort());
      check(JSON.stringify(gotMeals) === JSON.stringify(Object.fromEntries([...meals].sort())), 'the brief’s meal choices are the wedding’s', () => `${JSON.stringify(gotMeals).slice(0, 200)} want ${JSON.stringify(Object.fromEntries(meals)).slice(0, 200)}`);
      if (v.category === 'caterer') {
        const s = brief.seating;
        const pub = w.published[wedKey];
        const plan = pub ? pub.seats : (w.seats[wedKey] ?? {});
        const special = H.flatMap((h) => namedComing(w, h, wedKey).filter((idx) => plan[h.personIds[idx]!] && (h.diet[idx]!.trim() || w.meals[wedKey]?.[h.personIds[idx]!])));
        check(!!s && s.event === w.events[0]!.name, 'the caterer’s seating is the wedding’s', () => `${s?.event} want ${w.events[0]!.name}`);
        if (s && s.event === w.events[0]!.name) {
          check(s.published === !!pub && s.tables.length === (pub ? pub.tables : Object.keys(w.tables[wedKey] ?? {}).length), 'the caterer’s tables', () => `${s.published} ${s.tables.length} want ${!!pub} ${pub?.tables ?? Object.keys(w.tables[wedKey] ?? {}).length}`);
          check(s.special.length === special.length, 'the caterer’s special meals by seat', () => `${s.special.length} want ${special.length}`);
        }
        check(brief.vendorMeals.some((x) => x.name === v.name && x.meals === 2), 'vendor meals for the caterer');
      }
      // The live files: the dietary spreadsheet and the calendar.
      const path = (u: string) => u.replace(/^https?:\/\/[^/]+\/api/, '');
      const csv = await call('GET /p/:slug/vendor/:vid/:key/dietary.csv', 'GET', path(brief.files.dietary), { ip: b.ip() });
      const row = csv.text.split('\r\n').find((l) => l.startsWith('"Guests coming"'));
      check(csv.status === 200 && row?.split(',')[1] === `"${coming}"`, 'the dietary spreadsheet’s numbers', () => `${csv.status} ${row}`);
      const day = await call('GET /p/:slug/vendor/:vid/:key/day.ics', 'GET', path(brief.files.day), { ip: b.ip() });
      const ics = icsProblems(day.text);
      check(day.status === 200 && !ics.problems.length, 'the vendor’s calendar file is valid', () => `${day.status} ${ics.problems.slice(0, 3).join('; ')}`);
      const date = ymdIn(w.tz, new Date(w.events[0]!.startsAt));
      const arrive = stamp(zonedToUtc(`${date}T14:00`, w.tz));
      check(ics.props.some((p) => p.name === 'DTSTART' && p.value === arrive), 'the vendor’s arrival time', () => `${ics.props.find((p) => p.name === 'DTSTART')?.value} want ${arrive}`);
    }
  }

  // Calendar files: each event's (private weddings: only with a guest's own link) and each guest's own.
  const couple = `${first(w.name1)} & ${first(w.name2)}`;
  const sample = H.filter(() => w.rng.chance(0.2)).slice(0, 6);
  if (!sample.length && H[0]) sample.push(H[0]);
  for (const e of w.events) {
    const guest = sample.find((h) => isInvited(w, h, e.key)) ?? H.find((h) => isInvited(w, h, e.key));
    const bare = await call('GET /p/:slug/calendar/:event.ics', 'GET', `/p/${w.slug}/calendar/${encodeURIComponent(e.key)}.ics`, { ip: b.ip() });
    check(bare.status === (w.isPublic ? 200 : 404), 'an event’s calendar file is public only for public weddings', () => `${bare.status} (public ${w.isPublic})`);
    // (Nobody invited to this event yet: on a private wedding there's no one to open it.)
    const mineCal = guest ? await call('GET /p/:slug/calendar/:event.ics?g', 'GET', `/p/${w.slug}/calendar/${encodeURIComponent(e.key)}.ics?g=${guest.token}`, { ip: b.ip() }) : bare;
    if (guest || w.isPublic) check(mineCal.status === 200, 'a guest can add their event to their calendar', () => `${mineCal.status} (public ${w.isPublic})`);
    if (mineCal.status === 200) {
      const ics = icsProblems(mineCal.text);
      check(!ics.problems.length, 'event calendar file is valid', () => `${e.key}: ${ics.problems.slice(0, 3).join('; ')}`);
      // The event's own start (after BEGIN:VEVENT, not a timezone rule's): in the wedding's zone, or UTC.
      const vevent = ics.props.findIndex((p) => p.name === 'BEGIN' && p.value === 'VEVENT');
      const dt = ics.props.slice(vevent + 1).find((p) => p.name === 'DTSTART');
      const start = dt ? `${dt.params}:${dt.value}` : undefined;
      const local = `${e.local.replace(/[-:]/g, '')}${/T\d\d:\d\d$/.test(e.local) ? '00' : ''}`;
      const want = [`;TZID=${w.tz}:${local}`, `:${stamp(new Date(e.startsAt))}`];
      check(!!start && want.includes(start), 'event calendar time', () => `${start} want ${want.join(' or ')} (${w.tz} ${e.local})`);
      const summary = unescapeIcs(ics.props.find((p) => p.name === 'SUMMARY')?.value ?? '');
      check(summary === `${couple}: ${e.name}`, 'event calendar title', () => `"${summary}" want "${couple}: ${e.name}"`);
    }
    // Not invited to this event: no calendar for it from their link.
    const outsider = H.find((h) => !isInvited(w, h, e.key));
    if (outsider && !w.isPublic) {
      const r = await call('GET /p/:slug/calendar/:event.ics?g', 'GET', `/p/${w.slug}/calendar/${encodeURIComponent(e.key)}.ics?g=${outsider.token}`, { ip: b.ip() });
      check(r.status === 404, 'no calendar for an event they’re not invited to', () => `${r.status}`);
    }
  }
  for (const h of sample) {
    const r = await call('GET /p/:slug/calendar/mine.ics', 'GET', `/p/${w.slug}/calendar/mine.ics?g=${h.token}`, { ip: b.ip() });
    const ics = icsProblems(r.text);
    check(r.status === 200 && !ics.problems.length, 'a guest’s own calendar is valid', () => `${r.status} ${ics.problems.slice(0, 3).join('; ')}`);
    const uids = ics.props.filter((p) => p.name === 'UID').map((p) => p.value).sort();
    const wantU = evKeys(w, h).filter((k) => answerOf(w, h, k) !== false).map((k) => `${w.slug}-${k}@wedding-platform`).sort();
    check(JSON.stringify(uids) === JSON.stringify(wantU), 'a guest’s own calendar has their events (not ones they said no to)', () => `${uids} want ${wantU}`);
    // Their invitation page: their own names and replies, and only their events.
    const page = await call('GET /p/:slug/invite', 'GET', `/p/${w.slug}/invite?g=${h.token}`, { ip: b.ip() });
    const inv = page.status === 200 ? page.json<{ events: { key: string }[]; invitation: { people: { name: string }[]; invited: string[]; rsvp: Record<string, { attending: boolean | null }> } | null }>() : null;
    check(
      !!inv?.invitation && JSON.stringify(inv.invitation.people.map((p) => p.name)) === JSON.stringify(h.people) && inv.events.map((e) => e.key).sort().join() === evKeys(w, h).sort().join(),
      'a guest’s invitation shows them and only their events',
      () => `${page.status} ${JSON.stringify(inv?.events)} want ${evKeys(w, h)}`,
    );
  }
}

/** Guests of one wedding can't reach another: links, calendars, photos and the couple's pages all refuse. */
async function crossProbes(b: Batch, ws: Wed[], check: (i: number) => Check) {
  const done = ws.filter((w) => w.done && w.houses.length);
  for (let k = 0; k < done.length; k++) {
    const a = done[k]!;
    const o = done[(k + 1) % done.length]!;
    if (a === o) continue;
    const c = check(a.i);
    const h = o.houses[0]!;
    const call = (label: string, method: string, path: string, opts: Parameters<Batch['call']>[4] = {}) => b.call(a.i, label, method, path, { ip: b.ip(), ...opts });
    const inv = await call('GET /p/:slug/invite', 'GET', `/p/${a.slug}/invite?g=${h.token}`);
    const opened = inv.status === 200 ? inv.json<{ invitation: unknown }>().invitation : null;
    c(inv.status === (a.isPublic ? 200 : 404) && opened === null && !inv.text.includes(h.people[0]!.slice(0, 40)), 'another wedding’s link opens nothing here', () => `${inv.status}`);
    c((await call('POST /p/:slug/rsvp', 'POST', `/p/${a.slug}/rsvp`, { body: { token: h.token, events: { wedding: { attending: true } } } })).status === 404, 'another wedding’s link can’t reply here');
    c((await call('GET /p/:slug/calendar/mine.ics', 'GET', `/p/${a.slug}/calendar/mine.ics?g=${h.token}`)).status === 404, 'another wedding’s link gets no calendar here');
    if (!a.isPublic) c((await call('GET /p/:slug/calendar/:event.ics?g', 'GET', `/p/${a.slug}/calendar/wedding.ics?g=${h.token}`)).status === 404, 'another wedding’s link opens no private calendar');
    c((await call('PUT /p/:slug/photos', 'PUT', `/p/${a.slug}/photos?g=${h.token}`, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]), headers: { 'content-type': 'image/jpeg' } })).status === 404, 'another wedding’s link can’t add photos here');
    c((await call('GET /p/:slug/messages', 'GET', `/p/${a.slug}/messages?g=${h.token}`)).status === 404, 'another wedding’s link reads no messages here');
    c((await call('GET /a/w/:wid/overview', 'GET', `/a/w/${o.id}/overview`, { cookie: a.cookie })).status === 404, 'a couple can’t open another wedding');
    c((await call('GET /a/w/:wid/guests/:id', 'GET', `/a/w/${a.id}/guests/${h.id}`, { cookie: a.cookie })).status === 404, 'a couple can’t read another wedding’s guest');
    c((await call('PATCH /a/w/:wid/guests/:id', 'PATCH', `/a/w/${a.id}/guests/${h.id}`, { cookie: a.cookie, body: { party: 'Mine now' }, headers: { 'If-Match': '1' } })).status === 404, 'a couple can’t change another wedding’s guest');
    c((await call('PUT /a/w/:wid/people/:pid/meal', 'PUT', `/a/w/${a.id}/people/${h.personIds[0]}/meal`, { cookie: a.cookie, body: { menu: '', entree: '', main: 'x', dessert: '' } })).status === 404, 'a couple can’t give another wedding’s guest a meal');
    c((await call('POST /a/w/:wid/guests/bulk', 'POST', `/a/w/${a.id}/guests/bulk`, { cookie: a.cookie, body: { ids: [h.id], side: 'p1', addCircles: ['Not yours'] } })).status === 404, 'a couple can’t bulk-change another wedding’s guest');
    if (o.partyCookie) {
      const me = await call('GET /p/:slug/portal/me', 'GET', `/p/${a.slug}/portal/me`, { cookie: o.partyCookie });
      c(me.status === 200 && me.json<{ signedIn: boolean }>().signedIn === false, 'another wedding’s party sign-in isn’t signed in here', () => `${me.status} ${me.text.slice(0, 120)}`);
      c((await call('GET /p/:slug/party', 'GET', `/p/${a.slug}/party`, { cookie: o.partyCookie })).status !== 200, 'another wedding’s party sign-in opens no party page here');
    }
    if (o.helperKey) c((await call('GET /p/:slug/tasks', 'GET', `/p/${a.slug}/tasks?k=${o.helperKey}`)).status === 404, 'another wedding’s task-list link opens nothing here');
    if (o.coordKey) c((await call('GET /p/:slug/coordinator', 'GET', `/p/${a.slug}/coordinator?k=${o.coordKey}`)).status === 404, 'another wedding’s coordinator link opens nothing here');
    if (o.quoteKey) c((await call('GET /p/:slug/rfq', 'GET', `/p/${a.slug}/rfq?k=${o.quoteKey}`)).status === 404, 'another wedding’s quote link opens nothing here');
    if (o.liveCode) c((await call('GET /p/:slug/live', 'GET', `/p/${a.slug}/live?k=${encodeURIComponent(o.liveCode)}`)).status === 404, 'another wedding’s photo wall code opens nothing here');
    if (o.albumToken) c((await call('GET /p/:slug/album', 'GET', `/p/${a.slug}/album?g=${o.albumToken}`)).status === 404, 'another wedding’s link opens no album here');
    if (o.memberCookie) c((await call('GET /a/w/:wid/overview', 'GET', `/a/w/${a.id}/overview`, { cookie: o.memberCookie })).status === 404, 'someone another wedding shared with can’t open this wedding');
    if (o.phoneMsg) {
      c((await call('POST /a/w/:wid/own-phone/:id/:what', 'POST', `/a/w/${a.id}/own-phone/${o.phoneMsg}/sent`, { cookie: a.cookie, body: {} })).status === 404, 'a couple can’t mark another wedding’s ready message');
      const still = await call('GET /a/w/:wid/own-phone', 'GET', `/a/w/${o.id}/own-phone`, { cookie: o.cookie });
      c(still.status === 200 && still.json<{ ready: { id: string }[] }>().ready.some((m) => m.id === o.phoneMsg), 'another wedding’s ready message is left as it was', () => `${still.status}`);
    }
    if (o.ownVenue) {
      c((await call('GET /a/w/:wid/own-venue', 'GET', `/a/w/${o.id}/own-venue`, { cookie: a.cookie })).status === 404, 'a couple can’t read another wedding’s own venue');
      c((await call('PUT /a/w/:wid/own-venue', 'PUT', `/a/w/${o.id}/own-venue`, { cookie: a.cookie, body: { name: 'Not yours' } })).status === 404, 'a couple can’t change another wedding’s own venue');
      c((await call('DELETE /a/w/:wid/own-venue', 'DELETE', `/a/w/${o.id}/own-venue`, { cookie: a.cookie })).status === 404, 'a couple can’t remove another wedding’s own venue');
      const mine = await call('GET /a/w/:wid/own-venue', 'GET', `/a/w/${a.id}/own-venue`, { cookie: a.cookie });
      c(mine.status === 200 && !mine.text.includes(o.ownVenue), 'another wedding’s own venue never shows as ours', () => `${mine.status}`);
      const still = await call('GET /a/w/:wid/own-venue', 'GET', `/a/w/${o.id}/own-venue`, { cookie: o.cookie });
      c(still.status === 200 && still.json<{ venue: { name: string } | null }>().venue?.name === o.ownVenue, 'another wedding’s own venue is left as it was', () => `${still.status} ${still.text.slice(0, 120)}`);
    }
    // 12r: another wedding's rehearsal and save the date ticks.
    c((await call('GET /a/w/:wid/rehearsal', 'GET', `/a/w/${o.id}/rehearsal`, { cookie: a.cookie })).status === 404, 'a couple can’t open another wedding’s rehearsal');
    c((await call('PUT /a/w/:wid/guests/:id/save-the-date', 'PUT', `/a/w/${a.id}/guests/${h.id}/save-the-date`, { cookie: a.cookie, body: { received: true } })).status === 404, 'a couple can’t tick another wedding’s save the date');
    if (o.banner) {
      c((await call('GET /a/w/:wid/home-banner', 'GET', `/a/w/${o.id}/home-banner`, { cookie: a.cookie })).status === 404, 'a couple can’t see another wedding’s banner photo');
      c((await call('DELETE /a/w/:wid/home-banner', 'DELETE', `/a/w/${o.id}/home-banner`, { cookie: a.cookie })).status === 404, 'a couple can’t remove another wedding’s banner photo');
      c((await call('GET /a/w/:wid/home-banner', 'GET', `/a/w/${o.id}/home-banner`, { cookie: o.cookie })).status === 200, 'another wedding’s banner photo is left as it was');
    }
    if (o.inboxAddr) {
      c((await call('GET /a/w/:wid/inbox', 'GET', `/a/w/${o.id}/inbox`, { cookie: a.cookie })).status === 404, 'a couple can’t open another wedding’s email');
      if (o.inboxMail) c((await call('GET /a/w/:wid/inbox/:id', 'GET', `/a/w/${a.id}/inbox/${o.inboxMail}`, { cookie: a.cookie })).status === 404, 'a couple can’t read another wedding’s email through their own');
      const take = await call('PUT /a/w/:wid/inbox/settings/address', 'PUT', `/a/w/${a.id}/inbox/settings/address`, { cookie: a.cookie, body: { address: o.inboxAddr } });
      c(take.status === 400, 'a couple can’t take another wedding’s email address', () => `${take.status} ${take.text.slice(0, 120)}`);
      if (a.inboxAddr) {
        // Both choosing one new address at the same moment: one gets it, then each goes back to their own.
        const both = `both-${a.i}-${o.i}@shared.example`;
        const put = (x: Wed) => call('PUT /a/w/:wid/inbox/settings/address', 'PUT', `/a/w/${x.id}/inbox/settings/address`, { cookie: x.cookie, body: { address: both } });
        const [ra, ro] = await Promise.all([put(a), put(o)]);
        c([ra.status, ro.status].sort().join() === '200,400', 'two weddings choosing one address at the same moment: one gets it', () => `${ra.status} ${ro.status}`);
        for (const x of [a, o]) await call('PUT /a/w/:wid/inbox/settings/address', 'PUT', `/a/w/${x.id}/inbox/settings/address`, { cookie: x.cookie, body: { address: x.inboxAddr } });
        const count = async (x: Wed) => {
          const r = await call('GET /a/w/:wid/inbox', 'GET', `/a/w/${x.id}/inbox`, { cookie: x.cookie });
          return r.status === 200 ? r.json<{ address: string; emails: unknown[] }>() : null;
        };
        const mineBefore = (await count(a))?.emails.length ?? -1;
        const theirsBefore = (await count(o))?.emails.length ?? -1;
        const raw = `From: probe${a.i}@example.org\r\nSubject: For the other wedding\r\nMessage-ID: <probe${a.i}-${o.i}@stress.example>\r\n\r\nHello`;
        let landed = false;
        try {
          landed = (await receiveEmail({ from: `probe${a.i}@example.org`, to: o.inboxAddr, raw: new Blob([enc.encode(raw)]).stream(), headers: new Headers() }, b.env)).stored;
        } catch (e) {
          // The test's local database bridge breaking (Miniflare), not the app: the batch is run again.
          if (BRIDGE.test(`${String(e)} ${String((e as { cause?: unknown })?.cause ?? '')}`) || TRANSPORT.test(String((e as Error)?.stack ?? e))) b.transport = true;
          else throw e;
        }
        const mine = await count(a);
        const theirs = await count(o);
        c(landed && mine?.address === a.inboxAddr && theirs?.address === o.inboxAddr && mine.emails.length === mineBefore && theirs.emails.length === theirsBefore + 1, 'an email to another wedding’s address lands only with them', () => `${landed} ${mine?.address} ${theirs?.address} ${mine?.emails.length}/${mineBefore} ${theirs?.emails.length}/${theirsBefore}`);
      }
    }
    if (o.calKey) c((await call('GET /cal/:wid/:key.ics', 'GET', `/cal/${a.id}/${o.calKey}.ics`)).status === 404, 'another wedding’s planner calendar key opens nothing here');
    if (o.photos[0]) c((await call('GET /a/w/:wid/photos/:id', 'GET', `/a/w/${a.id}/photos/${o.photos[0].id}`, { cookie: a.cookie })).status === 404, 'a couple can’t open another wedding’s photo');
    if (a.vendor && (!o.vendor || o.vendor.k !== a.vendor.k)) {
      const v = b.vendors[a.vendor.k]!;
      c((await call('GET /a/vendor/couples/:wid/details', 'GET', `/a/vendor/couples/${o.id}/details`, { cookie: v.cookie })).status === 404, 'a vendor can’t open a couple they don’t work with');
    }
  }
}

/** Where two JSON answers first differ, as a path and both values ('' when they don't). */
function differs(a: unknown, b: unknown, path = ''): string {
  if (JSON.stringify(a) === JSON.stringify(b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = differs((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  return `${path}: ${(JSON.stringify(a) ?? 'nothing').slice(0, 160)} became ${(JSON.stringify(b) ?? 'nothing').slice(0, 160)}`;
}

/**
 * 12t. Deleting a wedding (nightly 1 Jan 2027; Settings → Delete your wedding). A few of the batch's weddings, once
 * everything else is checked: refused without DELETE typed, signed out and to another couple;
 * then deleted, half of them while guests are replying and posting and a second tap lands at the same moment.
 * Nobody gets a server error. Afterwards every link of theirs is dead, the couple's sign-in works and doesn't list it,
 * and after the next scheduled run not one row in any table (or stored file) names the wedding or anything in it, but
 * the note that it was deleted and its payment records. The weddings that stay are exactly as they were.
 */
async function deletions(b: Batch, ws: Wed[], check: (i: number) => Check) {
  const done = ws.filter((w) => w.done && w.houses.length);
  const going = done.filter((_, k) => k % 5 === 2);
  const staying = done.filter((w) => !going.includes(w));
  if (!going.length || !staying.length) return;
  const all = async <T>(sql: string, ...args: unknown[]) => (await b.t.db.prepare(sql).bind(...args).all<T>()).results;
  // A wedding as it's stored (every row of it, in every table) and as its couple sees it.
  const steps = await ownedRows(b.t.db);
  const stored = async (w: Wed) => {
    const out: Record<string, unknown> = { wedding: await all(`SELECT * FROM wedding WHERE id = ?1`, w.id) };
    for (const t of steps) out[t.table] = (await all(`SELECT * FROM "${t.table}" WHERE ${t.where}`, w.id)).map((x) => JSON.stringify(x)).sort();
    return out;
  };
  const seen = async (w: Wed) => {
    const o = await b.call(w.i, 'GET /a/w/:wid/overview', 'GET', `/a/w/${w.id}/overview`, { cookie: w.cookie });
    const g = await b.call(w.i, 'GET /a/w/:wid/guests', 'GET', `/a/w/${w.id}/guests`, { cookie: w.cookie });
    return { status: [o.status, g.status], overview: o.json<unknown>(), guests: g.json<unknown>() };
  };
  const watch = staying.slice(0, 3);
  const before = new Map<number, { stored: unknown; seen: unknown; at: string }>();
  for (const w of watch) before.set(w.i, { stored: await stored(w), seen: await seen(w), at: new Date().toISOString() });
  const tables = await all<{ t: string; c: string }>(
    `SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT GLOB '_cf_*' AND m.name NOT GLOB 'sqlite_*' AND (p.name = 'id' OR p.name LIKE '%\\_id' ESCAPE '\\' OR p.name = 'target')`,
  );
  for (const w of going) {
    const c = check(w.i);
    const other = staying[w.i % staying.length]!;
    const del = (body: unknown, cookie?: string) => b.call(w.i, 'POST /a/w/:wid/settings/delete', 'POST', `/a/w/${w.id}/settings/delete`, { ...(cookie ? { cookie } : {}), body });
    c((await del({ confirm: 'DELETE' })).status === 401, 'signed out, a wedding can’t be deleted');
    c((await del({ confirm: 'DELETE' }, other.cookie)).status === 404, 'another couple can’t delete a wedding');
    c((await del({ confirm: 'delete' }, w.cookie)).status === 400, 'deleting needs DELETE typed');
    // Everything of theirs, by id, to look for afterwards.
    const ids = new Set([w.id]);
    for (const t of ['event', 'invitation', 'media', 'campaign', 'board_post', 'seat_table', 'photo_link']) for (const r of await all<{ id: string }>(`SELECT id FROM "${t}" WHERE wedding_id = ?`, w.id)) ids.add(r.id);
    for (const r of await all<{ id: string }>(`SELECT p.id FROM person p JOIN invitation i ON i.id = p.invitation_id WHERE i.wedding_id = ?`, w.id)) ids.add(r.id);

    const busy = w.rng.chance(0.5);
    const gs = w.houses.slice(0, 4);
    const [first0, ...rest] = await Promise.all([
      del({ confirm: 'DELETE' }, w.cookie),
      ...(busy
        ? [
            del({ confirm: 'DELETE' }, w.cookie),
            ...gs.map((h) => b.call(w.i, 'POST /p/:slug/rsvp', 'POST', `/p/${w.slug}/rsvp`, { ip: b.ip(), body: { token: h.token, events: Object.fromEntries(evKeys(w, h).map((k) => [k, { attending: true }])) } })),
            ...gs.slice(0, 2).map((h) => b.call(w.i, 'POST /p/:slug/board', 'POST', `/p/${w.slug}/board`, { ip: b.ip(), body: { token: h.token, body: 'So happy for you both' } })),
          ]
        : []),
    ]);
    const second = rest[0];
    c(first0!.status === 200 || second?.status === 200, 'the wedding is deleted', () => `${first0!.status} ${first0!.text.slice(0, 160)} / ${second?.status}`);
    c([first0, second].every((r) => !r || r.status === 200 || r.status === 404), 'a second tap on Delete is told it’s done or gone', () => `${first0!.status} ${second?.status}`);

    const h = w.houses[0]!;
    c((await b.call(w.i, 'GET /p/:slug/invite', 'GET', `/p/${w.slug}/invite?g=${h.token}`, { ip: b.ip() })).status === 404, 'a deleted wedding’s invitation is gone');
    c((await b.call(w.i, 'GET /p/:slug/calendar/mine.ics', 'GET', `/p/${w.slug}/calendar/mine.ics?g=${h.token}`, { ip: b.ip() })).status === 404, 'a deleted wedding’s calendars are gone');
    c((await b.call(w.i, 'GET /a/w/:wid/overview', 'GET', `/a/w/${w.id}/overview`, { cookie: w.cookie })).status === 404, 'a deleted wedding doesn’t open');
    if (w.memberCookie) c((await b.call(w.i, 'GET /a/w/:wid/overview', 'GET', `/a/w/${w.id}/overview`, { cookie: w.memberCookie })).status === 404, 'a deleted wedding doesn’t open for someone it was shared with');
    if (w.calKey) c((await b.call(w.i, 'GET /cal/:wid/:key.ics', 'GET', `/cal/${w.id}/${w.calKey}.ics`)).status === 404, 'a deleted wedding’s planner calendar is gone');
    const me = await b.call(w.i, 'GET /a/me', 'GET', '/a/me', { cookie: w.cookie });
    c(me.status === 200 && !me.json<{ weddings: { id: string }[] }>().weddings.some((x) => x.id === w.id), 'the couple’s sign-in still works, without the wedding', () => `${me.status} ${me.text.slice(0, 160)}`);
    if (w.vendor) {
      const list = await b.call(w.i, 'GET /a/vendor/couples', 'GET', '/a/vendor/couples', { cookie: b.vendors[w.vendor.k]!.cookie });
      c(list.status === 200 && !list.text.includes(w.id), 'a deleted wedding leaves its vendor’s list', () => `${list.status}`);
    }
    // The next scheduled run, then nothing of theirs anywhere.
    const r = await runRetention(b.env);
    c(!r.failed.length, 'the scheduled deletion run has no problems', () => r.failed.join('; '));
    const idList = [...ids];
    const left: string[] = [];
    for (let s = 0; s < idList.length; s += 400) {
      const part = JSON.stringify(idList.slice(s, s + 400));
      for (const { t, c: col } of tables) {
        const keep = t === 'wedding' ? ` AND "${col}" <> '${w.id}'` : t === 'audit' ? ` AND action NOT IN ('plan.paid', 'plan.refund', 'texts.paid', 'texts.refund', 'wedding.erased')` : '';
        const n = (await all<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t}" WHERE "${col}" IN (SELECT value FROM json_each(?))${keep}`, part))[0]!.n;
        if (n) left.push(`${t}.${col}: ${n}`);
      }
    }
    c(!left.length, 'nothing of a deleted wedding is left in any table', () => left.join(', '));
    const files = [...b.bucket.keys()].filter((k) => k.includes(w.id));
    c(!files.length, 'nothing of a deleted wedding is left in the stored files', () => files.slice(0, 3).join(', '));
  }
  for (const w of watch) {
    const was = before.get(w.i)!;
    const rows = differs(was.stored, await stored(w));
    check(w.i)(!rows, 'deleting other weddings changes no row of one that stays', () => rows);
    const page = differs(was.seen, await seen(w));
    check(w.i)(!page, 'a wedding that stays looks exactly as it did', () => `${page} (${was.at} to ${new Date().toISOString()})`);
  }
}

// ------------------------------------------------------------------------------------------------ the parts

export function stressPart(part: number, parts: number) {
  // CI splits the run over several machines too (STRESS_SHARD of STRESS_SHARDS, from 1): each takes every n-th wedding.
  const shards = Number(process.env.STRESS_SHARDS ?? 1);
  const shard = Number(process.env.STRESS_SHARD ?? 1);
  const slot = (shard - 1) * parts + (part - 1);
  const mine = Array.from({ length: TOTAL }, (_, i) => i).filter((i) => (ONLY.length ? ONLY.includes(i) && i % parts === part - 1 : i % (parts * shards) === slot));

  describe(`stress part ${part} of ${parts}`, () => {
    afterAll(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it(`${mine.length} randomised weddings through the real routes (seed ${SEED})`, async () => {
      const started = Date.now();
      console.log(`Stress part ${part}/${parts}: ${mine.length} weddings, seed ${SEED} (replay one: STRESS_SEED=${SEED} STRESS_ONLY=<n> pnpm stress)`);
      const outbound: string[] = [];
      vi.stubGlobal('fetch', fakeFetch(outbound));
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
        logged.push(a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : String(x))).join(' ').slice(0, 300));
        if (logged.length > 50) logged.splice(0, logged.length - 50);
      });
      vi.spyOn(console, 'log').mockImplementation(() => {}); // the cron's and app's own logs
      const say = (s: string) => process.stdout.write(`${ascii(s)}\n`);

      for (let s = 0, attempt = 0; s < mine.length; ) {
        const ids = mine.slice(s, s + BATCH);
        const snap = { failures: failures.length, errors: serverErrors.length, checks };
        const b = new Batch();
        await b.open(ids[0]!);
        const checkFor =
          (i: number): Check =>
          (ok, name, detail) => {
            checks++;
            if (!ok) failures.push({ wedding: i, check: name, detail: detail ? detail().slice(0, 500) : '' });
          };
        // The platform owner (switches plans on) and the vendors who've joined the directory.
        const pf = await b.call(-1, 'POST /a/signup', 'POST', '/a/signup', { ip: b.ip(), body: { firstName: 'Platform', partnerName: 'Owner', email: PLATFORM, passcode: PASSCODE, date: '', plan: 'free', marketing: false, website: '' } });
        b.platform = (pf.headers.get('set-cookie') ?? '').split(';')[0]!;
        for (const [k, category] of ['caterer', 'photographer', 'caterer', 'florist', 'music', 'caterer'].entries()) {
          const email = `vendor${k}@example.com`;
          const name = `${['Harbour', 'Wattle', 'Saltbush', 'Ironbark', 'Lantana', 'Paperbark'][k]} ${category === 'caterer' ? 'Kitchen' : category === 'photographer' ? 'Photography' : category === 'florist' ? 'Flowers' : 'Music'}`;
          const r = await b.call(-1, 'POST /directory/join', 'POST', '/directory/join', { ip: b.ip(), body: { name, category, region: 'sydney', regions: ['central-coast'], contactName: 'Pat Vendor', phone: '0400 111 222', email, passcode: PASSCODE, about: 'Weddings, big and small.', priceFrom: 1500 } });
          if (r.status !== 200) throw new Error(`vendor join: ${r.status} ${r.text}`);
          b.vendors.push({ slug: r.json<{ slug: string }>().slug, email, name, category, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, id: '' });
        }
        // New listings wait for approval (YL-13): the platform owner approves them in the company portal.
        const pending = await b.call(-1, 'GET /a/company/listings', 'GET', '/a/company/listings', { cookie: b.platform });
        if (pending.status !== 200) throw new Error(`company listings: ${pending.status} ${pending.text}`);
        for (const l of pending.json<{ listings: { id: string; pending?: boolean }[] }>().listings.filter((x) => x.pending)) {
          const ok = await b.call(-1, 'PUT /a/company/listings/:id', 'PUT', `/a/company/listings/${l.id}`, { cookie: b.platform, body: { approve: true } });
          if (ok.status !== 200) throw new Error(`approve listing: ${ok.status} ${ok.text}`);
        }
        const ws = ids.map(generate);
        let next = 0;
        await Promise.all(
          Array.from({ length: Math.min(PARALLEL, ws.length) }, async () => {
            while (next < ws.length) {
              const w = ws[next++]!;
              const before = failures.length;
              const e5 = serverErrors.length;
              try {
                await runWedding(b, w, checkFor(w.i));
              } catch (e) {
                const detail = String((e as Error)?.stack ?? e);
                // The test's own link to the local database dropping (undici "fetch failed"), not the app: run the batch again.
                if (/fetch failed/.test(detail) && /undici/.test(detail)) b.transport = true;
                failures.push({ wedding: w.i, check: 'the wedding ran to the end', detail: detail.slice(0, 500) });
              }
              weddingResults.set(w.i, failures.slice(before).every((f) => f.wedding !== w.i) && !serverErrors.slice(e5).some((x) => x.wedding === w.i));
            }
          }),
        );
        await crossProbes(b, ws, checkFor);
        try {
          await deletions(b, ws, checkFor);
        } catch (e) {
          // The test's local database bridge breaking (Miniflare), not the app: the batch is run again.
          const why = `${String((e as Error)?.stack ?? e)} ${String((e as { cause?: unknown })?.cause ?? '')}`;
          if (BRIDGE.test(why) || TRANSPORT.test(why)) b.transport = true;
          failures.push({ wedding: ids[0]!, check: 'the deletions ran to the end', detail: why.slice(0, 500) });
        }
        for (const w of ws) if (failures.some((f) => f.wedding === w.i) || serverErrors.some((x) => x.wedding === w.i)) weddingResults.set(w.i, false);
        await b.close();
        if (b.transport && attempt < 2) {
          // Not the app: the test's database bridge broke. Forget this batch and run it again, fresh.
          say(`  batch of weddings ${ids[0]}..: the local database bridge broke (Miniflare), running it again`);
          failures.length = snap.failures;
          serverErrors.length = snap.errors;
          checks = snap.checks;
          for (const i of ids) weddingResults.delete(i);
          rerunBatches++;
          attempt++;
          continue;
        }
        for (const [k, xs] of b.lat) lat.set(k, [...(lat.get(k) ?? []), ...xs]);
        s += BATCH;
        attempt = 0;
        const passed = [...weddingResults.values()].filter(Boolean).length;
        say(`  ${Math.min(s, mine.length)}/${mine.length} weddings, ${passed} passed, ${failures.length} failed checks, ${serverErrors.length} server errors, ${Math.round((Date.now() - started) / 1000)} s`);
      }

      // The report: speed per route (p95, sorted), and what failed.
      const routes = [...lat.entries()].map(([route, xs]) => ({ route, n: xs.length, p50: Math.round([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0), p95: Math.round(p95(xs)), max: Math.round(Math.max(...xs)) }));
      routes.sort((a, b) => b.p95 - a.p95);
      const passed = [...weddingResults.values()].filter(Boolean).length;
      const byCheck = new Map<string, Failure[]>();
      for (const f of failures) byCheck.set(f.check, [...(byCheck.get(f.check) ?? []), f]);
      const by5 = new Map<string, ServerError[]>();
      for (const e of serverErrors) by5.set(`${e.status} ${e.route}`, [...(by5.get(`${e.status} ${e.route}`) ?? []), e]);
      say(`\nStress part ${part}/${parts}, seed ${SEED}: ${passed}/${mine.length} weddings passed; ${checks - failures.length}/${checks} checks passed; ${serverErrors.length} server errors; ${rerunBatches} batches run again (database bridge); ${reopened} databases made again; ${Math.round((Date.now() - started) / 1000)} s`);
      say('Slowest routes (p95 ms):');
      for (const r of routes.slice(0, 25)) say(`  ${String(r.p95).padStart(6)}  p50 ${String(r.p50).padStart(5)}  max ${String(r.max).padStart(6)}  n ${String(r.n).padStart(6)}  ${r.route}`);
      for (const [k, fs] of byCheck) say(`FAILED ${fs.length}x ${k}: wedding ${fs[0]!.wedding}: ${fs[0]!.detail}`);
      for (const [k, es] of by5) say(`SERVER ERROR ${es.length}x ${k}: ${es[0]!.body} | ${es[0]!.logged}`);
      const dir = join(HERE, 'stress-report');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, `part-${shard}-${part}.json`),
        JSON.stringify({ part, parts, seed: SEED, weddings: mine.length, passed, checks, failed: failures.length, rerunBatches, seconds: Math.round((Date.now() - started) / 1000), failures: failures.slice(0, 500), serverErrors: serverErrors.slice(0, 200), latency: Object.fromEntries([...lat].map(([k, xs]) => [k, xs.map((x) => Math.round(x))])) }),
      );

      const summary = [
        `Shard ${shard}/${shards}, part ${part}/${parts} (seed ${SEED}): ${passed}/${mine.length} weddings passed, ${failures.length} of ${checks} checks failed, ${serverErrors.length} server errors.`,
        ...[...byCheck].map(([k, fs]) => `- ${fs.length}x ${k} (e.g. wedding ${fs[0]!.wedding}: ${fs[0]!.detail.slice(0, 220)})`),
        ...[...by5].map(([k, es]) => `- ${es.length}x ${k}: ${es[0]!.body.slice(0, 160)} ${es[0]!.logged.slice(0, 160)}`),
      ].join('\n');
      expect(failures.length + serverErrors.length, ascii(summary)).toBe(0);
    });
  });
}
