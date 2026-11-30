-- Requests to a vendor (send-16, build-specs-02 Job 18): a quote, a call back or a first consult, from a couple's
-- plan (with their wedding) or a visitor on the vendor's page; the same inbox as before (vendor_enquiry), now with
-- a thread of replies in the app.
ALTER TABLE vendor_enquiry ADD COLUMN kind TEXT NOT NULL DEFAULT 'quote';
ALTER TABLE vendor_enquiry ADD COLUMN venue TEXT NOT NULL DEFAULT '';
ALTER TABLE vendor_enquiry ADD COLUMN includes TEXT NOT NULL DEFAULT '[]';
ALTER TABLE vendor_enquiry ADD COLUMN wedding_id TEXT;
CREATE INDEX vendor_enquiry_wedding ON vendor_enquiry (wedding_id, listing_id, created_at);

-- The thread under a request: the couple's and the vendor's replies, in the app (no email replies yet).
CREATE TABLE vendor_enquiry_messages (
  id          TEXT PRIMARY KEY,
  enquiry_id  TEXT NOT NULL,
  sender      TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  read_at     TEXT
);
CREATE INDEX vendor_enquiry_messages_enquiry ON vendor_enquiry_messages (enquiry_id, created_at);
