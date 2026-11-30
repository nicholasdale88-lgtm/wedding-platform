-- Specials (send-16, build-specs-02 Job 20): free, ACCC-safe offers on a vendor's listing. No price field, no
-- was-price; a special shows only from valid_from to valid_to (Sydney days) and never once ended. status is kept
-- up to date by every save and the cron: scheduled, live, expired or ended.
CREATE TABLE vendor_specials (
  id          TEXT PRIMARY KEY,
  listing_id  TEXT NOT NULL,
  title       TEXT NOT NULL,
  inclusions  TEXT NOT NULL DEFAULT '',
  valid_from  TEXT NOT NULL,
  valid_to    TEXT NOT NULL,
  applies     TEXT NOT NULL DEFAULT '{}',
  terms       TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'scheduled',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX vendor_specials_listing ON vendor_specials (listing_id, status, valid_to);

-- Every change to a special, kept for good: never updated or deleted. content: the special as it was then (JSON).
CREATE TABLE vendor_special_audit (
  id          TEXT PRIMARY KEY,
  special_id  TEXT NOT NULL,
  action      TEXT NOT NULL,
  actor       TEXT NOT NULL,
  at          TEXT NOT NULL,
  content     TEXT NOT NULL
);
CREATE INDEX vendor_special_audit_special ON vendor_special_audit (special_id, at);

-- A request about a special (Job 18's request with it attached).
ALTER TABLE vendor_enquiry ADD COLUMN special_id TEXT;
