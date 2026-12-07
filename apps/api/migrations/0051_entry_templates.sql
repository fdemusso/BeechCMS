-- =============================================================================
-- ENTRY TEMPLATES — shared, named, pre-filled value sets per content type
--
--     One row per template. field_values is a JSON blob keyed by Branch ID
--     (br_XX), never by alias, so renaming a field never touches a template.
--     Confidential values are sealed inside the blob ({ "enc": ... }) by core.
--
--     Named entry_templates, not content_templates: content_{slug} is the
--     namespace of seed-owned tables. These are not Seed Builder "seed
--     templates" (packages/cli), which scaffold whole content types.
--
--     Rows are never cascaded from seeds: the seed purge drop deletes them in
--     its atomic batch, soft delete keeps them (parity with seed_views).
-- =============================================================================

CREATE TABLE IF NOT EXISTS entry_templates (
    id            TEXT    NOT NULL PRIMARY KEY,               -- IIdGenerator.uuid()
    seed_slug     TEXT    NOT NULL,                           -- seeds.slug
    name          TEXT    NOT NULL COLLATE NOCASE,            -- trimmed, 1..80; unique per seed, case-insensitive (ASCII)
    field_values  TEXT    NOT NULL DEFAULT '{}',              -- JSON StoredEntryTemplateValues keyed by br_XX
    created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_by    TEXT    NOT NULL                            -- users.id of the last writer
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_entry_templates_seed_name ON entry_templates(seed_slug, name);
