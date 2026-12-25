# Execution log — MediaLibraryDashboard

Branch: `feature/media-library-dashboard`, stacked on `feature/media-usage-and-delete-api` (`devs` does not yet hold the media API this sprint calls). Nothing committed.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] Every building block in T1–T7 and T9 matches verbatim: types, signatures, props, constants, query keys, `MenuGates.readMedia`, the drag type, the route path. One deviation in form only: `MediaUploadError` declares its `stage`/`status`/`code` fields explicitly, because `erasableSyntaxOnly` forbids constructor parameter properties. The constructor signature and the readonly fields are as specified.
- [x] `uploadFile`, `deleteUpload` and their tests are byte-identical (`upload.ts`: +108/−0; `upload.test.ts`: only the import line changed, the rest is appended).
- [x] No file under `features/media-library` imports another feature slice except `@/features/shared`. No other slice imports `media-library`; only `src/pages/media-library.tsx` (and its test) does.
- [x] Bytes never pass through the Worker except on the dev-only multipart fallback (XHR PUT to the presigned URL).
- [x] Sidebar and command palette show Media library iff `media:read@*`, from the one menu builder (`readMedia` gate; palette test covers the global-only rule).
- [x] Without `media:upload` no upload control or drop zone exists. Without `media:organize` no menu, "New folder", "Move to…", drag source or drop target exists.
- [x] A move never sends more than `MEDIA_BULK_LIMIT` keys and is never split (disabled button with tooltip; drop refused with a toast).
- [x] Every visible string goes through `t()`, present in all five locales (`locales.test.ts`, `locale-keys.test.ts` green).
- [x] Design contract: one default `Button` per view; token check prints nothing; `pnpm lint:design` reports no violation.
- [x] Every new or changed test follows `testing_conventions.md` (SPDX header, four zones, named act, typed assertions, no timers).
- [x] No change under `packages/*`, `apps/api`, the media field, the rich text editor, the home widgets or the Settings storage section.
- [ ] Section 5 is green: see below. One failure outside this sprint.

## SECTION 5 — VALIDATION

```
npx tsc --noEmit                          -> "No errors found" (root tsconfig has files: [], so this checks nothing)
npx tsc -p tsconfig.app.json --noEmit     -> 0 errors in files of this sprint; 9 errors remain in files the sprint does not touch
                                             (calendar.test.tsx, content.api.ts, quick-draft-widget.tsx, template-values.ts,
                                              entry-templates.api.ts, use-entry-templates.test.tsx)
vitest src/features/media-library src/pages/media-library.test.tsx   -> 12 files, 78 tests passed
vitest src/lib/upload.test.ts                                        -> 13 tests passed
vitest src/config src/features/command-palette src/features/settings/lib src/locales src/test/cross-slice
                                                                     -> 51 files, 644 tests passed
node scripts/check-design-tokens.mjs --format agent <changed .tsx>   -> no output
pnpm lint:design                                                     -> no violation
pnpm lint                                                            -> 20/20 tasks successful
pnpm beech test --diff                                               -> FAIL (see below)
graphify update . --force                                            -> 35258 nodes, 52290 edges, 3323 communities
```

`pnpm beech test --diff` fails on one test outside this sprint: `packages/cli/src/test/sdk-parity.test.ts > every agent operation is an SDK method or a reasoned omission`. The operation catalog and the SDK map disagree on the media operations added by the earlier API sprints. Section 7 forbids touching `packages/*`. The same run flags `apps/api/.../media-library.handlers.ts` and `media-library.repository.d1.ts` as low on changed-line coverage: those are the stacked API commits, not this sprint.
