-- The content type a notification is about, so the inbox can be limited to the types its reader may read.
-- NULL means "not tied to one type", and so do the rows written before this migration: only readers of all
-- content see them.
ALTER TABLE notifications ADD COLUMN seed_slug TEXT;
