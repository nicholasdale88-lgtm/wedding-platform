-- Wedding expos (send-16, build-specs-02 Job 21): an expo is one event (de-duplicated on its name, date and
-- venue); vendors and venues list the ones they're at (a stand number optional), up to ten upcoming. Its place is
-- the region's centre (approx = 1) until it can be geocoded. status: upcoming, or past (the cron, after its date).
CREATE TABLE expos (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  name_key    TEXT NOT NULL,
  date        TEXT NOT NULL,
  venue       TEXT NOT NULL,
  venue_key   TEXT NOT NULL,
  address     TEXT NOT NULL DEFAULT '',
  region      TEXT NOT NULL DEFAULT '',
  lat         REAL,
  lon         REAL,
  approx      INTEGER NOT NULL DEFAULT 1,
  link        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'upcoming',
  created_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX expos_key ON expos (name_key, date, venue_key);
CREATE INDEX expos_date ON expos (status, date);

CREATE TABLE vendor_expos (
  listing_id  TEXT NOT NULL,
  expo_id     TEXT NOT NULL,
  stand       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  PRIMARY KEY (listing_id, expo_id)
);
CREATE INDEX vendor_expos_expo ON vendor_expos (expo_id);

-- A couple's expo alerts: their home area (only for this, never shown), how far (km), in the app (on unless
-- turned off) and a weekly email (off unless turned on), and when the last digest went.
CREATE TABLE expo_prefs (
  wedding_id      TEXT PRIMARY KEY,
  home_suburb     TEXT NOT NULL DEFAULT '',
  home_region     TEXT NOT NULL DEFAULT '',
  radius_km       INTEGER NOT NULL DEFAULT 50,
  in_app          INTEGER NOT NULL DEFAULT 1,
  email           INTEGER NOT NULL DEFAULT 0,
  last_digest_at  TEXT,
  updated_at      TEXT NOT NULL
);
