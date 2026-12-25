# Verdict
PASS

# Findings

None. Review round 2: the only finding of round 1 (Rule 5.4, error identity not asserted in `media-permissions.integration.test.ts`) is fixed. Everything else was clean in round 1 and the code under review has not changed since, so it stands.

# Verification Evidence

Working tree is uncommitted on `feature/media-permissions` (stacked on `06b5e4e6`; `git diff devs...HEAD` is therefore empty of this work). I reviewed `git diff HEAD` plus the untracked files. Every command below was run by me, not taken from `execution_log.md`.

**Rework check (finding 1).** Read `apps/api/src/features/upload/test/integration/media-permissions.integration.test.ts` in full:
- The matrix test collects `{ status, error }` per route and compares it with `attempts.map(() => ({ status: 403, error: 'forbidden' }))`, then asserts the tracked row and the R2 object stay.
- The upload refusal, the media-library refusals (media:upload holder, seed-scoped holder) assert `error === 'forbidden'`.
- The owner-check refusal (`media:delete` holder, another user's file) asserts `error === 'Forbidden'`, row and object stay.
- A deleted `PROTECTED_ROUTES` row now yields `route_not_registered`, which no longer matches. The failure scenario of round 1 is closed.

**Section 5 validation, re-run:**
- `pnpm --filter @beechcms/core run build` → tsc, no errors.
- `npx tsc --noEmit` in `packages/core`, `apps/api`, `apps/dashboard` → "No errors found" x3.
- `pnpm beech db:reset` → "Local database reset completed."
- `pnpm beech test --diff` → integration tier 972 passed; final line `PASS Tests: every selected test run passed` and `PASS Coverage: all 16 changed file(s) meet the changed-line threshold`. 3 files NOT MEASURED (`delete.ts`, `trash.ts`, `seed-media-purge.ts`; MediaUsageDetection files, not this sprint's).
- `vitest run src/factory.operations-parity.test.ts src/middleware/permission.middleware.test.ts` (apps/api) → 2 files, 24 passed.
- `vitest run test/flow/flow-rbac-upgrade flow-rbac-projections flow-oauth-resource-server flow-media-assets` (apps/api, Docker/MinIO up) → 4 files, 66 passed.
- `vitest run --config vitest.workers.config.ts media-permissions.integration.test.ts` → 7 passed.
- `node scripts/check-design-tokens.mjs --format agent role-form-dialog.tsx import-wizard-dialog.tsx` → no output, exit 0.
- `pnpm lint` → "ESLint: No issues found".

**Carried over from round 1 (unchanged code, audited then):**
- Building blocks (T1 vocabulary order, T2 CHECK list and backfill statements, T3 seven route rows, T5 `SCOPE_GRANT_REQUIREMENTS`, T6 widget row, T8 group/metadata/label regex): verbatim.
- Decisions (`media:delete_any` stands alone via `anyGlobal`; no owner check on download; import wizard on `media:upload`; no seed-scoped refusal; no new route or error code): honoured.
- `grep manage_users` in `upload/index.ts` → 0 matches; in `settings.handler.ts` only the unrelated assignable-scopes docblock. Download handler has no owner check.
- Section 7 out-of-scope: untouched (no route added, `PermissionRoleGuard` logic unchanged, stats activity rows unchanged, `docs/api/**` and `packages/mcp/**` untouched).
- Invariants: no D1 access outside the migration, no Branch IDs, no cross-slice imports added.
- Test Audit §8: every new and modified test file passes; the Rule 5.4 violation is resolved.
- Locales: all five carry `groupMedia`, the five `rbac.permissions.media:*` labels and the reworded `presignPermissionWarning`.
- Two tests outside the plan list (`stats-scope-isolation.integration.test.ts`, `dashboard-layout.test.ts`) changed only their arrangement, forced by the new gates. Not deviations.

**Runtime verification:** no browser session; the user prefers to inspect UI changes themselves. Behaviour is covered at runtime level by the workerd integration tier and the forks flow tier, which drive the real middleware chain, real D1 and R2/MinIO for every re-gated route. The Media group and import warning are covered by RTL tests.

**Housekeeping for the human:** `stages/01_sprint_planning/output/MediaUsageDetection.md` shows as deleted and `docs/Sprints/MediaUsageDetection/` as untracked: the entry 1 archive, already done. Nothing is committed yet.

# Sprint Documentation

MediaPermissions (ROADMAP entry 2) makes media its own global-only permission surface. Five permissions join the closed vocabulary (`media:read`, `media:upload`, `media:organize`, `media:delete`, `media:delete_any`). Migration `0052_media_permissions.sql` rebuilds the `role_permissions` CHECK and backfills each role from the content permission it held (read→read, create→upload, update→organize, delete→delete, `manage_users`→delete any; SuperAdmin gets all five), so nobody lost access.
The seven media routes, the OAuth `media:read`/`media:write` scope mapping, the home media-gallery widget and the import wizard gate now read `media:*` at `*`. The role editor gained a Media group. Docs and the five locales follow.
Decisions: `media:delete_any` works on its own (gate is `anyGlobal('media:delete','media:delete_any')`); the download URL has no owner check, because every tracked file is already served by key; the import file stage needs `media:upload` since it shares `POST /api/upload/presign` with library uploads (the avatar and rich text uploads move with it).
Deviations from the plan: none in production code; two extra tests (`stats-scope-isolation`, `dashboard-layout`) needed an arrangement change for the new gates. Review round 1 found one test-quality defect (refusals asserted status only); fixed so every refusal also asserts the error code.
Known limitations: `media:organize` gates no route until entry 3; seed-scoped `media:*` assignments are representable but confer nothing; the gallery widget's delete buttons are not hidden (entry 6); the delete ownership rule is duplicated in two handlers until entry 4 replaces both.
