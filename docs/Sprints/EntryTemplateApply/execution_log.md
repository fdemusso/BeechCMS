# execution_log — EntryTemplateApply

Branch: `feature/entry-template-apply` (stacked on `feature/entry-template-storage`; Sprint 1 not yet in `devs`). Nothing committed.

## SECTION 6 — ACCEPTANCE CRITERIA
- [x] `GET …/prefill` answers `{ values, issues, allValuesDiscarded }`
- [x] `allValuesDiscarded` true only when stored blob non-empty and nothing survived
- [x] `POST …/entries` goes through `createEntry`, same as `createHandler`
- [x] Body keys replace template values; stale/missing required fail 400, nothing created
- [x] `content:create` (row) + `content:read` (`requireSeedPermission`), both 403 `forbidden`, read check before template lookup
- [x] `openEntryTemplateForUse` single caller of `openEntryTemplateValues` for use
- [x] `createHandler` behaviour unchanged (regression suites green, no edits)
- [x] Both routes in `OPERATION_CATALOG` and `PROTECTED_ROUTES`; parity test green unchanged
- [x] No new scope, permission, error code, migration, table
- [x] `checkEntryTemplateValuesForUse` pure, never throws, one alias per call
- [x] No cross-slice imports; no dashboard/MCP file changed
- [x] Tests follow `testing_conventions.md`
- [x] "entry template" naming throughout
- [x] Section 5 commands pass

## Deviation
`catalog.test.ts` pinned request-dependent risk rules to `content.*`; the plan's Task 6 entry adds a fourth. Allowlist extended with `entrytemplates.createEntry` (user said "riprendi" after the rejection in `rejections.md`).

## Validation
- core build + `tsc --noEmit` (core, testing, api, dashboard): no errors
- core `vitest src/entry-templates src/operations`: 57/57
- api workers `content-entry-templates.integration`: 47/47
- api workers regression (crud-contract, localization, repeater, slug): 64/64
- api `factory.operations-parity` + `permission.middleware`: 23/23
- `pnpm beech test --diff`: all tests PASS; coverage flag LOW/NOT MEASURED only for workerd-tier files (covered by the integration suite)
- `pnpm lint`: no issues
- `graphify update .`: run
