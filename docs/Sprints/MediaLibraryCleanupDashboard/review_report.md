# Verdict
PASS

The product code is sound: no correctness bug, no invariant violation, no scope creep, every building block matches the plan except one documented, unavoidable addition (D1). The review first found three test-hygiene `MUST` violations (`testing_conventions.md` §8). They were test-only, so the reviewer fixed them in place at the user's request instead of sending the sprint back to stage 02, and re-ran the three files (see "Fixes applied by the reviewer"). No finding is open. Runtime verification in a browser is still open (see Verification Evidence).

# Findings

Fixed by the reviewer (test audit, `testing_conventions.md` §8, all `MUST`):

1. **Two behaviours with an assertion zone before the act in one `it`.**
   `apps/dashboard/src/features/media-library/test/unit/media-delete-dialog.test.tsx:94`
   ("shows each refused file's sources and the consequence on a 409, and Delete anyway sends the refusal's token").
   The body is: click Delete (arrange) → `expect` the two links → click "Delete anyway" (second act) → `expect` the token.
   Rules 1.6, 2.1 and 4.3 say the zones are never interleaved and "if a test needs to arrange again after acting, it is two tests".
   Expected: split into (a) "a 409 lists each refused file's sources and the consequence" (assert links and consequence, no second click) and (b) "Delete anyway after a 409 sends the refusal's token" (arrange to the 409, one act, assert `deleteMediaFiles` last call).
   The plan's T9 bullet joined the two, but the plan gives bodies to §9.1/§9.3 and §8 governs.

2. **A test name that claims an assertion the body does not make.**
   `apps/dashboard/src/features/media-library/test/unit/media-file-details.test.tsx:73`
   ("shows type, size and the folder path, and shows the original name only when a display name is set").
   The body asserts type, size and the original name. It never asserts the folder path (the `Press` folder label is only used as a click target in the next test), and "only when" is covered by the following test, not this one.
   Rules 1.5 and 5.7: the `it()` states the behaviour proven.
   Expected: rename to what it proves ("shows type, size and the original name of a renamed file") and add the folder-path label assertion (`getByRole("button", { name: "Press" })`) to it, or to a test named for it.

3. **A regression guard without its required comment.**
   `apps/api/src/features/media-library/test/integration/media-library-files.integration.test.ts:236`
   ("folder without type still lists only the direct files of that folder").
   Plan T9 names this test the regression guard for the unfiltered path (T1 relaxed `filterConditions`; this test is what stops the `type === null` condition from being dropped and folders from leaking into each other).
   Rule 6.2(4) requires a comment naming the mechanism, so nobody "simplifies" it away. Add one line above the test.

Non-blocking:

- **D1. `MediaItemMenuProps` carries an extra optional `deleteLabel?: string`** (`components/media-item-menu.tsx`). The plan marks the props "verbatim" and also requires two different labels (a file's `mediaLibrary.actions.delete` "Delete…", a folder's `common.action.delete`). Both cannot hold with the verbatim props, so the plan is internally inconsistent. The executor took the minimal fix and flagged it in `execution_log.md`. Not reworked: removing the member would break one of the two plan requirements. Record it in the archive and amend the plan template, not the code.
- **N1.** The unused-listing 503 browser test waits `{ timeout: 4000 }` for the one retry of `useMediaFiles`. An existing test in the same file (line 204) does the same without a comment, so it follows the file's idiom.
- **N2.** `handleDeleted` clears the whole selection after a clean delete, including files selected elsewhere when the delete was started from the detail panel. This is what the plan prescribes (T8 "`onDeleted`"), so it is not a finding.

# Verification Evidence

All commands run by the reviewer on the working tree (the sprint is uncommitted on `feature/media-library-cleanup-dashboard`; the diff reviewed is the working tree against `HEAD`, 30 modified and 13 new files).

SECTION 5 re-run:

| Command | Observed |
|---|---|
| `pnpm --filter @beechcms/core run build` | exit 0 |
| `npx tsc --noEmit` (apps/api) | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit` (apps/dashboard) | exit 1 with exactly the 9 known errors in 6 files (`calendar.test.tsx`, `content.api.ts`, `quick-draft-widget.tsx`, `template-values.ts`, `entry-templates.api.ts` ×2, `use-entry-templates.test.tsx` ×3). None in `features/media-library`, `locales` or `pages/media-library*`. |
| `npx vitest run --config vitest.workers.config.ts src/features/media-library/test/integration/media-library-files.integration.test.ts` (apps/api) | 1 file, 22 tests passed |
| `npx vitest run src/factory.csp.test.ts` (apps/api) | 3 tests passed |
| `npx vitest run src/features/media-library src/pages/media-library.test.tsx src/locales` (apps/dashboard) | 19 files, 292 tests passed |
| `node scripts/check-design-tokens.mjs --format agent <18 added or changed .tsx>` (run from the repo root: the script is at `scripts/`, not `apps/dashboard/scripts/` as the plan says) | no output, exit 0 |
| `pnpm lint:design` | `Design tokens: 0 violations in 0 of 704 files` |
| `pnpm lint` | `Tasks: 20 successful, 20 total` |
| `pnpm docs:check` | `DOCUMENTATION FACT-CHECK PASSED` |
| `pnpm beech test --diff` | exit 1 only because of `sdk-parity`. packages/core 11 files, 161 tests passed; apps/dashboard 80 files, 779 passed; apps/api unit 32 files, 479 passed, integration 123 files, 1049 passed; packages/cli 4 of 5 files passed, 56 of 57 tests, the one failure being `sdk-parity`. |
| `packages/cli` `sdk-parity` | 1 failed (`every agent operation is an SDK method or a reasoned omission`). The only file this diff touches under `packages/` is a doc comment in `packages/core/src/media/media-library.repository.ts`; `packages/cli` and the operation catalog are unmodified, so the failing set is the pre-existing `entrytemplates.*` gap and no `media.*` id enters it. |

Other checks:
- `git diff HEAD --name-only | grep ^packages/` → only `packages/core/src/media/media-library.repository.ts` (comments on `folderId` and `excludeKeys`, as T1 asks).
- No route, gate, catalog, migration, `pages/media-library.tsx`, settings or home-widget file in the diff.
- Import audit of `features/media-library` (non-test): the only `@/features` import is `@/features/shared`. No cross-slice import.
- Every `mediaLibrary.*` and `common.*` key used by the slice's non-test code exists in `en.json` (91 keys checked, 0 missing, including `errors.fileGone`, which the plan's table omits but Sprint 5 had defined). `locales.test.ts` and `locale-keys.test.ts` are inside the 292 passing dashboard tests.
- `useFileSelection` prunes keys that are no longer displayed, so `selectedFiles` can never hold a stale key and the dialog cannot open with zero files from a non-empty selection.

Runtime verification (not performed): no dev stack was running, and `pnpm beech dev` plus a browser pass was not started in this stage. The user's standing preference is to look at dashboard UI themselves, and Docker would be needed. What backs the behaviour instead: the type-filter change and its regression guard ran against real D1 through the full middleware chain (22 integration tests), the CSP header is asserted on a real `app.request`, and the delete, details, browser and usage flows run in jsdom with the API boundary mocked. A human should still open `/media-library` once and check: the side panel (video/audio from a CDN origin, which depends on the new `media-src`), delete with a 409, and the `Unused` toggle.

Fixes applied by the reviewer (test files only, no production change):
- Finding 1: `media-delete-dialog.test.tsx` split into "a 409 lists each refused file's sources and the consequence" and "Delete anyway after a 409 sends the refusal's token".
- Finding 2: `media-file-details.test.tsx` renamed to "shows type, size, the folder path and the original name of a renamed file", with the folder-path assertion added and the unused `onClose` assertion removed.
- Finding 3: regression-guard comment added above `folder without type still lists only the direct files of that folder`.
- Re-run: dashboard `media-delete-dialog` + `media-file-details` 22 passed, 0 failed (JSON report `apps/dashboard/.vitest/json/output.json`); API `media-library-files.integration` 22 passed, 0 failed; ESLint on the two dashboard files: no issues.

Invariant audit: no D1 access outside the repository behind the core contract (the API change is one `WHERE` condition); no hardcoded field or branch names; no cross-slice imports; nothing from SECTION 7 (storage meter, Settings, home widgets, `DELETE /api/upload/:key`, picker, uploader names, PDF framing, `?file=` deep links) was touched.

Acceptance criteria (SECTION 6), each checked against the code:
- Building blocks: pass, with D1 above. `fetchMediaFileUsage`, `deleteMediaFiles` (including the `encodeURIComponent` and cast shape), the `usage` key, `MediaLibraryLocation.unused`, `readInUseRefusal`, `readRefusedKeys`, `MediaDeleteAccess` and its three functions, and the props of `MediaUsageList`, `MediaDeleteDialog`, `MediaFileDetails`, `MediaSelectionBar` and the two `MediaContentViewProps` members match the plan text.
- Type filter spans folders; listing and summary share `filterConditions`; the plain folder listing is unchanged: pass (`media-library.repository.d1.ts` one condition, handler one condition, three integration tests).
- `confirmUsage` is only `null` or the token of the latest 409 of that dialog (`send(null)`, `send(step.refusal.usageToken)`, retry resends `lastConfirmUsage`): pass.
- No delete request without a click in the dialog; `Delete` key only calls `openSelectionDelete`: pass.
- No request above `MEDIA_BULK_LIMIT`; the selection bar, the key handler and the disabled reason all stop at 50, and a single-file delete is 1: pass.
- Delete controls only for `media:delete` / `media:delete_any` holders and per file by `canDeleteFile`: pass.
- A file name opens the panel; no iframe; `/api/media/*` headers untouched: pass.
- Hidden sources only as the hidden count; no uploader names; avatar names only as sent: pass.
- `MediaLibraryBrowserProps` and `pages/media-library.tsx` unchanged: pass.
- All strings through `t()` and in five locales: pass.
- Design contract: Upload stays the only primary button; destructive only inside the dialog; `StatusBadge` for status; token check and `lint:design` clean: pass.
- Tests follow §8: pass after the fixes for findings 1 to 3 (headers, tiers, placement, no `any`, no timers, no `.only`/`.skip`).
- Section 5 green apart from the known gaps: pass.

# Sprint Documentation
- Shipped: the media library page can now inspect and delete files. A file name opens a side panel (preview, copy link, download, facts, "used by" with links to entries, templates and trash); single and bulk delete go through the server's fresh usage check and `usageToken` with an explicit "Delete anyway" step; the toolbar has an `Unused` filter with an exact count and size of unused files across every folder, and the list view has a usage column.
- API change: a `type` filter now spans every folder (`filterConditions`, `listFilesHandler`), as search and `unused` already did, so the toolbar's "Results from all folders" is true. The `/admin/*` CSP gained `media-src 'self' http: https:` so video and audio previews play from a CDN origin. No route, gate, catalog entry or response shape changed.
- Decisions: the delete dialog stays open across steps (confirm → in use → refused/failed) and the destructive button is a plain `Button`, not `AlertDialogAction`; PDFs show the type icon because `/api/media/*` answers `X-Frame-Options: DENY`; no uploader names (only "You", "Another user", "Unknown user"); download is an anchor with `download`, not the S3 download-url route.
- Deviation: `MediaItemMenuProps` gained an optional `deleteLabel` because the plan required two different delete labels (file "Delete…", folder generic) with props marked verbatim. Future plans should list the label as a prop.
- Known limitations: the storage meter and the retirement of the old Settings/home orphan routes belong to the next entry (`MediaStorageConvergence`); the picker is entry 8. `pnpm beech test --diff` still fails `sdk-parity` on the existing `entrytemplates.*` gap. A selection delete started from the detail panel clears unrelated selected files. Browser-level behaviour of the panel and the CDN media preview was not exercised in this review.
