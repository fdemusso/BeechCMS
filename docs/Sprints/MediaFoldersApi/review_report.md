# Verdict
PASS

The sprint code matches the plan. One validation step is red (`sdk-parity.test.ts`), for a reason that predates this sprint (finding 1). The human must decide how to handle it before merge.

# Findings

All findings are non-blocking. No correctness bug, invariant violation, `MUST` test violation or plan deviation was found.

1. **`pnpm beech test --diff` exits 1 and Section 6's last two criteria are not literally green. The cause is outside this sprint.**
   - `packages/cli/src/test/sdk-parity.test.ts` › "every agent operation is an SDK method or a reasoned omission" fails on the seven `entrytemplates.*` catalog operations, which have no SDK method and no reasoned omission.
   - The gap exists on `devs` and on `HEAD` before any of this sprint's changes: `git show devs:packages/core/src/operations/catalog.ts | grep -c entrytemplates` is 7, and `git show devs:packages/cli/src/sdk/operations.ts | grep -ci entrytemplates` is 0.
   - The failure diff lists only `entrytemplates.*`. The seven `media.*` operations from T6/T9 are covered. `SDK_OMITTED_OPERATIONS` is untouched.
   - Decision for the human: fix the entry-templates SDK in a separate change, merge before or after this sprint. Do not send this sprint back to rework for it.
2. **A doc line miscounts the write routes.**
   - `docs/reference/media-engine.md:231` says "The `media:write` OAuth scope covers all four writes". Five routes need `media:organize`: `files/move`, `files/:key`, and `POST`/`PATCH`/`DELETE` on `folders`.
   - The plan's own prose ("four `media:organize` routes") has the same slip. The code and tests are right.
   - Fix: say "all five".
3. **The plan's Rule 6.2 comment on direct SQL is missing in two test files.**
   - T11 asks each integration file to say why it writes `media_objects` or `media_folders` by direct SQL.
   - `media-library-files.integration.test.ts` has it in its docblock.
   - `media-library-folders.integration.test.ts` calls `trackMediaFile` without saying why.
   - `media-library-permissions.integration.test.ts` does the same and also inserts the folder `'perm-folder'` by hand, although `POST /folders` could create it (testing_conventions 3.8, SHOULD).
4. **Latent order coupling in the files suite.**
   - The tests `sets the display name…` and `displayName null resets…` both use the key `photo.png`.
   - The first asserts exactly one `update` activity row for that entity. The harness does not clear `activity_logs`, so the assertion depends on declaration order.
   - Each test passes alone, so this does not break Rule 3.3. Giving the tests distinct keys would remove the coupling.
5. **Implementation notes, not findings.**
   - `listFilesHandler` calls `listFolders()` twice, once itself and once in `projectFiles`. T4 says "once". The result is correct.
   - The delete-vs-confirm race test asserts a status set plus the no-dangling-row invariant. That matches the plan's wording ("invariant assertion over `Promise.all`").

# Verification Evidence

Branch `feature/media-folders-api`. Nothing is committed, so I reviewed the working tree against `HEAD`. `git diff devs...HEAD` also contains the two earlier sprints, because the branch was cut from `feature/media-permissions`.

**Section 5, re-run by me.** Full output is in `scratchpad/validate.log` and `scratchpad/testdiff.log`.

| Command | Observed |
|---|---|
| `pnpm --filter @beechcms/core run build` | exit 0 |
| `npx tsc --noEmit` in `packages/core`, `apps/api`, `apps/dashboard`, `packages/cli`, `packages/testing` | exit 0 in all five |
| `pnpm beech db:reset` | exit 0 |
| `pnpm beech db:migrate` (second run) | exit 0 |
| `vitest run` in `apps/api`: `factory.operations-parity`, `factory.docs-parity`, `permission.middleware`, `media.repository.d1` | 4 files, 42/42 passed |
| `vitest run --config vitest.workers.config.ts media-library upload-confirm media-permissions` | 5 files, 59/59 passed (real D1 and R2 in workerd) |
| `vitest run src/test/sdk-parity.test.ts` in `packages/cli` | 5 passed, 1 failed (finding 1) |
| `vitest run src/media/media-library.test.ts src/operations/catalog.test.ts` in `packages/core` | 23/23 passed |
| `pnpm docs:check` | passed (links, SDK imports, CLI matrix, sidebar, MCP tools, key names) |
| `pnpm lint` | 20/20 tasks successful (turbo replayed cached results) |
| `pnpm beech test --diff` | exit 1. Core, cli (except sdk-parity), dashboard and api unit tiers passed. Integration tier: 120 files, 1018 tests passed. Only `sdk-parity` failed. The coverage gate flags 3 files as NOT MEASURED because only the workerd tier covers them: `content/handlers/delete.ts`, `content/handlers/trash.ts`, `seeds/seed-media-purge.ts`. None is touched by this sprint. |

`graphify update . --force` was not re-run. It is not a gate for the code.

**Migration on a database built from 0052.** The execution log did not cover this, so I ran it myself.
- Method: Node's built-in `node:sqlite` with `foreign_keys = ON`. I applied `0000`–`0052`, inserted one `media_objects` row, then applied `0053`.
- Result: it applied cleanly, and the row read back as `{key:'old.png', filename:'old.png', display_name:null, folder_id:null}`. `media_folders`, `idx_media_folders_parent_name` and `idx_media_folder` exist.

**Runtime verification.** The sprint changes API responses only. I did not start `pnpm beech dev`. The evidence is the workerd integration tier, which runs the real `createBeechApp`, the full middleware chain, real D1 and real R2 through the harness client. It exercises all seven routes, the confirm-into-folder path, the sibling-name race, the delete-vs-confirm race, and `GET /api/media/:key` after a rename and a move. No dashboard file changed.

**Code reading against the plan.**
- **T1:** the DDL and the `NO ACTION` rationale match verbatim.
- **T2:** constants, error codes, interfaces, signatures and wire shapes match verbatim.
  - `mediaLibraryTypeOf` and the SQL type filter classify the same way, and the type matrix test covers it.
  - The cursor codec returns null on every malformed shape the plan lists and never throws.
- **T3:**
  - I traced the bind order by hand for `createFolder` (13 placeholders) and `updateFolder` (18 placeholders). Both are correct.
  - Cycle, depth, parent-exists and count guards sit inside the single `INSERT`/`UPDATE`. `deleteFolder`'s emptiness guard sits inside the `DELETE`.
  - The `registerUpload` guard is on both batch statements.
  - The worst-case parameter count of the type filter plus search plus cursor is 16, far below the D1 limit of 100 (10 document MIME types).
- **T4:** the router chain, error envelope, status codes and activity shapes match the plan. A bulk move logs once and only when `moved > 0`.
- **T5:** the seven permission rows are verbatim. The `\b` → `(\/|$)` fix is in `permission.middleware.test.ts`.
- **T6:** the `media:write` scope row and the seven catalog entries are verbatim.
- **T7:** the already-tracked early return stays first. A false `registerUpload` with no existing row answers 404 `media_folder_not_found` and leaves the object in the bucket.
- **T8–T10:** wiring, the seven SDK methods and `confirm` body, and the shared test helpers match. The harness calls `resetMediaLibrary`.
- **T12:** `media-engine.md` and `roles-permissions.md` match, apart from finding 2.

**Invariant audit.**
- **Botanical engine:** no D1 access outside repositories. The only tables touched are `media_folders` and `media_objects`, neither with an engine representation. No `content_*` table, no hardcoded field name.
- **No cross-slice imports:** the library slice imports only `@beechcms/core`, `shared/*` and `types`. The upload slice learns about folders through the `MediaRepository` contract and the core error constant. Cross-slice test calls go over HTTP, not imports.
- **Section 7 / Section 6 scope:** `git status` and `git diff HEAD --stat` show no change under `apps/dashboard`, `docs/api` or `packages/mcp`. No file deletes a media file, and `MediaObject` is unchanged.

**Test audit (`testing_conventions.md` §8).**
- Reviewed: three integration files in the new slice, the extended `upload-confirm`, the core unit file, `media.repository.d1.test.ts`, the `permission.middleware.test.ts` matrix and the testing helpers.
- All use the SPDX header, one tier per file, typed bodies, status asserted first, and written state or an unchanged state asserted on every write and refusal. There is no `any`, sleep, fake timer, skipped test or snapshot.
- Real repositories and middleware are used in the integration tier.
- Only findings 3 and 4 above apply.

**Acceptance criteria (Section 6).** All items hold. The first and last two are qualified as follows:
- Migration: verified on a fresh database (`db:reset`, `db:migrate` no-op) and on a database built from 0052 (my own check).
- Parity: operations and docs parity pass. SDK parity fails on `entrytemplates.*` only (finding 1).
- Section 5 is green except `sdk-parity` and the dependent exit code of `pnpm beech test --diff`.

# Sprint Documentation

MediaFoldersApi (ROADMAP entry 3) shipped the media library API under `/api/media-library`. `/api/media` stays public file serving, so the prefix is separate.
- It adds seven routes: list and search files, rename, bulk move, and folder list/create/update/delete. Reads need `media:read@*`, writes need `media:organize@*`, and seed-scoped grants confer nothing.
- Folders and display names are database rows, not storage prefixes. Migration `0053` adds `media_folders` plus `display_name` and `folder_id` on `media_objects`. Keys, stored objects and public URLs never change.
- The folder rules (unique sibling names, depth ≤ 8, ≤ 1000 folders, no cycle, delete only when empty) are enforced inside single guarded SQL statements, so they hold under concurrency. A file confirmed or moved into a folder wins over deleting that folder.
- File listing uses keyset cursors bound to `sort` + `order`, with ties broken by key. A search spans all folders and returns each file's `folderPath`.
- `POST /api/upload/confirm` accepts an optional `folderId`. An unknown folder answers 404 `media_folder_not_found`, registers and counts nothing, and keeps the object so the client can confirm again elsewhere. Re-confirming never moves a file.
- The `media:write` OAuth scope now requires `media:organize`. Seven `agent` catalog entries and seven SDK methods were added.
- Known limitation: `sdk-parity.test.ts` is red on `devs` because the seven `entrytemplates.*` operations have no SDK method. The gap predates this sprint.
- The dashboard (entries 5 and 7), usage detection and file delete (entry 4) are untouched by design.

## Handoff (Human Gate)
PASS on an intermediate sprint of a multi-sprint feature. Nothing is committed yet: commit the work, decide on finding 1, then merge. After merging, run `pnpm pipeline next`. I did not run it.
