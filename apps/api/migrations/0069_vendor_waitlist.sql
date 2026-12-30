-- The sales page's vendor band (send-22): "Coming soon" vendor accounts, as a waitlist. A business leaves its name,
-- an email and what it does; nothing is sent to it automatically (no email, no text). One row per email: joining
-- again updates the name and category. The company portal lists them (Vendors).
CREATE TABLE vendor_waitlist (
  id          TEXT PRIMARY KEY,
  business    TEXT NOT NULL,
  email       TEXT NOT NULL,
  category    TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX vendor_waitlist_email ON vendor_waitlist (email);
