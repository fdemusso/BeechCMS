
## 2026-12-16 — GroupFieldContract.md
- Task 9 points to `MEDIA_BEARING_BRANCH_TYPES` (`media-utils.ts:L17`): symbol does not exist anywhere in the repo.
- Real filters are two inline conditions: `apps/api/src/shared/utils/media-utils.ts:L131` (`file|json|repeater`, no `richtext`) and `apps/api/src/features/seeds/seed-media-purge.ts:L59` (same). The second file is not in SECTION 3.
- `d1-media-usage.repository.ts:L52` was not shown to depend on that constant; "usato da" coverage for `group` is unverified.
- Re-plan Task 9 against the inline filters (decide: extract a shared constant, or edit both), add `seed-media-purge.ts` (+ test) to DELIVERABLES, and re-check the "usato da" path.
- State left by executor: Tasks 1-8 core (types, composite-branch, seed-validation, schema-builders, serialize, ddl, policies, types-generator, flat-seed, seed-layout, define, manifest.types) already applied on branch `feature/group-field-contract`, `packages/core` tsc green; API/testing/dashboard/docs/tests not started.
