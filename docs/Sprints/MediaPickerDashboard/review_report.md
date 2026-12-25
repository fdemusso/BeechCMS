# Verdict
PASS

# Findings
No blocking findings. Three notes for the human gate (none blocks the merge):

1. `apps/api/src/features/media-library/media-library.handlers.ts:181` — `lookupFilesHandler` omits the plan's `: Promise<Response>` annotation. This is a plan defect, not a code defect. No other handler in the file annotates a return type, and the plan's own T5 relies on `rpc.api["media-library"].files.lookup.$post` being typed through `AppType`. The parameter signature is verbatim. No rework needed. The next plan should not prescribe a return annotation on a Hono handler.
2. `packages/core/src/operations/catalog.test.ts` — the guard "mutating agent operations need a write scope" now lists `media.lookup` next to `seeds.plan` and `intents.reject`. The plan adds a POST row gated by `media:read`, which the guard refused. The change follows the `seeds.plan` precedent and is accepted.
3. The working tree holds changes that are not part of this sprint: `docs/.vitepress/config.mts`, the untracked `docs/manage/data-handling.md` and `docs/reference/threat-map.md`. They are dated 2026-12-11, before the sprint, and the plan does not list them. They should not go into the sprint commit.

Runtime verification was not performed: no `pnpm beech dev` and no browser. The user's standing rule is "the user looks at UI changes themselves; only tsc/eslint unless asked". The UI behaviour is covered by the dashboard test tier (758 tests) and by the API integration tier. The human should open the picker on one image field and one list field before merging.

# Verification Evidence
Independent re-run of SECTION 5. The branch diff against `devs` holds the whole media series, so I reviewed the sprint itself as the uncommitted working tree against `HEAD` (51 modified files and 11 new ones).

| Command | Observed |
|---|---|
| `pnpm --filter @beechcms/core run build` | `tsc` exit 0 |
| core `vitest run src/media/media-library.test.ts src/operations` | JSON report: 5 files, 49/49 passed |
| cli `vitest run src/test/sdk-parity.test.ts` | 1 failed (`every agent operation is an SDK method or a reasoned omission`). `media.lookup` is in the catalog and in `SDK_OPERATIONS`; every media id is covered. The failing set difference is the known `entrytemplates.*` gap (a parity-test diff, not re-derived id by id) |
| api `tsc --noEmit` | no errors |
| api `vitest run src/middleware/permission.middleware.test.ts src/factory.operations-parity.test.ts` | exit 0, 26/26 passed |
| api `vitest run --config vitest.workers.config.ts src/features/media-library/test/integration src/features/upload` | 14 files, 138/138 passed |
| dashboard `tsc -p tsconfig.app.json --noEmit` | 9 errors in exactly the 6 known files (`calendar.test.tsx`, `content.api.ts`, `quick-draft-widget.tsx`, `template-values.ts`, `entry-templates.api.ts` ×2, `use-entry-templates.test.tsx` ×3). None in `components/fields`, `lib`, `features/media-library`, `App.tsx` or `locales` |
| dashboard `vitest run` (plan file set) | exit 0, 66 files, 758/758 passed |
| `node scripts/check-design-tokens.mjs --format agent <changed .tsx>` | exit 0, no output |
| `pnpm lint:design` | "0 violations in 0 of 709 files" |
| `pnpm lint` | exit 0, "20 successful, 20 total" |
| `pnpm docs:check` | "DOCUMENTATION FACT-CHECK PASSED" |
| `pnpm lint:tests` | "test placement — OK" |
| `pnpm --filter @beechcms/dashboard build` | ok. `mediaLibrary.picker` appears only in `dist/admin/assets/media-library-_zyTszFY.js` (76.6K). The entry chunk `index-BMAsTeHM.js` has 0 matches |

Not re-run: `pnpm beech test --diff`. The executor reports a harness problem in its dashboard tier. The dashboard tests ran directly, as shown above.

Invariant audit:
- `grep "@/features/" apps/dashboard/src/components` (non-test): no file.
- Imports from `features/media-library` into other slices, apart from `@/features/shared`: none.
- No D1 access outside the repository. The two new conditions are in `D1MediaLibraryRepository.filterConditions`, and the lookup reuses `getFiles`.
- No migration, and nothing from SECTION 7 was touched. `/api/upload/*`, `deleteMediaFiles`, the display renderer, the home widgets and `DISABLED_WIDGET_TYPES` are unchanged in the diff.

Plan conformance:
- **Building blocks.** I checked these in the diff against the plan text, and they match verbatim:
  - `mediaLibraryTypeForAccept`, `lookupMediaFilesInputSchema`, `MediaFilesLookupResponse`
  - `MediaLibraryQuery`, `MediaLibraryFilter`
  - the exported `MAX_ASSET_LIST_ITEMS`
  - the `media.lookup` row and the `media.list` summary
  - the permission row and its comment
  - the SDK entry and the `MediaNamespace.lookup` signature
  - `fileInputAccept`, `isImageFileUrl`
  - `MediaLibraryConstraint`, `MediaPickedFile`, `constraintTypes`
  - `MediaUploadQueueOptions`, `MediaLibraryPickMode`, `usePickSelection`
  - the two toolbar props
  - Checked in code, not as a diff: `MediaPickerProps`, the two `FieldsContextType` members. They are in the changed files, but I did not diff them against the plan text.
- **Decisions.**
  - The picker is injected through the fields context slot and wired in `App.tsx`. It is lazy-loaded.
  - The listing narrows through `acceptType` and `maxSizeBytes`, kept out of the folder condition's trigger.
  - Lookup is a POST. It never answers 503, because `readUsage` returns null on a failed scan.
- **Behaviour.**
  - The picker opens on All files (`allFolders: true`).
  - Pick mode sets `organize` to false, returns no delete handler, renders no selection bar or details panel, hides the Unused toggle and the single-type filter, and handles Ctrl+A only in multiple mode.
  - `confirm()` calls lookup first. Missing keys are dropped with the gone toast, the dialog stays open and `onPick` is not called. A failed request shows an error toast and keeps the pick.
  - `onUploaded` runs only after a confirmed upload and only while mounted.
  - The field checks MIME type, then size, then uploads. It checks the link by extension for non-image fields, and previews non-images as a file chip.

Test audit (§8):
- New and changed tests have the SPDX header, the four zones, no `any`, no timers and no skips.
- The one regression-guard comment the plan required is on the `accept=image` in-folder test.
- Integration tests use the real harness, real D1 and the production key format. The scan-failure case uses a real wrong privacy key, not a mock.
- The two-act tests ("empty or over-limit", "403 and 200") are the combined cases the plan itself names, so I left them as they are.

Acceptance criteria (SECTION 6): all 18 items hold by the evidence above. Items I could not check at runtime (visual behaviour of the picker) are covered only by tests; see the runtime note under Findings.

# Sprint Documentation
- Shipped: "Choose from library" on every `file` field for viewers holding `media:read@*`. The picker is the library browser embedded in a dialog. It opens on All files and lists only files of the field's kind and size, with the folder tree to browse. It uploads for `media:upload@*` holders and picks the uploaded file. It checks every chosen file still exists before returning URLs. A single field replaces its value, and a list field appends without duplicates, up to 100 items.
- API: `GET /api/media-library/files` gained `accept` (image, document or any) and `maxBytes`. They narrow a listing inside its scope and, unlike `type`, never span every folder. `POST /api/media-library/files/lookup` (`media:read@*`, SDK and MCP `media.lookup`) returns found files in request order plus `missingKeys`, and never answers 503.
- Field: `MediaEdit` now honours `fileOptions.accept` in previews (a file chip for non-images), uploads and links, and refuses uploads above `maxSize`. Image fields behave as before.
- Key decisions: the picker reaches the field only through `FieldsContextType` (`MediaPicker`, `useCanBrowseMedia`), so `components/` imports no feature. `MAX_ASSET_LIST_ITEMS` is now exported from core.
- Deviations: `lookupFilesHandler` has no `: Promise<Response>` annotation, because it would type the Hono RPC route as `never`. The catalog write-scope guard lists `media.lookup` as a read POST.
- Known limits: the field's own upload still goes to the library root through `uploadFile` and has no progress. Size is enforced by the listing filter and the upload prechecks, not on save, which matches the "declared size" semantics. `sdk-parity` still fails on the `entrytemplates.*` ids, and the dashboard has 9 known type errors in 6 files, both unrelated to this sprint. This was the last roadmap entry.

## Handoff (Human Gate)
PASS on the final sprint of the media series. The human merges, then runs `pnpm pipeline reset`. I have not run it.
