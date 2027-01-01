# BeechCMS Development Commands

Beech requires Docker. There's no "lightweight" mode; those who can't or don't want to have Docker can't develop on Beech.

All commands are unified under the `pnpm beech` CLI.

## Unified CLI Commands (`pnpm beech`)
- `pnpm beech dev`             : Starts development environment (Docker stack + API + Dashboard)
- `pnpm beech dev:stop`        : Stops Docker containers (retains data)
- `pnpm beech dev:reset`       : Stops Docker containers and removes all persistent volumes
- `pnpm beech dev:tunnel`      : Prints Cloudflare Quick Tunnel URL
- `pnpm beech mailpit:clear`   : Clears Mailpit inbox
- `pnpm beech logs <service>`   : Streams logs for docker services: `mailpit`, `db`, `tunnel`, `storage`
- `pnpm beech init`            : Checks the project files (worker.ts, wrangler.jsonc, .dev.vars); does not touch the database
- `pnpm beech db:migrate`      : Applies D1 schema migrations locally
- `pnpm beech db:reset`        : Removes Wrangler local state and boots DB from scratch
- `pnpm beech gen-types`       : Generates TypeScript interfaces from active D1 database
- `pnpm beech types check`     : Diffs committed generated types against live D1, writes nothing, exits 1 on drift
- `pnpm beech schema:diff`     : (Deprecated) Schema mutations are handled by the Botanical Engine
- `pnpm beech schema:audit`    : Read-only audit of relation FK/junction storage and legacy tag definitions (exit 1 on mismatch)
- `pnpm beech schema:migrate`  : Migrates pre-0.9 tag/choice seeds to the tags contract (dry run; `--apply` writes; `--remote` for production)
- `pnpm beech test`            : Runs workspace tests (accepts `--diff` or `--coverage`)
  - Exit codes of `node scripts/test-coverage-diff.mjs` / `pnpm beech test --diff`: `0` = all related tests passed and changed-line coverage met the threshold; `1` = test failure, syntax/import error, changed code or tests that nothing ran, or fatal tooling error; `2` = all tests passed but changed-line coverage fell below threshold; `75` = no CPU slot, nothing ran.
  - A tier with nothing to select is reported `SKIPPED` with its reason, never silently; the rules are in `docs/testing.md`, "What `--diff` runs".
  - Test selection ignores `coverage.exclude`: every changed source and test file runs its related tests; `coverage.exclude` only removes files from the changed-line coverage verdict.
- `pnpm beech test:perf [scenario] [--profile smoke|load|stress] [--rows N] [--target URL [--provision]]` : k6 load suite (`tests/k6/`) against a throwaway local Worker on port 8798, via local `k6` or the `grafana/k6` image. Not a test tier and never part of `pnpm beech test`. Scenarios: `smoke` (default), `read`, `auth`, `write`, `rate`, `spa`, `capacity` (breakpoint of public reads, not in `all`), `all`. `node tests/k6/cloud.mjs up|down` creates and removes a throwaway `beech-perf` Worker + D1 for `--target`. See `docs/testing.md`.
- `pnpm beech lint`            : Runs lint checks across the monorepo
- `pnpm beech deploy`          : Compiles and deploys Worker and assets to Cloudflare production
- `pnpm beech doctor`          : Executes dashboard diagnostics checks
- `pnpm beech sonar [scan|up|mcp|stop|reset --yes] [--coverage]` : Local SonarQube Community Build on http://localhost:9010 (`docker/sonar/`, `scripts/sonar.mjs`). `scan` (default) starts it and analyses the current checkout, whole monorepo (scope in `sonar-project.properties`, coverage exclusions read from each `vitest.config.ts`); `--coverage` first runs unit, flow, integration and script suites with coverage (Docker stack needed); `mcp` prints the settings of the SonarQube MCP server, token included; `stop` frees its memory and keeps the history; `reset --yes` deletes the history. Admin password and token are in `.env.sonar` (git-ignored) in the main checkout. One project, no branches: a scan from a worktree replaces the latest result. Record false positives in `scripts/lib/sonar-false-positives.mjs`, not on the server; mark a call that is not awaited on purpose with `void`.
- `pnpm lint:tsx`              : Fails when a dashboard `.tsx` gains logic (`_config/architecture.md` §8); `--all` lists every violation, `--update-baseline` drops the fixed ones
- `pnpm lint:coverage`         : Fails when a `coverage.exclude` pattern hides a `.ts` with logic or matches no file (`_config/testing_conventions.md` §10)
- `pnpm knip`                  : Dead-code scan (unused files, dependencies, exports, types); config in `knip.json`
- `pnpm knip:ci`               : Same scan limited to files and dependencies; exits 1 on any finding (runs in CI)
- `pnpm knip:production`       : Scan limited to code reachable from production entry points

## Heavy commands with several agents (`scripts/cpu-slot.mjs`)
- `node scripts/cpu-slot.mjs [--exclusive] -- <command>` : runs `<command>` inside a machine-wide CPU slot shared by every worktree (queues, never skips; exit 75 = timed out waiting, command not run). Also applies below-normal priority, caps `VITEST_MAX_WORKERS`, and shares the main checkout's Turbo cache.
- Env: `BEECH_CPU_SLOTS` (default 1), `BEECH_CPU_SLOT_TIMEOUT_MIN` (default 30), `BEECH_CPU_SLOT=0` to disable. Off when `CI` is set.
- `pnpm test`, `pnpm test:diff` and `pnpm beech test` take the slot themselves (full suite, `--coverage` and any run including the flow tier = exclusive).
