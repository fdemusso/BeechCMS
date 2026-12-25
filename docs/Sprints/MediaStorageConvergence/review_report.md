# Verdict
PASS

# Findings
No blocking findings. Non-blocking observations, for the human gate:

1. The working tree holds changes that are not part of this sprint: `docs/.vitepress/config.mts` (two sidebar links), and the untracked `docs/manage/data-handling.md` and `docs/reference/threat-map.md`. They are outside the plan's SECTION 3. Keep them out of this sprint's commit/PR. `docs:check` passes with them present.
2. `docs/features/media-engine.md:30` still describes the `MediaGalleryWidget` as having "automated cross-seed orphan cleanup". This is stale wording, not a retired route or error code, so T8 is met. Fix it when the widgets are reviewed (they are disabled).
3. The execution log's last criterion (the PR description listing the script SDK removals) is open because no PR exists. Text to use: `settings.storageOrphansDelete`, `stats.mediaLibrary` and `stats.unusedMedia` are removed from the script SDK; use `media.list` (`unused: 'true'` or `folder: 'all'`) and `media.deleteFiles`. Note it in the release draft as a breaking removal.
4. Two deviations from the plan text, both accepted:
   - `MediaStorageMeter(): ReactElement | null` instead of `JSX.Element | null`, because TS 7 has no global `JSX` namespace.
   - The widget's delete button uses `common.action.delete` instead of the planned `dashboard.widgets.mediaGallery.delete`, because `locales.test.ts` forbids a second copy of a generic verb. The rendered label is unchanged ("Delete").

# Verification Evidence
All commands re-run by me, not taken from `execution_log.md`. The sprint's changes are the uncommitted working tree on top of `d475d3d8`.

| Command | Observed |
|---|---|
| `pnpm --filter @beechcms/core run build` | ok |
| `npx vitest run src/operations` (packages/core) | 28/28 |
| `npx vitest run src/test/sdk-parity.test.ts` (packages/cli) | 5/6. The only diff is the 7 `entrytemplates.*` ids (`create`, `createEntry`, `delete`, `get`, `list`, `prefill`, `update`). No `settings.*`, `stats.*` or `media.*` id. |
| `npx tsc --noEmit` (apps/api) | no errors |
| unit: `permission.middleware.test.ts`, `src/features/settings`, `factory.operations-parity.test.ts` (apps/api) | 161/161 |
| workers integration: settings, stats, media-library, upload (apps/api) | 25 files, 223/223 |
| `npx tsc -p tsconfig.app.json --noEmit` (apps/dashboard) | 9 errors in exactly the 6 known files (calendar.test, content.api, quick-draft-widget, template-values, entry-templates.api ×2, use-entry-templates.test ×3). None in the touched folders. |
| dashboard vitest: settings, media-library, dashboard, `pages/media-library.test.tsx`, locales | 794/794 |
| `node scripts/check-design-tokens.mjs --format agent` on the 4 changed/new `.tsx` | no output (clean) |
| `pnpm lint:design` | exit 0 |
| `pnpm lint` | 20/20 tasks successful |
| `pnpm docs:check` | "Code and Docs in 100% parity" |
| Grep for `storage/orphans`, `stats/media-library`, `stats/unused-media`, `storageOrphansDelete`, `unusedMedia`, `orphanTotal`, `settings-storage-` outside `docs/Sprints`, `stages`, `graphify-out` | 3 matches, all the required negative tests: `settings-storage.integration.test.ts:24,108`, `permission.middleware.test.ts:76` |

Not re-run: `pnpm beech test --diff` and `graphify update`. Their content is covered by the targeted runs above.

Runtime verification: API behaviour was exercised through the full Hono stack on real D1 by the integration suite above. It covers the 3-field meter, `?offset=` ignored, 200 with an undecryptable confidential value, `403 route_not_registered` for the retired orphan delete with the row and R2 object kept, `404 content-seed-not-found` for both retired stats paths, and the 409 on delete after a cached unused listing. I did not open the dashboard in a browser: the repo owner's standing preference is to look at UI themselves, and the home widget is still disabled. The meter, the Settings link and the page gating are verified by unit tests and by reading the code.

Code review and audit (read in full):
- **Plan conformance, building blocks:** the `GET /storage` shape is verbatim, with no query validator and no `mediaUsageRepository` call. `StorageUsage`, `fetchStorageUsage`, `formatMediaAllowance` and the `storage` key under `["media-library"]` match the plan. The three permission rows, three catalog rows (with the `settings.storage` summary reworded as specified) and three SDK entries are removed together. `SDK_OMITTED_OPERATIONS`, `SCOPE_GRANT_REQUIREMENTS`, `deleteMediaFiles`, `DELETE /api/upload/:key`, repositories, migrations and `DISABLED_WIDGET_TYPES` do not appear in the diff.
- **Behaviour:**
  - The meter clamps to 0..100, renders a skeleton while pending and `null` on error. The page gates it on `view_analytics`.
  - The Settings section is gated on `media:read@*` and uses `Button variant="outline" asChild` + `Link`.
  - The widget reads `folder=all&sort=date&order=desc&limit=12` and `unused=true&…`, no longer needs `seedSlug`, and deletes through `ConfirmDialog` and `POST …/files/delete` with `confirmUsage: null`. A 409 `media_file_in_use` only toasts and invalidates, with no retry. `rpc` goes through `apiFetch`, which throws `ApiError` on every non-2xx, so the `onError` check works.
  - No native `confirm()` is left.
- **Invariant audit:** no D1 access is added. No hardcoded field names. No cross-slice imports (grep shows the widget, the meter and `storage-tab.tsx` import neither `features/media-library` nor `features/settings`). Nothing from SECTION 7 is touched.
- **Test audit (§8):** all changed test files have the SPDX header. Integration files are one tier, use the harness and real D1, fake only the clock/token services, type their bodies and assert status first. Negative tests assert nothing changed (tracked count and R2 object). The regression-guard and magic-value comments are present. The `as any` in `settings.handler.test.ts` is pre-existing in untouched tests. The storage test was typed as the plan required. No `confirm` stub, fake timers, `.only`/`.skip` or snapshots in the changed tests.
- **Acceptance criteria:** each item in SECTION 6 verified as above. The only open item is the PR text (finding 3), which is a handoff item and not a code defect.

# Sprint Documentation
- Shipped (MediaStorageConvergence, roadmap entry 8): the library is now the single place for listing and cleaning up unused media. `GET /api/settings/storage` returns only `{ totalBytes, limitBytes, fileCount }` from two indexed reads and never scans usage.
- Retired in one change: `POST /api/settings/storage/orphans/delete` (now `403 route_not_registered`) and `GET /api/content/stats/{media-library,unused-media}` (now `404 content-seed-not-found`, via the `:slug` route). Their permission rows, catalog operations, script SDK methods, schemas, error codes, tests and docs are gone. Script authors use `media.list` (`unused: 'true'` or `folder: 'all'`) and `media.deleteFiles`. This is a breaking removal for scripts.
- Dashboard: the media library page shows a storage meter (used bytes of the whole-GB free allowance, file count, bar clamped at 100) to `view_analytics@*` holders only. It sits under the `["media-library"]` query prefix, so uploads and deletes refresh it. Settings → Storage keeps its readouts and the bar, and for `media:read@*` holders links to `/media-library?unused=true`. It has no unused count, because that would need a usage scan.
- The home media widget (still disabled) now reads the library API and deletes through a `ConfirmDialog` and the library bulk-delete route. It never forces a delete of a file found in use: it reports it and refreshes.
- Decisions: the meter is a page element, so the picker never shows it. `DELETE /api/upload/:key` and `deleteMediaFiles` stay. The detection regression guards (#736) moved to `media-library-unused-sources`, and the scan-cache guards to `media-library-scan-cache`.
- Deviations: `ReactElement` instead of `JSX.Element` (TS 7), and the generic `common.action.delete` label for the widget's delete button.
- Known limitations: the widget is still unreviewed and disabled. The Settings page cannot show how many files are unused. Dashboard type checking still reports the 9 known errors, and the SDK parity test still fails only on `entrytemplates.*`.
