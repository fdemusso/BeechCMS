# Verdict
PASS

# Findings
None blocking. Two non-blocking observations:

1. `unstageKey` (`apps/api/src/shared/db/repositories/seed-media-purge.repository.d1.ts:201`) has no direct test of its idempotency or its stale-lease guard. The plan did not ask for one, and the SQL matches the plan (guard, `EXISTS`-guarded decrement before the delete, then the delete). It is covered end to end by the seed-purge integration test, and a mutation that removed the decrement failed that test. A repository-level replay test would be a cheap follow-up.
2. `pnpm beech test --diff` reports `FAIL Coverage: 3 / 25 files below threshold`. The three files (`handlers/entry-templates.ts`, `permission.middleware.ts`, `entry-template.repository.d1.ts`) were changed in Sprints 1–3 and are only covered by the workerd tier, which has no V8 coverage. Every file this sprint changed that can be measured is at 100%. The five files that cannot be measured are exercised by the integration suites, which I re-ran and which pass. This is a tooling limit, not a defect of this sprint.

# Verification Evidence

Commands re-run myself (not taken from `execution_log.md`):

- `packages/core`: `pnpm run build` OK; `npx tsc --noEmit` → No errors found.
- `packages/testing`, `apps/api`, `apps/dashboard`: `npx tsc --noEmit` → No errors found for each.
- `apps/api` unit, the 7 files named in Section 5 (`rtk proxy npx vitest run --reporter=dot …`): 7 files, 240 passed, 0 failed.
- `apps/api` workers, the 9 paths named in Section 5 (`--config vitest.workers.config.ts`): 21 files, 216 passed, 0 failed.
- `pnpm lint`: 20/20 tasks successful.
- `pnpm beech test --diff`: `PASS Tests: every selected test run passed`. Coverage verdict as described in finding 2. This sprint's measurable files: `d1-content-scan.repository.ts` 100%, `media-utils.ts` 100%, `retention-sweep.ts` 100%.
- Mutation checks (both reverted afterwards, and `git status` shows the files as before):
  - `withoutEntryTemplateMedia` changed to return `keys` unfiltered: 4 integration tests fail (single purge, bulk purge, retention sweep, seed purge).
  - `unstageKey` decrement changed to `staged_count = staged_count`: the seed-purge keep test fails.

Review of the working-tree diff against `HEAD` (Sprint 4 is uncommitted on top of the Sprint 1–3 commits):

- **Building blocks:** the two core interface methods match Task 1 exactly, signature and JSDoc. `extractMediaKeysFromValue` and `withoutEntryTemplateMedia` match Task 4. `unstageKey` matches Task 2. The scan query is exactly `SELECT field_values FROM entry_templates`.
- **Behaviour:**
  - Single purge, bulk purge and the retention sweep filter their keys and skip `deleteR2Objects` when the result is empty.
  - A filter failure is caught by the existing best-effort path, so nothing is deleted and the response is unchanged.
  - The seed purge filters each page once and deletes or unstages per key.
  - The unstage decrement runs before the key delete, so a replay does not double-decrement.
  - `system_stats` and `media_objects` are untouched by `unstageKey`.
  - `purged_count` stays equal to `staged_count − remaining`.
  - A full page of released keys cannot loop, because released keys leave the staging set.
- **Invariants:**
  - No `deleteR2Objects` change, no `CachedContentScanRepository` change, no change to `features/upload`, no settings or stats handler change, no `apps/dashboard` or `packages/mcp` file.
  - No route, RBAC, migration or catalog change.
  - Cross-slice imports: both slices import only `shared/storage/entry-template-media`.
  - No D1 access outside the repositories.
- **Wiring:** all three `index.ts` sites pass `entryTemplateRepository` (queue job, cron purge, retention sweep). Both dependency interfaces make it a required field, and `tsc` passes.
- **Test audit (§8):**
  - Tier placement is correct (unit next to the source, integration in the slice), SPDX headers are present, and names follow §1.
  - The integration suites use real D1 and R2 through the harness, with only the clock faked.
  - There is one act per test, status is asserted first, and persisted state is asserted after writes and after refusals.
  - Comments cover the magic values and the deliberate local `trackMedia` copy.
  - The hand-rolled `StoredEntryTemplateValues` literals are declared and justified in a comment, as the plan allows.
  - The `throw` guards in the arrange helpers are not conditional assertions.
  - No MUST violation found.
- **Acceptance criteria:** all 13 items verified, with the Section 5 caveat in finding 2.
- **Runtime verification:** there is no UI change and no new route. The user-visible behaviour (409 on orphan delete, storage report, purge outcomes) is exercised by real-D1/R2 integration tests that I re-ran. I did not start `pnpm beech dev`.

# Sprint Documentation
- Entry templates now count as media references. `D1ContentScanRepository.getReferencedMediaKeys` scans `entry_templates.field_values` unconditionally, like avatars. The storage report, the orphan-delete 409, `unused-media` and `media-library` inherit it with no handler edits.
- A new shared helper, `withoutEntryTemplateMedia` (`apps/api/src/shared/storage/`), filters purge keys against all templates. The single purge, bulk purge and retention sweep use it before `deleteR2Objects`. A failed template read deletes nothing and never fails the purge. Explicit deletes (`DELETE /api/upload/:key`) are intentionally unchanged.
- The seed purge checks at delete time. The seed's own templates are already removed by `dropAndStartPurge`, so the check means "other seeds' templates". A kept file is released with the new `ISeedMediaPurgeRepository.unstageKey`, which leaves `stagedCount` and the storage counter untouched, so `stagedCount === purgedCount` and both count deleted objects only.
- Core gained two interface methods only: `IEntryTemplateRepository.listAllStoredValues` and `ISeedMediaPurgeRepository.unstageKey`. `RetentionSweepDependencies` and `SeedMediaPurgeDependencies` take `entryTemplateRepository` as a required field.
- Known limits, documented in `internal-content.md`:
  - Sealed (`{ enc }`) values are not inspected.
  - A file used only by a purged seed's own templates is never staged. It stays in R2 and shows up in the storage report.
  - Purges still do not check other entries (pre-existing).
- No deviation from the plan.
