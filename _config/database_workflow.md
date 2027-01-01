# Database & Migration Workflow (D1)

All D1 schema changes require a numbered SQL file in `apps/api/migrations/`. Nothing needs registering in `wrangler.jsonc`.

## Step 1 — Create the SQL file
Add a new file in `apps/api/migrations/` following the naming convention:
`apps/api/migrations/XXXX_<short_description>.sql` (e.g. `0017_add_published_at.sql`).

## Step 2 — Nothing to register
`apps/api/wrangler.jsonc` points at the folder (`"migrations_dir": "migrations"`), so wrangler picks the file up by name. There is no list to edit. Do not reorder files.

## Step 3 — Apply locally
- `pnpm beech db:migrate` (script: `pnpm run db:migrate:local` in `apps/api`) : applies every migration not yet recorded in the local `d1_migrations` table (the table wrangler uses), one transaction per file, and prints each file it applies. A fully migrated DB is a no-op. A failing migration aborts with exit 1 and is not recorded.
- A local DB created before migration tracking existed (schema present, no `d1_migrations`) is refused with exit 1, because there is no way to tell which files already ran. Wipe it with `pnpm beech db:reset`.
- `pnpm beech db:reset` (script: `pnpm run db:reset:local` in `apps/api`) : wipes .wrangler state and re-runs all migrations.

## Step 4 — Deploy to production
- `pnpm run deploy` : wrangler deploy --minify. Wrangler auto-applies unapplied migrations.

## Migration Rules
- **Never edit** an already-applied migration file. Create a new one instead.
- **Numbering**: the next file is the highest number in `apps/api/migrations/` plus one, with no gaps and no duplicates (`pnpm lint:migrations` and the `tsc` CI job enforce it; rebase and renumber if another branch took the number first). `0000_v040_base.sql` is followed by `0030_*` because the files in between live in `apps/api/migrations/_archive/`: archived files are never touched or renumbered.
- Each Seed has its own `content_{slug}` table.
- System tables: do not keep a list here, it drifts. The source of truth is `0000_v040_base.sql` plus every later migration in `apps/api/migrations/` (for example `users`, `refresh_tokens`, `roles`, `invitations`, `oauth_*`, `agent_intents`, `user_mfa`, `site_settings`, `seeds`).
- Platform-owned content types (system seeds, e.g. `import_jobs`) are created by migrations like any seed; their slugs live in `SYSTEM_SEED_SLUGS` (see `architecture.md` §5).
- FTS5 tables (`fts_{slug}`) and triggers are managed by the Botanical Engine. `search_rows` gives each indexed entry the `rowid` of its FTS row: FTS5 cannot look up `entry_id` without reading the whole index, and the implicit `rowid` of a content table is not stable. When the generated triggers change, `planExtendSeed` asks for a rebuild on the next save.
- `content_revisions` holds one revision per scope (`seed:<slug>`, `site-settings`) and keys the public read cache. The Botanical Engine generates its `rev_content_<slug>_*` and `rev_rel_<slug>_<alias>_*` triggers next to the FTS ones (`generateRevisionTriggers`), and `ensureRevisionTriggers` installs them on seeds created before the table existed. Rows are never deleted, even when a seed is dropped.
- `media_public_references` lists the files a public field of a published entry references; `GET /api/media/:key` serves only those without a grant. The Botanical Engine generates `mref_content_<slug>_*` triggers (`generateMediaReferenceTriggers`) that mark every live-table write in `media_reference_dirty`; `ensureMediaReferenceIndex` installs them on existing seeds and realigns `media_reference_scopes` when a seed's public fields change. Never write these tables from a feature: the index service owns them.
