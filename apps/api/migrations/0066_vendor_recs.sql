-- Suggest a vendor; recommend a booked vendor (send-16, build-specs-02 Job 24).
-- A couple's suggestion of a business that isn't listed: internal only (the company's list), never emailed. One row
-- per business (the same name, or the same website), each couple who suggests it a sighting with their note.
CREATE TABLE vendor_suggestions (
  id          TEXT PRIMARY KEY,
  wedding_id  TEXT NOT NULL,
  name        TEXT NOT NULL,
  name_key    TEXT NOT NULL,
  category    TEXT NOT NULL,
  website     TEXT NOT NULL DEFAULT '',
  web_key     TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  seen_at     TEXT NOT NULL
);
CREATE INDEX vendor_suggestions_name ON vendor_suggestions (name_key);
CREATE INDEX vendor_suggestions_web ON vendor_suggestions (web_key);
CREATE TABLE vendor_suggestion_sightings (
  suggestion_id  TEXT NOT NULL,
  wedding_id     TEXT NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  PRIMARY KEY (suggestion_id, wedding_id)
);

-- A booked couple's recommend of a vendor (only while that lead is booked for their wedding). The note is kept
-- for the company until notes can be moderated; only the count is ever shown.
CREATE TABLE vendor_recommends (
  listing_id  TEXT NOT NULL,
  wedding_id  TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  PRIMARY KEY (listing_id, wedding_id)
);
