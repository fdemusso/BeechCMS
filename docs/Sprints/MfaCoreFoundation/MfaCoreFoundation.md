# Sprint 01 — MfaCoreFoundation

Feature: optional TOTP second factor for the dashboard. Roadmap: `output/backlog/ROADMAP.md` (sprint 01 of 06).

### Pre-Computation Analysis

**Graph refreshed** with `graphify update . --force` (33,963 nodes, 49,126 edges).

**a) God nodes found with the CLI**
- `createBeechApp()` (`apps/api/src/factory.ts:L106`): degree 184. Every middleware and router hangs off it, and it calls `repositoryMiddleware` (INFERRED edge).
- `authApp` (`apps/api/src/auth/auth.app.ts:L289`): degree 5. It is imported by `factory.ts`, by `routes.ts` (`AppType`), by `index.ts` (re-export) and by `auth.app.test.ts`. Sprint 03 touches it. This sprint does not.
- `D1UserRepository`: reached from `authApp` in 3 hops (`authApp ← factory.ts → repository.middleware.ts → D1UserRepository`, from `graphify path`). This is the wiring path the new `D1MfaEnrolmentRepository` copies.
- Interface nodes (`IUserRepository`, `ISessionRepository`) have degree 1–2 in the graph. They are only re-exported, so contract changes in core spread through `packages/core/src/index.ts` and the `Variables` type, not through direct edges.

**b) Architectural boundaries affected**
- `@beechcms/core`: new folder `src/auth/mfa/` (contracts plus Web-Crypto implementations), new internal helper `src/common/base64.ts`, and an import-only edit to `src/engine/privacy/privacy.service.ts`. Barrel: `src/index.ts`.
- `apps/api`: `migrations/0047_user_mfa.sql`, `src/shared/db/repositories/d1-mfa-enrolment.repository.ts`, `src/middleware/repository.middleware.ts` (wiring), `src/types.ts` (`Env.MFA_ENCRYPTION_KEY`, `Variables.mfaService`), `test/fixtures.ts` (`TEST_ENV`).
- `apps/dashboard`: **not touched.**
- No feature slice under `apps/api/src/features/` and no auth router is touched.

**c) `graphify affected` impact output**
- `graphify affected "D1UserRepository" --depth 2` returns `repository.middleware.ts`, `d1-last-global-admin.test.ts`, `d1-user.repository.test.ts`, `factory.ts`, `createBeechApp()`, `repository-privacy-middleware.test.ts`. That is the same consumer set the new repository will have. Nothing in it changes signature.
- `graphify affected "IPrivacyService" --depth 2` returns `PrivacyService`, `UnconfiguredPrivacyService`, `privacy.repository.test.ts`, `privacy.service.test.ts`. The base64 extraction stays inside `privacy.service.ts` (private helpers become imports). Its public surface is unchanged, so those four nodes stay green without edits.
- `graphify affected "repositoryMiddleware" --depth 2` returns "No affected nodes found". The graph does not resolve the reverse call edge. I checked by hand: its only production caller is `factory.ts:118`, and `RepositoryOverrides` only gains an optional field. Nothing breaks.
- `graphify explain "Variables"` / `affected "PrivacyService"` return "No unique node match" (the names are ambiguous in the graph). I checked by hand: `Variables` is at `apps/api/src/types.ts:170`, and adding a key that `repositoryMiddleware` always sets breaks no reader.

### VETO Audit

- **Botanical invariant.** `user_mfa` is a structural system table like `users` and `refresh_tokens`. It is not seed content, so it has no Branch IDs and does not go through `apiToDb`/`dbToApi`. D1 access follows the existing system-table rule: the contract lives in `@beechcms/core` (`IMfaEnrolmentRepository`) and the only SQL lives in `apps/api/src/shared/db/repositories/` next to `D1SessionRepository`. No feature handler gets SQL. No content table is touched. **PASS.**
- **VSA.** No file under `apps/api/src/features/**` or `apps/dashboard/src/features/**` is created or edited. The three future consumers (auth app, password-reset slice, settings slice) will all read `context.get('mfaService')`, so the shared logic is in core from day one and no slice will ever import another for MFA. **PASS.**
- **Cloudflare purity.** Only `crypto.subtle` and `crypto.getRandomValues` are used. No `node:crypto`, no TOTP dependency, no external service. The one migration goes through the numbered migration workflow. **PASS.**
- **YAGNI.**
  - No key rotation and no multi-key support. The `v1:` prefix is the only rotation seam, as the brief asks.
  - No recovery codes, no expiry on pending rows (brief: "a pending secret has no expiry").
  - No HTTP surface in this sprint.
  - I cut two candidate nodes:
    - A separate `ITotpProvider` mock layer for the API. The API never fakes TOTP, so the contract stays only because the brief asks core to own it.
    - A `user_mfa` index beyond the primary key. Every lookup is by `user_id`.
- **One accepted forward-looking element.** The repository write methods take `keepSessionTokenHash`. Brief rule 12 needs the MFA state change and the revocation of other sessions to be one atomic write. That can only be done in the storage layer this sprint builds (it copies `changePasswordAndRevokeSessions`, `d1-user.repository.ts:137`). Adding it later would re-open the contract in sprint 04.

**Verdict: approved, no VETO.**

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Every later sprint (login gate, reset gate, enrolment API, dashboard) needs four things:
- one TOTP algorithm;
- one encrypted, user-bound secret format;
- one atomic replay-protected store;
- one place that enforces the enrolment state machine (absent → pending → active).

If any of these were written inside a slice, VSA would force a duplicate (auth and settings both verify codes) or a forbidden cross-slice import. So they are built once, in `@beechcms/core` (logic, contracts) and in the shared repository layer of `apps/api` (the only D1 SQL). They are exposed to slices only as the `mfaService` context variable, the same way `privacyService` and `sessionRepository` are exposed today.

The sprint ships no route. An install that merges it sees no behaviour change. Without `MFA_ENCRYPTION_KEY` the service is built in fail-closed mode and never stops users without MFA from signing in. That makes it safe to merge into `devs` before sprint 03 gates the login. Sprint 03 lands before any route can create an active enrolment (roadmap order), so there is never a state where an active enrolment exists but is not enforced.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Request wiring (`apps/api/src/factory.ts`), global middleware order:**
1. `repositoryMiddleware(...)` — `factory.ts:118`
2. `seedRegistryMiddleware()` — `:136`
3. `storageMiddleware(...)` — `:139`
4. `queueMiddleware(...)` — `:143`
5. `authProvidersMiddleware(...)` — `:145`
6. `rateLimiterMiddleware(...)` — `:146`
7. `observabilityMiddleware()` — `:147`

Then come the inline `app.use` blocks (`:149`, `:190`, `/api/*` `:201`). After that, `apiProtected` runs `authMiddleware({ acceptOAuth: true })` → `oauthScopeMiddleware()` → `permissionMiddleware()` → `agentIntentGate(...)` (`:228–237`). `mfaService` is set in step 1, so it is available to every router including `authApp`, which is mounted outside `apiProtected`.

**Context variables (`apps/api/src/types.ts`):**
- `interface Variables` is at `:170`.
- `privacyService: IPrivacyService` is at `:181`, `sessionRepository: ISessionRepository` at `:207`, `clock: IClock` at `:229`.
- `Env` holds optional secrets as `PRIVACY_MASTER_KEY?: string` (`:139`) and `PUBLIC_TIME_TRAP_SECRET?: string` (`:143`).

**Patterns to copy:**
- *Fail-closed key-gated service*: `repository.middleware.ts:125` builds `PrivacyService` when `PRIVACY_MASTER_KEY` is set and `UnconfiguredPrivacyService` otherwise (`packages/core/src/engine/privacy/privacy.service.ts:182–200`, error class `PrivacyNotConfiguredError`).
- *AES-GCM `v1:<iv_b64>:<ct_b64>` envelope*: `PrivacyService.encrypt/decrypt`, `privacy.service.ts:125–161`. Base64 helpers are private there (`:37–57`).
- *Constant-time compare*: `timingSafeEqual`, `packages/core/src/webhooks/webhook-crypto.ts:30`, exported from the core barrel (`index.ts:113`).
- *Atomic state change plus session revocation*: `D1UserRepository.changePasswordAndRevokeSessions`, `apps/api/src/shared/db/repositories/d1-user.repository.ts:137–144` (`db.batch`).
- *D1 repository shape*: `D1SessionRepository`, `d1-session.repository.ts` (row type, `rowToRecord`, constructor taking `D1Database`).
- *Repository test*: `d1-agent-intent.repository.test.ts:1–30` (`D1TestDatabase` runs the real `migrations/` through `node:sqlite`, `seedTestUsers`).
- *Core unit test with injected time*: `packages/core/src/security/time-trap.test.ts:8` (local `clockAtSeconds` helper returning an `IClock`).
- *Core auth contracts and header*: `packages/core/src/auth/hash-provider.ts` (MIT SPDX header, interface-only file). The barrel lines for auth are `packages/core/src/index.ts:34–40`.

**Schema:**
- `users(id TEXT PK, …)` and `refresh_tokens(id, user_id → users ON DELETE CASCADE, token_hash, expires_at, created_at, revoked_at)` are in `apps/api/migrations/0000_v040_base.sql:27–57`.
- The latest migration is `0046_agent_intents.sql`.
- `wrangler.jsonc:25` uses `"migrations_dir": "migrations"`, so a new file needs **no** per-file registration. `_config/database_workflow.md` step 2 is stale on this point (issue #1070).

**Activity log / limiters:** `logActivity` (`shared/services/activity-log/log-activity.ts`) and the limiter registry (`getLimiter('login' | 'loginAccount' | 'tokenRefresh')`) already exist. This sprint does not touch them (sprints 03/04).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Only contracts, core logic, storage and wiring. No route, no handler, no UI, no scaffolder change.

**Create**
- `packages/core/src/common/base64.ts`
- `packages/core/src/auth/mfa/totp.ts`
- `packages/core/src/auth/mfa/totp.test.ts`
- `packages/core/src/auth/mfa/mfa-secret-cipher.ts`
- `packages/core/src/auth/mfa/mfa-secret-cipher.test.ts`
- `packages/core/src/auth/mfa/mfa-enrolment.repository.ts`
- `packages/core/src/auth/mfa/mfa.service.ts`
- `packages/core/src/auth/mfa/mfa.service.test.ts`
- `apps/api/migrations/0047_user_mfa.sql`
- `apps/api/src/shared/db/repositories/d1-mfa-enrolment.repository.ts`
- `apps/api/src/shared/db/repositories/d1-mfa-enrolment.repository.test.ts`

**Edit**
- `packages/core/src/engine/privacy/privacy.service.ts`: delete the two private helpers and import them from `../../common/base64.js`.
- `packages/core/src/index.ts`: add the four `auth/mfa/*` exports after line 40. `common/base64.js` is **not** exported from the barrel.
- `apps/api/src/types.ts`: `Env.MFA_ENCRYPTION_KEY`, `Variables.mfaService`.
- `apps/api/src/middleware/repository.middleware.ts`: build and set `mfaService`, plus the `mfaService` override.
- `apps/api/test/fixtures.ts`: `TEST_MFA_ENCRYPTION_KEY` and its `TEST_ENV` entry.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Extract base64 helpers (core)

**Approach:** move `bytesToBase64` / `base64ToBytes` from `privacy.service.ts:37–57` into `packages/core/src/common/base64.ts` as named exports, unchanged. `privacy.service.ts` imports them. *Why:* the MFA cipher needs the same edge-safe conversion. A second private copy would drift.

- Signatures (verbatim):
  ```ts
  export function bytesToBase64(bytes: Uint8Array): string
  export function base64ToBytes(base64: string): Uint8Array
  ```
- Header: MIT SPDX, like `common/clock.ts`. Not re-exported from `index.ts`, because it is an internal helper.
- No behaviour change. `privacy.service.test.ts` must pass untouched and is the regression guard.

### Task 2 — TOTP (core, `auth/mfa/totp.ts`)

**Approach:** RFC 6238 over RFC 4226 HOTP with HMAC-SHA1 through `crypto.subtle` (`importKey('raw', …, { name: 'HMAC', hash: 'SHA-1' })`), plus an RFC 4648 base32 codec in the same file. *Why:* SHA-1/6 digits/30 s is the only parameter set every authenticator app supports. A library would add a dependency for about 60 lines of Web Crypto.

Constants (verbatim, exported):
```ts
export const TOTP_PERIOD_SECONDS = 30
export const TOTP_DIGITS = 6
/** Accepted clock drift, in steps, on each side of the current step (brief rule 6). */
export const TOTP_DRIFT_STEPS = 1
/** 160-bit secret, the RFC 4226 recommended length. */
export const TOTP_SECRET_BYTES = 20
```

Contract plus implementation (verbatim signatures):
```ts
export interface TotpUriInput {
  issuer: string
  accountName: string
  secret: string
}

export interface ITotpProvider {
  /** A fresh base32 (RFC 4648, upper case, no padding) secret of TOTP_SECRET_BYTES random bytes. */
  generateSecret(): string
  /**
   * The time step `code` matches within ±TOTP_DRIFT_STEPS of `unixSeconds`, or null.
   * Never throws on malformed codes; returns null.
   */
  verify(secret: string, code: string, unixSeconds: number): Promise<number | null>
  /** The standard `otpauth://totp/...` provisioning URI shown as QR and as a link. */
  buildUri(input: TotpUriInput): string
}

export class WebCryptoTotpProvider implements ITotpProvider { /* … */ }

/** HOTP value for one step, zero-padded to TOTP_DIGITS. Exported for RFC test vectors. */
export function generateTotpCode(secret: string, step: number): Promise<string>

/** floor(unixSeconds / TOTP_PERIOD_SECONDS). */
export function totpStepAt(unixSeconds: number): number
```

Rules:
- `generateSecret` uses `crypto.getRandomValues(new Uint8Array(TOTP_SECRET_BYTES))` only, giving 32 base32 chars. It must never seed from time or input (brief rule 9 applies to secrets too).
- Counter = 8-byte big-endian step. Use a `DataView` with two 32-bit writes, because steps go past 2³² only far in the future but RFC vector `T=20000000000` needs the high word.
- Dynamic truncation per RFC 4226 §5.3, then `mod 10^TOTP_DIGITS`, left-padded with `0`.
- `verify`:
  1. Return `null` when `code` does not match `/^\d{6}$/` (derive the digit count from `TOTP_DIGITS`).
  2. Otherwise compute **all** candidate steps `step-1 … step+1` and compare each with `timingSafeEqual` (import from `../../webhooks/webhook-crypto.js`), with no early exit.
  3. Return the highest matching step, or `null`.
- Base32 decode accepts only `[A-Z2-7]`. Any other char (including padding/lower case) throws `Error('Invalid base32 secret')`. Only secrets produced by `generateSecret` are ever decoded.
- `buildUri` produces `otpauth://totp/<enc(issuer)>:<enc(accountName)>?secret=<secret>&issuer=<enc(issuer)>&algorithm=SHA1&digits=6&period=30`, where `enc` = `encodeURIComponent`.
- Header: MIT SPDX.

### Task 3 — Secret cipher (core, `auth/mfa/mfa-secret-cipher.ts`)

**Approach:** AES-256-GCM, with the 32-byte key imported **raw from the hex value** (no digest derivation, unlike `PrivacyService:84–101`). Fresh 12-byte IV per call. Additional authenticated data = `beech-mfa:v1:<userId>`. *Why:* the key is required to be 32 random bytes already, so hashing it adds nothing. The AAD binds each ciphertext to its owner, so a row copied onto another user's account cannot be decrypted (defence in depth for a table a developer may edit by hand during recovery).

Building blocks (verbatim):
```ts
/** Format of MFA_ENCRYPTION_KEY: 64 hex characters = 32 random bytes. */
export const MFA_ENCRYPTION_KEY_PATTERN = /^[0-9a-fA-F]{64}$/
/** Current ciphertext envelope version. Rotation (v2, multiple keys) is out of scope. */
export const MFA_CIPHERTEXT_VERSION = 'v1'

export interface IMfaSecretCipher {
  /** `v1:<iv_base64>:<ciphertext_base64>`, authenticated against `userId`. */
  encrypt(secret: string, userId: string): Promise<string>
  /** Throws MfaCiphertextError on unknown version, malformed envelope, wrong user or tampering. */
  decrypt(ciphertext: string, userId: string): Promise<string>
}

export class AesGcmMfaSecretCipher implements IMfaSecretCipher {
  /** @throws MfaNotConfiguredError when `keyHex` does not match MFA_ENCRYPTION_KEY_PATTERN. */
  constructor(keyHex: string)
}

/** Fail-closed variant: every call throws MfaNotConfiguredError. */
export class UnconfiguredMfaSecretCipher implements IMfaSecretCipher {}

/** AesGcmMfaSecretCipher for a valid key, UnconfiguredMfaSecretCipher for a missing, blank or malformed one. Never throws. */
export function createMfaSecretCipher(keyHex: string | undefined): IMfaSecretCipher

export class MfaNotConfiguredError extends Error {
  readonly code = 'mfa_not_configured'
}

export class MfaCiphertextError extends Error {
  readonly code = 'mfa_ciphertext_invalid'
}
```

Rules:
- `MfaNotConfiguredError` message, actionable and verbatim: `MFA_ENCRYPTION_KEY is not configured or invalid: set it to 64 hex characters (32 random bytes) to enable two-factor authentication`. Its `name` is `'MfaNotConfiguredError'`, like `PrivacyNotConfiguredError:182`.
- The key is imported lazily and cached in a promise field (copy `getAesKey`'s memo shape, `privacy.service.ts:84`). The constructor only validates the format.
- `decrypt`:
  - The input must start with `v1:` and split into exactly 3 parts, otherwise `MfaCiphertextError`. There is **no legacy passthrough** (unlike `PrivacyService.decrypt:144`), because there is no plaintext MFA data to read.
  - A WebCrypto `OperationError` (wrong key / wrong user / tampered) is rethrown as `MfaCiphertextError`.
- Error messages never include the secret, the ciphertext, the user id or the key.
- Base64 comes from `../../common/base64.js` (Task 1).

### Task 4 — Enrolment repository contract (core, `auth/mfa/mfa-enrolment.repository.ts`)

**Approach:** interface-only file, like `session.repository.ts`. Every state transition is one conditional write that returns whether it applied, so concurrent requests cannot both succeed. *Why:* replay protection (brief rule 5) and the "never two active secrets" rule must hold under parallel requests, and only a guarded `UPDATE` gives that on D1.

Verbatim:
```ts
export type MfaEnrolmentStatus = 'pending' | 'active'

export interface MfaEnrolmentRecord {
  userId: string
  status: MfaEnrolmentStatus
  /** `v1:` envelope from IMfaSecretCipher. Never leaves the server. */
  secretCiphertext: string
  /** Last accepted TOTP step; null until the first accepted code. */
  lastUsedStep: number | null
  createdAt: number
  activatedAt: number | null
}

export interface IMfaEnrolmentRepository {
  findByUserId(userId: string): Promise<MfaEnrolmentRecord | null>

  /**
   * Creates the pending row, or replaces the secret of an existing PENDING row.
   * Returns false and changes nothing when the user's enrolment is already active.
   */
  savePending(userId: string, secretCiphertext: string, nowSeconds: number): Promise<boolean>

  /**
   * pending → active, records `step` as last used, and revokes every refresh token of the user
   * except the one whose hash is `keepSessionTokenHash` (null revokes none), all in one atomic write.
   * Applies only while the row is still pending with exactly `expectedCiphertext`; returns false otherwise
   * and then revokes nothing.
   */
  activate(userId: string, expectedCiphertext: string, step: number, nowSeconds: number, keepSessionTokenHash: string | null): Promise<boolean>

  /** Records `step` for an ACTIVE enrolment only when it is strictly greater than the last used step. */
  consumeStep(userId: string, step: number): Promise<boolean>

  /**
   * Deletes the enrolment (secret and replay state) and revokes every other refresh token, atomically.
   * Returns false and revokes nothing when the user has no enrolment.
   */
  remove(userId: string, nowSeconds: number, keepSessionTokenHash: string | null): Promise<boolean>
}
```

Semantics of `keepSessionTokenHash`:
- It is the SHA-256 of the caller's refresh cookie, the same `sha256hex` value `auth.app.ts:167` stores.
- `null` means "keep none". The sprint 04 caller passes the current session's hash.
- That is how "revoke every **other** session" (brief rule 12) becomes one write.

### Task 5 — MfaService (core, `auth/mfa/mfa.service.ts`)

**Approach:** a class that depends only on the three contracts above plus `IClock`. It owns the state machine, and every slice uses it through `context.get('mfaService')`. *Why:* login verification (03), reset verification (03) and enrolment/strong re-auth (04) sit in three different slices. Putting the rules in core is the only VSA-legal way to share them.

Verbatim:
```ts
export type MfaStatus = 'none' | 'pending' | 'active'

export interface MfaEnrolmentStart {
  /** Base32 secret, returned ONLY here (brief rule 8). */
  secret: string
  otpauthUri: string
}

export type MfaConfirmResult = 'activated' | 'invalid-code' | 'no-pending'
export type MfaVerifyResult = 'ok' | 'invalid' | 'not-active'

export interface MfaServiceDependencies {
  repository: IMfaEnrolmentRepository
  cipher: IMfaSecretCipher
  totp: ITotpProvider
  clock: IClock
  /** Issuer label in the authenticator app. */
  issuer: string
}

/** Issuer the API wires by default. */
export const MFA_DEFAULT_ISSUER = 'BeechCMS'

export interface IMfaService {
  getStatus(userId: string): Promise<MfaStatus>
  startEnrolment(userId: string, accountName: string): Promise<MfaEnrolmentStart | 'already-active'>
  confirmEnrolment(userId: string, code: string, keepSessionTokenHash: string | null): Promise<MfaConfirmResult>
  verifyCode(userId: string, code: string): Promise<MfaVerifyResult>
  disable(userId: string, keepSessionTokenHash: string | null): Promise<boolean>
}

export class MfaService implements IMfaService {
  constructor(dependencies: MfaServiceDependencies)
}
```

Rules:
- `getStatus`: maps an absent row to `'none'`, otherwise the row status. It never touches the cipher, so it works without a key. That keeps sprint 03 able to ask "does this user need a code?" on every login without a key.
- `startEnrolment`:
  1. Return `'already-active'` for an active row, with no write.
  2. Otherwise: `generateSecret` → `cipher.encrypt(secret, userId)` (throws `MfaNotConfiguredError` **before any write** when the key is missing) → `savePending`.
  3. If `savePending` returns false (it became active in parallel), return `'already-active'`.
  4. Return the secret and `buildUri({ issuer, accountName, secret })`.
  - Calling it again on a pending row overwrites the pending secret (brief §4).
- `confirmEnrolment`:
  1. Return `'no-pending'` when the row is absent or active.
  2. Decrypt the pending secret and `totp.verify` at `clock.nowSeconds()`. `null` → `'invalid-code'`.
  3. Call `repository.activate(userId, row.secretCiphertext, step, now, keepSessionTokenHash)`. `false` (the secret was replaced by a parallel restart) → `'invalid-code'`. `true` → `'activated'`.
  - The confirming code's step is recorded, so it cannot be reused straight after for a strong re-auth (brief §4, accepted wait).
- `verifyCode`:
  1. Return `'not-active'` for an absent or pending row (brief rule 2).
  2. A malformed code → `'invalid'` before any crypto.
  3. Otherwise decrypt → `verify` → `null` = `'invalid'`; `consumeStep` false = `'invalid'` (replay, brief rule 5); else `'ok'`.
  - It never tells the caller *why* a code was invalid.
- `disable`: delegates to `repository.remove` and returns its result. The **caller** enforces fresh strong re-auth (brief rule 10, sprint 04). Disabling never needs the key, so a user can still drop MFA after the key is lost. Sign-in itself would already fail in that case, which is documented in sprint 06.
- Errors: `MfaNotConfiguredError` and `MfaCiphertextError` propagate unchanged, so callers map them (sprint 03/04). Nothing is logged here.
- Header: MIT SPDX.

### Task 6 — Core barrel (`packages/core/src/index.ts`)

After line 40 (`password-reset-token.repository.js`), add in this order:
```ts
export * from './auth/mfa/totp.js'
export * from './auth/mfa/mfa-secret-cipher.js'
export * from './auth/mfa/mfa-enrolment.repository.js'
export * from './auth/mfa/mfa.service.js'
```

### Task 7 — Migration `apps/api/migrations/0047_user_mfa.sql`

**Approach:** a new table separate from `users`. *Why:* credential material stays out of every `SELECT … FROM users` (listings, `AccountSummary`), and the absent/pending/active states map to "no row / row status".

Header comment block in the style of `0046_agent_intents.sql:1–12`, covering:
- what the table holds;
- that the secret is a `v1:` AES-GCM envelope under `MFA_ENCRYPTION_KEY` (not in the DB);
- that deleting the row is the lost-authenticator developer procedure;
- that there is no backfill.

DDL (verbatim):
```sql
CREATE TABLE IF NOT EXISTS user_mfa (
  user_id            TEXT    NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status             TEXT    NOT NULL CHECK (status IN ('pending', 'active')),
  secret_ciphertext  TEXT    NOT NULL,
  last_used_step     INTEGER,
  created_at         INTEGER NOT NULL,
  activated_at       INTEGER
);
```

- No extra index: every query is by primary key.
- No `wrangler.jsonc` edit (`migrations_dir`, `wrangler.jsonc:25`).

### Task 8 — `D1MfaEnrolmentRepository` (`apps/api/src/shared/db/repositories/d1-mfa-enrolment.repository.ts`)

**Approach:** copy the shape of `D1SessionRepository` (row type + `rowToRecord` + `constructor(private readonly db: D1Database)`). Use `db.batch` for the two compound writes, like `d1-user.repository.ts:137`. *Why:* this is the only file in the repo that may hold `user_mfa` SQL.

Rules per method:
- `findByUserId`: a single `SELECT … WHERE user_id = ?`, then `rowToRecord`.
- `savePending`: one `INSERT … VALUES (?, 'pending', ?, NULL, ?, NULL) ON CONFLICT(user_id) DO UPDATE SET secret_ciphertext = excluded.secret_ciphertext, created_at = excluded.created_at WHERE user_mfa.status = 'pending'`. Return `meta.changes === 1`. An active row is left byte-identical.
- `activate`: `db.batch` of two statements. Both carry the same guard `EXISTS/WHERE user_id = ? AND status = 'pending' AND secret_ciphertext = ?`.
  - **First**, revoke: `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND (? IS NULL OR token_hash <> ?) AND EXISTS (SELECT 1 FROM user_mfa WHERE …guard…)`.
  - **Then**, activate: `UPDATE user_mfa SET status = 'active', last_used_step = ?, activated_at = ? WHERE …guard…`.
  - Return true when the second statement changed one row. The order matters: once the activation runs, the guard no longer matches, so the revocation must come first in the same transaction.
- `consumeStep`: `UPDATE user_mfa SET last_used_step = ? WHERE user_id = ? AND status = 'active' AND (last_used_step IS NULL OR last_used_step < ?)`. Return `changes === 1`.
- `remove`: `db.batch`. Revoke (same token filter as `activate`, guarded by `EXISTS (SELECT 1 FROM user_mfa WHERE user_id = ?)`) **first**, then `DELETE FROM user_mfa WHERE user_id = ?`. Return true when the delete changed one row.
- No method ever selects, logs or returns plaintext. The repository never sees plaintext, only ciphertext.
- Header: BUSL SPDX (as `d1-session.repository.ts`).

### Task 9 — Env, Variables, wiring (`apps/api`)

- `apps/api/src/types.ts`, in `Env` right after `PRIVACY_MASTER_KEY?: string` (`:139`), with a doc comment in the style of its neighbours:
  ```ts
  /** 64 hex chars (32 random bytes). Encrypts stored TOTP secrets; never stored in D1. Changing it makes every MFA enrolment unreadable. */
  MFA_ENCRYPTION_KEY?: string
  ```
- In `Variables`, right after `privacyService` (`:181`):
  ```ts
  /** TOTP second-factor state machine (enrolment, verification, replay protection). */
  mfaService: IMfaService
  ```
  Add `IMfaService` to the existing `@beechcms/core` type import at `types.ts:13`.
- `apps/api/src/middleware/repository.middleware.ts`:
  - Add `mfaService?: IMfaService` to `RepositoryOverrides` next to `privacyService` (`:90`).
  - After `context.set('clock', …)` (`:155`), set `mfaService` to the override, or to a new `MfaService` with:
    - `repository: new D1MfaEnrolmentRepository(database)`
    - `cipher: createMfaSecretCipher(context.env.MFA_ENCRYPTION_KEY)`
    - `totp: new WebCryptoTotpProvider()`
    - `clock: resolvedClock`
    - `issuer: MFA_DEFAULT_ISSUER`
  - Extend the value import at `:40` and the type import at `:41`.
  - Construction never throws and does no I/O, so a missing key costs nothing for users without MFA (brief §4).
- `apps/api/test/fixtures.ts`: export `TEST_MFA_ENCRYPTION_KEY` as a fixed 64-hex literal next to `TEST_TIME_TRAP_SECRET` (`:14`), and add `MFA_ENCRYPTION_KEY: TEST_MFA_ENCRYPTION_KEY` to `TEST_ENV`. It is test-only and never reaches `.dev.vars` or a scaffolded project (the dev key is generated in sprint 02).

### Task 10 — Tests

All files open with the BUSL SPDX header (testing_conventions 1.2). Time comes from a local `clockAtSeconds` helper copied from `time-trap.test.ts:8`. There are no fake timers. Fixed literal keys/secrets are used, with no randomness in fixtures.

**`packages/core/src/auth/mfa/totp.test.ts`** — unit, beside the source. Fixture: the RFC 6238 Appendix B SHA-1 seed `12345678901234567890` as base32 `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ`. A comment cites the RFC and explains that the 6-digit values are the last 6 digits of the RFC's 8-digit values.

`describe('generateTotpCode')`:
- `it('matches the RFC 6238 SHA-1 vectors truncated to 6 digits')` — matrix over T = 59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000 → 287082, 081804, 050471, 005924, 279037, 353130.

`describe('WebCryptoTotpProvider')`:
- `it('accepts the code of the current step and returns that step')`.
- `it('accepts the codes of the previous and the next step')` — matrix of two cases, each returning its own step.
- `it('rejects a code two steps away')`.
- `it('rejects codes that are not exactly six digits')` — matrix: `'12345'`, `'1234567'`, `'12a456'`, `''`, `' 287082'` → null.
- `it('generates a 32-character base32 secret that differs between calls')`.
- `it('builds an otpauth URI with encoded issuer and account and the SHA1/6/30 parameters')`.

**`packages/core/src/auth/mfa/mfa-secret-cipher.test.ts`** — unit, beside the source. Fixture: a literal 64-hex key constant and a second different one.

`describe('AesGcmMfaSecretCipher')`:
- `it('round-trips a secret for the same user')`.
- `it('emits a v1 envelope with three parts and a fresh IV per call')`.
- `it('refuses to decrypt a ciphertext with another user id')` — rejects with `MfaCiphertextError`. Comment: the regression guard for AAD binding.
- `it('refuses a tampered ciphertext')` → `MfaCiphertextError`.
- `it('refuses an unknown envelope version')` — a `v2:` input → `MfaCiphertextError`.
- `it('refuses a ciphertext produced under another key')` → `MfaCiphertextError`.

`describe('createMfaSecretCipher')`:
- `it('returns a cipher that throws mfa_not_configured for a missing, blank or malformed key')` — matrix over `undefined`, `''`, a 63-hex string, a 64-char non-hex string. Both `encrypt` and `decrypt` reject with `MfaNotConfiguredError` (assert `.code`).

**`packages/core/src/auth/mfa/mfa.service.test.ts`** — unit, beside the source. Fixture:
- an in-test `IMfaEnrolmentRepository` fake backed by a `Map` (allowed: the repository interface is the I/O boundary, testing_conventions 3.10), declared as a local function inside the `describe`;
- the real `WebCryptoTotpProvider` and `AesGcmMfaSecretCipher` (pure collaborators, not mocked);
- `clockAtSeconds`;
- codes produced with `generateTotpCode` from the secret returned by `startEnrolment`.

`describe('MfaService')`:
- `it('reports none, then pending after start, then active after confirm')`.
- `it('returns the secret and an otpauth URI only from startEnrolment and stores only ciphertext')` — the stored record's `secretCiphertext` starts with `v1:` and does not contain the secret.
- `it('overwrites the pending secret when enrolment is started again')` — the first secret's code no longer confirms.
- `it('refuses to start enrolment while MFA is active')` → `'already-active'`, stored record unchanged.
- `it('throws mfa_not_configured on start without a key and writes nothing')`.
- `it('reports status without a key')` — `getStatus` resolves for an active row under `UnconfiguredMfaSecretCipher`.
- `it('rejects a wrong code at confirmation and stays pending')` → `'invalid-code'`.
- `it('returns no-pending when confirming without a pending enrolment')`.
- `it('treats a pending enrolment as not active at verification')` → `'not-active'`.
- `it('accepts a valid code once and rejects the same code again')` → `'ok'` then `'invalid'`. Comment: the regression guard for brief rule 5.
- `it('rejects the confirmation code when reused for verification in the same step')` → `'invalid'`.
- `it('rejects an older step after a newer one was accepted')` — the code for step-1 after step was consumed → `'invalid'`.
- `it('disables an active enrolment and reports none afterwards')`.
- `it('passes the kept session hash through to activate and remove')` — the fake records its arguments. This is the one bookkeeping assertion, because the subject is the hand-off.

**`apps/api/src/shared/db/repositories/d1-mfa-enrolment.repository.test.ts`** — repository tier as used by its neighbours (`D1TestDatabase` runs the real migrations through `node:sqlite`, pattern `d1-agent-intent.repository.test.ts:1–30`). Fixture: `seedTestUsers` with two users. Refresh token rows go in through `D1SessionRepository.saveRefreshToken` (real repository, no hand SQL for the action), with fixed literal hashes. Ciphertexts are literal `v1:` strings: the repository never interprets them.

`describe('D1MfaEnrolmentRepository')` with nested describes per method:
- `findByUserId` — `it('returns null for a user without enrolment')`.
- `savePending`:
  - `it('creates a pending row')` — assert the persisted row.
  - `it('replaces the secret of a pending row')`.
  - `it('returns false and leaves an active row unchanged')`.
- `activate`:
  - `it('activates a pending row, records the step and revokes every other session but the kept one')` — assert `user_mfa` and `refresh_tokens.revoked_at` per token.
  - `it('revokes all sessions when no session is kept')`.
  - `it('returns false and revokes nothing when the pending secret changed')`. Comment: the regression guard for the batch order.
  - `it('never touches another user's sessions')`.
- `consumeStep`:
  - `it('accepts a strictly newer step and rejects an equal or older one')` — sequence assertions on one row, a single arrangement (Rule 1.6).
  - `it('returns false for a pending row')`.
- `remove`:
  - `it('deletes the enrolment and revokes the other sessions')`.
  - `it('returns false and revokes nothing for a user without enrolment')`.
- Cascade — `it('drops the enrolment when the user is deleted')` — `DELETE FROM users` through direct SQL (a structural table, Rule 3.8). Assert that no `user_mfa` row remains.

No integration (workers) test this sprint: there is no HTTP surface to drive (Rule 4.1). The first one is in sprint 03.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```bash
# core: types + build + unit
pnpm --filter @beechcms/core run build
pnpm --filter @beechcms/core test

# api: types (TS 7 compiler) + unit/repository tier
cd apps/api && npx tsc --noEmit && cd ../..
pnpm --filter @beechcms/api exec vitest run src/shared/db/repositories/d1-mfa-enrolment.repository.test.ts

# migration applies cleanly on a fresh local DB
pnpm beech db:reset
pnpm beech db:migrate        # second run must be a no-op

# whole workspace, scoped to changed packages
pnpm beech test --diff
pnpm lint
```

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `packages/core/src/auth/mfa/` uses only `crypto.subtle` / `crypto.getRandomValues`: no `node:*` import and no new dependency in any `package.json`.
- [ ] Every exported symbol, constant and signature in Section 4 exists with exactly the given name and type. `MfaNotConfiguredError.code === 'mfa_not_configured'`, `MfaCiphertextError.code === 'mfa_ciphertext_invalid'`.
- [ ] RFC 6238 vectors pass. Drift is accepted at ±1 step and rejected at ±2.
- [ ] A code is accepted at most once per user. Older steps are rejected after a newer one.
- [ ] Ciphertexts are `v1:<iv>:<ct>`, authenticated against the user id. Unknown version, wrong user, wrong key and tampering all throw `MfaCiphertextError`.
- [ ] A missing, blank or malformed `MFA_ENCRYPTION_KEY` never throws at request wiring. Only `startEnrolment`/decrypt paths throw `mfa_not_configured`. `getStatus` and `disable` work without a key.
- [ ] `0047_user_mfa.sql` applies on `db:reset` and is a no-op on a second `db:migrate`. `ON DELETE CASCADE` from `users` is verified by test.
- [ ] `activate` and `remove` revoke other sessions in the same `db.batch` as the state change, and revoke nothing when the state change does not apply.
- [ ] No SQL against `user_mfa` outside `d1-mfa-enrolment.repository.ts`. No file under `apps/api/src/features/**` or `apps/dashboard/**` changed.
- [ ] `privacy.service.ts` public behaviour is unchanged (existing `privacy.service.test.ts` / `privacy.repository.test.ts` green without edits). `common/base64.ts` is not exported from the barrel.
- [ ] `context.get('mfaService')` is typed `IMfaService` and set on every request. `RepositoryOverrides.mfaService` is honoured.
- [ ] No secret, code, ciphertext or key in any log line, error message or thrown error text.
- [ ] All new test files follow `_config/testing_conventions.md` (header, naming, four zones, no fake timers, no randomness in fixtures).
- [ ] Every command in Section 5 exits 0.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

The executor MUST NOT build or modify:

- **Any HTTP route or handler**, including `/auth/login` changes, a login challenge, `/auth/mfa/verify` and any limiter registry entry → roadmap **03 MfaLoginGate**.
- **Password-reset changes** (`apps/api/src/features/password-reset/**`) → **03 MfaLoginGate**.
- **Security events / emitter / `logActivity` changes** → **03 MfaLoginGate** (emitter) and **04 MfaEnrolmentApi** (`mfa_enabled`/`mfa_disabled`).
- **Settings endpoints, strong re-authentication, the confirmation window, permission rows, the password-change flow** (`apps/api/src/features/settings/**`) → **04 MfaEnrolmentApi**.
- **Scaffolder / CLI / dev orchestrator key generation**: `bin/template.mjs`, `bin/create.mjs`, `packages/cli/**`, `scripts/dev-cli/**`, `apps/api/.dev.vars`, `.dev.vars.example`, `wrangler.jsonc` comments, `PRODUCTION_SECRETS` → **02 MfaKeyProvisioning**.
- **Any dashboard code**: Input OTP, QR library, i18n, `_config/design_system.html` → **05 MfaDashboard**.
- **Documentation** (`docs/**`, `CHANGELOG.md`) → **06 MfaDocs**.
- **`_config/database_workflow.md`** (stale step 2, system tables list) → tracked separately in issue #1070, not part of this feature.
- Brief §5 exclusions, which no sprint builds: key rotation / multiple keys / re-encryption, recovery codes, mandatory MFA, expiry of pending rows, other factors, trusted devices, notifications.
