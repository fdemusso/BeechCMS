-- 0057_import_jobs_total_rows.sql
-- Adds `total_rows` to the `import_jobs` system content type, so a running import can show how far
-- along it is. NULL means "not counted yet": jobs created before this column, and pending ones.
ALTER TABLE content_import_jobs ADD COLUMN total_rows REAL;

UPDATE seeds
SET definition = json_insert(
      definition,
      '$.branches[#]',
      json('{"id":"br_11","alias":"total_rows","label":"Total rows","type":"number","policies":{"filter":false}}')
    ),
    updated_at = unixepoch()
WHERE slug = 'import_jobs'
  AND source = 'code'
  AND NOT EXISTS (
    SELECT 1 FROM json_each(definition, '$.branches') WHERE json_extract(value, '$.alias') = 'total_rows'
  );

-- seed-registry-cache.ts serves a cached SeedRegistry keyed on this token (see 0031).
UPDATE seed_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE id = 'registry_version';
