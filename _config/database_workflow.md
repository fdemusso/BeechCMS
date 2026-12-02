# Database & Migration Workflow (D1)

All D1 schema changes require a numbered SQL file AND a corresponding entry in `wrangler.jsonc`.

## Step 1 — Create the SQL file
Add a new file in `apps/api/migrations/` following the naming convention:
`apps/api/migrations/XXXX_<short_description>.sql` (e.g. `0017_add_published_at.sql`).

## Step 2 — Nothing to register
`apps/api/wrangler.jsonc` points at the folder (`"migrations_dir": "migrations"`), so wrangler picks the file up by name. There is no list to edit. Do not skip a sequence number or reorder files.

## Step 3 — Apply locally
- `pnpm beech db:migrate` (script: `pnpm run db:migrate:local` in `apps/api`) : applies every migration not yet recorded in the local `d1_migrations` table (the table wrangler uses), one transaction per file, and prints each file it applies. A fully migrated DB is a no-op. A failing migration aborts with exit 1 and is not recorded.
- A local DB created before migration tracking existed (schema present, no `d1_migrations`) is refused with exit 1, because there is no way to tell which files already ran. Wipe it with `pnpm beech db:reset`.
- `pnpm beech db:reset` (script: `pnpm run db:reset:local` in `apps/api`) : wipes .wrangler state and re-runs all migrations.

## Step 4 — Deploy to production
- `pnpm run deploy` : wrangler deploy --minify. Wrangler auto-applies unapplied migrations.

## Migration Rules
- **Never edit** an already-applied migration file. Create a new one instead.
- **Never skip** a sequence number.
- Each Seed has its own `content_{slug}` table.
- System tables: `users`, `sessions`, `password_reset_tokens`, `media_objects`, `activity_logs`, `notifications`, `public_idempotency_keys`, `analytics`.
- Platform-owned content types (system seeds, e.g. `import_jobs`) are created by migrations like any seed; their slugs live in `SYSTEM_SEED_SLUGS` (see `architecture.md` §5).
- FTS5 tables (`fts_{slug}`) and triggers are managed by the Botanical Engine.
