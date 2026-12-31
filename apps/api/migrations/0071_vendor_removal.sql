-- A vendor's removal clock (Keeper's backup brief, fix 5): when they asked us to remove them (the remove-me list,
-- reason remove_me). 60 days on, lib/retention.ts deletes the listing and everything of theirs; the backups holding
-- it expire 30 days after that (90 in all, as the Privacy Policy says). NULL: listed, or hidden only. Showing the
-- listing again clears it.
ALTER TABLE vendor_listing ADD COLUMN removal_at TEXT;
CREATE INDEX vendor_listing_removal ON vendor_listing (removal_at) WHERE removal_at IS NOT NULL;
