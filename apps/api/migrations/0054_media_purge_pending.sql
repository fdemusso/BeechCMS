-- =============================================================================
-- MEDIA PURGE PENDING: files whose cached copies must be purged from the CDN
--
--     One row per file that stopped being public or was deleted, written in the
--     same transaction as the change (the index dropping the file's last public
--     reference, the file being untracked). The row stays until the cache
--     purge succeeded, so a rate-limited or failed purge is retried, never lost.
--
--     `reason`: 'unpublished' (the row is withdrawn if the file is public again
--     before it is purged) or 'deleted'.
--     `attempts`: failed purges so far, for the retry backoff.
--     `next_attempt_at`: unix seconds before which the row is not taken; a
--     claim leases the row by moving it forward.
-- =============================================================================

CREATE TABLE IF NOT EXISTS media_purge_pending (
  object_key       TEXT    NOT NULL PRIMARY KEY,
  reason           TEXT    NOT NULL CHECK (reason IN ('unpublished', 'deleted')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_purge_pending_next_attempt ON media_purge_pending (next_attempt_at);
