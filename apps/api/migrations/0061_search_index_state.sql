-- =============================================================================
-- SEARCH INDEX STATE: which seeds have vector writes not yet in the R2 index
--
--     One row per seed. `dirty_generation` is bumped in the same transaction as
--     each vector write; `compiled_generation` is the generation the last
--     compile covered. The seed is stale while dirty > compiled.
--
--     `claim_expires_at`: unix seconds until which one compile message is
--     presumed in flight; 0 means no claim. The cron re-sends stale seeds whose
--     claim has expired, so a lost message never leaves the index stale.
-- =============================================================================

CREATE TABLE IF NOT EXISTS search_index_state (
  seed_slug            TEXT    NOT NULL PRIMARY KEY,
  dirty_generation     INTEGER NOT NULL DEFAULT 0,
  compiled_generation  INTEGER NOT NULL DEFAULT 0,
  claim_expires_at     INTEGER NOT NULL DEFAULT 0
);
