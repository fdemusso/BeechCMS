# Execution Log — Sprint 01 MfaCoreFoundation

Branch: `feature/mfa-core-foundation` (from `devs`, no commits).

## Acceptance Criteria

- [x] `packages/core/src/auth/mfa/` uses only `crypto.subtle` / `crypto.getRandomValues`: no `node:*` import and no new dependency in any `package.json`.
- [x] Every exported symbol, constant and signature in Section 4 exists with exactly the given name and type. `MfaNotConfiguredError.code === 'mfa_not_configured'`, `MfaCiphertextError.code === 'mfa_ciphertext_invalid'`.
- [x] RFC 6238 vectors pass. Drift is accepted at ±1 step and rejected at ±2.
- [x] A code is accepted at most once per user. Older steps are rejected after a newer one.
- [x] Ciphertexts are `v1:<iv>:<ct>`, authenticated against the user id. Unknown version, wrong user, wrong key and tampering all throw `MfaCiphertextError`.
- [x] A missing, blank or malformed `MFA_ENCRYPTION_KEY` never throws at request wiring. Only `startEnrolment`/decrypt paths throw `mfa_not_configured`. `getStatus` and `disable` work without a key.
- [x] `0047_user_mfa.sql` applies on `db:reset` and is a no-op on a second `db:migrate`. `ON DELETE CASCADE` from `users` is verified by test.
- [x] `activate` and `remove` revoke other sessions in the same `db.batch` as the state change, and revoke nothing when the state change does not apply.
- [x] No SQL against `user_mfa` outside `d1-mfa-enrolment.repository.ts`. No file under `apps/api/src/features/**` or `apps/dashboard/**` changed.
- [x] `privacy.service.ts` public behaviour is unchanged (existing `privacy.service.test.ts` / `privacy.repository.test.ts` green without edits). `common/base64.ts` is not exported from the barrel.
- [x] `context.get('mfaService')` is typed `IMfaService` and set on every request. `RepositoryOverrides.mfaService` is honoured.
- [x] No secret, code, ciphertext or key in any log line, error message or thrown error text.
- [x] All new test files follow `_config/testing_conventions.md` (header, naming, four zones, no fake timers, no randomness in fixtures).
- [x] Every command in Section 5 exits 0.

## Validation

```
pnpm --filter @beechcms/core run build        -> tsc, no errors
pnpm --filter @beechcms/core test             -> Test Files 80 passed (80), Tests 1497 passed (1497)
cd apps/api && npx tsc --noEmit               -> TypeScript: No errors found
vitest run d1-mfa-enrolment.repository.test   -> PASS (13) FAIL (0)
pnpm beech db:reset                           -> 0047_user_mfa.sql applied (19 applied)
pnpm beech db:migrate                         -> nothing to apply (0 applied)
pnpm beech test --diff                        -> Test Files 108 passed, Tests 804 passed; PASS
pnpm lint                                     -> ESLint: No issues found
graphify update .                             -> 34064 nodes, 49308 edges
```

## Deviations

- `mfa.service.test.ts`: the plan's single `it('passes the kept session hash through to activate and remove')` is two tests (one per method), because Rule 2.1 allows one act per `it()`.
- `mfa.service.test.ts`: `SequencedSecretTotpProvider` subclasses the real `WebCryptoTotpProvider` and only fixes `generateSecret`, so fixtures hold no randomness (verification stays real).
