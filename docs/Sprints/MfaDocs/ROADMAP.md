# ROADMAP — Optional TOTP second factor for the dashboard (MFA)

Source brief: `stages/00_ideation/output/feature_brief.md`.

The feature does not fit one sprint. It needs merges in order (core primitives and storage, then the API slices that use them, then the dashboard that calls the API) and it spans boundaries that are validated on their own (scaffolder/CLI, auth slice, settings slice, dashboard, docs).

Status legend: `[ ]` pending · `[~]` planned (detailed plan in `output/`) · `[x]` shipped (plan archived in `docs/Sprints/`).

---

## [x] 01 — `MfaCoreFoundation`
**Goal:** Core TOTP, versioned secret encryption, the MFA enrolment store and the `mfaService` context variable. Nothing calls it over HTTP yet.
**Deliverables:** `packages/core/src/auth/mfa/` (TOTP provider + RFC 6238 implementation, AES-GCM `v1:` secret cipher bound to the user id, `IMfaEnrolmentRepository` contract, `MfaService` with the pending/active/replay rules), shared base64 helpers taken out of `privacy.service.ts`, migration `0047_user_mfa.sql`, `D1MfaEnrolmentRepository`, `MFA_ENCRYPTION_KEY` on `Env`, `mfaService` on `Variables` wired in `repositoryMiddleware`, and a test key in `TEST_ENV`.
**Depends on:** nothing.

## [x] 02 — `MfaKeyProvisioning`
**Goal:** Every project gets a random `MFA_ENCRYPTION_KEY` without anyone doing crypto by hand, and no environment ships a known key.
**Deliverables:** `bin/template.mjs` (`buildDevVars` + `PRODUCTION_SECRETS`), `packages/cli/src/commands/init.ts` backfill (generalise `ensurePrivacyMasterKey` into a per-key helper; it never overwrites a value), `scripts/dev-cli/orchestrator.ts` bootstrap backfill, `packages/cli/src/lib/key-model.ts` list of generated encryption keys (`GENERATED_ENCRYPTION_KEYS`; at planning time `MIGRATED_PRODUCTION_SECRETS` was deliberately left alone, because `keys:migrate` rotates every entry in it), `bin/create.mjs` end-of-setup warning, `apps/api/.dev.vars.example` and the `apps/api/wrangler.jsonc` secret comments. Tests next to each touched module.
**Depends on:** 01 (the key format, 64 hex characters, is fixed by `createMfaSecretCipher`).

## [x] 03 — `MfaLoginGate`
**Goal:** Two-phase login and a password reset that cannot get around the second factor.
**Deliverables:** auth slice (`apps/api/src/auth/auth.app.ts`): the password step returns a 5-minute login challenge (a signed short-TTL token, no server state, can be reused), new `POST /auth/mfa/verify`, generic errors that look the same for password and code, matched timing. A dedicated `mfaVerify` + `mfaVerifyAccount` limiter, stricter than `login`/`loginAccount`. The password-reset slice requires the code when MFA is active and revokes all sessions. A shared security-events emitter (`apps/api/src/shared/services/security-events/`) wraps `logActivity` and is the extension point for later consumers. Integration tests in each slice.
**Decided at planning:**
- The per-account bound IS shared across isolates. It is a durable attempt window on `user_mfa` (migration `0048`, `reserveAttempt`), enforced inside `MfaService.verifyCode`, which now also returns `'locked'`.
- The emitter event types are `mfa_verify_failed` (flow `login` | `password-reset`) and `password_reset_with_mfa`. They map onto the existing `login_failed` / `security_alert` / `update` actions, with no new `ActivityAction`.
- A shared `verifySecondFactor` (`shared/services/second-factor/`) is used by both slices.
- The dashboard gets only a type-narrowing placeholder in `use-login-form.ts`.
**Depends on:** 01 (`mfaService.verifyCode`, `getStatus`). Lands before 04, so no active enrolment can ever exist without the login gate.

## [x] 04 — `MfaEnrolmentApi`
**Goal:** Enrol, confirm, disable, plus the reusable strong re-authentication and the 5-minute confirmation window.
**Deliverables:** settings slice endpoints (status, start, confirm, disable) and the permission rows for them. A shared strong re-auth service (password + code when active). The confirmation window is fixed at 5 minutes and tied to the session, so it dies at sign-out or revocation. Password change accepts the window, disabling MFA never does. Changing the MFA state revokes the user's other sessions (repository `keepSessionTokenHash` from 01). Security events `mfa_enabled` / `mfa_disabled` through the emitter from 03 (new `SecurityEvent` members mapped to `update`/`user` with an `op`, not new actions). The code check in strong re-auth goes through `verifySecondFactor` with a new `reauth` flow, so it inherits the limiters and the durable attempt window, and `'locked'` maps to 429. A missing key surfaces as an actionable `mfa_not_configured` error. Integration tests.
**Decided at planning:**
- The refresh cookie never reaches `/api/*` (path `/auth`). The session is therefore named by a new `sid` claim (`refresh_tokens.id`) in every dashboard access token.
- The window is `refresh_tokens.confirmed_until` (migration `0049`). It is opened only by `POST /api/settings/reauth`, read only through an active row, and copied on refresh rotation.
- Strong re-auth stays slice-local (`features/settings/strong-reauth.ts`), not shared. All its consumers are in the settings slice.
- Routes: `POST /api/settings/reauth`, `GET /api/settings/mfa`, `POST /api/settings/mfa/enrolment`, `POST /api/settings/mfa/enrolment/confirm`, `POST /api/settings/mfa/disable`.
- Confirm requires an open window. Disable always requires a fresh password + code.
- Failures answer 403/429/503, never 401, because the dashboard replays a 401 after a refresh, which would spend two code attempts. `PUT /api/settings/password`'s wrong password moves from 401 to 403.
- Errors use the settings slice's problem `type` keys, so `mfa_not_configured` becomes `type: 'mfa-not-configured'`. The full table is `SECURITY_PROBLEMS` in the plan.
- Password change now keeps the current session (brief rule 12) and accepts `mfaCode` inline.
**Depends on:** 01, 03 (emitter, limiter registry entries).

## [x] 05 — `MfaDashboard`
**Goal:** Code entry at login and an enrolment panel in settings.
**Deliverables:** shadcn Input OTP restyled with design system tokens and registered in `_config/design_system.html`. The login second step, a settings security section (QR generated in the browser with a lightweight library, the copyable secret, the `otpauth://` link, the confirm step, disable through strong re-auth). A reusable confirm-credentials dialog that calls `POST /api/settings/reauth` and opens on `reauth-required`. The password form sends `mfaCode` when MFA is active, and handles `mfa-code-required` / `invalid-credentials` (now 403). The reset page asks for the code on `mfa_required`. Replace the sprint 03 placeholder branch in `use-login-form.ts`. Add `/auth/mfa/verify` to `NO_REFRESH_PATHS`, and treat a 429 from it as "back to the password step". Add the `settings.activity.reasons.wrong-code` label and the `settings.activity.ops.mfa-enabled` / `mfa-disabled` / `reauth` labels. i18n strings in every locale. Dashboard unit tests.
**Decided at planning:**
- New dependencies: `input-otp` (the shadcn Input OTP) and `uqr` (zero-dependency QR matrix, drawn as an inline SVG).
- One shared code field, `components/ui/totp-code-input.tsx`, and one `components/ui/qr-code.tsx`. Both are registered in the design system.
- The reusable confirmation is one dialog, `ConfirmCredentialsDialog` (settings slice), used for re-auth and for disable. Re-auth is reactive: it opens on `reauth-required` from confirm, then retries confirm once with the same code. There is no up-front re-auth and no gate hook.
- The enrolment runs in a dialog. The secret lives only in that dialog's props, and the start mutation has `gcTime: 0`.
- The login code step has no client-side challenge timer. A 401 means "wrong code or expired sign-in", and "Start over" is always offered.
- The `auth` activity rows now render `op` (for `reauth`).
- The password form keeps inline credentials and never uses the window.
- `ApiErrorBody` gains `code` for the `/auth/*` `{ error, code }` bodies.
- Not built: a current-session marker, which is not in the brief and has no API flag.
**Depends on:** 03, 04 (public contracts via the typed client / `AppType`).

## [~] 06 — `MfaDocs`
**Goal:** Operator and user documentation.
**Deliverables:** update `docs/manage/environments.md` (the key, production `wrangler secret put`, the warning that the key must not change). A new MFA page: what it protects, enrol, sign in, the 5-minute confirmation, and the lost-authenticator developer procedure (clear the `user_mfa` row through D1). The lockout trade-off: someone who holds the password can keep the account in the 15-minute attempt window. A lost key also blocks disabling MFA, because strong re-auth must verify the code, so the D1 procedure is the way out. `docs/reference/auth-endpoints.md` is already updated by 03 and 04 as each sprint ships. Changelog entry. Proposals for the three follow-up issues from brief §5.
**Depends on:** 02–05 (documents what actually shipped).
