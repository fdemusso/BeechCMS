# Execution Log — MediaFoldersApi

Branch: `feature/media-folders-api`, cut from `feature/media-permissions` (not `devs`): the plan needs `media:organize` from entry 2, which `devs` lacks. Nothing committed.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `0053_media_library_folders.sql` applies on a fresh database (`db:reset`: 25 applied) and a second `db:migrate` is a no-op. Existing `media_objects` rows get NULL in both columns. Not run on a DB built from 0052.
- [x] T1 DDL, T2 constants / error codes / interfaces / signatures, T5 rows, T6 row and entries, T9 methods are present verbatim.
- [x] `@beechcms/core` stays zero-I/O and builds. `MediaObject` unchanged.
- [x] Seven routes answer as T4 specifies. Every sort and order paginates with no skip or repeat, ties break by key, search spans all folders with `folderPath`.
- [x] No library operation changes a key, `filename`, a stored object or a public URL (serving regression test).
- [x] Folder rules hold under concurrency (sibling uniqueness race test, delete-vs-confirm race test). Depth ≤ 8, ≤ 1000 folders, no cycle and empty-only delete are tested sequentially.
- [x] Move is all or nothing. A move into the current folder is a 200 no-op with no activity row.
- [x] Confirm with `folderId` files the upload there. Unknown folder registers and counts nothing, answers 404 `media_folder_not_found`, keeps the object. Re-confirm never moves.
- [x] Every write logs exactly the T4 activity entry. A bulk move is logged once with its count.
- [x] Reads need `media:read@*`, writes need `media:organize@*`, seed-scoped grants confer nothing.
- [ ] `SCOPE_GRANT_REQUIREMENTS['media:write']` matches T6; operations and docs parity pass. **SDK parity fails**, see below.
- [x] The completeness test in `permission.middleware.test.ts` covers `/api/media-library/*` (`\b` → `(\/|$)`).
- [x] No file under `apps/dashboard`, `docs/api/` or `packages/mcp/resources/` changed.
- [ ] Section 5: everything green except `sdk-parity.test.ts`.

## SECTION 5 — VALIDATION

```
pnpm --filter @beechcms/core run build            OK
tsc --noEmit  core | testing | cli | api | dashboard   OK (no errors in all five)
pnpm beech db:reset                               OK, 0053 applied (25 migrations)
pnpm beech db:migrate                             OK, 0 applied
vitest (api unit): operations-parity, docs-parity, permission.middleware, media.repository.d1   OK
vitest workers: media-library, upload-confirm, media-permissions   OK (media-library 43/43, media-permissions 7/7, upload-confirm 9/9)
core: media-library.test.ts + catalog.test.ts    OK (23/23)
pnpm docs:check                                   OK
pnpm lint                                         OK (20/20 tasks)
pnpm beech test --diff                            api unit 141, integration 1018, other tiers green; FAIL: sdk-parity only
graphify update . --force                         OK
```

## Failure outside this sprint

`packages/cli/src/test/sdk-parity.test.ts` › "every agent operation is an SDK method or a reasoned omission" fails on `entrytemplates.*` (7 catalog operations at `HEAD` with no SDK method or omission). The seven `media.*` operations from T6 are covered by T9 and do not appear in the diff. Not fixed: SDK entry templates are not in this plan's scope.

`pnpm beech test --diff` therefore exits 1. Its changed-line coverage lists 3 files as NOT MEASURED (workerd tier), none of them touched by this sprint.
