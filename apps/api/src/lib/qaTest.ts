/**
 * QA test accounts (YL-09): a wedding whose owner signs in with an address under the reserved .invalid domain
 * (test+yl09@example.invalid, RFC 2606) is a test wedding. Nothing is ever sent for it: no email to anyone, its
 * guests included, and no text. An .invalid address is never emailed from anywhere.
 */
export const isTestAddress = (email: string | null | undefined) => /\.invalid$/i.test((email ?? '').trim());

/** SQL that is 1 when a wedding (alias.id) is a QA test wedding. */
export const TEST_WEDDING_SQL = (alias: string) =>
  `(SELECT COUNT(*) FROM membership qm JOIN user qu ON qu.id = qm.user_id WHERE qm.wedding_id = ${alias}.id AND qm.role = 'owner' AND LOWER(qu.email) LIKE '%.invalid') > 0`;

export async function isTestWedding(db: D1Database | undefined, weddingId: string | null | undefined): Promise<boolean> {
  if (!db || !weddingId) return false;
  const r = await db
    .prepare(`SELECT 1 FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = ? AND m.role = 'owner' AND LOWER(u.email) LIKE '%.invalid' LIMIT 1`)
    .bind(weddingId)
    .first()
    .catch(() => null);
  return !!r;
}
