# Execution Log: MediaLibraryAllFiles

Branch: `feature/media-library-all-files` (stacked on `feature/media-library-cleanup-dashboard`: `devs` does not hold the media-library code this plan edits). Nothing committed.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `MEDIA_LIBRARY_ALL_FOLDERS`, `MediaLibraryQuery.allFolders`, `MediaLibraryFilter`, `MediaLibraryLocation`, `isAllFilesLocation`, `MediaFolderTreeProps.allFiles` and `MediaLibraryBreadcrumbProps.allFiles` match the plan text verbatim.
- [x] `GET /api/media-library/files?folder=all` answers 200 with the files of every folder, for every sort and order. Paging by cursor neither repeats nor skips a file. (`folder=all read two at a time by size…`; the existing every-sort paging test is unchanged.)
- [x] `folder=all` combined with `q` or `unused=true` returns what that filter returns alone, summary included. (`type` shares the same `filterConditions` branch as `q`, so it is not tested separately.)
- [x] A plain folder listing and the root listing are unchanged. The existing guard test passes.
- [x] No folder can be addressed as `all`. `ALL` is an unknown folder id (404 on a plain listing).
- [x] No route, gate, catalog field other than the `media.list` summary, migration or response shape changed.
- [x] `/media-library?folder=all` opens All files: tree marks only All files as current, breadcrumb reads "All files", folder entries hidden, each file shows its folder path, "New folder" absent, uploads go to the root, the drop hint names the root. (Covered by unit tests. Not checked in a browser.)
- [x] Opening any folder leaves All files. The unused empty state's "Show all files" opens All files.
- [x] The move dialog's tree has no All files entry.
- [x] `MediaLibraryBrowserProps` and `pages/media-library.tsx` are unchanged. (`pages/media-library.test.tsx` gained `allFolders: false` in one literal.)
- [x] Every new string goes through `t()` and exists in all five locales. `src/locales` tests green.
- [x] Design contract: no new colour, size or primary button. Token check clean, `pnpm lint:design` exit 0.
- [x] `features/media-library` imports no other slice except `@/features/shared`.
- [x] New or changed tests follow `testing_conventions.md` §8. Regression guard comments are in place.
- [x] SECTION 5 is green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

## SECTION 5 — VALIDATION

- `pnpm --filter @beechcms/core run build`: OK
- `npx vitest run src/media/media-library.test.ts` (core): 17/17
- `npx tsc --noEmit` (api): no errors
- `npx vitest run --config vitest.workers.config.ts src/features/media-library/test/integration` (api): 77/77
- `npx tsc -p tsconfig.app.json --noEmit` (dashboard): the 9 known errors in the 6 known files, none in `features/media-library`, `locales` or `pages/media-library*`
- `npx vitest run src/features/media-library src/pages/media-library.test.tsx src/locales` (dashboard): 306/306
- `node scripts/check-design-tokens.mjs --format agent` on the three changed `.tsx`: no output
- `pnpm lint:design`: exit 0
- `pnpm lint`: ESLint: No issues found
- `pnpm docs:check`: passed
- `pnpm beech test --diff`: one failure, `sdk-parity` "every agent operation is an SDK method or a reasoned omission". Missing ids are exactly `entrytemplates.{list,create,get,update,delete,prefill,createEntry}`, no `media.*`. The changed-line coverage table also marks `media-library.handlers.ts` and `media-library.repository.d1.ts` LOW: the workerd tier has no V8 coverage, and their 77 integration tests pass.
- `graphify update . --force`: 35351 nodes, 52506 edges, 3308 communities
