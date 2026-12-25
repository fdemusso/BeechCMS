# Execution log — EntryTemplateStorage (rework)

Branch: `feature/entry-template-storage` (from `devs`, nothing committed).
Deviation: catalog ids are `entrytemplates.*`, not `entryTemplates.*` (`catalog.test.ts` requires a lowercase domain). Logged in `stages/01_sprint_planning/output/rejections.md` as resolved; plan Task 7 amended.

## Rework — review findings

1. Purge test: second seed is the canonical `posts` (harness `seeds: [mediaSeed, ...CANONICAL_SEEDS]`); both templates created through `POST`; final assertion `['posts']`.
2. Two acts split: unknown-field is `it.each` (alias, `slug`); activity log is three tests (create, update, delete), one `activity_logs` row each.
3. 403 route-gate test asserts `error: 'forbidden'` (the gate emits `{ error }`, not a problem `type`).
4. Unit locale test split into two `it()`s.
5. `rejections.md` created; plan Task 7 ids amended to lowercase.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `entry_templates` exists after `pnpm beech db:migrate`; DDL matches Task 3.
- [x] `field_values` keys are always `br_XX`.
- [x] Confidential values stored as `{ enc }`; no plaintext in D1.
- [x] Confidential values only for `content:read` AND `content:create`; others get `concealed`, 403 on write, PATCH keeps ciphertext.
- [x] Restricted and unknown aliases refused with 422; nothing written.
- [x] Name trimmed 1–80, unique per seed case-insensitively (409); max 20 per seed (409).
- [x] Partial and empty templates accepted.
- [x] Five routes in `OPERATION_CATALOG`, `PROTECTED_ROUTES`, mounted before `contentCrudApp`; parity test passes unchanged.
- [x] No new OAuth scope or RBAC permission.
- [x] Create, update, delete log an `entry_template` activity entry.
- [x] Seed purge drop deletes the seed's templates in the same batch; soft delete untouched.
- [x] `packages/core/src/entry-templates/*` imports only core.
- [x] No cross-slice imports; no dashboard or MCP file changed.
- [x] Test files follow `testing_conventions.md`.
- [x] "Entry template" naming used throughout.
- [x] All Section 5 commands pass.

## VALIDATION (after rework)

- `packages/core`: `vitest run src/entry-templates src/operations`: 54 passed.
- `apps/api`: `npx tsc --noEmit`: no errors.
- `apps/api` workers config: `content-entry-templates` + `seed-media-purge` integration: 39 passed, 0 failed.
- `apps/api`: `factory.operations-parity.test.ts`: 7 passed.
- `pnpm lint`: no issues.
- `graphify update .`: run.
