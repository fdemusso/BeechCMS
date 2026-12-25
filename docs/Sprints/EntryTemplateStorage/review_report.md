# Verdict
PASS

# Findings

None blocking. This is the second review pass, after the rework of the five findings in the first report. Each of the five is closed (evidence below). The notes that follow are non-blocking and need no rework.

Non-blocking notes:

1. `content-entry-templates.integration.test.ts`, `PATCH … answers 404 for an unknown template before reading a non-JSON body`, does not assert that nothing changed (Rule 5.6). The test arranges no template, so there is nothing to compare. Adding one sibling template and checking it is untouched would close the gap.
2. In the same file, `x`.repeat(81) in the name matrix has no comment naming the 80-character limit it sits just above (Rule 6.2, magic value). It is deliberate and the matrix name states the intent.
3. `entry-template.test.ts`, `trims the name and defaults missing values to an empty object`, asserts two behaviours from one parse. The act is single, so Rule 2.1 holds; Rule 1.6 would prefer two `it()`s.
4. `seed-media-purge.integration.test.ts`, the new `it()`: the `drainPurge(jobId)` act is not assigned to a named variable (Rule 2.2). The neighbouring tests in that file (lines 137, 157) do the same, so this follows the file's existing pattern.

# Verification Evidence

Commands I ran myself (not taken from `execution_log.md`):

- `packages/core`: `pnpm run build` finished with no errors. `npx tsc --noEmit` reported "No errors found". `vitest run src/entry-templates src/operations` ran 5 files and 54 tests, all passed.
- `npx tsc --noEmit` in `packages/testing`, `apps/api` and `apps/dashboard`: "No errors found" for each. The `AppType` change does not break the typed client.
- `apps/api`, `vitest run --config vitest.workers.config.ts` on `content-entry-templates`, `seed-media-purge`, `seed-repeater-media-purge` and `seed-atomicity`: 4 files, 43 tests, all passed.
- `apps/api`, `vitest run src/factory.operations-parity.test.ts`: 7 tests, all passed.
- `pnpm beech db:migrate`, run twice: both exited cleanly with "Migrations applied successfully". `0051_entry_templates.sql` matches the plan DDL character for character, comments aside.
- `pnpm lint --force`: exit 0, 20 of 20 tasks successful, 0 cached. This is a fresh run, not a turbo replay (the first review only saw cache hits).
- `pnpm beech test --diff`: integration 114 files and 906 tests passed. Changed-line coverage PASS. The 2 changed lines in `seed-media-purge.repository.d1.ts` are "NOT MEASURED" (workerd tier has no V8 coverage). I checked by hand that the new purge `it()` covers them, and it passed.
- Runtime verification: the change is API-only and the dashboard is untouched (`git diff devs --stat` lists no `apps/dashboard` or `packages/mcp` file). The integration suites drive the real router, RBAC gate, privacy service and D1 through `createBeechApp`. I did not start `pnpm beech dev` or call the routes by hand.

Closure of the first-pass findings:
- **1. Purge fixture.** The second seed is now the canonical `posts` (`seeds: [mediaSeed, ...CANONICAL_SEEDS]`). Both templates are created through `POST /api/content/:slug/entry-templates`. The final `SELECT seed_slug` asserts `['posts']`. The hand-written `INSERT` with `'et_other'` and `'admin'` is gone.
- **2. Two acts per `it()`.** The unknown-field case is an `it.each` over (alias, `slug`). The activity log is three tests, one per action, each asserting a single `activity_logs` row.
- **3. Error identity.** The route-gate 403 test asserts `error: 'forbidden'`. The permission middleware emits `{ error }`, not a problem `type`, and the test passes against the real gate.
- **4. Unit test with two acts.** Split into `drops locale keys outside the locale config` and `drops a locale dictionary left empty after trimming`.
- **5. `rejections.md`.** It exists with a dated, resolved entry. Plan Task 7 now carries the lowercase `entrytemplates.*` ids, so `execution_log.md` line 4 is accurate.

Invariant audit (read from the diff):
- **Botanical invariant.** The only new SQL touches the system table `entry_templates`. The persisted blob is keyed `br_XX`, and `parseStoredEntryTemplateValues` enforces `^br_[A-Za-z0-9]+$`. Aliases exist only on the wire and are mapped in core (`sealEntryTemplateValues` / `openEntryTemplateValues`). Values are validated by `validateAndSanitizeSeedPayload`. No access to `content_*` tables.
- **VSA.** `handlers/entry-templates.ts` and the router import only `@beechcms/core`, `shared/*`, `public/errors` and the slice's own files. There is no cross-slice import.
- **Core purity.** `packages/core/src/entry-templates/*` imports only core modules. The only I/O is the injected `IPrivacyService`.
- **Scope (SECTION 7).** No dashboard, MCP, prefill, expression or media-usage file was touched. No OAuth scope or RBAC permission was added. The `stages/00_ideation` edits are pipeline bookkeeping.
- **Building blocks.** These match the plan verbatim: the five RBAC rows (`permission.middleware.ts:149-153`, ahead of the generic content rows), the `CONTENT_ERRORS` keys, the router chain, the mount position (`routes.ts`, after views and before `contentTrashApp` / `contentCrudApp`), the repository interface, the type exports, the constants, the count-guarded `INSERT … RETURNING`, the field-level `COALESCE` update, and the purge batch statement (placed after `deleteViews`). The one altered building block is the catalog ids (lowercase `entrytemplates.*`). `catalog.test.ts` requires a lowercase domain, so the plan's `entryTemplates.*` could not pass. This was a plan defect, now amended in the plan and recorded in `rejections.md`.
- **Behaviour (SECTION 4).** The order in `prepareValues` is: field check, then the confidential 403, then validation, then sealing. PATCH carries over `{ enc }` entries and entries on now-confidential branches for a caller who cannot read them (`confidentialEntriesOf`). `openEntryTemplateValues` drops deleted and restricted branches and unregistered locales, and conceals sealed values from callers without read and create. All hold.
- **Acceptance criteria.** I walked every SECTION 6 item. All hold in code and in tests, including "Every test file follows `testing_conventions.md`": the §8 checklist walked on the three new or changed test files leaves only the non-blocking notes above.

# Sprint Documentation

Sprint 1 — EntryTemplateStorage. It ships the storage and management API for entry templates: shared, named, per-seed sets of pre-filled values. Nothing consumes it yet and there is no dashboard change.
- Table `entry_templates` (migration 0051). Values are stored as a blob keyed by Branch ID (`br_XX`), never by alias. Names are unique per seed, case-insensitive, 1–80 characters after trim. A cap of 20 templates per seed is enforced inside the INSERT.
- Five routes under `/api/content/:slug/entry-templates` in the `content` slice. List needs `content:read`; the other four need `content:update`. All are in `PROTECTED_ROUTES` and `OPERATION_CATALOG` and are mounted ahead of `contentCrudApp`.
- Confidential fields are sealed with `IPrivacyService` in core, so the D1 repository stays a plain blob store. Only callers with `content:read` AND `content:create` see or write them. Others get the alias in `concealed`, a 403 on write, and a PATCH that keeps the stored ciphertext.
- Restricted (hashed) fields and unknown aliases (including `slug` and `status`) are refused with 422. Partial and empty templates are accepted.
- Deviation: catalog ids are `entrytemplates.*`, not the plan's `entryTemplates.*`, because the catalog id regex requires a lowercase domain. Later sprints use the lowercase form.
- The seed purge drop deletes a seed's templates in the same atomic batch. Soft delete keeps them, as for saved views.
- Known limitation: a PATCH from a caller who cannot read confidential values merges the stored sealed entries with a read-then-write. A concurrent confidential write between that read and the update can be lost. This is accepted for last-write-wins templates.
- Values are literal: `{{…}}` is stored as text until the expressions sprint.

## Handoff (Human Gate)
Verdict is PASS. This is sprint 1 of a multi-sprint feature (roadmap sprints 2–6 remain), so after merging the branch the human runs `pnpm pipeline next`. Nothing was merged, archived or reset by this review. Work is still uncommitted on `feature/entry-template-storage`.
