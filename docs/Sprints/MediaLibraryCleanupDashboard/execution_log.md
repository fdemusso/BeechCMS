# Execution log: MediaLibraryCleanupDashboard

## SECTION 6: Acceptance criteria

- [x] Building blocks match verbatim: `fetchMediaFileUsage`, `deleteMediaFiles`, the `usage` query key, `MediaLibraryLocation.unused`, `readInUseRefusal`, `readRefusedKeys`, `MediaDeleteAccess` and its three functions, and the props of `MediaUsageList`, `MediaDeleteDialog`, `MediaFileDetails`, `MediaSelectionBar` and the two new `MediaContentViewProps` members.
  - Exception: `MediaItemMenuProps` carries one extra optional member, `deleteLabel?: string`. The plan's props have no way to tell a file's "Delete…" from a folder's `common.action.delete`, and the plan requires both labels.
- [x] A type filter lists files of every folder. Listing and `unused` summary share `filterConditions`. A plain folder listing is unchanged.
- [x] No request sends a non-null `confirmUsage` that is not the `usageToken` of the latest 409 seen by that dialog.
- [x] No delete request is sent without an explicit click in the dialog. The `Delete` key only opens it.
- [x] No request carries more than `MEDIA_BULK_LIMIT` keys. Delete is never split.
- [x] Delete controls exist only for viewers holding `media:delete` or `media:delete_any`, and per file only where `canDeleteFile` allows.
- [x] A file name opens the panel. The panel never frames a PDF, and `/api/media/*` headers are unchanged.
- [x] Sources in unreadable seeds appear only as the hidden count. The dashboard never shows another user's name that the API did not send.
- [x] `MediaLibraryBrowserProps` and `pages/media-library.tsx` are unchanged.
- [x] Every visible string goes through `t()` and exists in all five locales (`locales.test.ts`, `locale-keys.test.ts` green).
- [x] Design contract: no default `Button` added; destructive only inside the dialog; status only with `StatusBadge`; token check and `pnpm lint:design` clean.
- [x] `features/media-library` imports no other slice except `@/features/shared`.
- [x] New or changed tests follow `testing_conventions.md` §8.
- [x] No change to routes, gates, catalog, script SDK, migrations, the settings slice, the home widgets or `lib/upload.ts`.
- [x] Section 5 green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

## SECTION 5: Validation

| Command | Result |
|---------|--------|
| `pnpm --filter @beechcms/core run build` | pass |
| `npx tsc --noEmit` (apps/api) | `TypeScript: No errors found` |
| `npx tsc -p tsconfig.app.json --noEmit` (apps/dashboard) | the 9 known errors in 6 files, no new error |
| `vitest run --config vitest.workers.config.ts …/media-library-files.integration.test.ts` (apps/api) | 22 passed (3 new) |
| `vitest run src/factory.csp.test.ts` (apps/api) | 3 passed (1 new) |
| `vitest run src/features/media-library src/pages/media-library.test.tsx src/locales` (apps/dashboard) | 19 files, 292 tests passed |
| `node scripts/check-design-tokens.mjs --format agent <13 changed .tsx>` | no output |
| `pnpm lint:design` | `0 violations in 0 of 704 files` |
| `pnpm lint` | 20 of 20 tasks successful |
| `pnpm docs:check` | `DOCUMENTATION FACT-CHECK PASSED` |
| `pnpm beech test --diff` | apps/api integration 123 files, 1049 tests passed; apps/dashboard 80 files, 779 tests passed; packages/cli fails only `sdk-parity` on `entrytemplates.*` (no `media.*` id in its diff) |
| `graphify update . --force` | rebuilt: 35314 nodes, 52468 edges |
