# Execution Log — MediaStorageConvergence

Branch: `feature/media-storage-convergence`, cut from `feature/media-library-all-files` (`devs` lacks the media library commits this plan builds on). No commit made.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `GET /api/settings/storage` answers exactly `{ totalBytes, limitBytes, fileCount }` under `view_analytics@*`. It never calls the usage repository and answers 200 when usage cannot be read.
- [x] `POST /api/settings/storage/orphans/delete` answers `403 route_not_registered`. `GET /api/content/stats/media-library` and `/unused-media` are mounted nowhere: an administrator gets `404 content-seed-not-found`.
- [x] The three permission rows, the three catalog operations and the three SDK methods are gone in the same change. `settings.storage` keeps its row with the new summary.
- [x] `factory.operations-parity.test.ts` and the fail-closed completeness test pass. `SCOPE_GRANT_REQUIREMENTS` and `SDK_OMITTED_OPERATIONS` are unchanged.
- [x] `deleteMediaFiles`, `DELETE /api/upload/:key`, the library routes, migrations and repositories are not in the diff.
- [x] The library page shows the meter to `view_analytics@*` holders only, with used bytes, a whole-GB allowance, the file count and a named bar clamped at 100. It refreshes after a library upload or delete (key under `["media-library"]`), and renders nothing when the read fails.
- [x] Settings → Storage shows Space used, Files stored and the bar. For `media:read@*` holders it adds an "Unused files" section whose outline link opens `/media-library?unused=true` and closes the dialog. The orphan table, the pager and the delete dialog are gone.
- [x] The home widget reads `GET /api/media-library/files` (All: `folder=all&sort=date&order=desc&limit=12`; Unused: `unused=true&sort=date&order=desc&limit=12`). It deletes only after a `ConfirmDialog`, through `POST /api/media-library/files/delete` with `confirmUsage: null`, and reports `media_file_in_use` without retrying. No `confirm()` and no hard-coded string remain. Still in `DISABLED_WIDGET_TYPES`; `MediaGalleryWidgetProps` unchanged.
- [x] `MediaStorageMeter`, `fetchStorageUsage`, `StorageUsage` and `formatMediaAllowance` match the plan text. One deviation: `MediaStorageMeter` returns `ReactElement | null`, because TS 7 has no global `JSX` namespace.
- [x] No slice imports another: the widget does not import `@/features/media-library`, the meter does not import `@/features/settings`, Settings does not import the library.
- [x] Every new string goes through `t()` and exists in all five locales. The removed keys are gone from all five. `locales.test.ts` and `locale-keys.test.ts` are green. One deviation: the widget's delete label uses `common.action.delete`, not the plan's `dashboard.widgets.mediaGallery.delete`, because `locales.test.ts` forbids a second copy of a generic verb.
- [x] Design contract: no new colour or size; the meter uses `bg-signal-strong` on `bg-muted-strong`; the Settings action is `outline`; the library keeps Upload as its only primary button. The token check and `pnpm lint:design` are clean.
- [x] The docs listed in T8 no longer mention the retired routes or their error codes. `docs:check` passes.
- [x] Moved tests carry their regression-guard comments. Deleted tests: `settings-storage-scan-cache` (moved to `media-library-scan-cache`), `stats-media` (routes gone), the orphan tests of `settings-storage` (detection moved to `media-library-unused-sources`, delete checks covered by `media-library-delete`), `deleteOrphansRequestSchema` and the three orphan table and pager tests of `storage-tab.structure`.
- [ ] The PR description states the script SDK removals and their replacements, for the release draft. Pending: no PR opened. Text for it: `settings.storageOrphansDelete`, `stats.mediaLibrary` and `stats.unusedMedia` are removed from the script SDK; use `media.list` (`unused: 'true'` or `folder: 'all'`) and `media.deleteFiles`.
- [x] SECTION 5 is green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

## SECTION 5 — VALIDATION

| Command | Result |
|---|---|
| `pnpm --filter @beechcms/core run build` | ok |
| `npx vitest run src/operations` (core) | 28/28 |
| `npx vitest run src/test/sdk-parity.test.ts` (cli) | 5/6; the failure lists only the 7 `entrytemplates.*` ids, none of `settings.*`, `stats.*`, `media.*` |
| `npx tsc --noEmit` (api) | no errors |
| unit: permission middleware, settings, operations-parity (api) | 161/161 |
| workers integration: settings, stats, media-library, upload (api) | 223/223 |
| `npx tsc -p tsconfig.app.json --noEmit` (dashboard) | 9 errors in 6 files, the known set; none in the touched folders |
| dashboard vitest: settings, media-library, dashboard, `pages/media-library`, locales | green (426/426 on the dashboard and locales rerun) |
| `node scripts/check-design-tokens.mjs --format agent` on the four changed `.tsx` | clean |
| `pnpm lint:design` | exit 0 |
| `pnpm lint` | no issues |
| `pnpm docs:check` | passed |
| grep for retired names outside `docs/Sprints/`, `stages/`, `graphify-out/` | only the two negative tests the plan requires (`permission.middleware.test.ts`, `settings-storage.integration.test.ts`) |
| `pnpm beech test --diff` | all green except the known `sdk-parity` gap; the coverage warning lists only files from the earlier media-library commits |
| `graphify update .` | done |

Note: the dashboard reads API types from the git-ignored `apps/api/dist`; it was rebuilt with `pnpm --filter @beechcms/api run build` before the dashboard type check.
