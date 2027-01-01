-- 0064_required_relation_delete_rule.sql
-- A required single relation cannot be emptied, so `SET NULL` is no longer a rule it may declare:
-- the stored definitions that do are moved to `RESTRICT`. Content tables are left as they are. Their
-- foreign key may still say SET NULL, and the API refuses the delete before it gets there.
UPDATE seeds
SET definition = json_set(
      definition,
      '$.branches',
      (
        SELECT json_group_array(json(
          CASE
            WHEN json_extract(branch.value, '$.type') = 'relation'
             AND json_extract(branch.value, '$.requiredOnCreate') = 1
             AND COALESCE(json_extract(branch.value, '$.multiple'), 0) = 0
             AND json_extract(branch.value, '$.onDelete') = 'SET NULL'
            THEN json_set(branch.value, '$.onDelete', 'RESTRICT')
            ELSE branch.value
          END
        ))
        FROM json_each(seeds.definition, '$.branches') AS branch
      )
    ),
    updated_at = unixepoch()
WHERE EXISTS (
  SELECT 1 FROM json_each(seeds.definition, '$.branches') AS branch
  WHERE json_extract(branch.value, '$.type') = 'relation'
    AND json_extract(branch.value, '$.requiredOnCreate') = 1
    AND COALESCE(json_extract(branch.value, '$.multiple'), 0) = 0
    AND json_extract(branch.value, '$.onDelete') = 'SET NULL'
);

-- seed-registry-cache.ts serves a cached SeedRegistry keyed on this token (see 0031).
UPDATE seed_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE id = 'registry_version';
