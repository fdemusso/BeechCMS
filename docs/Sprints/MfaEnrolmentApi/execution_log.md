# Execution log — Sprint 04 MfaEnrolmentApi

Branch: `feature/mfa-core-foundation` (carries sprints 01–03, which this sprint builds on). Nothing committed.

## SECTION 6 — ACCEPTANCE CRITERIA

- [~] Verbatim blocks present. One deviation: `strongReauthFailure` has no explicit `: Response` return type. An explicit `Response` erased the typed output of `PUT /api/settings/password` in `AppType`, and `apps/dashboard` `tsc -b` failed (`settings.api.ts:28`, `never`). The inferred type is still a `Response`.
- [x] `sid` on every login and refresh token; refresh copies `confirmed_until`.
- [x] Window opens only through `POST /api/settings/reauth`, 300 s, fixed, session-bound, closed by revocation.
- [x] Confirm needs the window; disable never accepts it.
- [x] Activate, disable and password change keep the current session and revoke the others; no `sid` keeps none.
- [x] Strong re-auth failures answer 403, 429 or 503, never 401; codes go through `verifySecondFactor(..., 'reauth')`.
- [x] Missing key gives 503 `mfa-not-configured` at start; users without MFA can reauth and change the password.
- [x] Secret only in the start response (`Cache-Control: no-store`).
- [x] `mfa_enabled` / `mfa_disabled` / failed `reauth` code go through `emitSecurityEvent`; no new `ActivityAction` or `EntityType`.
- [x] No SQL on `refresh_tokens` / `user_mfa` in a slice; no cross-slice imports.
- [x] `factory.operations-parity`, `permission.middleware`, `factory.*` suites, flow suites and sprint 03 integration suites pass unedited.
- [x] No file under `apps/dashboard` changed; `tsc -b` passes.
- [x] New and edited tests follow `testing_conventions.md`.
- [x] Every SECTION 5 command exits 0 (after rework).

## Rework (review_report.md, REWORK_CODE)

1. `settings.schema.ts`: `currentPassword` is `z.string({ error: PASSWORDS_REQUIRED_MESSAGE }).optional()`, so a non-text value keeps the old 400 message. `settings.schema.test.ts`: removed the `currentPassword is missing` and `is empty` cases; the handler test `no window and no currentPassword answer 400 ...` covers them.
2. `verify-second-factor.test.ts`: `app.request` gets `{}` as env.
3. Finding 3 deviations (`strongReauthFailure` inferred type, exported `actorOf`) ratified by the review; unchanged.

## Validation

| Command | Result |
|---|---|
| `pnpm --filter @beechcms/core run build` | exit 0 |
| `pnpm --filter @beechcms/core test` | 80 files, 1505 tests passed |
| `pnpm --filter @beechcms/testing run build` | exit 0 |
| `cd apps/api && npx tsc --noEmit` | No errors found |
| `pnpm beech db:reset` | `0049_refresh_token_confirmation_window.sql` applied, 21 migrations |
| `pnpm beech db:migrate` | Migrations applied successfully |
| `pnpm --filter @beechcms/api run build` | exit 0 |
| `cd apps/dashboard && npx tsc -b` | exit 0, no errors |
| `pnpm beech test --diff` | exit 0, PASS (integration 858/858; changed-line coverage PASS, 28 files) |
| `cd apps/api && npx tsc --noEmit` (rework) | exit 0 |
| `pnpm lint` | exit 0, no issues |
| `graphify update .` | 34154 nodes, 49767 edges |
