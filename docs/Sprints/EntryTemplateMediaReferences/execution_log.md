# Execution Log — EntryTemplateMediaReferences

## Acceptance criteria
- [x] `IEntryTemplateRepository.listAllStoredValues` and `ISeedMediaPurgeRepository.unstageKey` exist with the Task 1 signatures and JSDoc; core adds no other export.
- [x] Storage report, unused-media and media-library treat plain template values as referenced (via `getReferencedMediaKeys`); orphan delete refuses with 409 `settings-storage-orphan-referenced`; no settings or stats handler changed.
- [x] Single purge, bulk purge and retention sweep skip template-held objects; other keys still deleted; a template read failure deletes nothing and never fails the purge.
- [x] Seed purge keeps a staged key held by another seed's template (`unstageKey`, no counter or `media_objects` change); `stagedCount === purgedCount` at `done`; the purged seed's own template key is deleted.
- [x] `unstageKey` is lease-guarded and idempotent (EXISTS-guarded decrement before the delete).
- [x] Sealed `{ enc }` values are never decrypted by the scan or the filter.
- [x] `deleteR2Objects`, `DELETE /api/upload/:key` and `CachedContentScanRepository` unchanged.
- [x] `withoutEntryTemplateMedia` lives in `apps/api/src/shared/storage/`; no feature imports another feature.
- [x] `RetentionSweepDependencies` and `SeedMediaPurgeDependencies` require `entryTemplateRepository`; all three `index.ts` sites pass it.
- [x] No route, RBAC, permission, scope, catalog, problem type, migration, table; no `apps/dashboard` or `packages/mcp` file changed.
- [x] Docs updated (internal-content, media-engine, seed-builder).
- [x] Tests follow `testing_conventions.md`.
- [ ] All Section 5 commands pass — see `pnpm beech test --diff` below.

## Validation
- `packages/core`: `pnpm run build` OK; `npx tsc --noEmit` — No errors found.
- `packages/testing`, `apps/api`, `apps/dashboard`: `npx tsc --noEmit` — No errors found.
- `apps/api` unit (7 files): 240 passed, 0 failed.
- `apps/api` workers (21 files): 216 passed, 0 failed.
- `pnpm lint`: ESLint: No issues found.
- `pnpm beech test --diff`: PASS Tests: every selected test run passed. FAIL Coverage: 3 / 25 files below threshold. The three are `handlers/entry-templates.ts`, `permission.middleware.ts` and `entry-template.repository.d1.ts` (workerd-only coverage, changed in Sprints 1–3 on this branch). This sprint's files: `d1-content-scan.repository.ts` 100%, `media-utils.ts` 100%, `seed-media-purge.ts` and the other handlers NOT MEASURED (workerd tier), covered by the integration suites above.
- `graphify update .`: 34726 nodes, 51004 edges, 3298 communities.
