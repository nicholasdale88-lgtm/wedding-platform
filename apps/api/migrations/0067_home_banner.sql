-- The couple's Home banner photo (build-specs-07 Job 51): one photo per wedding, in R2 (MEDIA), seen only by the
-- couple's own signed-in members. Separate from the invitation's photo (hero_key). NULL: the plain ivory banner.
ALTER TABLE wedding ADD COLUMN home_banner_key TEXT;
ALTER TABLE wedding ADD COLUMN home_banner_at TEXT;
