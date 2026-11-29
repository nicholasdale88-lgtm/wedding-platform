-- Venues, what vendors tag them with, basic claims, and the remove-me list (send-12: build-specs-02 Jobs 10
-- and 14). Schema only; the seed rows are in 0061_venues_seed.sql.

-- A place weddings happen. Public rows are the shared list (the vendor tag picker, couples' search, the
-- imported seed); a private row is one couple's own place (Job 12), seen by that wedding only, never with a
-- slug. listing_id: the venue's own listing once a venue has joined (claimed it); NULL = unclaimed.
-- The keys are lower-case, punctuation-free forms used to find the same place twice: public rows are unique
-- on name + suburb + state. hidden_at: hidden by the company (reversible; nothing is ever deleted).
CREATE TABLE venues (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  name_key       TEXT NOT NULL,
  suburb         TEXT NOT NULL DEFAULT '',
  suburb_key     TEXT NOT NULL DEFAULT '',
  state          TEXT NOT NULL DEFAULT '',
  postcode       TEXT NOT NULL DEFAULT '',
  address        TEXT NOT NULL DEFAULT '',
  region         TEXT NOT NULL DEFAULT '',
  area           TEXT NOT NULL DEFAULT '',
  kind           TEXT NOT NULL DEFAULT '',
  lat            REAL,
  lon            REAL,
  approx         INTEGER NOT NULL DEFAULT 1,
  website        TEXT NOT NULL DEFAULT '',
  web_key        TEXT NOT NULL DEFAULT '',
  email_hash     TEXT NOT NULL DEFAULT '',
  phone_key      TEXT NOT NULL DEFAULT '',
  abn            TEXT NOT NULL DEFAULT '',
  visibility     TEXT NOT NULL DEFAULT 'public',
  wedding_id     TEXT,
  slug           TEXT UNIQUE,
  listing_id     TEXT,
  claimed_at     TEXT,
  claimed_by     TEXT NOT NULL DEFAULT '',
  source         TEXT NOT NULL DEFAULT '',
  source_url     TEXT NOT NULL DEFAULT '',
  source_date    TEXT NOT NULL DEFAULT '',
  hidden_at      TEXT,
  hidden_reason  TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX venues_public_key ON venues (name_key, suburb_key, state) WHERE visibility = 'public';
CREATE INDEX venues_name ON venues (name_key);
CREATE INDEX venues_listing ON venues (listing_id);
CREATE INDEX venues_email ON venues (email_hash);
CREATE INDEX venues_web ON venues (web_key);
CREATE INDEX venues_wedding ON venues (wedding_id);

-- Venues a vendor has worked at (their "worked at" list: up to 20, public venues only; photos allowed).
CREATE TABLE vendor_venues (
  listing_id  TEXT NOT NULL,
  venue_id    TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  PRIMARY KEY (listing_id, venue_id)
);
CREATE INDEX vendor_venues_venue ON vendor_venues (venue_id);

-- Photos from a venue on a vendor's "worked at" list (up to 6 a venue; the files are in R2).
CREATE TABLE vendor_venue_photos (
  id          TEXT PRIMARY KEY,
  listing_id  TEXT NOT NULL,
  venue_id    TEXT NOT NULL,
  r2_key      TEXT NOT NULL,
  width       INTEGER NOT NULL,
  height      INTEGER NOT NULL,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX vendor_venue_photos_tag ON vendor_venue_photos (listing_id, venue_id, sort);

-- Venues a vendor would like to work at (up to 40, public venues only, no photos). A venue is never on both lists.
CREATE TABLE vendor_venue_interests (
  listing_id  TEXT NOT NULL,
  venue_id    TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (listing_id, venue_id)
);
CREATE INDEX vendor_venue_interests_venue ON vendor_venue_interests (venue_id);

-- Addresses that must never be emailed by us (remove-me requests, bounces, complaints, the company's own
-- additions). One table for the whole platform: the directory, the pre-launch vendor email and the tender
-- board (build-specs-04 Job 30) all check it. email is lower-case; email_hash is its SHA-256 (hex), to match
-- rows that only keep a hash (the venue seed). scope: 'all' (every email from us) or one stream (for example
-- 'tender' or 'directory'). Suppressing an address also hides the listings and venues that carry it.
CREATE TABLE email_suppression (
  email       TEXT PRIMARY KEY,
  email_hash  TEXT NOT NULL,
  scope       TEXT NOT NULL DEFAULT 'all',
  reason      TEXT NOT NULL DEFAULT 'remove_me',
  source      TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX email_suppression_hash ON email_suppression (email_hash);

-- A venue's listing (Job 14): its address, suburb and capacity; any listing's ABN (for matching a claim).
ALTER TABLE vendor_listing ADD COLUMN abn TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_listing ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_listing ADD COLUMN suburb TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_listing ADD COLUMN capacity_ceremony INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vendor_listing ADD COLUMN capacity_reception INTEGER NOT NULL DEFAULT 0;
