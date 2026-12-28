# Sprint: Deploy Remote Migrations (#1179)

Input: issue #1179 and the decisions taken with it. `beech deploy` lists the pending remote migrations and asks before it applies them. Without an interactive terminal it stops with a clear error. The template gets a `db:migrate:remote` script.

### Pre-Computation Analysis

- **God nodes:** none. `graphify affected deploy.ts` reports `packages/cli/src/index.ts` (re-export) and `packages/cli/src/test/deploy.test.ts`.
- **Boundaries:** `packages/cli` and `bin/template.mjs`. `@beechcms/core`, `apps/api` and `apps/dashboard` are not touched.
- **Impact:** `deploy()` runs Wrangler twice more before `npm run deploy`. `deploy.test.ts` answers every `spawnSync` with the deploy output, so its mock must answer by command. `scripts/lib/template.test.mjs` pins the scripts of the scaffold.

### VETO Audit

No D1 query bypasses `@beechcms/core`: the CLI asks Wrangler, which owns the `d1_migrations` table. No feature slice is imported. No schema change, no new dependency (`@clack/prompts` and `wrangler` are already dependencies of the CLI).

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================
A deploy uploads code that expects the schema of its own version. Today the remote database keeps the old schema, or has no tables, and nothing says so until requests fail. The check belongs in the deploy command, before the upload, because it is the last point where stopping costs nothing.

==========================================================================
SECTION 2 — CURRENT STATE
==========================================================================
- `packages/cli/src/commands/deploy.ts` runs `npm run deploy`, then `prepareFirstSetup`, then requests `/admin`. It names `wrangler d1 migrations apply` only when that request fails.
- `packages/cli/src/lib/setup-token.ts` `readDeployEnvironment()` reads the `--env` of the project's `deploy` script.
- `packages/cli/src/lib/wrangler.ts` runs the Wrangler of the CLI through `process.execPath`, without a shell, in `executeD1File` and `queryD1`.
- `bin/template.mjs` `buildPackageJson` has `db:migrate:local` only.
- `wrangler d1 migrations list <name or binding> --remote` prints `No migrations to apply!`, or `Migrations to be applied:` and a table of file names. It creates the empty `d1_migrations` table when it is missing. `apply --force` asks nothing.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================
- `packages/cli/src/lib/remote-migrations.ts` (new) and `packages/cli/src/test/remote-migrations.test.ts` (new)
- `packages/cli/src/lib/wrangler.ts`: `spawnWrangler`, shared by the two existing callers
- `packages/cli/src/commands/deploy.ts`, `packages/cli/src/commands/update.ts` (next step text), `packages/cli/bin/beech.mjs` (help)
- `packages/cli/src/test/deploy.test.ts`: mock by command, new cases
- `bin/template.mjs`, `scripts/lib/template.test.mjs`
- `docs/build/{deploy,upgrade,cli-workflows,backup-and-restore,troubleshoot}.md`, `docs/start/first-project.md`, `CHANGELOG.md`

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1: remote migrations

```ts
/** File names of the migrations the remote database still misses. Throws `CliError` when Wrangler cannot tell. */
export function listPendingRemoteMigrations(environment: string | undefined): string[]
/** Applies every pending migration without asking. Returns whether all of them were applied. */
export function applyRemoteMigrations(environment: string | undefined): boolean
```

- The database is addressed by its binding, `DB`, which the API requires, so the same command works at the top level and in an environment with another database name.
- `environment` adds `--env <name>`: the database checked must be the one the deploy uses.
- An answer that holds neither of the two known messages is an error, never "nothing pending".
- Wrangler gets no stdin, so it cannot wait for an answer nobody sees.

### Task 2: deploy

Order: check, ask, apply, deploy. Every stop happens before the upload.

| Situation | Result |
| --- | --- |
| Nothing pending | Deploys, with or without a terminal |
| Pending, interactive, confirmed | Applies, then deploys |
| Pending, interactive, refused or cancelled | Exit 1, nothing applied, nothing deployed |
| Pending, not interactive | Exit 1, prints the names and `npx wrangler d1 migrations apply DB --remote`, which also works in projects without the new script |
| List fails or is not understood | Exit 1, prints Wrangler's reason |
| Apply fails | Exit 1, not deployed |

Interactive means that both stdin and stdout are terminals. `npm run deploy` stays the way to upload without the check.

### Task 3: template

`'db:migrate:remote': 'wrangler d1 migrations apply ' + d1Name + ' --remote'`, next to the local one. Wrangler asks for confirmation itself.

### Tests

`packages/cli/src/test/remote-migrations.test.ts` (unit, fake Wrangler answers):
- reads the names out of the table Wrangler prints
- returns an empty list when nothing is pending
- throws with Wrangler's reason when the command fails
- throws when the answer is not recognised
- targets the environment it is given

`packages/cli/src/test/deploy.test.ts` (unit): one case per row of the Task 2 table. Each asserts whether `apply` and `npm run deploy` ran.

`scripts/lib/template.test.mjs`: the scaffold has a script that applies the remote migrations to its database.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================
- `pnpm --filter @beechcms/cli exec vitest run`
- `pnpm --filter @beechcms/cli type-check`
- `node --test scripts/lib/template.test.mjs`
- `node scripts/docs-fact-check.mjs`

No validation command uses `--remote`.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================
- [x] A deploy with pending migrations never uploads before they are applied
- [x] Without a terminal, nothing remote changes and the exit code is 1
- [x] The names shown are the ones Wrangler reports
- [x] The docs no longer say that no command applies remote migrations

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================
- Rolling migrations back, backups before a migration, flags that confirm in advance
- `beech db:migrate`, which stays local
- `npm run deploy`, which stays a plain `wrangler deploy`
