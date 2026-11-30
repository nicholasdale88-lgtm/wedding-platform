import { dateIn, type Special, type SpecialFields, type SpecialStatus } from '@wp/shared';

/**
 * Vendors' specials (send-16, build-specs-02 Job 20). A special is current while, on Sydney's calendar, today is
 * on or after valid_from and on or before valid_to, and it hasn't been ended. Couple-facing reads check that
 * themselves (so a missed cron never leaves a stale offer showing); the cron also marks past ones expired and
 * writes an audit row. Every change writes a full snapshot to vendor_special_audit, which is never changed.
 */
export const TZ = 'Australia/Sydney';
export const sydneyToday = (now = new Date()) => dateIn(TZ, now);

export interface SpecialRow {
  id: string;
  listing_id: string;
  title: string;
  inclusions: string;
  valid_from: string;
  valid_to: string;
  applies: string;
  terms: string;
  status: string;
  created_at: string;
  updated_at: string;
}

/** Where a special stands today: ended stays ended; otherwise by its dates. */
export const statusOf = (r: { status: string; valid_from: string; valid_to: string }, today: string): SpecialStatus =>
  r.status === 'ended' ? 'ended' : today < r.valid_from ? 'scheduled' : today > r.valid_to ? 'expired' : 'live';

const appliesOf = (s: string): SpecialFields['applies'] => {
  try {
    const v = JSON.parse(s || '{}') as Partial<SpecialFields['applies']>;
    return { midweek: !!v.midweek, offPeak: !!v.offPeak, dates: Array.isArray(v.dates) ? v.dates.filter((d): d is string => typeof d === 'string') : [] };
  } catch {
    return { midweek: false, offPeak: false, dates: [] };
  }
};
export const specialOf = (r: SpecialRow, today: string): Special => ({
  id: r.id,
  title: r.title,
  inclusions: r.inclusions,
  validFrom: r.valid_from,
  validTo: r.valid_to,
  applies: appliesOf(r.applies),
  terms: r.terms,
  status: statusOf(r, today),
});

/** One audit row: never updated or deleted. */
export const auditStatement = (db: D1Database, specialId: string, action: 'created' | 'edited' | 'expired' | 'ended', actor: string, content: unknown) =>
  db.prepare(`INSERT INTO vendor_special_audit (id, special_id, action, actor, at, content) VALUES (?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), specialId, action, actor, new Date().toISOString(), JSON.stringify(content));

/** Each listing's specials that are current today (couple-facing): newest end date last. */
export async function currentSpecials(db: D1Database, listingIds: string[], now = new Date()): Promise<Map<string, Special[]>> {
  const out = new Map<string, Special[]>();
  if (!listingIds.length) return out;
  const today = sydneyToday(now);
  for (let i = 0; i < listingIds.length; i += 50) {
    const ids = listingIds.slice(i, i + 50);
    const { results } = await db
      .prepare(`SELECT * FROM vendor_specials WHERE listing_id IN (${ids.map(() => '?').join(', ')}) AND status <> 'ended' AND valid_from <= ? AND valid_to >= ? ORDER BY valid_to, created_at`)
      .bind(...ids, today, today)
      .all<SpecialRow>();
    for (const r of results) out.set(r.listing_id, [...(out.get(r.listing_id) ?? []), specialOf(r, today)]);
  }
  return out;
}

/** The cron: specials past their end date become expired (with an audit row each); due ones become live. */
export async function expireSpecials(db: D1Database, now = new Date()) {
  const today = sydneyToday(now);
  const { results } = await db.prepare(`SELECT * FROM vendor_specials WHERE status IN ('live', 'scheduled') AND valid_to < ? LIMIT 200`).bind(today).all<SpecialRow>();
  const stamp = new Date().toISOString();
  if (results.length)
    await db.batch(
      results.flatMap((r) => [
        db.prepare(`UPDATE vendor_specials SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('live', 'scheduled')`).bind(stamp, r.id),
        auditStatement(db, r.id, 'expired', 'system', { ...specialOf(r, today), status: 'expired' }),
      ]),
    );
  await db.prepare(`UPDATE vendor_specials SET status = 'live', updated_at = ? WHERE status = 'scheduled' AND valid_from <= ? AND valid_to >= ?`).bind(stamp, today, today).run();
  return { expired: results.length };
}
