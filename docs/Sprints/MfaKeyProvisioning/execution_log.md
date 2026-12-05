# Execution Log — MfaKeyProvisioning

Note: `packages/cli/src/test/ensure-dev-vars-key.test.ts` carries the MIT header (documented exception to Rule 1.2: the package is MIT-licensed).

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `PRODUCTION_SECRETS` ends with `'MFA_ENCRYPTION_KEY'`. `buildDevVars` emits exactly one `MFA_ENCRYPTION_KEY=<64 hex>` after `PRIVACY_MASTER_KEY` in both branches, from its own `randomBytes(32)` call.
- [x] `create.mjs` prints `npx wrangler secret put MFA_ENCRYPTION_KEY` and the verbatim never-change line. `create.test.mjs` passes unedited.
- [x] `GeneratedDevVarsKey` and `GENERATED_ENCRYPTION_KEYS` exist in `key-model.ts` exactly as in Task 2. `MIGRATED_PRODUCTION_SECRETS` unchanged in value. `keys-migrate.ts` and `keys-migrate.test.ts` unchanged.
- [x] `ensureDevVarsKey` exported from `init.ts` with the exact signature, not re-exported from `index.ts`. `checkFiles` backfills every `GENERATED_ENCRYPTION_KEYS` entry. No private `ensurePrivacyMasterKey` remains in `init.ts`.
- [x] `orchestrator.ts` exports `ensurePrivacyMasterKey`, `ensureDevSecretKey`, `ensureMfaEncryptionKey`, all on one private `ensureDevVarsEntry`. `allocatePorts` calls the MFA one. `dev-secret-key.test.ts` passes unedited.
- [x] No writer overwrites a non-blank value, and no writer prints a key value.
- [x] The MFA comment line is byte-identical in `template.mjs`, `key-model.ts` and `orchestrator.ts`. The `PRIVACY_MASTER_KEY` and `BEECH_SECRET_KEY` comments are unchanged.
- [x] `MFA_ENCRYPTION_KEY` appears in `apps/api/wrangler.jsonc` only inside `//` comments (two lines). `apps/api/.dev.vars.example` has `MFA_ENCRYPTION_KEY=` empty.
- [x] No file changed under `packages/core`, `apps/api/src`, `apps/api/migrations`, `apps/dashboard`, `docs/`, or `CHANGELOG.md`.
- [x] New and edited test files follow `_config/testing_conventions.md`. No literal key values asserted.
- [x] Every command in Section 5 exits 0, and both smoke checks behave as described.

## SECTION 5 — VALIDATION

- `node --test scripts/lib/template.test.mjs scripts/lib/create.test.mjs` → pass 15, fail 0
- `pnpm --filter @beechcms/cli run build` → OK
- `pnpm --filter @beechcms/cli test` → 35 files, 258 tests passed
- `pnpm test:dev-cli` → 12 files, 80 tests passed
- `pnpm beech test --diff` → PASS (tests and changed-line coverage)
- `pnpm lint` → ESLint: No issues found
- `graphify update .` → graph updated
- Smoke 1 (`create.mjs smoke-app --yes --no-install`): `secret put MFA_ENCRYPTION_KEY` and never-change line printed; `git grep MFA_ENCRYPTION_KEY HEAD` finds nothing.
- Smoke 2 (blank value, `beech init`): prints `✓ MFA_ENCRYPTION_KEY — generated in .dev.vars`; second run prints nothing, `.dev.vars` byte-identical.
