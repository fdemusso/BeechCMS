# Sprint 03 — MfaLoginGate

Feature: optional TOTP second factor for the dashboard. Roadmap: `output/backlog/ROADMAP.md` (sprint 03 of 06). Sprint 01 (`docs/Sprints/MfaCoreFoundation/`) shipped `mfaService` on every request (absent → pending → active, replay guard via `consumeStep`). Sprint 02 (`docs/Sprints/MfaKeyProvisioning/`) put `MFA_ENCRYPTION_KEY` in every `.dev.vars` and in the production secrets list. Nothing calls `mfaService` over HTTP yet.

### Pre-Computation Analysis

**Graph refreshed** with `graphify update . --force` (34,067 nodes, 49,508 edges).

**a) God nodes found with the CLI**
- `authApp` (`apps/api/src/auth/auth.app.ts:289`): the widest fan-in in the change set. `graphify affected "authApp" --depth 2` returns `routes.ts`, `factory.ts`, `index.ts`, the four `factory.*.test.ts` parity suites and every `apps/api/test/flow/*.test.ts` suite (flow-admin-auth, flow-activity-trail, flow-oauth-authorization, …). Their logins use canonical users with no `user_mfa` row, so they are this sprint's regression guard and must pass untouched.
- `passwordResetApp` (`features/password-reset/index.ts:47`): same fan-in through `routes.ts`/`factory.ts`, plus `request.test.ts` and `reset.test.ts`.
- `checkDualKeyRateLimit()` (`shared/utils/dual-key-rate-limiter.ts:35`): called by `loginHandler()` and `requestPasswordReset()`. It is reused, not changed.
- `D1MfaEnrolmentRepository` (`shared/db/repositories/d1-mfa-enrolment.repository.ts:33`): consumers are `repository.middleware.ts`, `createBeechApp()`, its own test, `repository-privacy-middleware.test.ts`.
- `IMfaEnrolmentRepository` (`packages/core/src/auth/mfa/mfa-enrolment.repository.ts:17`): consumers are `MfaService`, `MfaServiceDependencies`, `mfa.service.test.ts`, the core barrel. The only implementations are the D1 class and the test fake at `mfa.service.test.ts:44`.
- `buildDefaultRegistry()` (`middleware/rate-limit.middleware.ts:31`): consumers are `rate-limit.middleware.test.ts` and `rotate-field.handler.test.ts`.
- `graphify path "authApp" "passwordResetApp"` → 2 hops, both only imported by `routes.ts`. No direct edge between the two slices today, and the plan adds none.

**b) Architectural boundaries affected**
- `@beechcms/core`: `auth/mfa/` (new `reserveAttempt` on the repository contract, `'locked'` on `MfaVerifyResult`, the attempt-limit constant), `auth/login-request.ts` (new `mfaVerifyRequestSchema`), `operations/catalog.ts` (one row).
- `apps/api`: migration `0048`, `D1MfaEnrolmentRepository`, the auth slice (`src/auth/`: two-phase login, `POST /auth/mfa/verify`, the challenge provider), the password-reset slice (`reset.ts`, schema), the rate-limiter registry, and two new shared services (`shared/services/second-factor/`, `shared/services/security-events/`).
- `@beechcms/testing`: MFA key in `TEST_ENV` plus an enrolment seeding helper used by two slices' integration suites.
- `apps/dashboard`: **type narrowing only** in `use-login-form.ts`, plus `rpc.test.ts`. The `/auth/login` body becomes a union, and without the narrowing `tsc -b` breaks. No UI (sprint 05).
- `docs/reference/auth-endpoints.md`: the HTTP contract of the three touched endpoints.

**c) `graphify affected` impact output**
- `affected "loginHandler"`, `".verifyCode()"`, `".consumeStep()"` → "No affected nodes found". These are private handlers and methods without resolved call edges. Checked by grep: `verifyCode` and `consumeStep` have no caller outside `mfa.service.ts` and the sprint 01 tests. `loginHandler` is only referenced by the `authApp` chain.
- `affected "resetPassword"` → "No unique node match" (the name is used in several places). Checked by grep: `features/password-reset/reset.ts:22`, imported only by `password-reset/index.ts:13`.
- `affected "RateLimiterName"` → only `rate-limit.middleware.test.ts`. Adding two union members breaks nothing. `Record<RateLimiterName, IRateLimiter>` forces both registry maps to list them (compile-time guard).
- `affected "IMfaEnrolmentRepository"` → `mfa.service.ts`, `mfa.service.test.ts`, barrel. A new required method breaks exactly the D1 class and the test fake, and both are edited here.
- `affected "MfaService"` / `"IMfaService"` → only `mfa.service.test.ts`. Widening `MfaVerifyResult` with `'locked'` has no HTTP consumer yet.
- **Not visible in the graph, found by grep:** the `/auth/login` success body is consumed by type in `apps/dashboard/src/features/auth/components/login-form/use-login-form.ts:102–103` (`data.token`) and pinned by `apps/dashboard/src/lib/rpc.test.ts:63` (`expectTypeOf(...).toEqualTypeOf<{ token; expiresIn }>()`). Both break when the body becomes a union, which is why Task 9 is in scope. `factory.operations-parity.test.ts` fails closed on any mounted route without an `OPERATION_CATALOG` row, which is why Task 8 is in scope. `auth.app.test.ts:39–54` and `reset.test.ts:17–37` build their context by hand without `mfaService`, so the handlers' new `getStatus` call needs a stub there.

### VETO Audit

- **Botanical invariant.** Only the structural `user_mfa` table changes. It has no Branch IDs and no `content_*` representation, as for sprint 01. All of its SQL stays in `D1MfaEnrolmentRepository`, and every slice reaches it through `context.get('mfaService')`. No handler issues D1 queries. **PASS.**
- **VSA.** The auth slice (`src/auth/`) and the password-reset slice (`features/password-reset/`) both need "verify a code under the MFA limiters and record the failure". That logic goes to `apps/api/src/shared/services/second-factor/` (rule 3: shared logic leaves the slices). Event mapping goes to `shared/services/security-events/`. Neither slice imports the other, and `graphify path` stays at the `routes.ts` hop. The challenge provider is used only by the auth slice, so it stays in `src/auth/providers/`. Shared test material (enrolment seeding) goes to `@beechcms/testing` (testing_conventions Rule 1.1). **PASS.**
- **Cloudflare purity.** HKDF and HMAC go through `crypto.subtle` and `jose` (already an api dependency, `jwt-token.service.ts:5`). The shared limiter state is D1, so there is no Durable Object, KV or new binding. A forward-only migration is registered through `migrations_dir` (`wrangler.jsonc:25`). **PASS.**
- **YAGNI and the decisions it forced.**
  - *Shared limiter (brief §4 known risk), decided:* the in-memory `loginAccount` bucket is per isolate, and a 6-digit space with ±1 step gives 3 winning codes per guess. Spread across isolates, the account bound disappears. **Decision:** a durable fixed-window attempt counter on `user_mfa`, enforced inside `MfaService.verifyCode`. *Why there:* every present and future caller (login, reset, and sprint 04's strong re-auth) gets the same bound with no extra wiring, and the row is already read on every verify. Rejected: a Cloudflare ratelimit binding (per-colo, needs new config in both wrangler files and the scaffolder) and a Durable Object (new infrastructure for one counter). The brief's token-bucket requirement is still met by two new local limiters that are stricter than login. They are the cheap first line, and the D1 window is the shared bound.
  - *Accepted trade-off:* someone who knows the password can keep the account in the 15-minute lock window. They already hold the first factor, which is exactly the case MFA exists for. The lock is visible in the activity log (`login_failed` / `wrong-code`), and sprint 06 documents it.
  - *No new `ActivityAction` members.* The taxonomy (`packages/core/src/observability/activity-logger.ts:16–25`) says an action names *what happened*, and `details` says the rest. A failed code at sign-in is a `login_failed` with `reason: 'wrong-code'`, which the dashboard already renders (`activity-presentation.ts:140–150`). The roadmap's `mfa_login_failed` / `password_reset_with_mfa` become emitter event **types** mapped onto existing actions, so there is zero dashboard or migration cost.
  - *No pub/sub registry for the extension point.* One `emitSecurityEvent` function is the single choke point, and a future consumer is one line there. A registry with no second subscriber is speculative.
  - *Challenge not bound to the password hash.* It lives 5 minutes, a fresh unused code is still required, and the user's `isActive` is re-read at verify. Binding adds a read and a claim for no real attacker gain.
  - *`docs/reference/auth-endpoints.md` is updated here.* It is the HTTP contract, and shipping a changed login body against a stale reference is a defect. The narrative docs, environments page and changelog stay in sprint 06.
- **Behaviour preserved.** For users without an active enrolment, login, refresh, logout and reset bodies, statuses, cookies and activity entries do not change. The flow suites and the existing reset integration tests are the guard.

**Verdict: approved, no VETO.**

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

The roadmap puts the login gate before the enrolment API (sprint 04) on purpose: an active enrolment must never exist while a correct password alone still yields a session (brief rule 3), or while a reset email still bypasses the second factor (rule 13). Shipping the gate first means that when sprint 04 makes `active` reachable over HTTP, every door that issues credentials already enforces it.

This sprint also has to settle two contracts that sprint 04 builds on. The first is the verification bound (`verifyCode` → `'locked'`), which strong re-auth reuses. The second is the security-event emitter, where `mfa_enabled` / `mfa_disabled` are added. Settling them later would mean reworking both slices twice.

VSA: each slice keeps its handlers. The only shared logic lives in `apps/api/src/shared/services/`, and the only storage change goes through `@beechcms/core`'s repository contract and its single D1 implementation. Nothing reads `user_mfa` outside `D1MfaEnrolmentRepository`.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Middleware order** (`apps/api/src/factory.ts:117–147`): `repositoryMiddleware` (sets `clock`, `mfaService`, repositories) → `seedRegistryMiddleware` → `storageMiddleware` → `queueMiddleware` → `authProvidersMiddleware` (sets `hashProvider`, `tokenService`) → `rateLimiterMiddleware` (sets `rateLimiters`, one registry per app instance, built lazily `:91–101`) → `observabilityMiddleware` → CORS. `/auth/*` is outside `apiProtected`, so no permission rows apply.

**Clock.** The harness `FixedClock` reaches `repositoryMiddleware` as `clock` (`factory.ts:132` → `repository.middleware.ts:123,157`), and `mfaService` is built with that clock (`:158–163`). In the integration tier, `context.get('clock')`, TOTP verification and challenge expiry all follow `harness.clock`.

**Auth slice** (`apps/api/src/auth/auth.app.ts`):
- `loginHandler` (`:126–187`): dual-key limit (`login` by IP, `loginAccount` by email) → `findByEmail` → bcrypt against the real hash or `DUMMY_PASSWORD_HASH` → on failure 401 `AUTH_ERRORS.INVALID_CREDENTIALS` and `login_failed` (real accounts only) → session issuance `:160–183` (access JWT, opaque refresh token hashed into `refresh_tokens`, `refresh_token` cookie, `login` activity).
- Helpers: `createRateLimitResponse` `:86–92`, `handleAuthError` `:103–108`, `rejectInvalidLogin` `:114–118` (a bad body still charges the IP limiter). Route chain `:289–292` (one chain so the types reach `AppType`).
- `AUTH_ERRORS` in `auth/constants.ts:6–14`.
- Access tokens: `JoseTokenService` (`auth/providers/jwt-token.service.ts`), HS256 over `JWT_SECRET`, optional iss/aud. `verify` returns null for any token without a non-empty `sub` (`:59–61`).

**MFA core** (`packages/core/src/auth/mfa/`): `MfaVerifyResult = 'ok' | 'invalid' | 'not-active'` (`mfa.service.ts:18`). `verifyCode` (`:94–105`) does find → decrypt (throws `MfaNotConfiguredError` / `MfaCiphertextError`, `mfa-secret-cipher.ts:14–30`) → `totp.verify` → `consumeStep`. `consumeStep` (`d1-mfa-enrolment.repository.ts:91–100`) is a strictly-increasing guarded UPDATE. `generateTotpCode(secret, step)` and `totpStepAt(unixSeconds)` are exported (`totp.ts:98,103`). `user_mfa` DDL: `migrations/0047_user_mfa.sql`.

**Password-reset slice:** `resetPassword` (`features/password-reset/reset.ts:22–109`) validates the token and password text → `findValidByHashWithEmail` (`:56`) → bcrypt hash (`:61`) → atomic `redeem` (`:64–72`, revokes **all** refresh tokens, `d1-password-reset-token.repository.ts:50–60`) → `logActivity` `update/user` with `op: 'password-reset'` (`:74–78`) → email via `waitUntil`. The route order is mail transport → `resetPassword` IP limiter → body (`index.ts:47–53`). The body type is `ResetPasswordRequest` (`password-reset.schema.ts:15–19`), checked only as "is a JSON object".

**Limiters** (`middleware/rate-limit.middleware.ts`): `login` is capacity 10 at 0.2/s (wrapped with `LOGIN_RATE_LIMITER`, fail-closed), `loginAccount` is capacity 5 at 0.1/s, local only. `RateLimiterName` is at `:11–24`, the local map at `:32–46` and the exposed map at `:62–76`.

**Activity log:** `logActivity(context, entry)` never throws (`shared/services/activity-log/log-activity.ts:50–59`). `requestOrigin(context)` gives ip, country, city and userAgent (`:33–44`). `activity_logs.action` has no CHECK constraint.

**Catalog:** `OPERATION_CATALOG` (`packages/core/src/operations/catalog.ts:92`) has auth rows at `:94–103`. `factory.operations-parity.test.ts` requires a 1:1 match with mounted routes.

**Testing:** `@beechcms/testing` `TEST_ENV` (`packages/testing/src/env.ts:15–24`) has no MFA key, so harness suites today get a fail-closed cipher. `createTestHarness` merges `options.env` over `TEST_ENV` (`harness.ts:63`). The existing reset suite drives `/auth/reset-password` through `harness.app.request(..., createExecutionContext())` (`reset-password.integration.test.ts:51–58`).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

API behaviour, core contract and storage, plus the minimum dashboard type fix. No new UI, no enrolment endpoints (sprint 04).

**Create**
- `apps/api/migrations/0048_user_mfa_attempts.sql`
- `apps/api/src/auth/providers/login-challenge.ts` + `login-challenge.test.ts`
- `apps/api/src/auth/test/integration/mfa-login.integration.test.ts`
- `apps/api/src/shared/services/security-events/emit-security-event.ts` + `emit-security-event.test.ts`
- `apps/api/src/shared/services/second-factor/verify-second-factor.ts` + `verify-second-factor.test.ts`
- `packages/testing/src/seeds/mfa.provision.ts`

**Edit**
- `packages/core/src/auth/mfa/mfa-enrolment.repository.ts`, `mfa.service.ts`, `mfa.service.test.ts`
- `packages/core/src/auth/login-request.ts`, `login-request.test.ts`
- `packages/core/src/operations/catalog.ts`
- `apps/api/src/shared/db/repositories/d1-mfa-enrolment.repository.ts`, `d1-mfa-enrolment.repository.test.ts`
- `apps/api/src/auth/auth.app.ts`, `auth/constants.ts`, `auth.app.test.ts`
- `apps/api/src/features/password-reset/reset.ts`, `password-reset.schema.ts`, `reset.test.ts`, `test/integration/reset-password.integration.test.ts`
- `apps/api/src/middleware/rate-limit.middleware.ts`, `rate-limit.middleware.test.ts`
- `packages/testing/src/env.ts`, `packages/testing/src/index.ts`
- `apps/dashboard/src/features/auth/components/login-form/use-login-form.ts`, `apps/dashboard/src/features/auth/test/unit/use-login-form.test.tsx`, `apps/dashboard/src/lib/rpc.test.ts`
- `docs/reference/auth-endpoints.md`

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Durable attempt window (migration + core contract + D1)

**Approach:** count every second-factor verification against an active enrolment in a fixed window stored on `user_mfa`, reserve the attempt atomically **before** verifying, and clear it on success. *Why:* this is the only bound shared across isolates, and reserving first means parallel requests cannot overshoot it.

Migration `apps/api/migrations/0048_user_mfa_attempts.sql`. Header comment in the style of `0047` (what the columns are, that the window is the cross-isolate brute-force bound, that deleting the row still clears everything). DDL verbatim:

```sql
ALTER TABLE user_mfa ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_mfa ADD COLUMN attempt_window_started_at INTEGER;
```

Core, `mfa-enrolment.repository.ts`, added verbatim:

```ts
export interface MfaAttemptLimit {
  maxAttempts: number
  windowSeconds: number
}

// inside IMfaEnrolmentRepository:
  /**
   * Counts one verification attempt against an ACTIVE enrolment and returns true, or returns false and
   * changes nothing when the current window already holds `limit.maxAttempts` attempts or the enrolment
   * is not active. A window that started `limit.windowSeconds` or more ago restarts at this attempt.
   */
  reserveAttempt(userId: string, nowSeconds: number, limit: MfaAttemptLimit): Promise<boolean>
```

Update the `consumeStep` doc comment: on success it also clears the attempt window. Its signature does not change. `MfaEnrolmentRecord` does not change (the service never reads the counters).

`D1MfaEnrolmentRepository.reserveAttempt`: **one** `UPDATE user_mfa` statement, so the check and the increment are atomic.
- Predicate: `user_id = ? AND status = 'active'` AND (the window is null, OR it started at or before `now - windowSeconds`, OR `attempt_count < maxAttempts`).
- SET: when the window is null or expired, `attempt_count = 1` and `attempt_window_started_at = now`. Otherwise `attempt_count = attempt_count + 1` and the window start is kept.
- Returns `changesOf(result) === 1` (reuse `changesOf`, `:28–30`).
- `consumeStep`: the existing guarded UPDATE also sets `attempt_count = 0, attempt_window_started_at = NULL` in the same statement. A replayed step (no row changed) leaves the counters as they are.
- Add both columns to the `MfaEnrolmentRow` type only if a query selects them. `findByUserId` does not, so it is left unchanged.

### Task 2 — `MfaService.verifyCode` enforces the window

Core, `mfa.service.ts`, verbatim:

```ts
export type MfaVerifyResult = 'ok' | 'invalid' | 'not-active' | 'locked'

/** Cross-isolate bound on second-factor guesses per account (brief §4 known risk). */
export const MFA_VERIFY_ATTEMPT_LIMIT: MfaAttemptLimit = { maxAttempts: 5, windowSeconds: 900 }
```

`verifyCode` order:
1. `findByUserId`. Not active → `'not-active'`, with no reservation.
2. `reserveAttempt(userId, clock.nowSeconds(), MFA_VERIFY_ATTEMPT_LIMIT)`. If false → `'locked'`, with no decrypt and no TOTP work.
3. decrypt, which may throw as today. The attempt stays counted.
4. `totp.verify`. Null → `'invalid'`.
5. `consumeStep`. False → `'invalid'`, otherwise `'ok'`.

The `IMfaService.verifyCode` doc gains: "`'locked'` when the account's attempt window is full; the caller answers 429". `confirmEnrolment` is **not** windowed: the pending secret was just shown to the session holder.

### Task 3 — Login challenge provider (`apps/api/src/auth/providers/login-challenge.ts`)

**Approach:** a stateless, signed, 5-minute token. It is reusable (brief §4) and signed with a key that is HKDF-derived from `JWT_SECRET` under its own label. *Why:* it needs no server state and no new secret, and key separation makes a challenge cryptographically useless as a bearer token, and the reverse.

Verbatim:

```ts
export const LOGIN_CHALLENGE_TTL_SECONDS = 300
/** JWT `typ` header; verify rejects any other. */
export const LOGIN_CHALLENGE_TYPE = 'beech-mfa-challenge+jwt'
/** HKDF `info`: domain-separates the challenge key from the access-token key. */
export const LOGIN_CHALLENGE_KEY_INFO = 'beech:mfa-login-challenge:v1'

export interface ILoginChallengeService {
  /** Proof that the password step passed for `userId`; grants nothing by itself. */
  issue(userId: string): Promise<string>
  /** The user id, or null on ANY failure (expired, tampered, foreign key, wrong type, malformed). Never throws. */
  verify(challenge: string): Promise<string | null>
}

export class JoseLoginChallengeService implements ILoginChallengeService {
  constructor(jwtSecret: string, clock: IClock)
}
```

Rules:
- The key is HKDF-SHA256 over the UTF-8 bytes of `jwtSecret`, with an empty salt and `info = LOGIN_CHALLENGE_KEY_INFO`, giving 256 bits. It is derived lazily once per instance and memoised (the promise memo style of the sprint 01 cipher).
- Issue: `SignJWT({ uid })`, header `{ alg: 'HS256', typ: LOGIN_CHALLENGE_TYPE }`, `iat` from the clock, `exp = iat + LOGIN_CHALLENGE_TTL_SECONDS`. **No `sub`, iss or aud.** No `sub` is the second wall: `JoseTokenService.verify` rejects it (`jwt-token.service.ts:59`). Copy the builder shape of `JoseTokenService.issue` (`:31–48`).
- Verify: `jwtVerify` with `algorithms: ['HS256']`, `typ: LOGIN_CHALLENGE_TYPE` and `currentDate` from the clock (copy `:50–66`). It accepts only a payload whose `uid` is a non-empty string and that has no `sub`. Any exception → null.
- Construct it per request in the auth slice from `context.env.JWT_SECRET` and `context.get('clock')`. It is not a context variable: only one slice uses it. The production dev-secret guard already runs in `authProvidersMiddleware` (`:23–27`).

### Task 4 — Security-event emitter (`apps/api/src/shared/services/security-events/emit-security-event.ts`)

**Approach:** one typed function that maps security events onto existing activity actions. *Why:* it is the single extension point the brief asks for (a later email consumer attaches here), and it reuses the log taxonomy the dashboard already renders.

Verbatim:

```ts
export type MfaVerifyFlow = 'login' | 'password-reset'

export type SecurityEvent =
  | { type: 'mfa_verify_failed'; actor: ActivityActor; flow: MfaVerifyFlow }
  | { type: 'password_reset_with_mfa'; actor: ActivityActor }

/**
 * Records a security event. The single attachment point for later consumers (security emails):
 * fire-and-forget, never throws, never receives a code, secret, challenge or key.
 */
export function emitSecurityEvent(context: Context<AppEnv>, event: SecurityEvent): void
```

Mapping (exact entries passed to `logActivity`, each with `entityId: actor.id` and `actor`):

| Event | action | entityType | details |
|---|---|---|---|
| `mfa_verify_failed`, flow `login` | `login_failed` | `auth` | `{ ...requestOrigin(context), reason: 'wrong-code' }` |
| `mfa_verify_failed`, flow `password-reset` | `security_alert` | `auth` | `{ ...requestOrigin(context), reason: 'wrong-code', op: 'password-reset' }` |
| `password_reset_with_mfa` | `update` | `user` | `{ op: 'password-reset', mfa: true, sessionsRevoked: true, ...requestOrigin(context) }` |

The third row is the existing reset entry (`reset.ts:74–78`) plus `mfa: true`, so a reset is logged once either way. Sprint 04 adds its own union members here.

### Task 5 — Shared second-factor check (`apps/api/src/shared/services/second-factor/verify-second-factor.ts`)

**Approach:** one function that both slices call. It applies the token-bucket limiters, calls `verifyCode`, maps errors and emits the failure event. *Why:* the login and reset slices need identical semantics, and VSA forbids either importing the other.

Verbatim:

```ts
export type SecondFactorResult =
  | { outcome: 'ok' }
  | { outcome: 'invalid' }
  | { outcome: 'rate-limited'; retryAfterSeconds: number }
  | { outcome: 'unavailable' }

export async function verifySecondFactor(
  context: Context<AppEnv>,
  actor: ActivityActor,
  code: string,
  flow: MfaVerifyFlow,
): Promise<SecondFactorResult>
```

Rules, in order:
1. `checkDualKeyRateLimit({ ipLimiter: getLimiter('mfaVerify'), accountLimiter: getLimiter('mfaVerifyAccount'), clientIp: getClientIp(context.req), accountKey: actor.id })`. Blocked → `rate-limited` with its `retryAfterSeconds`, and `verifyCode` is never called.
2. `mfaService.verifyCode(actor.id, code)`:
   - `'ok'` → `ok`.
   - `'invalid'` → `emitSecurityEvent({ type: 'mfa_verify_failed', actor, flow })` and then `invalid`.
   - `'not-active'` → `invalid` with no event (MFA was disabled between the steps).
   - `'locked'` → `rate-limited` with `retryAfterSeconds: MFA_VERIFY_ATTEMPT_LIMIT.windowSeconds` (an upper bound: the window start is not exposed, and over-stating the wait is safe) and no event, so a locked account cannot flood the log.
3. `MfaNotConfiguredError` or `MfaCiphertextError` (match with `instanceof`) → `unavailable`. Outside production, `console.error` the error **name** only. Any other error is rethrown to the slice's own 500 handling.

### Task 6 — Limiters (`middleware/rate-limit.middleware.ts`)

Add `| 'mfaVerify' | 'mfaVerifyAccount'` to `RateLimiterName` (`:11–24`). Local map entries, verbatim:

```ts
mfaVerify: new TokenBucketRateLimiter({ capacity: 5, refillRatePerSecond: 0.05 }), // IP burst: 5, 1 token/20s (login: 10, 1/5s)
mfaVerifyAccount: new TokenBucketRateLimiter({ capacity: 5, refillRatePerSecond: 1 / 60 }), // Per user id: 5, 1 token/60s (loginAccount: 5, 1/10s)
```

In the exposed map both are `localLimiters.<name>`, not wrapped with a binding. *Why:* no binding exists for them, and the cross-isolate bound is Task 1's window.

### Task 7 — Two-phase login and `POST /auth/mfa/verify` (`auth/auth.app.ts`)

Core schema, `packages/core/src/auth/login-request.ts`, verbatim (next to `loginRequestSchema`, `:19–28`):

```ts
/** Generous ceiling for a compact JWS; anything longer is not a challenge. */
export const MFA_CHALLENGE_MAX_LENGTH = 1024

/** Body of `POST /auth/mfa/verify`. */
export const mfaVerifyRequestSchema = z.object({
  challenge: z.string().min(1).max(MFA_CHALLENGE_MAX_LENGTH),
  code: z.string().regex(new RegExp(`^\\d{${TOTP_DIGITS}}$`)),
})

export type MfaVerifyRequest = z.input<typeof mfaVerifyRequestSchema>
```

`auth/constants.ts`, add verbatim: `MFA_UNAVAILABLE: 'Two-factor authentication is not available',`.

**Refactor first:** move the session issuance (`:160–183`) into a private `startSession(context, user, loginDetails)` that returns the 200 response. It covers the access token, refresh row, cookie, the `login` activity with `details: loginDetails` and `{ token, expiresIn: '15m' }`. The password path passes `requestOrigin(context)` and the MFA path passes `{ ...requestOrigin(context), mfa: true }`. Behaviour for the password path is byte-identical.

**`loginHandler` change:** after the existing failure branch (`:148–158`), call `mfaService.getStatus(user.id)`:
- not `'active'` → `startSession` (unchanged path).
- `'active'` → no cookie, no refresh row, no activity entry. Respond `200 { mfaRequired: true as const, challenge, expiresIn: '5m' }`, with the challenge from Task 3.

Timing rule: `getStatus` runs only after the password matched, so a wrong password costs the same for every account, MFA or not (brief §4). The 401 body for a wrong password does not change.

**`mfaVerifyHandler` (`POST /auth/mfa/verify`)**, every failure body is `AUTH_ERRORS.INVALID_CREDENTIALS` / 401 unless stated:
1. Body via `zodJson(mfaVerifyRequestSchema, rejectInvalidMfaVerify)`. The rejecter copies `rejectInvalidLogin` (`:114–118`) but charges `mfaVerify` → 429 or 400 `INVALID_REQUEST`.
2. `challenges.verify(challenge)`. Null → charge `mfaVerify` by IP (429 if blocked) → 401.
3. `userRepository.findById(userId)`. Missing or `!isActive` → charge `mfaVerify` by IP → 401.
4. `verifySecondFactor(context, actorOf(user), code, 'login')`:
   - `ok` → `startSession(..., mfa: true)`.
   - `invalid` → 401.
   - `rate-limited` → `createRateLimitResponse(context, retryAfterSeconds)`.
   - `unavailable` → 503 `{ error: AUTH_ERRORS.MFA_UNAVAILABLE, code: 'mfa_unavailable' }`.
5. Wrap the handler in the same try/catch → `handleAuthError(context, error, 'MFA verify')`.

The actor is `{ id, email, name: [name, surname].filter(Boolean).join(' ') || null }`, already built inline three times (`:154`, `:181`, `:274`). Extract a private `actorOf(user)` and use it at all four sites.

Contract notes for sprint 05: a 429 from `/auth/mfa/verify` means "go back to the password step" (the 15-minute window outlives the 5-minute challenge, brief §4). The challenge stays valid after a success and is useless without a fresh code (replay guard).

Append `.post('/auth/mfa/verify', zodJson(mfaVerifyRequestSchema, rejectInvalidMfaVerify), mfaVerifyHandler)` to the `authApp` chain right after `/auth/login` (`:290`).

### Task 8 — Catalog row (`packages/core/src/operations/catalog.ts`)

Insert after `auth.login` (`:94`), verbatim:

```ts
excluded('auth.mfaVerify', 'POST', '/auth/mfa/verify', 'SESSION', 'Complete sign-in with a two-factor code', DOCS_AUTH),
```

### Task 9 — Password reset requires the code (`features/password-reset/`)

- `password-reset.schema.ts`: add `mfaCode?: string` to `ResetPasswordRequest` (`:15–19`), with doc "required when the account has an active second factor". The schema stays `z.custom`: the handler judges every field (`:28–32`).
- `reset.ts`, slice-local constants, verbatim:

```ts
const MFA_REQUIRED_ERROR = { error: 'Two-factor code required', code: 'mfa_required' } as const
const MFA_INVALID_ERROR = { error: 'Invalid two-factor code', code: 'mfa_invalid' } as const
const MFA_UNAVAILABLE_ERROR = { error: 'Two-factor authentication is not available', code: 'mfa_unavailable' } as const
```

- Order: insert after the token lookup (`:56–59`) and **before** the bcrypt hash (`:61`), so a wrong code costs no hash.
  1. `getStatus(tokenRecord.userId)`. Not `'active'` → the current path, unchanged.
  2. `'active'` with `mfaCode` missing or not a non-empty string → 400 `MFA_REQUIRED_ERROR`. The token is not consumed, so the dashboard can re-submit with the code. This reveals MFA status only to someone already holding a valid reset link, who needs to know it in order to proceed.
  3. Otherwise `verifySecondFactor(context, { id: tokenRecord.userId, email: tokenRecord.email }, mfaCode, 'password-reset')`:
     - `invalid` → 400 `MFA_INVALID_ERROR`.
     - `rate-limited` → 429 `{ error: 'Too many requests' }` with `Retry-After` (copy `throttleReset`, `index.ts:25–33`).
     - `unavailable` → 503 `MFA_UNAVAILABLE_ERROR`.
     - `ok` → continue.
  4. Hash and redeem as today. All sessions are still revoked by `redeem`.
  5. Log: when the code was verified, `emitSecurityEvent({ type: 'password_reset_with_mfa', actor })` **instead of** the existing `logActivity`. Otherwise the existing call is unchanged. The email notification is unchanged.
- Status 400 (not 401) keeps the slice's convention and keeps the dashboard's 401 → refresh path out of a page that has no session.

### Task 10 — Test material in `@beechcms/testing`

- `env.ts`: `export const TEST_MFA_ENCRYPTION_KEY = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'` (the same value as `apps/api/test/fixtures.ts:15`). Add `MFA_ENCRYPTION_KEY: TEST_MFA_ENCRYPTION_KEY` to `TEST_ENV`. *Why:* every harness suite then gets a working cipher, and a key-missing test overrides it with `env: { MFA_ENCRYPTION_KEY: '' }`.
- `seeds/mfa.provision.ts`, verbatim signatures:

```ts
/** Fixed base32 secret (20 bytes). Never random: fixtures are deterministic (testing_conventions §7.7). */
export const TEST_MFA_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'

/** Inserts an ACTIVE `user_mfa` row for `userId`, sealed with TEST_MFA_ENCRYPTION_KEY, replacing any existing row. */
export function seedActiveMfaEnrolment(db: D1Database, userId: string): Promise<void>

/** The code for TEST_MFA_SECRET at `nowSeconds`, shifted by `stepOffset` 30-second steps. */
export function testTotpCode(nowSeconds: number, stepOffset?: number): Promise<string>
```

The row is sealed with `createMfaSecretCipher(TEST_MFA_ENCRYPTION_KEY).encrypt(TEST_MFA_SECRET, userId)`, with `last_used_step` NULL and `created_at`/`activated_at` taken from a parameter-free constant (no `Date.now()`). Codes come from `generateTotpCode` + `totpStepAt` from core. Direct SQL is allowed: `user_mfa` is structural and there is no enrolment route yet (Rule 3.8). Export all three plus `TEST_MFA_ENCRYPTION_KEY` from `index.ts` (`:12`).

### Task 11 — Dashboard compile fix only

- `use-login-form.ts:101–105`: after `response.json()`, narrow with `'mfaRequired' in data`. In that branch, call `setPasswordError('Login error. Please try again later.')` (the existing non-401 message, `:113`) and stop loading, with no token and no navigation. Add a one-line comment saying sprint 05 replaces this with the code step. The success branch is unchanged.
- `use-login-form.test.tsx`: widen `loginResponse` (`:29`) to accept the challenge body.
- `rpc.test.ts:63`: the expected type becomes `{ token: string; expiresIn: string } | { mfaRequired: true; challenge: string; expiresIn: string }`. The handler must emit exactly that union (the `as const` on `mfaRequired`).

### Task 12 — Reference docs (`docs/reference/auth-endpoints.md`)

- `POST /auth/login` (`:3–37`): add the 200 challenge row, and note that no cookie is set and no session exists in that case.
- New section `POST /auth/mfa/verify` after it: request body, the response table (200 as login, 400, 401 generic, 429 = restart from the password step, 503 `mfa_unavailable`), and both limiters plus the 5-per-15-minute account window.
- `POST /auth/reset-password` (`:129–160`): `mfaCode` in the request, and rows for 400 `mfa_required`/`mfa_invalid`, 429 and 503. Do not touch the stale "three sequential operations" prose beyond what this sprint changes.

### Tests

All files carry the BUSL header (Rule 1.2). Quotes are single in api/core/testing and double in dashboard.

**`packages/core/src/auth/mfa/mfa.service.test.ts`** (unit; fixture: existing fake repository `:44`, extended with a `reserveAttempt` that returns a per-test configurable boolean and records its arguments):
- `verifyCode` returns `'locked'` when `reserveAttempt` refuses, and a correct code is not accepted.
- `verifyCode` passes the user id, the clock's now and `MFA_VERIFY_ATTEMPT_LIMIT` to `reserveAttempt`.
- `verifyCode` returns `'not-active'` for a pending enrolment without reserving an attempt.
- The existing `'ok'` / `'invalid'` / replay tests still pass with `reserveAttempt` allowing.

**`apps/api/src/shared/db/repositories/d1-mfa-enrolment.repository.test.ts`** (unit, D1TestDatabase over real migrations, like its neighbours; add `attempt_count` and `attempt_window_started_at` to the test's row type):
- `reserveAttempt` accepts exactly `maxAttempts` attempts inside one window and refuses the next with the count unchanged (driven from an array of results).
- An attempt at `windowStart + windowSeconds` restarts the window at count 1 and the new start.
- `reserveAttempt` refuses a pending enrolment and an absent one, and changes no row.
- Parallel reservations (`Promise.all`, maxAttempts + 3 calls) succeed exactly `maxAttempts` times. Regression-guard comment: the limit must be enforced inside the single UPDATE, not by a read before it.
- `consumeStep` success resets `attempt_count` to 0 and the window to NULL.
- `consumeStep` of a replayed step leaves the counters as they were.

**`packages/core/src/auth/login-request.test.ts`** (unit), `describe('mfaVerifyRequestSchema')`:
- Accepts a 6-digit code with a non-empty challenge.
- Rejects, as a matrix: a 5-digit code, a 7-digit code, a code with a letter, an empty challenge, a challenge over `MFA_CHALLENGE_MAX_LENGTH`, a missing field, `null`.

**`apps/api/src/auth/providers/login-challenge.test.ts`** (unit; fixture `FixedClock` from `@beechcms/testing`, `TEST_JWT_SECRET`):
- An issued challenge verifies to its user id, and verifies again the same way (reusable).
- A challenge verified at exactly TTL seconds after issue is null, and at TTL − 1 still resolves.
- A challenge with one signature character changed is null.
- A challenge issued with another JWT secret is null.
- An access token from `JoseTokenService` over the same secret is refused as a challenge (null).
- A challenge is refused by `JoseTokenService.verify` over the same secret (null). Regression-guard comment: a challenge must never work as a bearer token.
- Malformed input (`''`, `'abc'`, `'a.b.c'`) is null and never throws (matrix).

**`apps/api/src/shared/services/security-events/emit-security-event.test.ts`** (unit; tiny Hono app whose middleware sets an in-memory `activityLogger` that records entries):
- `mfa_verify_failed` for `login` records `login_failed` / `auth` with `reason: 'wrong-code'` and the request ip.
- `mfa_verify_failed` for `password-reset` records `security_alert` / `auth` with `op: 'password-reset'`.
- `password_reset_with_mfa` records `update` / `user` with `op: 'password-reset'`, `mfa: true`, `sessionsRevoked: true`.

**`apps/api/src/shared/services/second-factor/verify-second-factor.test.ts`** (unit; Hono app with stubbed `rateLimiters`, `mfaService`, recording `activityLogger`):
- `'ok'` from `verifyCode` yields `ok` and records nothing.
- A blocked IP limiter yields `rate-limited` with its retry value, and `verifyCode` is not called.
- The account limiter is keyed by the user id.
- `'invalid'` yields `invalid` and records exactly one failure entry.
- `'not-active'` yields `invalid` and records nothing.
- `'locked'` yields `rate-limited` with `retryAfterSeconds` = `MFA_VERIFY_ATTEMPT_LIMIT.windowSeconds` and records nothing.
- `MfaNotConfiguredError` and `MfaCiphertextError` each yield `unavailable` (matrix).
- Any other error rejects the promise.

**`apps/api/src/middleware/rate-limit.middleware.test.ts`** (unit): add both names to `expectedLimiters` (`:58–67`), plus one test: `mfaVerify` and `mfaVerifyAccount` each refuse the sixth immediate request for one key.

**`apps/api/src/auth/auth.app.test.ts`** (unit): in `buildApp` (`:39–54`) set `mfaService` to `{ getStatus: vi.fn(async () => 'none') }`. No new cases: the MFA paths are proven against real D1 below.

**`apps/api/src/features/password-reset/reset.test.ts`** (unit): add the same `getStatus → 'none'` stub to `buildApp`. The existing test must pass unchanged.

**`apps/api/src/auth/test/integration/mfa-login.integration.test.ts`** (integration; harness per Rule 3.4; fixtures `CANONICAL_USERS.admin`, `seedActiveMfaEnrolment`, `testTotpCode(harness.clock.nowSeconds())`; `beforeEach` deletes `user_mfa` and `refresh_tokens` rows, as the neighbouring reset suite does for its tables, so no test inherits another's state). File docblock: covers the two-phase login against real D1; the dashboard step is sprint 05. Cases:
- `POST /auth/login`, user without MFA: 200 with `token`, a `refresh_token` cookie and one refresh row (regression guard for the unchanged path).
- `POST /auth/login`, active MFA: 200 `{ mfaRequired: true, challenge }`, no `Set-Cookie`, zero refresh rows, no `login` activity row.
- `POST /auth/login`, active MFA and wrong password: 401 `Invalid credentials`, with the same body as a user without MFA.
- `POST /auth/mfa/verify`, valid challenge and current code: 200 with token and cookie, one refresh row, a `login` activity row with `mfa: true`, and `last_used_step` set.
- The same code submitted twice with the same challenge: the second is 401 and still one refresh row (replay).
- A code one step behind the clock is accepted (drift through HTTP).
- A code two steps behind the clock is 401.
- A wrong code: 401, a `login_failed` row with `reason: 'wrong-code'` and no refresh row.
- A challenge after `harness.clock.advance(300_000)`: 401, and the code is not consumed (`last_used_step` still NULL).
- A tampered challenge and a body with a 5-digit code: 401 and 400 respectively (matrix on status).
- A challenge of a user deactivated after the password step: 401.
- Six wrong codes: the sixth is 429 with `Retry-After`.
- After five wrong codes, a request from a **fresh app instance** (a second `createBeechApp` with the same `authProviders`, so its in-memory limiters are empty, standing in for another isolate) with the **correct** code is still 429. Comment: this is the cross-isolate bound of `user_mfa.attempt_count`.
- Harness `env: { MFA_ENCRYPTION_KEY: '' }`: verify returns 503 `mfa_unavailable` and login of a user without MFA still returns 200.

**`apps/api/src/features/password-reset/test/integration/reset-password.integration.test.ts`** (integration; add a nested `describe('with an active second factor')` reusing the file's `issueResetToken`, `postResetPassword`, `storedPasswordHash`, `seedSessions`, `revokedSessionCount`; arrange with `seedActiveMfaEnrolment(harness.db, user.id)`):
- No `mfaCode`: 400 `mfa_required`, password hash unchanged, token unused, zero sessions revoked.
- A wrong `mfaCode`: 400 `mfa_invalid`, nothing changed, one `security_alert` row with `op: 'password-reset'`.
- The correct `mfaCode`: 200, new hash stored, token used, every seeded session revoked, one `update` row with `mfa: true`.
- After a 400 `mfa_required`, the same token with the correct code succeeds (the token was not consumed).
- A user without MFA ignores a stray `mfaCode` and succeeds (regression guard).

**`apps/dashboard/src/features/auth/test/unit/use-login-form.test.tsx`** (unit): one case. A challenge body sets the generic login error and calls neither `setToken` nor `navigate`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
pnpm --filter @beechcms/core run build
pnpm --filter @beechcms/core test
pnpm --filter @beechcms/testing run build
cd apps/api && npx tsc --noEmit
pnpm beech db:reset                 # 0048_user_mfa_attempts.sql applies
pnpm beech db:migrate               # second run: nothing to apply
cd apps/dashboard && npx tsc -b
pnpm beech test --diff              # all tiers incl. flow suites; changed-line coverage PASS
pnpm lint
graphify update .
```

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Every verbatim building block in SECTION 4 exists with exactly that name, value and signature (DDL, `MfaAttemptLimit`, `reserveAttempt`, `MfaVerifyResult`, `MFA_VERIFY_ATTEMPT_LIMIT`, challenge constants + `ILoginChallengeService`, `SecurityEvent`, `emitSecurityEvent`, `SecondFactorResult`, `verifySecondFactor`, the limiter entries, `mfaVerifyRequestSchema`, `MFA_UNAVAILABLE`, the reset error constants, the catalog row, the testing exports).
- [ ] With an active enrolment, `POST /auth/login` with the right password never sets a cookie, writes no refresh row and returns only the challenge.
- [ ] `POST /auth/mfa/verify` returns 401 `Invalid credentials` for every failure: bad challenge, expired challenge, inactive user, wrong code, replayed code. Messages never name the failing element.
- [ ] `getStatus` is never called on a wrong password.
- [ ] A challenge is refused as a bearer token by `JoseTokenService.verify`, and an access token is refused as a challenge.
- [ ] At most `MFA_VERIFY_ATTEMPT_LIMIT.maxAttempts` verifications per account per window across app instances. The reservation is one atomic UPDATE, and success clears it.
- [ ] `mfaVerify` / `mfaVerifyAccount` are stricter than `login` / `loginAccount` (capacity and refill as specified).
- [ ] A reset of an account with active MFA cannot complete without a valid code. A missing or wrong code consumes nothing, and success revokes all sessions.
- [ ] A missing or invalid key gives 503 `mfa_unavailable` on verify and reset. Users without MFA sign in and reset as before.
- [ ] Security entries never contain a code, secret, challenge, ciphertext or key, and no `console.*` line prints one.
- [ ] No SQL on `user_mfa` outside `D1MfaEnrolmentRepository`. Neither slice imports the other. No new `ActivityAction` or `EntityType` member.
- [ ] `factory.operations-parity.test.ts`, the four `factory.*.test.ts` suites and all `apps/api/test/flow/*` suites pass without edits.
- [ ] Dashboard: only the narrowing in `use-login-form.ts` and the two test files changed, and `tsc -b` passes.
- [ ] All new and edited test files follow `_config/testing_conventions.md` (one tier, four zones, one act, named result, status first, codes not messages, persisted state asserted, no fake timers, no randomness).
- [ ] Every command in SECTION 5 exits 0.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Enrolment, confirm, disable and status endpoints, strong re-authentication and the 5-minute confirmation window, the revocation rules for MFA changes, `mfa_enabled` / `mfa_disabled` events, and the `mfa_not_configured` error at enrolment → **ROADMAP 04 `MfaEnrolmentApi`**.
- Any dashboard UI: the code step on login, the Input OTP component, the reset-page code field, `NO_REFRESH_PATHS` gaining `/auth/mfa/verify`, the i18n label for `reason: 'wrong-code'`, and replacing the Task 11 placeholder → **ROADMAP 05 `MfaDashboard`**.
- `docs/manage/environments.md`, the MFA user page, the documented lockout trade-off, the lost-authenticator procedure and the changelog → **ROADMAP 06 `MfaDocs`**.
- A Cloudflare ratelimit binding or Durable Object for MFA limiters, any `wrangler.jsonc` or scaffolder change.
- Windowing `confirmEnrolment`, exposing the attempt counters, an admin unlock, recovery codes, remember-device.
- Binding the challenge to the password hash, single-use challenges, server-side challenge state.
- Routing the existing `login` / `login_failed` / `logout` entries through the emitter, or sending any notification.
- Editing `0047_user_mfa.sql` (migration rule: never edit an applied migration).
