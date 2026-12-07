-- The couple's tender board (send-20: build-specs-04 Jobs 30 to 34, build-specs-05 Job 36 and its quote upload,
-- inclusions and paste-a-link additions). One request to several vendors; each vendor's lead is a vendor_enquiry
-- row (Jobs 18 and 19: the same inbox, the same stages). Behind the tenderBoard flag (off), with a staff kill switch
-- for its emails (tenderEmailKill). Nothing here sends anything by itself.

-- One couple request (category, kind, the wedding's date / guests / venue as they confirmed them, an optional budget
-- in whole dollars, notes, and the checklist items they ticked from TENDER_INCLUSIONS).
CREATE TABLE tender_request (
  id             TEXT PRIMARY KEY,
  wedding_id     TEXT NOT NULL,
  category       TEXT NOT NULL,
  kind           TEXT NOT NULL DEFAULT 'quote',
  date           TEXT NOT NULL DEFAULT '',
  guests         INTEGER NOT NULL DEFAULT 0,
  venue_id       TEXT,
  venue_label    TEXT NOT NULL DEFAULT '',
  budget_cents   INTEGER,
  notes          TEXT NOT NULL DEFAULT '',
  inclusion_ids  TEXT NOT NULL DEFAULT '[]',
  created_by     TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL
);
CREATE INDEX tender_request_wedding ON tender_request (wedding_id, category, created_at);

-- Each vendor's lead on a request (and its quote): the request, when they first looked, when they declined, their
-- answers to the ticked items ({id: "yes"|"no"|"extra", amounts}), a note, and the quote itself: one file in R2
-- (never public) or one https link (never fetched), not both; staff can turn a bad link off. Accepted: the couple
-- tapped Accept (the vendor confirms; Booked follows Job 19's path).
ALTER TABLE vendor_enquiry ADD COLUMN request_id TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN viewed_at TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN declined_at TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN accepted_at TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN quote_note TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_enquiry ADD COLUMN quote_includes TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_enquiry ADD COLUMN quote_inclusions TEXT NOT NULL DEFAULT '{}';
ALTER TABLE vendor_enquiry ADD COLUMN quoted_at TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN quote_file_key TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN quote_file_name TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN quote_file_type TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN quote_file_size INTEGER;
ALTER TABLE vendor_enquiry ADD COLUMN quote_link_url TEXT;
ALTER TABLE vendor_enquiry ADD COLUMN quote_link_disabled_at TEXT;
-- Who the lead is with when it isn't a claimed listing yet: the directory entry (vendor_directory.id).
ALTER TABLE vendor_enquiry ADD COLUMN directory_id TEXT;
CREATE INDEX vendor_enquiry_request ON vendor_enquiry (request_id);

-- A no-login reply link for one lead (only its hash is kept; 90 days).
CREATE TABLE tender_reply_token (
  id          TEXT PRIMARY KEY,
  enquiry_id  TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX tender_reply_token_enquiry ON tender_reply_token (enquiry_id);

-- Where a business email came from (the Spam Act: only a publicly listed business address with its source and
-- date is ever emailed). Append-only. listing_id is a vendor_listing id or a vendor_directory id.
CREATE TABLE listing_email_source (
  id          TEXT PRIMARY KEY,
  listing_id  TEXT NOT NULL,
  email       TEXT NOT NULL,
  source      TEXT NOT NULL,
  at          TEXT NOT NULL,
  actor       TEXT NOT NULL DEFAULT 'system'
);
CREATE INDEX listing_email_source_listing ON listing_email_source (listing_id, email);

-- Every tender email sent (address key, listing, request), for the caps: two a week and a 48-hour cooldown per
-- address across every wedding.
CREATE TABLE tender_email_log (
  id          TEXT PRIMARY KEY,
  email_key   TEXT NOT NULL,
  listing_id  TEXT NOT NULL,
  request_id  TEXT NOT NULL,
  enquiry_id  TEXT NOT NULL,
  at          TEXT NOT NULL
);
CREATE INDEX tender_email_log_key ON tender_email_log (email_key, at);
