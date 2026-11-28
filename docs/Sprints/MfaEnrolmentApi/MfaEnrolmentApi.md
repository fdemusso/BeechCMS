# Sprint 04 — MfaEnrolmentApi

Feature: optional TOTP second factor for the dashboard. Roadmap: `output/backlog/ROADMAP.md` (sprint 04 of 06). Shipped so far:
- Sprint 01 (`docs/Sprints/MfaCoreFoundation/`): `mfaService` (absent → pending → active), `startEnrolment` / `confirmEnrolment` / `disable`, and the atomic revocation of other sessions through `keepSessionTokenHash`.
- Sprint 02 (`docs/Sprints/MfaKeyProvisioning/`): `MFA_ENCRYPTION_KEY` provisioned everywhere.
- Sprint 03 (`docs/Sprints/MfaLoginGate/`): login and reset gated behind an active enrolment, `verifySecondFactor`, `emitSecurityEvent`, the durable 5-per-900 s attempt window.

Nothing can create an active enrolment over HTTP yet. This sprint adds that.

### Pre-Computation Analysis

**Graph refreshed** with `graphify update . --force` (34,101 nodes, 49,646 edges).

**a) God nodes found with the CLI**
- `settingsApp` (`features/settings/settings.handler.ts:104`): `graphify affected "settingsApp" --depth 2` returns `routes.ts`, `factory.ts`, `index.ts`, `settings.handler.test.ts`, the four `factory.*.test.ts` parity suites, `mfa-login.integration.test.ts` and every `apps/api/test/flow/*.test.ts` suite. Those suites call settings routes with harness tokens that carry no session. They are this sprint's regression guard and must pass untouched.
- `authApp` (`auth/auth.app.ts:355`): the same fan-in plus `auth.app.test.ts`. `startSession` and `refreshHandler` gain the `sid` claim.
- `D1SessionRepository` (`shared/db/repositories/d1-session.repository.ts:34`): consumers are `repository.middleware.ts`, `createBeechApp()`, `d1-session.repository.test.ts`, `d1-mfa-enrolment.repository.test.ts`, `repository-privacy-middleware.test.ts`.
- `emitSecurityEvent()` / `verifySecondFactor()`: consumers are `reset.ts` / `resetPassword()`, `auth.app.ts` / `mfaVerifyHandler()`, their own tests and `reset.test.ts`. Both gain union members only, so the existing callers compile unchanged.
- `graphify path "settingsApp" "authApp"` → 2 hops, both imported only by `routes.ts`. `graphify path "settingsApp" "verifySecondFactor"` → reaches it only through the shared `logActivity` / `emitSecurityEvent` services, never through the auth slice.

**b) Architectural boundaries affected**
- `@beechcms/core`:
  - `auth/token-service.ts`: `sid` on `JwtClaims`.
  - `auth/session.repository.ts`: `confirmedUntil`, `findActiveById`, `openConfirmationWindow`.
  - `auth/user.repository.ts`: `changePasswordAndRevokeSessions` gains `keepSessionTokenHash`.
  - `auth/login-request.ts`: the shared `totpCodeSchema`.
  - `operations/catalog.ts`: one exclusion reason and five rows.
- `apps/api`:
  - Migration `0049`.
  - `D1SessionRepository`, `D1UserRepository`.
  - The auth slice: the `sid` claim at login and refresh, and the window carried over at rotation.
  - The settings slice: the new `strong-reauth.ts` and `security.router.ts`, the password route, and the schemas.
  - The permission table.
  - The shared emitter, with three new event shapes.
- `@beechcms/testing`: `asUser(..., { sessionId })`.
- `apps/dashboard`: **no change.** The only typed consumer of a touched route is `settings.api.ts:27` (`changePassword` sends `{ currentPassword, newPassword }`), which still type-checks against the widened body.
- `docs/reference/auth-endpoints.md`: the HTTP contract of the new endpoints and of `PUT /api/settings/password`.

**c) `graphify affected` impact output**
- `affected "ISessionRepository"` and `"RefreshTokenRecord"` → "No affected nodes found", because the graph does not resolve type-only edges. Grep shows two places:
  - The only implementation is `D1SessionRepository`.
  - Every fake is cast `as unknown as ISessionRepository` (`auth.app.test.ts:53`, `settings.handler.test.ts:51`). New interface members therefore break no compile.
  - `d1-session.repository.test.ts:36` pins the INSERT bind list, and adding `confirmed_until` breaks it. That is a deliberate contract change, and Task 2 edits it.
- `affected "JwtClaims"` / `"changePasswordAndRevokeSessions"` → "No unique node match". Grep:
  - `JwtClaims` has an index signature (`token-service.ts:9`), so an optional `sid` breaks no reader. No test asserts an exact claim object.
  - `changePasswordAndRevokeSessions` has one caller, `settings.handler.ts:316`. It is mocked in `settings.handler.test.ts:46,538` and `invitations.public.test.ts:56` (`vi.fn<IUserRepository[...]>()`, which follows the new signature).
- `affected "refreshHandler"` → none (it is a private handler). It is reached only through the `authApp` chain.
- **Not visible in the graph, found by grep:**
  - The refresh cookie is scoped to `path: '/auth'` (`auth.app.ts:32,62`), so no `/api/settings/*` request carries it. The access token has no session claim (`auth.app.ts:139–144`). Today the settings slice therefore cannot name the current session, which sprint 01's `keepSessionTokenHash` needs (`MfaCoreFoundation.md:285–288`). This is why Task 1 exists.
  - Today `PUT /api/settings/password` revokes **every** session, the caller's included (`d1-user.repository.ts:141`). That breaks brief rule 12.
  - The dashboard's `apiFetch` refreshes and **replays** any 401 outside `/auth/login` and `/auth/refresh` (`apps/dashboard/src/lib/http/api-fetch.ts:27,74–87`). A wrong code answered with 401 would be verified twice and would spend two durable attempts. A 403 on a mutation has no global side effect (`lib/forbidden-refresh.ts` watches queries only).
  - `permission.middleware.ts:68` is a fail-closed allowlist, and `permission.middleware.test.ts:14` fails for any mounted `/api` route without a row. `factory.operations-parity.test.ts:42–50` requires a catalog row per route.

### VETO Audit

- **Botanical invariant.** Only structural tables change (`refresh_tokens` gains one column). Neither has Branch IDs or a `content_*` representation. The SQL lives only in `D1SessionRepository` and `D1UserRepository`, which slices reach through `context.get('sessionRepository' | 'userRepository' | 'mfaService')`. No handler issues a D1 query. **PASS.**
- **VSA.**
  - The brief (§2) gives the settings slice "enrolment, confirmation and disabling, and the confirmation window". All four consumers of strong re-auth (reauth, password change, confirm, disable) are in that slice, so `strong-reauth.ts` stays **slice-local** (`features/settings/`). The roadmap's "shared strong re-auth service" is corrected: shared code needs a second slice (ponytail rule 3), and moving the file later is a one-line import change.
  - The settings slice uses only shared services: `verifySecondFactor`, `emitSecurityEvent`, `logActivity`. The auth slice only copies the window column through `sessionRepository`.
  - Neither slice imports the other, and `graphify path` stays at the `routes.ts` hop.
  - **PASS.**
- **Cloudflare purity.** One forward-only `ALTER TABLE` in `migrations/` (no per-file registration, `wrangler.jsonc:25`). No new binding, KV or Durable Object. **PASS.**
- **YAGNI and the decisions it forced.**
  - *Session identity:* a `sid` claim, holding `refresh_tokens.id`, in dashboard access tokens. Rejected: widening the refresh cookie to `/` (the credential would be sent on every API call), and a per-user window (it survives the session's sign-out and any other session of the user could use it, which breaks brief §4 "bound to the user who earned it").
  - *Window state:* the column `refresh_tokens.confirmed_until`. It is only read through an **active** row, so sign-out, revocation, password reset and expiry close it with no extra code. Refresh rotation copies it to the new row; otherwise a refresh would cut a 5-minute window short. Rejected: a signed window token (lost at rotation, and the client would have to store it) and a new table (it would duplicate the lifecycle of `refresh_tokens`).
  - *403, not 401,* for every strong re-auth failure (the replay found in c). `PUT /api/settings/password`'s wrong-password 401 becomes 403 for the same reason. The body shape and `type: 'invalid-credentials'` stay, and `docs/reference/auth-endpoints.md` records the change.
  - *Confirm requires an open window.* Activation revokes every other session (brief rule 12). If a stolen 15-minute access token alone could activate an attacker's authenticator, it would sign the owner out of every device. Start is not gated, because a pending secret is useless (brief rule 2).
  - *Password change keeps the current session* (brief rule 12). This fixes today's revoke-all, using the same `(? IS NULL OR token_hash <> ?)` filter as `d1-mfa-enrolment.repository.ts:74`.
  - *No new limiter on the password half of strong re-auth.* The exposure is identical to today's `PUT /password`. The code half inherits `mfaVerify` / `mfaVerifyAccount` and the durable window through `verifySecondFactor(..., 'reauth')`.
  - *No log entry for opening the window.* It would only add noise. Failed codes are logged through the emitter, and enabling and disabling MFA are logged.
  - *A lost key also blocks disabling MFA.* Strong re-auth must verify the code. The developer procedure (deleting the `user_mfa` row) covers this, and sprint 06 documents it.
  - *Error vocabulary:* the settings slice answers with problem `type` keys (`settings.handler.ts:41–61,312`). The roadmap's `mfa_not_configured` is therefore `type: 'mfa-not-configured'`.
- **Behaviour preserved.** Callers without the `sid` claim (harness tokens, OAuth, tokens minted before the deploy) see no window, and their password change revokes every session as today. Sign-in, refresh and logout bodies and statuses do not change. OAuth tokens never reach the new routes: they are `excluded` in the catalog (`oauth-scope.middleware.ts:68`).

**Verdict: approved, no VETO.**

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprint 03 put the gate on every door that issues credentials. Only now is it safe to make `active` reachable over HTTP. Sprint 05 (dashboard) consumes the endpoints this sprint ships through `AppType`, so the HTTP contracts must exist first.

The sprint also settles the two pieces the brief calls reusable (§3, last story):
- **Strong re-authentication**: password, plus a code when MFA is active.
- **The 5-minute confirmation window**: fixed, tied to the session, and never satisfying the disabling of MFA.

Both need to know *which session* is calling. The refresh cookie never reaches `/api/*`, so the access token must carry the session id. That is a change in the auth slice, and it has to land together with its first consumer.

VSA: the settings slice owns every new handler and the window logic. The auth slice only stamps and carries session data through `sessionRepository`. Storage changes go through the `@beechcms/core` repository contracts and their single D1 implementations.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Middleware order** (`factory.ts:117–147`): `repositoryMiddleware` (sets `clock`, `mfaService`, repositories) → `seedRegistryMiddleware` → `storageMiddleware` → `queueMiddleware` → `authProvidersMiddleware` (sets `hashProvider`, `tokenService`) → `rateLimiterMiddleware` → `observabilityMiddleware` → CORS. Then `apiProtected` runs `authMiddleware({ acceptOAuth: true })` → `oauthScopeMiddleware()` → `permissionMiddleware()` → `agentIntentGate`, so `/api/settings/*` sees `jwtPayload` and an active account.

**`jwtPayload`** comes from one of three sources (`auth.middleware.ts:93–149`):
- a dashboard JWT: the verified claims, as issued;
- an OAuth token: `claimsFromUser`, with no `sid`;
- an intent replay: `claimsFromUser`, with no `sid`.

`JwtClaims` = `{ sub; email?; name?; surname?; [key: string]: unknown }` (`packages/core/src/auth/token-service.ts:4–10`). `JoseTokenService.issue` signs every claim except `sub` as payload, and `verify` returns the payload (`jwt-token.service.ts:31–66`). A new claim needs no service change.

**Sessions.**
- `startSession` (`auth.app.ts:138–163`) issues the access token, *then* saves the refresh row with `id: idGenerator.uuid()`.
- `refreshHandler` (`:261–320`) reads `findActiveByHash`, issues a new token, saves a new row (`:297–302`) and revokes the old one.
- `refresh_tokens(id, user_id, token_hash, expires_at, created_at, revoked_at)`: `migrations/0000_v040_base.sql:47–56`.
- `ISessionRepository` (`packages/core/src/auth/session.repository.ts:26–56`). `D1SessionRepository`: `rowToRecord` `:23–32`, INSERT `:40–45`, active-row SELECT `:47–59`, the `changes` read `:100–102`.

**Settings slice** (`features/settings/settings.handler.ts`):
- One Hono chain `:104–558`.
- Problem-style errors (`badRequest` `:41–43`, `invalid-credentials` `:312`).
- `PUT /password` `:299–320`: verify `currentPassword` → hash → `changePasswordAndRevokeSessions(userId, hash, now)` → `logActivity` `update/user op:'password'`.
- Schemas in `settings.schema.ts`: `requiredPassword` `:65`, `changePasswordRequestSchema` `:68–76`, `PASSWORDS_REQUIRED_MESSAGE` `:18`.
- Mounted at `/api/settings` by `routes.ts:65`.
- Permission rows `permission.middleware.ts:70–85`. Catalog rows `catalog.ts:127–141`, with exclusion reasons at `:26–39`.

**MFA surface** (`packages/core/src/auth/mfa/mfa.service.ts:39–53`):
- `getStatus` (no key needed).
- `startEnrolment(userId, accountName)` → `{ secret, otpauthUri } | 'already-active'`. It throws `MfaNotConfiguredError` before any write.
- `confirmEnrolment(userId, code, keepSessionTokenHash)` → `'activated' | 'invalid-code' | 'no-pending'`. It is not windowed and may throw `MfaNotConfiguredError` / `MfaCiphertextError`.
- `disable(userId, keepSessionTokenHash)` → `boolean`. It deletes a pending **or** active row and needs no key.
- `verifySecondFactor(context, actor, code, flow)` (`shared/services/second-factor/verify-second-factor.ts:23–59`) → `ok | invalid | rate-limited | unavailable`.
- `emitSecurityEvent` (`shared/services/security-events/emit-security-event.ts:10–44`).

**Testing.**
- `harness.asUser(user, { ttlSeconds })` issues a `FakeTokenService` token with `{ sub, email, name }` and creates no refresh row (`packages/testing/src/harness.ts:80–87`). `FakeTokenService.verify` returns the claims as issued.
- The settings integration suites seed `refresh_tokens` by SQL in `beforeEach` (`settings-password.integration.test.ts:35–43`).
- `@beechcms/testing` exports `seedActiveMfaEnrolment`, `testTotpCode`, `TEST_MFA_SECRET` and `TEST_MFA_ENCRYPTION_KEY` (in `TEST_ENV`). Core exports `generateTotpCode(secret, step)` and `totpStepAt(seconds)` (`totp.ts:98,103`).
- `vitest.workers.config.ts:17` already includes `src/features/**/test/integration` and `src/auth/**/test/integration`, so no config edit is needed.
- **Coverage lesson from sprint 03:** the workerd tier has no V8 coverage, so every changed handler line also needs a unit case.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

API, core contracts and storage only. No dashboard change, no UI.

**Create**
- `apps/api/migrations/0049_refresh_token_confirmation_window.sql`
- `apps/api/src/features/settings/strong-reauth.ts` + `strong-reauth.test.ts`
- `apps/api/src/features/settings/security.router.ts` + `security.router.test.ts`
- `apps/api/src/features/settings/test/integration/settings-reauth.integration.test.ts`
- `apps/api/src/features/settings/test/integration/settings-mfa.integration.test.ts`
- `apps/api/src/auth/test/integration/session-confirmation.integration.test.ts`

**Edit**
- `packages/core/src/auth/token-service.ts`, `session.repository.ts`, `user.repository.ts`, `login-request.ts`
- `packages/core/src/operations/catalog.ts`
- `apps/api/src/shared/db/repositories/d1-session.repository.ts`, `d1-session.repository.test.ts`, `d1-user.repository.ts`, `d1-user.repository.test.ts`
- `apps/api/src/auth/auth.app.ts`, `auth.app.test.ts`
- `apps/api/src/features/settings/settings.handler.ts`, `settings.schema.ts`, `settings.handler.test.ts`, `test/integration/settings-password.integration.test.ts`
- `apps/api/src/shared/services/security-events/emit-security-event.ts`, `emit-security-event.test.ts`
- `apps/api/src/middleware/permission.middleware.ts`
- `packages/testing/src/harness.ts`
- `docs/reference/auth-endpoints.md`

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Session id in dashboard access tokens (core + auth slice)

**Approach:** stamp the refresh row's id into every dashboard access token as `sid`. *Why:* it is the only identity of the session that reaches `/api/*`, and it costs one claim and no lookup at issue time.

`packages/core/src/auth/token-service.ts`, inside `JwtClaims`, verbatim:

```ts
  /** `refresh_tokens.id` of the dashboard session that minted this token. Absent on OAuth and intent-replay requests. */
  sid?: string
```

`auth.app.ts`:
- `startSession` (`:138–163`): generate the session id with `idGenerator.uuid()` **first**. Pass it as `sid` to `tokenService.issue` and as `id` to `saveRefreshToken`. Nothing else in the response changes.
- `refreshHandler` (`:288–302`): the same reordering for the new row, with `sid` set to the new row's id. `saveRefreshToken` also receives `confirmedUntil: activeSession.confirmedUntil`, so the window survives rotation. Copy the value as-is: an expired value is harmless, because readers compare it with `now`.
- Nothing else in the auth slice changes. Logout revokes the row, which closes the window (Task 2).

### Task 2 — Confirmation window storage (migration + core contract + D1)

Migration `apps/api/migrations/0049_refresh_token_confirmation_window.sql`. Header comment in the style of `0048_user_mfa_attempts.sql`:
- the column is the end of the 5-minute confirmation window opened by strong re-auth;
- it is read only through an active row, so revocation, sign-out and expiry close it;
- refresh rotation copies it.

DDL verbatim:

```sql
ALTER TABLE refresh_tokens ADD COLUMN confirmed_until INTEGER;
```

Core, `session.repository.ts`, verbatim additions:

```ts
// NewRefreshToken gains:
  /** Carried over from the rotated session; omitted (null) for a new sign-in. */
  confirmedUntil?: number | null

// RefreshTokenRecord gains:
  /** End (epoch seconds) of the confirmation window, or null when none was opened. */
  confirmedUntil: number | null

// ISessionRepository gains:
  /** The session `sessionId` of `userId` when it is unexpired and not revoked, else null. */
  findActiveById(sessionId: string, userId: string, nowTimestamp: number): Promise<RefreshTokenRecord | null>

  /**
   * Sets the confirmation window end of an ACTIVE session of `userId`. Returns false and changes nothing
   * when the session is revoked, expired, absent or someone else's.
   */
  openConfirmationWindow(sessionId: string, userId: string, confirmedUntil: number, nowTimestamp: number): Promise<boolean>
```

`D1SessionRepository`:
- Add `confirmed_until: number | null` to `RefreshTokenRow` and map it in `rowToRecord`.
- `saveRefreshToken`: add the column to the INSERT, bound **last**, as `record.confirmedUntil ?? null`.
- `findActiveByHash`: add the column to the SELECT list.
- `findActiveById`: the `findActiveByHash` SELECT, with `WHERE id = ? AND user_id = ? AND expires_at > ? AND revoked_at IS NULL LIMIT 1`.
- `openConfirmationWindow`: `UPDATE refresh_tokens SET confirmed_until = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?`. It returns `changes === 1`, read like `revokeById` (`:100–102`).

### Task 3 — Password change keeps the current session (core + D1)

`packages/core/src/auth/user.repository.ts:90`, the signature becomes, verbatim:

```ts
  /**
   * Stores the new hash and revokes every refresh token of the user except the one whose hash is
   * `keepSessionTokenHash` (null revokes all), in one atomic batch.
   */
  changePasswordAndRevokeSessions(userId: string, newPasswordHash: string, nowTimestamp: number, keepSessionTokenHash: string | null): Promise<void>
```

`D1UserRepository.changePasswordAndRevokeSessions` (`:137–144`): the revoke statement gains `AND (? IS NULL OR token_hash <> ?)`, bound with the keep hash twice. Copy the filter from `d1-mfa-enrolment.repository.ts:74`. It stays one `db.batch`.

### Task 4 — Shared code schema and emitter events

`packages/core/src/auth/login-request.ts`, verbatim, above `mfaVerifyRequestSchema`. `mfaVerifyRequestSchema.code` then becomes `totpCodeSchema`, with identical behaviour:

```ts
/** A TOTP code as typed by the user: exactly TOTP_DIGITS ASCII digits. */
export const totpCodeSchema = z.string().regex(new RegExp(`^\\d{${TOTP_DIGITS}}$`))
```

`emit-security-event.ts`, the union becomes, verbatim:

```ts
export type MfaVerifyFlow = 'login' | 'password-reset' | 'reauth'

export type SecurityEvent =
  | { type: 'mfa_verify_failed'; actor: ActivityActor; flow: MfaVerifyFlow }
  | { type: 'password_reset_with_mfa'; actor: ActivityActor }
  | { type: 'mfa_enabled'; actor: ActivityActor }
  | { type: 'mfa_disabled'; actor: ActivityActor }
```

Mapping. Every entry has `entityId: actor.id` and `actor`. The first three rows are unchanged, except that the non-login branch now writes `op: event.flow`:

| Event | action | entityType | details |
|---|---|---|---|
| `mfa_verify_failed`, flow `login` | `login_failed` | `auth` | `{ ...requestOrigin(context), reason: 'wrong-code' }` |
| `mfa_verify_failed`, flow `password-reset` / `reauth` | `security_alert` | `auth` | `{ ...requestOrigin(context), reason: 'wrong-code', op: event.flow }` |
| `password_reset_with_mfa` | `update` | `user` | unchanged |
| `mfa_enabled` | `update` | `user` | `{ op: 'mfa-enabled', sessionsRevoked: true, ...requestOrigin(context) }` |
| `mfa_disabled` | `update` | `user` | `{ op: 'mfa-disabled', sessionsRevoked: true, ...requestOrigin(context) }` |

No new `ActivityAction` or `EntityType`. The dashboard renders an unknown `op` as its raw text (`activity-presentation.ts:101–102`), and sprint 05 adds the labels.

### Task 5 — Strong re-auth and the window (`features/settings/strong-reauth.ts`)

**Approach:** one slice-local module holds the window constant, the current-session lookup, the strong re-auth check and the single failure-to-HTTP mapping. *Why:* every caller in the slice has to give the same answers, and a later caller (secure email change, brief §5) imports the same functions.

Verbatim:

```ts
/** Fixed length of the confirmation window (brief §4); never extended by use. */
export const CONFIRMATION_WINDOW_SECONDS = 300

export interface StrongReauthCredentials {
  password: string
  /** Required only when the user's enrolment is active. */
  code?: string
}

export type StrongReauthResult =
  | { outcome: 'ok'; mfaStatus: MfaStatus }
  | { outcome: 'invalid' }
  | { outcome: 'code-required' }
  | { outcome: 'rate-limited'; retryAfterSeconds: number }
  | { outcome: 'unavailable' }

/** The caller's active dashboard session (the `sid` claim), or null for a token without one or a revoked/expired session. */
export function currentSession(context: Context<AppEnv>): Promise<RefreshTokenRecord | null>

/** True while `session.confirmedUntil` is in the future. Only a new strong re-auth moves it. */
export function hasOpenConfirmationWindow(session: RefreshTokenRecord | null, nowSeconds: number): boolean

/** Brief rule 4: the password, plus a fresh TOTP code when MFA is active. Never opens the window itself. */
export function verifyStrongReauth(context: Context<AppEnv>, user: UserRecord, credentials: StrongReauthCredentials): Promise<StrongReauthResult>

/** The HTTP answer for a refused strong re-auth; the same for every caller. */
export function strongReauthFailure(context: Context<AppEnv>, result: Exclude<StrongReauthResult, { outcome: 'ok' }>): Response
```

Problem bodies. This is one exported `const SECURITY_PROBLEMS` in this file, and each response body is the entry itself (`{ type, title, status, detail }`). These keys are sprint 05's contract:

| key | `type` | status | `title` | `detail` |
|---|---|---|---|---|
| `invalidCredentials` | `invalid-credentials` | 403 | `Forbidden` | `Invalid credentials` |
| `codeRequired` | `mfa-code-required` | 403 | `Forbidden` | `A two-factor code is required` |
| `reauthRequired` | `reauth-required` | 403 | `Forbidden` | `Confirm your credentials to continue` |
| `sessionRequired` | `session-required` | 403 | `Forbidden` | `This operation needs an active dashboard session` |
| `rateLimited` | `rate-limited` | 429 | `Too Many Requests` | `Too many attempts, try again later` |
| `unavailable` | `mfa-unavailable` | 503 | `Service Unavailable` | `Two-factor authentication is not available` |
| `notConfigured` | `mfa-not-configured` | 503 | `Service Unavailable` | ``Two-factor authentication needs MFA_ENCRYPTION_KEY on the API: run `npx beech init` locally, or `wrangler secret put MFA_ENCRYPTION_KEY` in production`` |
| `alreadyActive` | `mfa-already-active` | 409 | `Conflict` | `Two-factor authentication is already active` |
| `noPending` | `mfa-no-pending-enrolment` | 409 | `Conflict` | `There is no enrolment to confirm` |
| `notEnrolled` | `mfa-not-enrolled` | 404 | `Not Found` | `Two-factor authentication is not set up` |
| `invalidCode` | `mfa-invalid-code` | 400 | `Bad Request` | `Invalid two-factor code` |

Rules:
- `currentSession`: `jwtPayload.sid` absent or not a non-empty string → null with no read. Otherwise `sessionRepository.findActiveById(sid, jwtPayload.sub, clock.nowSeconds())`.
- `hasOpenConfirmationWindow`: `session !== null && session.confirmedUntil !== null && session.confirmedUntil > now`.
- `verifyStrongReauth`, in order:
  1. `hashProvider.verify(password, user.passwordHash)` false → `invalid`. No MFA read, no attempt reserved, nothing logged (today's `PUT /password` logs nothing either).
  2. `mfaService.getStatus(user.id)`. If not `'active'` → `ok` with that status.
  3. Active and `code` absent → `code-required`.
  4. `verifySecondFactor(context, actorOf(user), code, 'reauth')`, mapped 1:1 (`ok` → `ok` with `mfaStatus: 'active'`). The failure event is emitted inside `verifySecondFactor`.
- `strongReauthFailure`: `invalid` → `invalidCredentials`, `code-required` → `codeRequired`, `rate-limited` → `rateLimited` with a `Retry-After` header, `unavailable` → `unavailable`.
- `actorOf(user)`: a private one-liner. Copy `auth.app.ts:130–132`, because the slice cannot import the auth slice.

### Task 6 — Security routes (`features/settings/security.router.ts`)

**Approach:** one Hono chain, `settingsSecurityApp`, mounted at the end of the `settingsApp` chain with `.route('/', settingsSecurityApp)` (after `:558`). *Why:* it keeps the 560-line handler from growing, and a chained `.route` keeps the types in `AppType`.

Schemas in `settings.schema.ts`, verbatim:

```ts
const reauthPassword = z.string().min(1).max(LOGIN_PASSWORD_MAX_LENGTH)

/** Body of `POST /settings/reauth`: the password, plus the code when MFA is active. */
export const reauthRequestSchema = z.object({ password: reauthPassword, code: totpCodeSchema.optional() })

/** Body of `POST /settings/mfa/enrolment/confirm`. */
export const confirmMfaRequestSchema = z.object({ code: totpCodeSchema })

/** Body of `POST /settings/mfa/disable`: always a fresh strong re-auth, never the window (brief rule 10). */
export const disableMfaRequestSchema = reauthRequestSchema
```

A body refusal uses `rejectInvalidBody`. Move it (`settings.handler.ts:78–80`) to a named export of `settings.schema.ts` so both route files share it, and `settings.handler.ts` imports it from there.

Routes. Every one except `GET /mfa` starts with `findById(jwtPayload.sub)`, and a missing user → 404 `{ error: 'User not found' }`, copying `:304–307`:

| Method + path (under `/api/settings`) | Body | Success | Rules |
|---|---|---|---|
| `POST /reauth` | `reauthRequestSchema` | 200 `{ expiresIn: CONFIRMATION_WINDOW_SECONDS }` | 1. `currentSession`. Null → `sessionRequired`, checked **before** any credential, so nothing is spent. 2. `verifyStrongReauth`. A failure → `strongReauthFailure`. 3. `openConfirmationWindow(session.id, userId, now + CONFIRMATION_WINDOW_SECONDS, now)`. False (revoked in between) → `sessionRequired`. Re-calling it while a window is open sets a new end (a new strong re-auth, not activity). |
| `GET /mfa` | — | 200 `{ status: MfaStatus }` | `getStatus`. It never returns any secret material (brief rule 8). |
| `POST /mfa/enrolment` | — | 200 `{ secret, otpauthUri }` with header `Cache-Control: no-store` | `startEnrolment(userId, user.email)`. `'already-active'` → `alreadyActive`. `MfaNotConfiguredError` → `notConfigured`. Not window-gated: a pending secret grants nothing, and restarting overwrites it. |
| `POST /mfa/enrolment/confirm` | `confirmMfaRequestSchema` | 200 `{ status: 'active' }` | 1. `currentSession`, then `hasOpenConfirmationWindow`. Closed → `reauthRequired`. 2. `confirmEnrolment(userId, code, session.tokenHash)`: `'invalid-code'` → `invalidCode`; `'no-pending'` → `noPending`; `'activated'` → `emitSecurityEvent({ type: 'mfa_enabled', actor })`, then 200. 3. `MfaNotConfiguredError` → `notConfigured`, `MfaCiphertextError` → `unavailable`. |
| `POST /mfa/disable` | `disableMfaRequestSchema` | 200 `{ status: 'none' }` | 1. `verifyStrongReauth`. The window is **ignored**, and a failure → `strongReauthFailure`. 2. `disable(userId, (await currentSession(context))?.tokenHash ?? null)`. False → `notEnrolled`. 3. Emit `mfa_disabled` only when step 1 returned `mfaStatus: 'active'`. Removing a pending enrolment (it needs the password alone) logs nothing. |

Error-path invariants: no response or log ever carries the secret after the start response, a code or the ciphertext. `console.error`, if any, prints `error.name` only, as `verify-second-factor.ts:54` does. An unexpected error falls through to the app's 500 handling.

### Task 7 — `PUT /api/settings/password` uses the window or strong re-auth

- `settings.schema.ts` `changePasswordRequestSchema`: `currentPassword` becomes `z.string().optional()` and gains `mfaCode: totpCodeSchema.optional()`. `newPassword` keeps every rule and message. Export `PASSWORDS_REQUIRED_MESSAGE`.
- Handler (`:299–320`), in order:
  1. Find the user (unchanged 404).
  2. `currentSession`. If `hasOpenConfirmationWindow` → skip credentials (brief rule 11).
  3. Otherwise `currentPassword` missing or empty → 400 `{ error: PASSWORDS_REQUIRED_MESSAGE }` (today's body). Then `verifyStrongReauth(context, user, { password: currentPassword, code: mfaCode })`, and a failure → `strongReauthFailure`. **Contract change:** a wrong current password is now 403 `invalid-credentials`, which was 401 (VETO audit).
  4. Hash the password, then `changePasswordAndRevokeSessions(userId, hash, now, session?.tokenHash ?? null)`.
  5. The log entry does not change.
- The `currentPassword` sent while a window is open is ignored, never checked.

### Task 8 — Permission rows, catalog rows, harness

`permission.middleware.ts`, verbatim, right after the `PUT /password` row (`:72`):

```ts
  { method: 'POST',   pattern: /^\/api\/settings\/reauth$/,                requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/mfa$/,                   requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/mfa\/enrolment$/,        requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/mfa\/enrolment\/confirm$/, requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/mfa\/disable$/,          requirement: AUTHED },
```

`catalog.ts`:
- Add to `EXCLUSION_REASONS` (`:26–39`) verbatim: `SECOND_FACTOR: 'Two-factor enrolment and its secrets never pass through an agent.',`
- After `settings.passwordUpdate` (`:131`), verbatim:

```ts
  excluded('settings.reauth', 'POST', '/api/settings/reauth', 'PASSWORD', 'Confirm the current user credentials for five minutes', DOCS_AUTH),
  excluded('settings.mfaStatus', 'GET', '/api/settings/mfa', 'SECOND_FACTOR', 'Read the current user two-factor status', DOCS_AUTH),
  excluded('settings.mfaEnrolmentStart', 'POST', '/api/settings/mfa/enrolment', 'SECOND_FACTOR', 'Start a two-factor enrolment', DOCS_AUTH),
  excluded('settings.mfaEnrolmentConfirm', 'POST', '/api/settings/mfa/enrolment/confirm', 'SECOND_FACTOR', 'Activate a two-factor enrolment with its first code', DOCS_AUTH),
  excluded('settings.mfaDisable', 'POST', '/api/settings/mfa/disable', 'SECOND_FACTOR', 'Disable two-factor authentication', DOCS_AUTH),
```

`packages/testing/src/harness.ts`: the `asUser` options become `{ ttlSeconds?: number; sessionId?: string }` (interface `:53` and implementation `:80–87`). With `sessionId`, the issued claims also carry `sid: sessionId`. The harness writes **no** row. The suite seeds `refresh_tokens` by SQL, as the settings suites already do (Rule 3.8: a structural table with no route that creates it). Doc line: "`sessionId` stamps `sid`; seed the matching `refresh_tokens` row yourself."

### Task 9 — Reference docs (`docs/reference/auth-endpoints.md`)

Append a section `## Account security (`/api/settings`)`:
- One subsection per Task 6 route: body, the response table using the `SECURITY_PROBLEMS` rows that route can return, and the rule that confirm requires the window and disable never accepts it.
- A subsection on `PUT /api/settings/password`: the window or inline strong re-auth, `mfaCode`, the 401 → 403 change, and that the current session is kept.
- One paragraph on the window: 5 minutes, fixed, tied to the session (`sid`), closed by sign-out or revocation, survives refresh.

Nothing else changes in that file.

### Tests

All files carry the BUSL header (Rule 1.2). Quotes are single in api/core/testing. The workerd tier has no V8 coverage, so the unit files below exist to cover the changed handler lines. Behaviour is proven against real D1 in the integration files.

**`packages/core/src/auth/login-request.test.ts`** (unit): one case. `totpCodeSchema` accepts `'123456'` and rejects `'12345'`, `'1234567'`, `'12a456'` and `' 123456'` (a matrix).

**`apps/api/src/shared/db/repositories/d1-session.repository.test.ts`** (unit):
- Edit the INSERT case (`:30–37`): the bind list ends with `null`.
- Add `describe('confirmation window (D1TestDatabase)')`, using `D1TestDatabase` + `seedTestUsers`, copying `d1-mfa-enrolment.repository.test.ts:44–56`:
  - `saveRefreshToken` with `confirmedUntil` round-trips through `findActiveByHash`.
  - `findActiveById` returns the session for its owner, and returns null for another user's id, a revoked row and an expired row (a matrix).
  - `openConfirmationWindow` sets `confirmed_until` on an active own session and returns true.
  - `openConfirmationWindow` returns false and changes no row for a revoked session or another user's session.

**`apps/api/src/shared/db/repositories/d1-user.repository.test.ts`** (unit, a new `describe` with `D1TestDatabase`):
- `changePasswordAndRevokeSessions` with a keep hash stores the new hash, revokes the user's other sessions, keeps the given one and leaves another user's session active.
- With `null` it revokes all of the user's sessions.

**`apps/api/src/shared/services/security-events/emit-security-event.test.ts`** (unit, in the existing recording-logger style):
- `mfa_verify_failed` for `reauth` records `security_alert` / `auth` with `op: 'reauth'`.
- `mfa_enabled` records `update` / `user` with `op: 'mfa-enabled'` and `sessionsRevoked: true`.
- `mfa_disabled` records `update` / `user` with `op: 'mfa-disabled'`.

**`apps/api/src/auth/auth.app.test.ts`** (unit):
- `tokenService.issue` becomes a `vi.fn`.
- The `findActiveByHash` stub (`:35`) gains `confirmedUntil: 1234`.
- Cases:
  - login issues an access token whose `sid` equals the saved refresh row id;
  - refresh issues a token whose `sid` equals the new row id, and saves the new row with the old row's `confirmedUntil`.

**`apps/api/src/features/settings/strong-reauth.test.ts`** (unit; a tiny Hono app setting stubbed `hashProvider`, `mfaService`, `sessionRepository`, `rateLimiters`, `clock`, `jwtPayload` and a recording `activityLogger`, as `verify-second-factor.test.ts` does):
- A wrong password yields `invalid`, and `getStatus` is never called.
- A correct password with status `none` or `pending` yields `ok` with that status, and `verifyCode` is never called (a matrix).
- Active without a code yields `code-required`, and `verifyCode` is never called.
- Active with a correct code yields `ok` / `active`.
- `verifyCode` results `'invalid'`, `'locked'` and a thrown `MfaNotConfiguredError` map to `invalid`, `rate-limited` and `unavailable` (a matrix).
- `currentSession` returns null without calling the repository when `sid` is absent, and passes `sid`, `sub` and now when it is present.
- `hasOpenConfirmationWindow` is true one second before `confirmedUntil` and false at it, and false for `null` (a matrix).
- `strongReauthFailure` answers each outcome with its `SECURITY_PROBLEMS` status and `type`, and `rate-limited` carries `Retry-After` (a matrix).

**`apps/api/src/features/settings/security.router.test.ts`** (unit; `buildApp` copies `settings.handler.test.ts:13–116`, mounting `settingsSecurityApp`). One case per branch of Task 6:
- reauth: no session → 403 `session-required`, and `hashProvider.verify` is not called;
- reauth: success → 200, and `openConfirmationWindow` receives `now + 300`;
- reauth: `openConfirmationWindow` false → 403 `session-required`;
- `GET /mfa` → 200 `{ status }`;
- start → 200 with `Cache-Control: no-store`;
- start → 409 `mfa-already-active`;
- start with `MfaNotConfiguredError` → 503 `mfa-not-configured`;
- confirm: closed window → 403 `reauth-required`, and `confirmEnrolment` is not called;
- confirm: `activated` → 200, `confirmEnrolment` receives the session's `tokenHash`, and one `mfa-enabled` entry is recorded;
- confirm: `invalid-code` → 400, `no-pending` → 409, `MfaCiphertextError` → 503 `mfa-unavailable` (a matrix);
- disable: active → 200, and one `mfa-disabled` entry is recorded;
- disable: pending → 200, and nothing is recorded;
- disable: `disable` false → 404 `mfa-not-enrolled`;
- disable: an open window and no code on an active enrolment → 403 `mfa-code-required`;
- a missing user → 404 (a matrix over the four routes that read the user).

**`apps/api/src/features/settings/settings.handler.test.ts`** (unit), `describe('PUT /password')`:
- Add `findActiveById` to the default `sessionRepository` stub (resolving null) and `getStatus → 'none'` to a default `mfaService`.
- Edit `returns 401 if current password verification fails` (`:519`). It becomes "answers a wrong current password with 403 invalid-credentials". The contract changes on purpose (VETO audit).
- An open window skips `hashProvider.verify` and succeeds without `currentPassword`.
- No window and no `currentPassword` → 400 with `PASSWORDS_REQUIRED_MESSAGE`.
- Active MFA, no window, no `mfaCode` → 403 `mfa-code-required`, and nothing is hashed.
- `changePasswordAndRevokeSessions` receives the current session's `tokenHash`, or `null` without a session.

**`apps/api/src/auth/test/integration/session-confirmation.integration.test.ts`** (integration; harness per Rule 3.4; fixtures `CANONICAL_USERS.editor`; `beforeEach` deletes `refresh_tokens`). Here login and refresh are the ACT (Rule 4.2 exception). Docblock: the auth slice's side of the confirmation window; the window rules are in the settings suites.
- `POST /auth/login` issues a token whose claims (`harness.tokenService.verify`) carry `sid` equal to the id of the one refresh row written.
- `POST /auth/refresh` with a cookie whose SHA-256 matches a seeded row that has `confirmed_until` set: the new row carries the same `confirmed_until`, the old row is revoked, and the new token's `sid` is the new row id.

**`apps/api/src/features/settings/test/integration/settings-reauth.integration.test.ts`** (integration; harness; `beforeEach` deletes `refresh_tokens` and `user_mfa`, seeds `session-current` and `session-other` for the editor, and builds `editor = await harness.asUser('editor', { sessionId: 'session-current' })`; fixtures `seedActiveMfaEnrolment`, `testTotpCode(harness.clock.nowSeconds())`):
- A user without MFA and the right password: 200 `{ expiresIn: 300 }`, and `session-current.confirmed_until` = now + 300, while `session-other` stays NULL.
- A wrong password: 403 `invalid-credentials`, and `confirmed_until` stays NULL.
- Active MFA, password only: 403 `mfa-code-required`, `attempt_count` stays 0, and the window stays NULL.
- Active MFA with password and current code: 200, the window is set, and `last_used_step` is set.
- Active MFA with a wrong code: 403 `invalid-credentials`, one `security_alert` row with `op: 'reauth'`, and the window stays NULL.
- A token without `sid` (`harness.asUser('editor')`): 403 `session-required`, and no row changed.
- A `sid` whose row is revoked: 403 `session-required`.
- Harness `env: { MFA_ENCRYPTION_KEY: '' }` with active MFA: 503 `mfa-unavailable`.
- The window opened on `session-current` does not satisfy `PUT /password` without credentials from a client on `session-other`: 400. Comment: the window is bound to the session that earned it.
- The window after `harness.clock.advance(300_000)`: `PUT /password` without credentials is 400. Comment: the window is fixed, and its use never extended it.
- After `DELETE /api/settings/sessions/session-current`, `PUT /password` without credentials is 400. Comment: revocation closes the window.

**`apps/api/src/features/settings/test/integration/settings-password.integration.test.ts`** (integration; edits):
- The existing wrong-password case expects 403.
- New cases (the client is built with `sessionId: 'session-a'`, plus a second seeded row `session-b`):
  - the current session `session-a` is kept and `session-b` is revoked;
  - an open window (arranged with `POST /api/settings/reauth`) lets `{ newPassword }` alone succeed and store the new hash;
  - active MFA, no window, `currentPassword` without `mfaCode`: 403 `mfa-code-required`, and the hash is unchanged;
  - active MFA with `currentPassword` and the current `mfaCode`: 200 and a new hash.
- The existing cases keep passing unchanged: without `sid` every session is revoked, as today.

**`apps/api/src/features/settings/test/integration/settings-mfa.integration.test.ts`** (integration; the same baseline as the reauth suite; codes for a fresh secret come from `generateTotpCode(secret, totpStepAt(harness.clock.nowSeconds()))`):
- `GET /mfa` answers `none`, then `pending` after a start, then `active` for a seeded enrolment (a matrix).
- Start: 200 with `secret` and an `otpauthUri` starting `otpauth://totp/`, `Cache-Control: no-store`, a pending row, and `secret_ciphertext` not containing the secret.
- Start with an active enrolment: 409, and the row is unchanged.
- Start with `env: { MFA_ENCRYPTION_KEY: '' }`: 503 `mfa-not-configured`, and no row is written.
- Confirm without a window: 403 `reauth-required`, and the row stays pending.
- Confirm inside a window with the valid code: 200 `active`, `session-other` revoked, `session-current` kept, and one `update` row with `op: 'mfa-enabled'`.
- Confirm with a wrong code: 400 `mfa-invalid-code`, and the row stays pending.
- Confirm with no pending row: 409 `mfa-no-pending-enrolment`.
- After a successful confirm, `POST /auth/login` with the editor's password answers `mfaRequired: true`. Regression-guard comment: an enrolment made over HTTP engages sprint 03's gate.
- Disable an active enrolment with password and code: 200, the row is gone, `session-other` is revoked, `session-current` is kept, and one row with `op: 'mfa-disabled'`.
- Disable inside an open window with the password only: 403 `mfa-code-required`, and the row stays active. Comment: brief rule 10, the window never satisfies disabling.
- Disable with a wrong code: 403 `invalid-credentials`, and the row stays active.
- Disable a pending enrolment with the password: 200, the row is gone, and no `mfa-disabled` row.
- Disable with no enrolment: 404 `mfa-not-enrolled`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
pnpm --filter @beechcms/core run build
pnpm --filter @beechcms/core test
pnpm --filter @beechcms/testing run build
cd apps/api && npx tsc --noEmit
pnpm beech db:reset                 # 0049_refresh_token_confirmation_window.sql applies
pnpm beech db:migrate               # second run: nothing to apply
pnpm --filter @beechcms/api run build   # refreshes dist/routes.d.ts read by the dashboard's rpc types
cd apps/dashboard && npx tsc -b     # no dashboard file changes; proves the widened contract still type-checks
pnpm beech test --diff              # all tiers incl. flow suites; changed-line coverage PASS
pnpm lint
graphify update .
```

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Every verbatim building block in SECTION 4 exists with exactly that name, value and signature: the DDL, `sid`, the `session.repository.ts` additions, the `changePasswordAndRevokeSessions` signature, `totpCodeSchema`, `MfaVerifyFlow`, `SecurityEvent` and the mapping rows, `CONFIRMATION_WINDOW_SECONDS`, `StrongReauthCredentials`, `StrongReauthResult`, the four `strong-reauth.ts` signatures, `SECURITY_PROBLEMS` with its eleven rows, the three schemas, the five permission rows, `SECOND_FACTOR` and the five catalog rows, and the `asUser` option.
- [ ] Every dashboard access token from login and refresh carries `sid` equal to its refresh row id. Refresh copies `confirmed_until` to the rotated row.
- [ ] The window opens only through `POST /api/settings/reauth`, lasts exactly 300 s, is never extended by use, satisfies only the session that opened it, and is closed by revocation of that session.
- [ ] Confirming an enrolment requires an open window. Disabling MFA never accepts the window and always requires the password, plus the code when active.
- [ ] Activating or disabling MFA and changing the password revoke the user's other sessions and keep the current one. A caller without `sid` keeps none.
- [ ] Every strong re-auth failure answers 403, 429 or 503, never 401. Code checks go through `verifySecondFactor(..., 'reauth')`, so the limiters and the durable attempt window apply.
- [ ] A missing key gives 503 `mfa-not-configured` at start. Users without MFA can still reauth and change their password.
- [ ] The secret appears only in the start response (with `Cache-Control: no-store`). No log entry, error body or `console.*` line carries a secret, code, ciphertext or key.
- [ ] `mfa_enabled` / `mfa_disabled` and the failed `reauth` code are recorded through `emitSecurityEvent`. No new `ActivityAction` or `EntityType`.
- [ ] No SQL on `refresh_tokens` or `user_mfa` in a slice. `features/settings` never imports `src/auth` and the reverse. `strong-reauth.ts` is imported only inside `features/settings`.
- [ ] `factory.operations-parity.test.ts`, `permission.middleware.test.ts`, the four `factory.*.test.ts` suites, all `apps/api/test/flow/*` suites and the sprint 03 MFA suites pass without edits.
- [ ] No file under `apps/dashboard` changes, and `tsc -b` passes.
- [ ] All new and edited test files follow `_config/testing_conventions.md` (one tier, four zones, one act, named result, status first, codes not messages, persisted state asserted, no fake timers, no randomness).
- [ ] Every command in SECTION 5 exits 0.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Any dashboard change → **ROADMAP 05 `MfaDashboard`**. That covers:
  - the enrolment panel, QR, Input OTP and the confirm-credentials dialog for `POST /api/settings/reauth`;
  - handling `reauth-required` / `mfa-code-required` / `session-required`;
  - the `mfaCode` field on the password form;
  - the activity labels for `op: 'mfa-enabled' | 'mfa-disabled' | 'reauth'`;
  - showing the current session in the sessions list.
- `docs/manage/environments.md`, the MFA user page, the lost-key note (a lost key also blocks disabling) and the changelog → **ROADMAP 06 `MfaDocs`**.
- A limiter on the password half of strong re-auth, logging the opening of the window, and a `current` flag on `GET /api/settings/sessions`.
- Moving `strong-reauth.ts` to `shared/`, which waits for a second slice to need it. Secure email change (brief §5).
- Recovery codes, admin reset of another user's MFA, mandatory MFA, remember-device and key rotation (brief §5).
- Any change to `/auth/login`, `/auth/mfa/verify`, `/auth/reset-password` or `MfaService`.
- Editing `0047` / `0048` (migration rule: never edit an applied migration).
