/**
 * The remove-me list (email_suppression, migration 0060): one table for the whole platform. sendEmail checks
 * it before every email, so a suppressed address is never emailed by us; lib/venues.ts suppress() adds to it.
 * No imports here, so the email code can use it without pulling in the routes.
 */

/** Is this address on the remove-me list (for every email, or for this stream)? */
export async function isSuppressed(db: D1Database, email: string, scope = 'all'): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e) return false;
  const r = await db.prepare(`SELECT 1 FROM email_suppression WHERE email = ? AND (scope = 'all' OR scope = ?) LIMIT 1`).bind(e, scope).first();
  return !!r;
}
