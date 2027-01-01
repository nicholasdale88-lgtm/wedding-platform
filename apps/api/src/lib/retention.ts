import { addMonths } from '@wp/shared';
import type { Env } from '../env';
import { afterCommit } from './security';

/**
 * Deleting a wedding's data (pre-launch privacy, Forge after send-24; the Privacy Policy, "How long we keep it").
 *
 * A couple has access until 12 months after their wedding (its last event). The policy promises it's gone within 90
 * days after that, backups included (Legal.tsx, "How long we keep it"). So the live data goes at 60 days (LIVE_DAYS),
 * and the backups that still hold it are kept 30 days (BACKUP_DAYS: the nightly backup's artifacts), which makes 90
 * (Keeper's backup brief, fix 5). Each deletion is also noted in the deletion ledger, so restoring an older backup
 * takes it out again (scripts/backup-platform.mjs). The wedding's data: every row that belongs to it (any table with its wedding_id, and the rows under those, found from the
 * database's own foreign keys, so a new table is covered without a list to keep up), and its stored files (photos,
 * the Home banner, vendors' quote files for it). Two things stay, as the policy says:
 *  - payment and refund records (audit rows: plan.paid, plan.refund, texts.paid), 5 years for tax;
 *  - the wedding's own row, emptied (no names, wording, design, keys or numbers; a slug no one can guess), marked
 *    deleted, so those payment records still point somewhere. Pages, texts and sign-ins all skip a deleted wedding.
 * A wedding whose date isn't set, or with no events, is never deleted this way.
 *
 * A vendor's listing: kept while it's listed. Once they ask us to remove them (the remove-me list, lib/venues.ts
 * suppress), its clock starts (vendor_listing.removal_at), and 60 days on, the same way, its rows go (anything with
 * its listing_id and what's under those), its directory entry, its photos and quote files, then the listing itself.
 * A venue it had claimed stays on the shared list, unclaimed. Showing the listing again stops the clock.
 */

/** Audit rows that are kept: payments and refunds (tax records), and the note that the wedding was deleted. */
export const KEEP_AUDIT = ['plan.paid', 'plan.refund', 'texts.paid', 'texts.refund', 'wedding.erased', 'vendor.erased'] as const;
/** The policy's promise: everything gone, backups included, within this many days. */
export const PROMISE_DAYS = 90;
/** How long the nightly backup keeps a copy (its artifacts' retention-days in .github/workflows/nightly.yml). */
export const BACKUP_DAYS = 30;
/** How long after access ends (12 months after the wedding), or a vendor asks to be removed, the live data goes. */
export const LIVE_DAYS = PROMISE_DAYS - BACKUP_DAYS;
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
  // A vendor's threads and the things under them (no foreign keys declared there).
  ['vendor_enquiry_messages', 'enquiry_id', 'vendor_enquiry', 'id'],
  ['tender_reply_token', 'enquiry_id', 'vendor_enquiry', 'id'],
  ['vendor_special_audit', 'special_id', 'vendor_specials', 'id'],
  ['vendor_suggestion_sightings', 'suggestion_id', 'vendor_suggestions', 'id'],
  // Hearts on the message board, photos' copies to linked storage and the forecast (no foreign keys declared there).
  ['board_like', 'post_id', 'board_post', 'id'],
  ['board_like', 'invitation_id', 'invitation', 'id'],
  ['photo_copy', 'media_id', 'media', 'id'],
  ['photo_copy', 'link_id', 'photo_link', 'id'],
  ['weather_cache', 'event_id', 'event', 'id'],
];

/** What one deletion starts from: a wedding (wedding_id) or a vendor's listing (listing_id). */
type Root = { col: 'wedding_id' | 'listing_id'; skip: string[] };
const WEDDING: Root = { col: 'wedding_id', skip: ['wedding', 'audit', 'user'] };
// The shared venue list is never deleted from: a claimed venue is let go instead (see eraseVendor).
const VENDOR: Root = { col: 'listing_id', skip: ['vendor_listing', 'audit', 'user', 'venues', 'wedding'] };

type Step = { table: string; where: string; depth: number };

/** Every table's rows that belong to one wedding or listing (`?1`), each table before any table it points at. */
export async function ownedRows(db: D1Database, root: Root = WEDDING): Promise<Step[]> {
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
  for (const t of tables) if (!root.skip.includes(t) && cols.get(t)!.has(root.col)) owned.set(t, { table: t, where: `${root.col} = ?1`, depth: 1 });
  // Then whatever points at those, however deep (a row under a row under the wedding). A table can sit under
  // more than one of them (a guest is under an invitation and, once seated, a table): its rows under any of them
  // go, or a guest who isn't seated would be left pointing at a deleted invitation.
  type Fk = { parent: string; col: string; ref: string | null };
  const under = new Map<string, Fk[]>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tables) {
      if (owned.has(t) || root.skip.includes(t)) continue;
      const via = fks.get(t)!.filter((k) => owned.has(k.parent) || under.has(k.parent));
      if (via.length > (under.get(t)?.length ?? 0)) {
        under.set(t, via);
        grew = true;
      }
    }
  }
  const build = (t: string, seen: Set<string>): Step | null => {
    if (owned.has(t)) return owned.get(t)!;
    if (seen.has(t)) return null; // a loop: that way round is covered by another path
    const parts = under
      .get(t)!
      .map((f) => ({ f, p: build(f.parent, new Set([...seen, t])) }))
      .filter((x): x is { f: Fk; p: Step } => !!x.p);
    if (!parts.length) return null;
    const where = parts.map(({ f, p }) => `"${f.col}" IN (SELECT "${f.ref ?? 'id'}" FROM "${f.parent}" WHERE ${p.where})`).join(' OR ');
    return { table: t, where: parts.length > 1 ? `(${where})` : where, depth: 1 + Math.max(...parts.map((x) => x.p.depth)) };
  };
  const built = [...under.keys()].map((t) => [t, build(t, new Set())] as const);
  for (const [t, s] of built) if (s) owned.set(t, s);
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

/** Files still to delete after their rows have gone (the storage had a problem): kept as a setting until they are. */
const FILES_OWED = 'erase-files:';

/** Deletes stored files whose rows have gone. What can't be deleted now is noted, and the scheduled run tries again. */
async function dropFiles(env: Env, id: string, files: string[]) {
  let i = 0;
  try {
    for (; i < files.length; i += 1000) await env.MEDIA!.delete(files.slice(i, i + 1000));
  } catch (e) {
    console.error('retention: files', String(e));
    await afterCommit(() =>
      env.DB.prepare(`INSERT INTO platform_setting (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = ?2, updated_at = ?3`)
        .bind(FILES_OWED + id, JSON.stringify(files.slice(i)), new Date().toISOString())
        .run(),
    );
  }
}

/** The files noted above, tried again. */
async function dropOwedFiles(env: Env) {
  if (!env.MEDIA) return;
  const { results } = await env.DB.prepare(`SELECT key, value FROM platform_setting WHERE key >= ?1 AND key < ?2 LIMIT 3`)
    .bind(FILES_OWED, `${FILES_OWED}~`)
    .all<{ key: string; value: string }>();
  for (const r of results) {
    const files = JSON.parse(r.value) as string[];
    for (let i = 0; i < files.length; i += 1000) await env.MEDIA.delete(files.slice(i, i + 1000));
    await env.DB.prepare(`DELETE FROM platform_setting WHERE key = ?`).bind(r.key).run();
  }
}

/**
 * Deletes one wedding's data now (see the top). `why`: 'expired' (60 days after access ended) or 'asked' (the
 * couple deleted it). Safe to run twice. Returns what went.
 */
export async function eraseWedding(env: Env, weddingId: string, why: 'expired' | 'asked', now = new Date()) {
  const db = env.DB;
  const files = await filesOf(env, weddingId);
  const steps = await ownedRows(db);
  const at = now.toISOString();
  // All or nothing, and safe to run twice: a busy database is tried again here. (The couple asking again couldn't
  // be let in: with the wedding gone, so is their place in it.)
  const res = await afterCommit(() => db.batch([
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
    // Noted once, however many times it's run.
    db
      .prepare(
        `INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at)
         SELECT ?1, ?2, NULL, 'wedding.erased', ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM audit WHERE action = 'wedding.erased' AND target = ?2)`,
      )
      .bind(crypto.randomUUID(), weddingId, JSON.stringify({ why }), at),
  ]));
  const rows = res.slice(1, steps.length + 2).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
  // The files go once the rows have.
  await dropFiles(env, weddingId, files);
  return { rows, files: files.length };
}

/** The last day of an event of the wedding before which a wedding is due (its access ended 60 days ago or more). */
export function dueBefore(now: Date): string {
  return addMonths(new Date(now.getTime() - LIVE_DAYS * DAY).toISOString().slice(0, 10), -12);
}

/** Weddings due now: not deleted yet, a date set, and their last event more than 12 months and 60 days ago. */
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

/** A vendor's stored files: its venue photos and the quote files on its threads. */
async function vendorFiles(env: Env, listingId: string): Promise<string[]> {
  if (!env.MEDIA) return [];
  const keys = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await env.MEDIA.list({ prefix: `venue-photos/${listingId}/`, cursor });
    for (const o of page.objects) keys.add(o.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const named = await env.DB.batch([
    env.DB.prepare(`SELECT r2_key AS k FROM vendor_venue_photos WHERE listing_id = ?`).bind(listingId),
    env.DB.prepare(`SELECT quote_file_key AS k FROM vendor_enquiry WHERE listing_id = ? AND quote_file_key IS NOT NULL`).bind(listingId),
  ]);
  for (const r of named.flatMap((x) => (x.results ?? []) as { k: string | null }[])) if (typeof r.k === 'string' && !r.k.startsWith('link:')) keys.add(r.k);
  return [...keys];
}

/**
 * Deletes one vendor's listing and everything of theirs (see the top). Safe to run twice. Couples keep their own
 * planner (what they noted about the vendor is theirs); the threads with the vendor go.
 */
export async function eraseVendor(env: Env, listingId: string, now = new Date()) {
  const db = env.DB;
  const files = await vendorFiles(env, listingId);
  const steps = await ownedRows(db, VENDOR);
  const at = now.toISOString();
  const dir = `v:${listingId}`;
  const res = await db.batch([
    db.prepare(`PRAGMA defer_foreign_keys = ON`),
    ...steps.map((s) => db.prepare(`DELETE FROM "${s.table}" WHERE ${s.where}`).bind(listingId)),
    db.prepare(`DELETE FROM vendor_use WHERE dir_id = ?`).bind(dir),
    db.prepare(`DELETE FROM vendor_directory WHERE id = ?`).bind(dir),
    db.prepare(`UPDATE venues SET listing_id = NULL, claimed_at = NULL, claimed_by = '', updated_at = ?2 WHERE listing_id = ?1`).bind(listingId, at),
    db.prepare(`DELETE FROM vendor_listing WHERE id = ?`).bind(listingId),
    db.prepare(`INSERT INTO audit (id, wedding_id, user_id, action, target, detail, at) VALUES (?, NULL, NULL, 'vendor.erased', ?, '{"why":"asked"}', ?)`).bind(crypto.randomUUID(), listingId, at),
  ]);
  const rows = res.slice(1, -1).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
  await dropFiles(env, listingId, files);
  return { rows, files: files.length };
}

/** Vendors due now: they asked to be removed 60 days ago or more. */
export async function dueVendors(db: D1Database, now: Date, limit = PER_RUN): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT id FROM vendor_listing WHERE removal_at IS NOT NULL AND removal_at < ?1 LIMIT ?2`)
    .bind(new Date(now.getTime() - LIVE_DAYS * DAY).toISOString(), limit)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/**
 * Weddings deleted in the last hour, gone over once more by each run: a guest's message or photo that was being
 * saved at the very moment of the deletion can land just after it.
 */
async function justErased(db: D1Database, now: Date): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT id FROM wedding WHERE deleted_at > ?1 AND deleted_at <= ?2 ORDER BY deleted_at DESC LIMIT 5`)
    .bind(new Date(now.getTime() - 3_600_000).toISOString(), now.toISOString())
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/** The scheduled run's part: a few due weddings and vendors deleted (the rest next time). A failure is kept for the log. */
export async function runRetention(env: Env, now = new Date()) {
  const done: string[] = [];
  const failed: string[] = [];
  await dropOwedFiles(env).catch((e) => failed.push(`files: ${String(e).slice(0, 200)}`));
  for (const id of await justErased(env.DB, now)) {
    try {
      await eraseWedding(env, id, 'asked', now);
    } catch (e) {
      failed.push(`${id}: ${String(e).slice(0, 200)}`);
    }
  }
  for (const id of await dueWeddings(env.DB, now)) {
    try {
      await eraseWedding(env, id, 'expired', now);
      done.push(id);
    } catch (e) {
      failed.push(`${id}: ${String(e).slice(0, 200)}`);
    }
  }
  let vendors = 0;
  for (const id of await dueVendors(env.DB, now)) {
    try {
      await eraseVendor(env, id, now);
      vendors++;
    } catch (e) {
      failed.push(`${id}: ${String(e).slice(0, 200)}`);
    }
  }
  return { erased: done.length, vendors, failed };
}

/** Whether the wedding a request's address names (/api/p/:slug/… or /api/a/w/:wid/…) is deleted. */
export async function weddingGone(db: D1Database, path: string): Promise<boolean> {
  const m = /^\/api\/(p|a\/w)\/([^/]+)/.exec(path);
  if (!m) return false;
  try {
    return !(await db.prepare(`SELECT 1 FROM wedding WHERE ${m[1] === 'p' ? 'slug' : 'id'} = ? AND deleted_at IS NULL`).bind(decodeURIComponent(m[2]!)).first());
  } catch {
    return false;
  }
}
