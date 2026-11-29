# Execution log — Sprint 05 MfaDashboard

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] Every verbatim building block exists with the plan's name and signature: `TotpCodeInputProps`, `ApiErrorBody.code`, the seven `useLoginForm` members, `StrongReauthPayload`, `MfaEnrolment`, the `MfaStatus` re-export, the five `settingsApi` members, `SECURITY_PROBLEM_MESSAGES` (11 rows), `SecurityProblem`, `securityProblem`, `securityProblemMessageKey`, `ConfirmCredentialsDialogProps`, `MfaEnrolmentDialogProps`, `QrCodeProps`.
- [x] `/auth/mfa/verify` is in `NO_REFRESH_PATHS`; `api-fetch.test.ts` proves no refresh and no redirect on its 401.
- [x] Login with active MFA shows the code step. Challenge held in a `useRef` only; a 429 returns to the password step; "Start over" drops the challenge.
- [x] Reset asks for the code on `mfa_required` and keeps token and typed password.
- [x] Settings enrol (local QR, copyable secret, `otpauth://` link, first code), re-auth on `reauth-required` with one retry, and turn off with password plus code.
- [x] The secret lives only in the enrolment dialog's props. `useStartMfaEnrolment` has `gcTime: 0`; the section drops the enrolment on every close.
- [x] The password form sends `mfaCode` when MFA is active and shows known security problems in `#password-form-error`.
- [x] `mfa-enabled`, `mfa-disabled`, `reauth` and `wrong-code` render as activity labels.
- [x] Every new string is in all five locales; locale suites pass. Icons only from `@/components/icons`.
- [x] `check-design-tokens` prints nothing for the changed files. The only `design-ok` lines are the two in `qr-code.tsx`.
- [x] `TotpCodeInput`, `QrCode`, `ConfirmCredentialsDialog` and the "Sensitive operations" pattern are in `_config/design_system.html`.
- [x] `features/auth` and `features/settings` do not import each other. Nothing under `apps/api` or `packages/` changed.
- [x] New and edited tests follow `_config/testing_conventions.md` (one tier, one act, named results, no `any` in new code, no fake timers).
- [x] Every command in SECTION 5 exits 0.

## SECTION 5 — VALIDATION

| Command | Result |
|---|---|
| `pnpm --filter @beechcms/dashboard add input-otp@^1.4.2 uqr@^0.1.2` | Done |
| `pnpm --filter @beechcms/core run build` | Done |
| `pnpm --filter @beechcms/api run build` | Done |
| `cd apps/dashboard && npx tsc -b` | TypeScript: No errors found |
| `pnpm --filter @beechcms/dashboard test` | 293 files, 2530 tests passed |
| `node scripts/check-design-tokens.mjs --format agent <changed files>` | prints nothing |
| `pnpm lint:design` | exit 0 |
| `pnpm --filter @beechcms/dashboard run build` | built |
| `pnpm beech test --diff` | PASS Tests, PASS Coverage (32 changed files) |
| `pnpm lint` | ESLint: No issues found |
| `graphify update .` | 34201 nodes, 49953 edges |

## Deviations from the plan

- Branch: stayed on `feature/mfa-core-foundation`. Sprints 01–04 are not in `devs`, so a branch from `devs` could not build this sprint.
- shadcn CLI not run (interactive overwrite prompts). Took the plan's fallback: `pnpm add input-otp` and `input-otp.tsx` written by hand.

## Rework (review_report.md, REWORK_CODE)

- [x] Finding 1: two-factor row renders `size-2 rounded-full bg-status-live` dot beside the label only when `active`. `SettingsRow.label` widened to `ReactNode` (`settings-section.tsx`); existing `<Label>` / `<p>` behaviour unchanged.
- [x] `two-factor-section.test.tsx`: one `it.each` asserts the dot for `active` and none for `none` / `pending`.

| Command | Result |
|---|---|
| `cd apps/dashboard && npx tsc -b` | No errors |
| `vitest run src/features/settings src/components/ui` | 42 files, 305 tests passed |
| `node scripts/check-design-tokens.mjs --format agent <changed files>` | 0 violations |
| `pnpm lint:design` | 0 violations |
| `pnpm lint` | 20 tasks successful |
| `graphify update .` | 34211 nodes, 49961 edges |
