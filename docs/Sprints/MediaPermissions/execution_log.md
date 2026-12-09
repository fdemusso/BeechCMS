# Execution Log — MediaPermissions

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `PERMISSIONS` lists 14 entries ending with the five media permissions in T1 order; `@beechcms/core` stays zero-I/O and builds.
- [x] `0052_media_permissions.sql` applies on a fresh database and on one built from `0051`, twice without error; the CHECK rejects a name outside the 14.
- [x] After the migration, every role holding `content:read` / `content:create` / `content:update` / `content:delete` / `manage_users` also holds `media:read` / `media:upload` / `media:organize` / `media:delete` / `media:delete_any` respectively, and SuperAdmin holds all five.
- [x] The seven media rows resolve to the T3 requirements; no media route reads `content:*` any more.
- [x] `DELETE /api/upload/:key` and the orphan delete admit the owner or a `media:delete_any@*` holder; `manage_users` no longer appears in either handler.
- [x] `GET /api/upload/download-url/:key` has no owner check.
- [x] `SCOPE_GRANT_REQUIREMENTS` matches T5 and `factory.operations-parity.test.ts` passes.
- [x] `core/media-gallery` requires `media:read@*`.
- [x] The role editor shows a Media group with five checkboxes; unheld ones are disabled, exactly like the other groups.
- [x] Every new string exists in en, it, fr, es and de; the design token check reports nothing on the two edited components.
- [x] The import wizard gate reads `media:upload@*`.
- [x] Docs in T9 updated; nothing under `docs/api/` or `packages/mcp/resources/` edited by hand.
- [x] `pnpm beech test`, `tsc --noEmit` in the three packages and `pnpm lint` are green.

## SECTION 5 — VALIDATION

```
pnpm --filter @beechcms/core run build        -> tsc, no errors
tsc --noEmit (core, api, dashboard)           -> No errors found (x3)
pnpm beech db:reset                           -> [bootstrap-d1] applying 0052_media_permissions.sql; done (24 applied)
pnpm beech test --diff                        -> exit 0; core 119/119, dashboard 252/252, api unit+flow 432/432, api integration 972/972
vitest run factory.operations-parity + permission.middleware (apps/api)   -> 299 passed (19 files)
vitest run flow-rbac-upgrade, flow-rbac-projections, flow-oauth-resource-server -> 23 passed (3 files)
vitest run flow-media-assets (Docker/MinIO up)                            -> 43 passed
node scripts/check-design-tokens.mjs --format agent <role-form-dialog, import-wizard-dialog> -> no output
pnpm lint                                     -> ESLint: No issues found
graphify update .                             -> 34877 nodes, 51253 edges
```

Two tests outside the plan's list broke on the new gates and got the minimal arrangement change:
- `apps/api/src/features/stats/test/integration/stats-scope-isolation.integration.test.ts`: the global media-library reader holds `media:read`.
- `packages/core/src/dashboard-layout/dashboard-layout.test.ts`: the analyst holds `media:read`, so the gallery widget stays in its default layout.

Plan pointer fix: the wizard imports `usePermissions` from `@/features/shared/hooks/use-permissions`, so `import-wizard-dialog.test.tsx` mocks that path.

Branch: `feature/media-permissions`, stacked on `feature/media-usage-detection` (06b5e4e6 is not in `devs` yet and the plan's line pointers depend on it). Nothing committed.

## REWORK — review finding 1 (Rule 5.4)

- [x] `media-permissions.integration.test.ts`: every refusal now asserts the error code after the status. Gate refusals `'forbidden'` (matrix, upload, library x2), owner check `'Forbidden'`. Matrix compares `{ status, error }` per route with `attempts.map(() => ({ status: 403, error: 'forbidden' }))`.

```
vitest run --config vitest.workers.config.ts media-permissions.integration.test.ts -> 7 passed
tsc --noEmit (apps/api)                                                          -> No errors found
graphify update .                                                                -> see below
```
