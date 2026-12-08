# Verdict
PASS

# Findings
No blocking findings. Three non-blocking observations for the human gate:

1. **Out-of-deliverables edit, user-authorised (judgment call).** `packages/core/src/operations/catalog.test.ts:108-119` was edited (allowlist extended with `entrytemplates.createEntry`). SECTION 3 does not list this file, and `01_sprint_planning/output/rejections.md` records that the plan missed this test. The edit is the exact remedy the rejection named ("extend the allowlist") and the new expectation is correct (Task 6 verbatim adds a fourth `publishWhenStatusPublished` entry). The execution log says the user approved it with "riprendi"; I cannot verify that from the repo. If you did not approve it, treat this as REWORK_PLAN. Either way, the plan file `EntryTemplateApply.md` was never amended to mention it.
2. **`pnpm beech test --diff` exits 2 on coverage alone.** Every test passes (924/924). The failing flag is "changed-line coverage" on `handlers/entry-templates.ts` (1.1%), `permission.middleware.ts` (20%) and the Sprint 1 `entry-template.repository.d1.ts` (14.8%), plus two NOT MEASURED files. The tool cannot measure the workerd tier. The new code is exercised by `content-entry-templates.integration.test.ts` (47 tests, real D1), so this is a tooling limit, not an untested path. It is the same condition Sprint 1 files already show.
3. **400 tests do not assert `type`.** `ValidationFailedBody` (`content-entry-templates.integration.test.ts`) declares `type` but the two `content-validation-failed` tests assert only status and `errors[].field`. Rule 5.4 accepts "code/field", so this is not a MUST violation. Asserting `type` would pin the contract more tightly.

# Verification Evidence
Scope note: the sprint work is **uncommitted** on `feature/entry-template-apply`. `git diff devs...HEAD` therefore shows only the Sprint 1 commit `2a6934bb`. I reviewed `git diff HEAD` (the working tree), which is the Sprint 2 change. No dashboard or MCP file is in it.

Section 5 commands, re-run by me (not taken from `execution_log.md`):
- `pnpm run build` in `packages/core` → exit 0.
- `npx tsc --noEmit` in `packages/core`, `packages/testing`, `apps/api`, `apps/dashboard` → "No errors found" for all four.
- `packages/core`: `npx vitest run src/entry-templates src/operations` → 5 files, **57/57** passed.
- `apps/api`, workers config, `content-entry-templates` + `content-crud-contract` + `content-localization` + `content-repeater` + `content-slug` integration → 5 files, **111/111** passed. The regression suites are unedited.
- `apps/api`: `npx vitest run src/factory.operations-parity.test.ts src/middleware/permission.middleware.test.ts` → 2 files, **23/23** passed.
- `pnpm beech test --diff` → 114 files, **924/924** passed. Coverage section FAIL, see finding 2.
- `pnpm lint` → exit 0, 20/20 tasks successful.
- `graphify update .` → not re-run. It is bookkeeping, not verification.

Runtime verification: Docker Desktop is not running (`docker ps` cannot reach the engine) and nothing answers on `localhost:8787`, so I did not run `pnpm beech dev`. The integration tier is the runtime evidence. It builds the real `createBeechApp` with every middleware, a real D1 and the real gate. It drives both routes over HTTP, including 403 (gate and `requireSeedPermission`), 404 before body parsing, 400 validation and 201 with read-back. No dashboard UI changed.

Invariant audit:
- No D1 bypass. The only new storage-side call is `repository.create` inside the extracted `createEntry`.
- No hardcoded field names or Branch IDs in the new source. Branch IDs appear only in the test blobs.
- No cross-slice imports. `handlers/entry-templates.ts` imports `./create`, `./helpers` and `../crud.schema`, all in the `content` slice. `requireSeedPermission` is imported from `middleware/`.
- `openEntryTemplateValues` has two callers in `apps/`. `openTemplate` (L142) is authoring and `openEntryTemplateForUse` (L169) is use. Both new handlers go through `openEntryTemplateForUse`. `createEntry` is called by `createHandler` (create.ts:45) and `createEntryFromTemplateHandler` (entry-templates.ts:278) only.
- SECTION 7 untouched: no expressions, no dashboard or MCP files, no migration, no new error code, permission or scope.

Test audit (§8 checklist) on `content-entry-templates.integration.test.ts` and `entry-template.test.ts`:
- One tier per file, in the owning slice. Four zones with one named ACT each.
- Status is asserted first everywhere. Bodies are typed, with no `any`.
- Every write asserts persisted state (row read-back, activity row). Every refusal asserts `countPosts() === 0`.
- The SQL-arranged stale blobs carry the required comment in the `overwriteStoredValues` docblock (Rule 3.5 exception). Ids use `UUID_V4_PATTERN`.
- The plan's 8 prefill cases and 10 create cases are all present, and the core `describe` has the 3 planned cases. No MUST violation.

Plan conformance:
- Building blocks match verbatim: the two `PROTECTED_ROUTES` rows, the two catalog entries, the `EntryTemplateUseCheck` / `EntryTemplatePrefill` / `checkEntryTemplateValuesForUse` signatures, and the router chain order (`requireSeed`, `requireSeedPermission`, `requireEntryTemplate`, `zodJson`).
- Implementation choice inside the bounds (not a finding): `requireSeedPermission` falls back to `GLOBAL_SCOPE` when `slug` is absent.
- `createEntry` is the moved body. The only changes are `slug` to `seed.slug` and the seed lookup staying in `createHandler`.

Acceptance criteria SECTION 6: all 14 items verified true, with the finding 2 caveat on the last item ("all Section 5 commands pass").

# Sprint Documentation
- Shipped: two content-slice routes for entry templates. `GET /api/content/:slug/entry-templates/:templateId/prefill` answers `{ values, issues, allValuesDiscarded }`. `POST …/entries` creates an entry from a template plus body overrides. Both are in `PROTECTED_ROUTES` (`content:create`) and `OPERATION_CATALOG` (`entrytemplates.prefill`, `entrytemplates.createEntry`).
- `content:read` is the second required permission, enforced by the new `requireSeedPermission` middleware (same 403 `forbidden` as the gate). It runs before the template lookup, so template ids cannot be probed.
- `createHandler`'s body moved into the exported `createEntry`, so direct create and create-from-template share one validation, privacy and persistence path. Direct-create suites pass unedited.
- `openEntryTemplateForUse` in `handlers/entry-templates.ts` is the single resolution point from stored blob to values. The expressions sprint plugs in there and nowhere else.
- Decision: prefill checks each value on its own (core `checkEntryTemplateValuesForUse`), because one failed parse would empty the whole payload. Create-from-template does not pre-filter. A stale template value that the body does not override fails with 400 `content-validation-failed`.
- Deviation: `catalog.test.ts` allowlist extended for the request-dependent risk rule on `entrytemplates.createEntry` (not in the plan's deliverables, user-approved after a rejection).
- Limitations: `{{…}}` stays literal text. The dashboard does not consume these routes until the menu sprint. `pnpm beech test --diff` flags workerd-tier files as low coverage because it cannot measure them. This sprint was verified over the integration harness, not a live `pnpm beech dev`.

## Handoff (Human Gate)
STOP. Nothing was merged or archived. Intermediate sprint of a multi-sprint feature: if you accept the verdict, commit and merge, then run `pnpm pipeline next`.
