/**
 * Where a business email came from (send-20 Job 30, the Spam Act): only a publicly listed business address with
 * its source and date is ever sent a tender email. Append-only; listing_id is a vendor_listing or vendor_directory id.
 */
export async function recordEmailSource(db: D1Database, listingId: string, email: string, source: 'vendor_join' | 'claim' | 'staff_import' | 'directory_seed' | 'vendor_edit', actor = 'system') {
  const e = email.trim().toLowerCase();
  if (!e) return;
  await db.prepare(`INSERT INTO listing_email_source (id, listing_id, email, source, at, actor) VALUES (?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), listingId, e, source, new Date().toISOString(), actor).run();
}
