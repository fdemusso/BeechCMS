# Execution log: MediaPickerDashboard

Branch: `feature/media-picker-dashboard`, stacked on `feature/media-storage-convergence`. `devs` holds none of the 14 media-series commits the plan builds on.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] Verbatim items match the plan: `mediaLibraryTypeForAccept`, `lookupMediaFilesInputSchema`, `MediaFilesLookupResponse`, `MediaLibraryQuery`, `MediaLibraryFilter`, `MAX_ASSET_LIST_ITEMS`, catalog rows, permission row, SDK signature, `fileInputAccept`, `isImageFileUrl`, `MediaPickerProps`, the two `FieldsContextType` members, `MediaLibraryConstraint`, `MediaPickedFile`, `constraintTypes`, `MediaUploadQueueOptions`, `MediaLibraryPickMode`, `usePickSelection`, the toolbar props. One deviation: `lookupFilesHandler` has no `: Promise<Response>` return annotation (see Deviations).
- [x] `accept` and `maxBytes` narrow a folder listing to that folder. Neither spans every folder. Cursor paging neither repeats nor skips (files integration tests).
- [x] `POST /api/media-library/files/lookup`: 200 with found files in request order and `missingKeys`; gated by `media:read@*`; never 503 (lookup integration tests).
- [x] No migration. No change to `/api/upload/*`, `deleteMediaFiles` or any other response shape.
- [x] `media:read@*` holders see "Choose from library" on every file field; others see no picker (`edit-media.test.tsx`).
- [x] The picker opens on All files and lists only files of the field's kind and at most `maxSize`; the tree browses folders.
- [x] No management in the picker: no menus, New folder, delete, Unused or details panel (browser pick-mode tests).
- [x] Single replaces the value with the library URL; list appends de-duplicated, never past 100 items.
- [x] A picked file deleted meanwhile is dropped from the pick with the gone toast and never written into the field (`media-picker-dialog.test.tsx`).
- [x] Upload in the picker: only for `media:upload@*`, refused per file outside the field, lands in the current folder, picks the uploaded file, Choose waits for uploads in flight.
- [x] The field honours `fileOptions.accept` in previews, uploads and links, and refuses uploads above `maxSize`. Image fields behave as before.
- [x] The library page behaves as before: existing browser, toolbar, queue and page tests pass unchanged apart from the fields-config literals.
- [x] `components/` imports no feature. The picker reaches the field only through `FieldsContextType`.
- [x] The media library code is not in the entry chunk: `mediaLibrary.picker.*` strings and the dialog live in `admin/assets/media-library-*.js`, absent from `index-*.js`.
- [x] Every new string goes through `t()` and exists in all five locales (`locales.test.ts`, `locale-keys.test.ts` green).
- [x] Design contract: one primary per view, no new colour, size or radius. Token check and `pnpm lint:design` clean (0 violations).
- [x] New and changed tests follow `testing_conventions.md`. The regression guard carries its comment.
- [x] SECTION 5 green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

## SECTION 5 — VALIDATION

| Command | Result |
|---|---|
| `pnpm --filter @beechcms/core run build` | ok |
| core `vitest run src/media/media-library.test.ts src/operations` | 5 files, 49 tests passed |
| cli `vitest run src/test/sdk-parity.test.ts` | 1 failed: only the known `entrytemplates.*` ids, no `media.*` |
| api `tsc --noEmit` | no errors |
| api `vitest run src/middleware/permission.middleware.test.ts src/factory.operations-parity.test.ts` | 2 files, 26 tests passed |
| api `vitest run --config vitest.workers.config.ts src/features/media-library/test/integration src/features/upload` | 14 files, 138 tests passed |
| dashboard `tsc -p tsconfig.app.json --noEmit` | the 9 known errors in the 6 known files, none in `components/fields`, `lib`, `features/media-library`, `App.tsx`, `locales` |
| dashboard `vitest run` (plan file set) | 66 files, 758 tests passed |
| `node scripts/check-design-tokens.mjs --format agent <changed .tsx>` | no output |
| `pnpm lint:design` | 0 violations in 709 files |
| `pnpm lint` | 20 of 20 tasks successful |
| `pnpm docs:check` | passed |
| `pnpm lint:tests` | OK |
| `pnpm beech test --diff` | core 22 files / 472 tests, api unit 34 / 543, api integration 124 / 1050 passed; cli fails only on the known `entrytemplates.*`. Dashboard tier reports "Tests Failed" with no vitest output; see Notes |
| `pnpm --filter @beechcms/dashboard build` | ok, library code in the lazy chunk only |
| `graphify update . --force` | run |

## Deviations (for review)

- `lookupFilesHandler` omits the plan's `: Promise<Response>` return annotation. With it, hono infers `output: {}` and `status: StatusCode`, so `rpc.api["media-library"].files.lookup.$post` types as `never` and the dashboard cannot call it. Parameter signature is verbatim.
- `packages/core/src/operations/catalog.test.ts`: the guard "mutating agent operations need a write scope" now lists `media.lookup` next to `seeds.plan` and `intents.reject`. The plan adds a `media:read` POST row, which that test refused.
- The six fields-config literals gained `useCanBrowseMedia` and `MediaPicker`. Two cast literals (`use-relation-identity`, `referenced-by-panel`) were updated for consistency, though `tsc` did not require it.
- `edit-media.test.tsx`: `renderField` also wraps `TooltipProvider`, which the two icon tooltips need. The plan's single "shows Choose from library only when…" test is two tests (shown, hidden). The ".pdf accepted, .png refused" test is two tests. The picker description test expects "Images up to 5.0 MB", the real `formatMediaBytes` output.
- Branched from the current media branch, not `devs`: `devs` lacks the 14 earlier media commits.
- `apps/api/dist` was rebuilt (git-ignored) so `AppType` carries the new route.

## Notes

- `pnpm beech test --diff`, dashboard tier: the harness prints "Tests Failed" for every file and no vitest output. The same related set run directly (`vitest related --run --coverage…`) passes: 100 files, 1003 tests, exit 0. A pre-existing `ECONNREFUSED 127.0.0.1:3000` unhandled-error noise (23 tests, none of mine) floods the output, which is the likely cause. Not verified against `devs`.
- Changed-line coverage for `media-library.handlers.ts` and `media-library.repository.d1.ts` shows LOW because the workerd tier has no V8 coverage. Those lines are exercised by the 138 integration tests.
