-- =============================================================================
-- MEDIA LIBRARY FOLDERS — virtual folders and display names over media_objects
--
--     A folder is a database row, never a storage prefix: object keys and public
--     URLs never encode a folder, so moving a file or renaming a folder changes
--     no key. display_name is the library label; NULL shows the file name.
--
--     The foreign keys carry no ON DELETE (NO ACTION). Code never deletes a
--     non-empty folder (the delete is guarded), so the keys are a backstop only.
--     NO ACTION is checked at the end of the statement, so the test reset's
--     single DELETE FROM media_folders works; RESTRICT would refuse it row by row.
--
--     Existing media_objects rows get NULL in both new columns: root files shown
--     under their file name.
-- =============================================================================

CREATE TABLE IF NOT EXISTS media_folders (
    id          TEXT    NOT NULL PRIMARY KEY,                     -- IIdGenerator.uuid()
    parent_id   TEXT    REFERENCES media_folders(id),             -- NULL = root
    name        TEXT    NOT NULL COLLATE NOCASE,                  -- trimmed, 1..80; unique among siblings (ASCII case-insensitive)
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_by  TEXT    NOT NULL                                  -- users.id of the last writer
);

-- NULL parents compare distinct in a plain UNIQUE index, so root siblings are folded to ''.
CREATE UNIQUE INDEX IF NOT EXISTS idx_media_folders_parent_name ON media_folders(IFNULL(parent_id, ''), name);

ALTER TABLE media_objects ADD COLUMN display_name TEXT;                                  -- NULL = show filename
ALTER TABLE media_objects ADD COLUMN folder_id    TEXT REFERENCES media_folders(id);     -- NULL = root

CREATE INDEX IF NOT EXISTS idx_media_folder ON media_objects(folder_id, created_at, key);
