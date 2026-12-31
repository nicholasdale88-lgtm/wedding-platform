import { addMonths } from '@wp/shared';
import type { Env } from '../env';

/**
 * Deleting a wedding's data (pre-launch privacy, Forge after send-24; the Privacy Policy, "How long we keep it").
 *
 * A couple has access until 12 months after their wedding (its last event). 90 days after that, the wedding's data
 * is deleted: every row that belongs to it (any table with its wedding_id, and the rows under those, found from the
 * database's own foreign keys, so a new table is covered without a list to keep up), and its stored files (photos,
 * the Home banner, vendors' quote files for it). Two things stay, as the policy says:
 *  - payment and refund records (audit rows: plan.paid, plan.refund, texts.paid), 5 years for tax;
 *  - the wedding's own row, emptied (no names, wording, design, keys or numbers; a slug no one can guess), marked
 *    deleted, so those payment records still point somewhere. Pages, texts and sign-ins all skip a deleted wedding.
 * A wedding whose date isn't set, or with no events, is never deleted this way.
 */

/** Audit rows that are kept: payments and refunds (tax records), and the note that the wedding was deleted. */
export const KEEP_AUDIT = ['plan.paid', 'plan.refund', 'texts.paid', 'texts.refund', 'wedding.erased'] as const;
/** How long after access ends (12 months after the wedding) its data is deleted. */
export const GRACE_DAYS = 90;
/** At most this many weddings deleted per scheduled run (every 15 minutes), so one run stays short. */
const PER_RUN = 3;

const DAY = 86_400_000;
const isTable = (t: string) => /^[a-z_0-9]+$/.test(t) && !/^(_cf_|sqlite_|d1_)/.test(t);

/**
 * Rows that belong to a wedding but are joined through another table, in case a foreign key was never declared
 * (the backup's list, lib/backup.ts, plus meal choices). The foreign keys find the same and any new ones.
 */
const CHILDREN: [table: string, col: string, parent: string, ref: string][] = [
  ['person', 'invitation_id', 'invitation', 'id'],
  ['invite_event', 'invitation_id', 'invitation', 'id'],
  ['rsvp', 'invitation_id', 'invitation', 'id'],
  ['campaign_slot', 'campaign_id', 'campaign', 'id'],
  ['seat', 'event_id', 'event', 'id'],
  ['seat_plan', 'event_id', 'event', 'id'],
  ['seat_publish', 'event_id', 'event', 'id'],
  ['meal_choice', 'person_id', 'person', 'id'],
];

type Step = { table: string; where: string; depth: number };

/** Every table's rows that belong to one wedding (`?1`), each table before any table it points at. */
async function ownedRows(db: D1Database): Promise<Step[]> {
  const tables = (
    await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all<{ name: string }>()
  ).results
    .map((r) => r.name)
    .filter(isTable);
  const res = await db.batch(
    tables.flatMap((t) => [
      db.prepare(`SELECT name FROM pragma_table_info(?)`).bind(t),
      db.prepare(`SELECT "table" AS parent, "from" AS col, "to" AS ref FROM pragma_foreign_key_list(?)`).bind(t),
    ]),
  );
  const cols = new Map<string, Set<string>>();
  const fks = new Map<string, { parent: string; col: string; ref: string | null }[]>();
  tables.forEach((t, i) => {
    cols.set(t, new Set(((res[2 * i]?.results ?? []) as { name: string }[]).map((r) => r.name)));
    fks.set(t, ((res[2 * i + 1]?.results ?? []) as { parent: string; col: string; ref: string | null }[]).filter((f) => isTable(f.parent)));
  });
  for (const [t, col, parent, ref] of CHILDREN) {
    if (cols.get(t)?.has(col) && cols.get(parent)?.has(ref) && !fks.get(t)!.some((f) => f.col === col)) fks.get(t)!.push({ parent, col, ref });
  }
  const owned = new Map<string, Step>();
  // The wedding's own tables (audit is handled on its own: its payment rows stay; the wedding row is emptied).
  for (const t of tables) if (t !== 'wedding' && t !== 'audit' && cols.get(t)!.has('wedding_id')) owned.set(t, { table: t, where: `wedding_id = ?1`, depth: 1 });
  // Then whatever points at those, however deep (a row under a row under the wedding).
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tables) {
      if (owned.has(t) || t === 'wedding' || t === 'audit' || t === 'user') continue;
      const f = fks.get(t)!.find((k) => owned.has(k.parent));
      if (!f) continue;
      const p = owned.get(f.parent)!;
      owned.set(t, { table: t, where: `"${f.col}" IN (SELECT "${f.ref ?? 'id'}" FROM "${f.parent}" WHERE ${p.where})`, depth: p.depth + 1 });
      grew = true;
    }
  }
  // A table's rows go before those of any table they point at (texts before invitations, a seat before its table):
  // the database checks each delete. A loop (none today) falls back to deepest first.
  const left = new Map(owned);
  const order: Step[] = [];
  while (left.size) {
    const free = [...left.values()].filter((s) => ![...left.keys()].some((o) => o !== s.table && fks.get(o)!.some((f) => f.parent === s.table)));
    const next = free.length ? free : [...left.values()].sort((a, b) => b.depth - a.depth).slice(0, 1);
    for (const s of next.sort((a, b) => b.depth - a.depth)) {
      order.push(s);
      left.delete(s.table);
    }
  }
  return order;
}

/** The wedding's stored files: everything under its own folders, and any file its rows name that's its own. */
async function filesOf(env: Env, weddingId: string): Promise<string[]> {
  if (!env.MEDIA) return [];
  const keys = new Set<string>();
  for (const prefix of [`w/${weddingId}/`, `tender-quotes/${weddingId}/`]) {
    let cursor: string | undefined;
    do {
      const page = await env.MEDIA.list({ prefix, cursor });
      for (const o of page.objects) keys.add(o.key);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  const named = await env.DB.batch([
    env.DB.prepare(`SELECT music_key AS a, hero_key AS b, home_banner_key AS c, park_video_key AS d FROM wedding WHERE id = ?`).bind(weddingId),
    env.DB.prepare(`SELECT key AS a, thumb_key AS b, original_key AS c, NULL AS d FROM media WHERE wedding_id = ?`).bind(weddingId),
  ]);
  for (const r of named.flatMap((x) => (x.results ?? []) as Record<string, string | null>[]))
    for (const k of Object.values(r)) if (typeof k === 'string' && k.includes(weddingId) && !k.startsWith('link:')) keys.add(k);
  return [...keys];
}

/**
 * Deletes one wedding's data now (see the top). `why`: 'expired' (90 days after access ended) or 'asked' (the
 * couple deleted it). Safe to run twice. Returns what went.
 */
export async function eraseWedding(env: Env, weddingId: string, why: 'expired' | 'asked', now = new Date()) {
  const db = env.DB;
  const files = await filesOf(env, weddingId);
  const steps = await ownedRows(db);
  const at = now.toISOString();
  const res = await db.batch([
    // Checked once, at the end, as well as by the order (a key no one declared in order can't stop it part-way).
    db.prepare(`PRAGMA defer_foreign_keys = ON`),
    ...steps.map((s) => db.prepare(`DELETE FROM "${s.table}" WHERE ${s.where}`).bind(weddingId)),
    db.prepare(`DELETE FROM audit WHERE wedding_id = ?1 AND action NOT IN (${KEEP_AUDIT.map((a) => `'${a}'`).join(', ')})`).bind(weddingId),
    db
      .prepare(
        `UPDATE wedding SET slug = 'deleted-' || id, name1 = '', name2 = '', monogram = '', content = '{}', guide = '{}', theme_overrides = NULL,
                music_key = NULL, hero_key = NULL, home_banner_key = NULL, home_banner_at = NULL, park_video_key = NULL, park_video_url = NULL,
                sms_sender = NULL, admin_mobile = NULL, sms_replies = '{}', invites_from = NULL, deleted_at = COALESCE(deleted_at, ?2), updated_at = ?2
         WHERE id = ?1`,
      )
      .bind(weddingId, at),
    db.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, ?, NULL, 'wedding.erased', ?, ?, ?)`).bind(crypto.randomUUID(), weddingId, weddingId, JSON.stringify({ why }), at),
  ]);
  const rows = res.slice(1, steps.length + 2).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
  // The files go once the rows have (a file left behind is found again next time: its folder is the wedding's).
  for (let i = 0; i < files.length; i += 1000) await env.MEDIA!.delete(files.slice(i, i + 1000));
  return { rows, files: files.length };
}

/** The last day of an event of the wedding before which a wedding is due (its access ended 90 days ago or more). */
export function dueBefore(now: Date): string {
  return addMonths(new Date(now.getTime() - GRACE_DAYS * DAY).toISOString().slice(0, 10), -12);
}

/** Weddings due now: not deleted yet, a date set, and their last event more than 12 months and 90 days ago. */
export async function dueWeddings(db: D1Database, now: Date, limit = PER_RUN): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT w.id FROM wedding w
        WHERE w.deleted_at IS NULL
          AND NOT (json_valid(w.content) AND COALESCE(json_extract(w.content, '$.dateToBeSet'), 0) IN (1, 'true'))
          AND (SELECT date(MAX(e.starts_at)) FROM event e WHERE e.wedding_id = w.id AND e.deleted_at IS NULL) < ?1
        LIMIT ?2`,
    )
    .bind(dueBefore(now), limit)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/** The scheduled run's part: a few due weddings deleted (the rest next time). A failure is kept for the log. */
export async function runRetention(env: Env, now = new Date()) {
  const ids = await dueWeddings(env.DB, now);
  const done: string[] = [];
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await eraseWedding(env, id, 'expired', now);
      done.push(id);
    } catch (e) {
      failed.push(`${id}: ${String(e).slice(0, 200)}`);
    }
  }
  return { erased: done.length, failed };
}
