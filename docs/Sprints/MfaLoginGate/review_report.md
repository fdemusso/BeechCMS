# Verdict
PASS

# Findings

None blocking. The one finding of the first review pass (three `as any` casts added to `apps/dashboard/src/features/auth/test/unit/use-login-form.test.tsx`, `testing_conventions.md` §5.2 / §7.1) was fixed during review: the casts are now `as unknown as ChangeEvent<HTMLInputElement>` and `as unknown as FormEvent<HTMLFormElement>`. After the fix, `npx tsc -b` reports no errors, ESLint reports no issues, and the file's 8 tests pass. The sprint work was then committed as one commit on `feature/mfa-core-foundation`.

Non-blocking notes (no action required for PASS):
- `apps/api/src/auth/test/integration/mfa-login.integration.test.ts:198` asserts `{ error: 'Invalid credentials' }`, a message text (§5.4). `/auth/mfa/verify` 401 bodies carry no `code`, and the plan itself specifies the message as the contract, so I do not flag it.
- Two deviations from the plan, both justified and both recorded in `execution_log.md`. First, `apps/api/vitest.workers.config.ts` is edited although it is not in SECTION 3: without the new `include` glob `mfa-login.integration.test.ts` runs in no tier. Second, `auth.app.test.ts` gained about 150 lines of unit cases although SECTION 4 says "no new cases": the workerd tier has no V8 coverage, so the changed-line gate would fail at 33%. Both are plan gaps, not code defects, so this is not REWORK_PLAN. Stage 01 should list the vitest config and expect unit cases for auth-slice handlers next time.
- The sprint work was uncommitted when reviewed, so I reviewed `git diff HEAD` plus the untracked files. It is now committed (`feat(auth,core): gate login and password reset behind an active TOTP second factor`, 33 files).
- The full SECTION 5 run below predates the cast fix. After the fix I re-ran only `tsc -b`, ESLint and the one test file, not `pnpm beech test --diff`.

# Verification Evidence

Commands I re-ran myself (SECTION 5), observed results:
- `pnpm --filter @beechcms/core run build` → exit 0
- `pnpm --filter @beechcms/core test` → 80 files, 1500 tests passed
- `pnpm --filter @beechcms/testing run build` → exit 0
- `cd apps/api && npx tsc --noEmit` → exit 0
- `cd apps/dashboard && npx tsc -b` → exit 0
- `pnpm beech db:reset` → `0048` applied (20 applied), exit 0
- `pnpm beech db:migrate` → 0 applied, exit 0
- `pnpm beech test --diff` → exit 0. "PASS Tests: every selected test run passed" and "PASS Coverage: all 21 changed file(s) meet the changed-line threshold". Unit api 488 passed, integration 109 files / 825 tests passed (includes `mfa-login.integration.test.ts` and the reset suite), and the flow, factory and operations-parity suites passed unedited.
- `pnpm lint` → 20/20 tasks successful, exit 0
- `graphify update .` not re-run (it only refreshes the graph and does not gate the verdict).

Audits done by reading the diff (`git diff HEAD` + untracked files):
- **Building blocks:** migration DDL, `MfaAttemptLimit`, `reserveAttempt` signature and doc, `MfaVerifyResult` with `'locked'`, `MFA_VERIFY_ATTEMPT_LIMIT` (5 / 900), the challenge constants and `ILoginChallengeService`, `SecurityEvent` and the three mapping rows, `SecondFactorResult` and `verifySecondFactor`, both limiter entries and their registry entries, `mfaVerifyRequestSchema` and `MFA_CHALLENGE_MAX_LENGTH`, `MFA_UNAVAILABLE`, the three reset error constants, the catalog row, the testing exports and `TEST_MFA_SECRET`: all match the plan verbatim.
- **Decisions and behaviour:**
  - `reserveAttempt` is one atomic UPDATE, with a parallel-reservation test.
  - `consumeStep` clears the window in the same UPDATE.
  - `getStatus` runs only after the bcrypt match. `auth.app.test.ts` asserts it is not called on a wrong password.
  - The challenge has no `sub`, an HKDF-derived key and its own `typ`. Tests prove both directions are refused.
  - Reset judges the code before bcrypt, and a missing or wrong code leaves the token unconsumed. Reset uses `emitSecurityEvent` instead of the old `logActivity` only when MFA is active.
  - `console.error` prints only `error.name`.
- **Invariants:**
  - `user_mfa` SQL appears only in `d1-mfa-enrolment.repository.ts`, plus tests and the plan-sanctioned seed in `@beechcms/testing`.
  - Grep finds no import between `src/auth` and `features/password-reset`, in either direction.
  - No new `ActivityAction` or `EntityType` member.
  - Nothing from SECTION 7 is touched. The dashboard change is only the `'mfaRequired' in data` narrowing plus two tests.
- **Test audit (§8):**
  - Tiers and placement are correct. SPDX headers are present on all 13 files.
  - There is no `.skip`, `.only`, fake timers or randomness, and no `Date.now()` in new fixtures.
  - The integration suites use the harness and real D1, with persisted state asserted on every rejection.
  - The sole `MUST` violation is finding 1.
- **Runtime verification:** I did not start a live `pnpm beech dev` stack. No enrolment endpoint exists until sprint 04, so a live check would need hand-seeded SQL against the dev D1 plus Docker. The runtime evidence is the workerd integration tier: the real middleware chain and real D1, driven over HTTP. It covers two-phase login (no cookie, no refresh row), replay, drift, expiry, the cross-isolate window via a second `createBeechApp`, 503 with an empty key, and the reset flow.

# Sprint Documentation

Sprint 03 MfaLoginGate gates sign-in and password reset behind an active TOTP enrolment. `POST /auth/login` for an account with an active enrolment now answers `200 { mfaRequired, challenge, expiresIn: '5m' }`, with no cookie, no refresh row and no `login` entry. `POST /auth/mfa/verify` takes the challenge plus a fresh code and opens the session. Every failure there is the generic 401, except 429 for rate limits and 503 `mfa_unavailable` for a missing or invalid key. `POST /auth/reset-password` requires `mfaCode` when the account has an active enrolment. A missing or wrong code (400 `mfa_required` / `mfa_invalid`) consumes neither the token nor any session.

Key decisions:
- The challenge is a stateless HS256 JWT. Its key is HKDF-derived from `JWT_SECRET` under its own label and it carries no `sub`, so it cannot pass as an access token and an access token cannot pass as a challenge.
- The brute-force bound shared across isolates is a fixed window on `user_mfa` (`attempt_count`, `attempt_window_started_at`; migration 0048). It allows 5 attempts per 900 s, is reserved atomically in one UPDATE before verifying, and is cleared on success. The local token-bucket limiters `mfaVerify` and `mfaVerifyAccount` are the cheap first line.
- Failures reuse existing activity actions (`login_failed` / `security_alert` with `reason: 'wrong-code'`) through the single `emitSecurityEvent` choke point, so the dashboard and the database need no changes.
- The shared logic lives in `shared/services/second-factor` and `shared/services/security-events`, so neither slice imports the other.

Deviations from the plan: `vitest.workers.config.ts` gained the `src/auth/**/test/integration` glob, and `auth.app.test.ts` gained unit cases for the MFA paths so the changed-line coverage gate passes.

Known limitations: someone who knows the password can hold the account in the 15-minute lock window (accepted by the plan; documented in sprint 06). A `429` from the window outlives the 5-minute challenge, so the client must restart from the password step. The dashboard shows a generic error for a challenge response until sprint 05 builds the code step. Enrolment endpoints arrive in sprint 04.
