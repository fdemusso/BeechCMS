# Verdict
PASS (conditional, re-validated after fixes)

Re-validation after the review's findings 1-3 were fixed in the working tree: `tsc -p tsconfig.app.json` 9 errors in 6 untouched files only; sprint vitest set 64 files / 740 tests passed; design-token check and `pnpm lint:design` 0 violations; `pnpm lint` no issues. Conditions: runtime check still not performed (fresh DB needs account setup), and `packages/cli` `sdk-parity.test.ts` still fails from earlier API sprints (out of scope).

# Findings
All three findings below were fixed after the first review pass: (1) `hasChildren` now disables Delete in grid and list, with a test; (2) a folders-query error now shows the error state with retry instead of the empty state, with a test; (3) `toBeTruthy` replaced and the multi-act tests split. Original text follows.

1. **Folder delete is not disabled for a folder that has subfolders (blocking, violates a T6 rule).**
   - Files: `apps/dashboard/src/features/media-library/components/media-file-grid.tsx` (`FolderTile`, `deleteDisabledReason`) and `media-file-list.tsx` (`FolderRow`, `deleteDisabledReason`).
   - Plan T6 "Item menu": Delete is disabled with the tooltip `mediaLibrary.folder.notEmpty` "when `fileCount > 0` **or the folder has children**".
   - The tree (`media-folder-tree.tsx`, `isEmpty`) honours both conditions. The grid tile and the list row only test `folder.fileCount > 0`.
   - Failure scenario: folder "Press" holds 0 files and one subfolder. Its tree row has Delete disabled, but its grid tile and list row have Delete enabled. Confirming sends the request and the API answers 409 `media_folder_not_empty`, so the user sees an error toast for an action the UI should have prevented.
   - Expected: the grid and list entries know whether the folder has children. The browser already holds `folders`, so it can pass `hasChildren`, or the entries can be fed the tree nodes. Add a test for it (none covers the case).

2. **Non-blocking: when the folders query fails at an unfiltered location, the content shows a misleading empty state.**
   - File: `media-library-browser.tsx`, `renderContent`.
   - `childFolders` is `[]` when `foldersQuery` errors. A location that only holds subfolders therefore renders `empty.library` or `empty.folder` ("No files yet"), although the tree shows the Retry state.
   - Suggested fix: treat a folders error like a content error at unfiltered locations, or fall back to the files-only view with the tree retry visible.

3. **Non-blocking, test form (`testing_conventions.md` §2 and §5.7).**
   - `media-library-browser.test.tsx:121` uses `toBeTruthy()` on a `compareDocumentPosition` bitmask. Prefer `toBe(Node.DOCUMENT_POSITION_FOLLOWING)`.
   - Several tests fold two or three acts into one `it` (`upload-failure.test.ts` precheck, `view-mode-storage.test.ts` throwing storage). Several queue tests put the setup act and the `waitFor` in one block without a zone separator. The plan's own bullet list groups these cases, so I am not blocking on it.

# Verification Evidence

Scope: the sprint is uncommitted, so `git diff devs...HEAD` holds only the stacked API commits. I reviewed the working tree (17 modified files, plus the new slice, page and tests).

Commands from SECTION 5, re-run by me:
- `cd apps/dashboard && npx tsc -p tsconfig.app.json --noEmit`: 9 errors in 6 files (`calendar.test.tsx`, `content.api.ts`, `quick-draft-widget.tsx`, `template-values.ts`, `entry-templates.api.ts`, `use-entry-templates.test.tsx`). None of those files is in this diff; zero errors in sprint files. The plan's root-level `npx tsc --noEmit` checks nothing (`files: []`), so I used the app config.
- `npx vitest run src/features/media-library src/lib/upload.test.ts src/pages/media-library.test.tsx src/config src/features/command-palette src/features/settings/lib src/locales src/test/cross-slice`: 64 files, 735 tests passed.
- `node scripts/check-design-tokens.mjs --format agent <all added/modified .tsx>`: no violations. `pnpm lint:design`: "0 violations in 0 of 697 files".
- `pnpm lint`: "ESLint: No issues found".
- `pnpm beech test --diff`: not re-run in full. I ran `packages/cli/src/test/sdk-parity.test.ts` alone: it fails (1 of 6). `packages/cli` is untouched by this diff and the cause is the media operations from earlier API sprints, so it is out of this sprint's scope but still blocks a green SECTION 5. The human should decide where it is fixed.
- `graphify update . --force`: not re-run; it does not affect the verdict.

Static audits:
- **VSA:** the slice imports only `@/features/shared` (grep for `@/features/`). Only `pages/media-library.tsx` and its test import `@/features/media-library`.
- **Out of scope:** `git status -- packages apps/api` is empty. `uploadFile` and `deleteUpload` are unchanged; `upload.ts` has no deleted lines.
- **Locales:** all `mediaLibrary.*` and `settings.activity.*` keys exist in all five files. The dynamic keys (type, sort, upload status and failure, empty states, activity ops) exist in `en`. `upload.status.failed` is absent, but it is never rendered because failed rows show the failure reason.
- **Building blocks:** T1 types, T2 keys and signatures, T3 location and tree helpers, T5 queue constants, `MenuGates.readMedia`, the route, the chunk and the drag type all match the plan. The one deviation is `MediaUploadError` declaring its fields explicitly (`erasableSyntaxOnly`), which is form only.
- **Invariants:** no D1 access, no hardcoded field names; bytes go browser → R2 via XHR PUT.
- **Test audit:** SPDX headers present in every test file. No `any`, fake timers, `.only`/`.skip` or snapshots. Placement is unit tier inside the owning slice. Mocks sit at the boundary (api module, `@/features/shared`, `sonner`, `react-i18next`).

Runtime verification: **not performed.**
- I started Docker Desktop and `pnpm beech dev`; the dashboard came up at `http://localhost:5173/admin/`.
- The local database is fresh, so the dashboard redirected to the first-run `/admin/setup` wizard. Completing it means creating an account and a password, which I must not do.
- I stopped the stack and closed the tab. The UI flows (grid and list, drag-and-drop, upload progress, move dialog) are verified only by the unit tests above.
- Before merge, a human should exercise upload into a folder, a drag-move, the folder-with-subfolders delete from finding 1, and the 403 state.

# Sprint Documentation
MediaLibraryDashboard ships the first dashboard surface for the media library: the lazy `/media-library` page and the "Media library" sidebar and command-palette entry, gated by global `media:read`.
- The page binds the browser to the URL (`folder`, `q`, `type`, `sort`, `order`). The browser itself is controlled and chrome-free so Sprint 6 can extend it and Sprint 7 can embed it.
- Files can be browsed as a grid or a list, searched, filtered by type, sorted and paged, with child folders listed before files.
- Folders can be created, renamed, moved and deleted. Files can be renamed and moved, singly or in bulk (at most `MEDIA_BULK_LIMIT`, never split), by menu, dialog or native drag-and-drop.
- Uploads go through the new `uploadMediaFile` in `lib/upload.ts`. It presigns, PUTs with XHR progress and confirms into the folder. The bounded queue runs three uploads at a time and refreshes the library once per drained batch.
- Media activity labels (move, rename, folder ops, bulk delete, forced) were added in the settings slice.
- Deviation: `MediaUploadError` declares its fields explicitly. Known limitations: no detail panel, delete or "used by" (Sprint 6); desktop drops only upload into the current folder; the dev multipart fallback is root-only; leaving the page aborts in-flight uploads.
- Open at review: folder delete stays enabled for folders with subfolders in the grid and list (finding 1); `sdk-parity.test.ts` fails on the earlier API sprints' media operations.
