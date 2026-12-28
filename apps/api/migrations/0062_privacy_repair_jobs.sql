-- Jobs that bring stored rows in line with the privacy classification of their fields. The work needs the
-- master key, which only the Worker holds, so it cannot be a SQL migration.
CREATE TABLE privacy_repair_jobs (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    phase TEXT NOT NULL CHECK (phase IN ('ddl', 'drafts', 'live', 'fts', 'done', 'failed')),
    dry_run INTEGER NOT NULL DEFAULT 0 CHECK (dry_run IN (0, 1)),
    cursor TEXT NOT NULL DEFAULT '',
    lease_token TEXT,
    lease_until INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    scanned_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    -- Entry ids, field aliases and counts. Never a stored value.
    report TEXT NOT NULL DEFAULT '{"fields":{},"issues":{},"rebuiltColumns":[]}',
    error TEXT CHECK (error IN ('wrong_key', 'not_configured', 'seed_not_found', 'step_failed')),
    requested_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX privacy_repair_active_slug
    ON privacy_repair_jobs (slug) WHERE phase IN ('ddl', 'drafts', 'live', 'fts');

CREATE INDEX privacy_repair_slug ON privacy_repair_jobs (slug, created_at);
