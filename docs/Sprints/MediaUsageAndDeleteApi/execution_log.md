# Execution Log: MediaUsageAndDeleteApi

Branch: `feature/media-usage-and-delete-api` (from `feature/media-folders-api`, since entries 1–3 are not in `devs` yet).

## SECTION 6 — ACCEPTANCE CRITERIA
- [x] T1, T2, T4, T5, T6, T9 building blocks verbatim (interfaces, signatures, error codes, schema, permission rows, catalog entries, SDK signatures).
- [x] `@beechcms/core` stays free of I/O. `mediaUsageToken` depends only on `sha256hex`.
- [x] `DELETE /api/upload/:key`, `POST /api/settings/storage/orphans/delete` and `POST /api/media-library/files/delete` all call `deleteMediaFiles`.
- [x] No file in use is deleted without a `confirmUsage` equal to the token of a fresh scan in the same request.
- [x] A refused request (400/403/404/409/503) leaves rows, objects and the counter unchanged.
- [x] `deleteR2Objects` keeps signature and messages; existing `deleteR2Objects` block in `upload.test.ts` unedited and green.
- [x] Sources in unreadable seeds appear only in `hiddenCount`; the index is never serialized.
- [x] `usageCount` is null when usage is unavailable; `unused=true` answers 503.
- [x] `unused=true` items and summary share one filter; paging returns each unused file once.
- [x] New/changed tests follow `testing_conventions.md` §8.
- [x] No cross-slice imports in `features/*`.
- [x] No change under `apps/dashboard`, `packages/mcp`, `apps/api/migrations`, stats slice or any purge path.
- [x] Section 5 green, apart from the pre-existing `entrytemplates.*` SDK parity gap.

Deviation: two existing assertions in `settings-storage.integration.test.ts` (orphan delete 200 body) now include `failed: []`; the plan's additive `failed` field contradicted "unchanged" for a strict `toEqual`. The separate extra test was folded into those two assertions.

## SECTION 5 — VALIDATION
- `pnpm --filter @beechcms/core run build`: ok
- `npx tsc --noEmit` in core, api, cli, testing, dashboard: No errors found
- api unit (operations/docs parity, permission matrix, upload, d1/cached usage repos): 6 files, 81 passed
- workers integration (media-library*, upload*, settings-storage, media-permissions, content-media-purge, trash-retention, seed-media-purge, seed-repeater, seed-atomicity): 20 files, 186 passed
- core (media-usage, media-library, catalog): 3 files, 31 passed
- `packages/cli` sdk-parity: only `entrytemplates.*` listed, no `media.*`
- `pnpm docs:check`: passed
- `pnpm lint`: No issues found
- `pnpm beech test --diff`: only the pre-existing sdk-parity failure; low line coverage only on workerd-tier-only files
- `graphify update . --force`: 35075 nodes, 51648 edges

## REWORK — review_report.md (REWORK_CODE)
- [x] Finding 1: `harness.asUser(user, { env })` added in `packages/testing/src/harness.ts` (fresh app instance, same D1/clock/token service, env merged for that client). The "unknown is never unused" test uses it: no `tokenService.issue`, no `Authorization` header, no direct `request()`.
- [x] Finding 2: `readUsage` and `listPage` return the `Response`; every usage and listing test asserts `status` 200 before the body, per page in the paging loop.
- Validation: `npx tsc --noEmit` in core, api, cli, testing, dashboard: No errors found; api unit 6 files, 81 passed; workers integration (media-library, upload-delete, media-permissions, settings-storage, content-media-purge, trash-retention, seed-media-purge): 13 files, 144 passed; `pnpm lint`: No issues found; `graphify update .`: 35076 nodes, 51651 edges.
