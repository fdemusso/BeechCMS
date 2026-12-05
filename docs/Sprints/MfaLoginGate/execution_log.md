# Execution Log — Sprint 03 MfaLoginGate

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] Every verbatim building block in SECTION 4 exists with exactly that name, value and signature (DDL, `MfaAttemptLimit`, `reserveAttempt`, `MfaVerifyResult`, `MFA_VERIFY_ATTEMPT_LIMIT`, challenge constants + `ILoginChallengeService`, `SecurityEvent`, `emitSecurityEvent`, `SecondFactorResult`, `verifySecondFactor`, the limiter entries, `mfaVerifyRequestSchema`, `MFA_UNAVAILABLE`, the reset error constants, the catalog row, the testing exports).
- [x] With an active enrolment, `POST /auth/login` with the right password never sets a cookie, writes no refresh row and returns only the challenge.
- [x] `POST /auth/mfa/verify` returns 401 `Invalid credentials` for every failure: bad challenge, expired challenge, inactive user, wrong code, replayed code. Messages never name the failing element.
- [x] `getStatus` is never called on a wrong password.
- [x] A challenge is refused as a bearer token by `JoseTokenService.verify`, and an access token is refused as a challenge.
- [x] At most `MFA_VERIFY_ATTEMPT_LIMIT.maxAttempts` verifications per account per window across app instances. The reservation is one atomic UPDATE, and success clears it.
- [x] `mfaVerify` / `mfaVerifyAccount` are stricter than `login` / `loginAccount` (capacity and refill as specified).
- [x] A reset of an account with active MFA cannot complete without a valid code. A missing or wrong code consumes nothing, and success revokes all sessions.
- [x] A missing or invalid key gives 503 `mfa_unavailable` on verify and reset. Users without MFA sign in and reset as before.
- [x] Security entries never contain a code, secret, challenge, ciphertext or key, and no `console.*` line prints one.
- [x] No SQL on `user_mfa` outside `D1MfaEnrolmentRepository`, except the plan-sanctioned test seeding in `@beechcms/testing`. Neither slice imports the other. No new `ActivityAction` or `EntityType` member.
- [x] `factory.operations-parity.test.ts`, the four `factory.*.test.ts` suites and the auth flow suites pass without edits.
- [x] Dashboard: only the narrowing in `use-login-form.ts` and the two test files changed, and `tsc -b` passes.
- [x] All new and edited test files follow `_config/testing_conventions.md`.
- [x] Every command in SECTION 5 exits 0.

### Deviations from the plan (needed to make SECTION 5 exit 0)

- `apps/api/vitest.workers.config.ts`: added `src/auth/**/test/integration/**/*.test.ts` to `include`. Without it `mfa-login.integration.test.ts` ran in no tier (the unit config excludes `test/integration/**`).
- `apps/api/src/auth/auth.app.test.ts`: added unit cases for `/auth/mfa/verify` and the challenge branch of `/auth/login`. The plan said none, but the workerd integration tier has no V8 coverage, so `auth.app.ts` changed-line coverage was 33% (< 80%) and `pnpm beech test --diff` failed.
- `apps/api` `pnpm run build` was run once to refresh `dist/routes.d.ts` (git-ignored): the dashboard's `rpc` types read it, so `tsc -b` could not see the new login union before.

## SECTION 5 — VALIDATION

```
pnpm --filter @beechcms/core run build        -> tsc, exit 0
pnpm --filter @beechcms/core test             -> Test Files 80 passed (80), Tests 1500 passed (1500)
pnpm --filter @beechcms/testing run build     -> tsc, exit 0
cd apps/api && npx tsc --noEmit               -> TypeScript: No errors found
pnpm beech db:reset                           -> [bootstrap-d1] applying 0048_user_mfa_attempts.sql ... done. (20 applied) / Local database reset completed.
pnpm beech db:migrate                         -> Migrations applied successfully. (nothing new applied)
cd apps/dashboard && npx tsc -b               -> TypeScript: No errors found
pnpm beech test --diff                        -> PASS Tests: every selected test run passed.
                                                 PASS Coverage: all 21 changed file(s) meet the changed-line threshold. (exit 0)
                                                 unit 488, integration 809 (108 files), cli/client/dashboard tiers all passed
pnpm lint                                     -> Tasks: 20 successful, 20 total (exit 0)
graphify update .                             -> Rebuilt: 34140 nodes, 49656 edges, 3264 communities
```

Direct runs of the new integration suites (`vitest.workers.config.ts`):
- `mfa-login.integration.test.ts` — 16 passed
- `reset-password.integration.test.ts` — 15 passed (5 new in `with an active second factor`)
