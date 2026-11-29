# Verdict
PASS

# Findings

No blocking findings. The one blocking finding of the previous round (missing status dot) is fixed.

Non-blocking (no action needed to pass):

1. Runtime verification (Process step 3) was **not performed** in either review round; see Verification Evidence. The human gate should decide whether to accept that or exercise the flows before merging.
2. `apps/dashboard/package.json` declares `input-otp@^1.5.0` and `uqr@^0.1.3`. The plan says `^1.4.2` and `^0.1.2`. Both ranges accept the resolved versions and `pnpm-lock.yaml` agrees, so this is cosmetic.
3. `use-login-form.test.tsx` asserts the English copy of `codeError` / `passwordError`. The plan makes the hook return translated strings and the existing suite already asserts `passwordError` text, so I did not treat it as a MUST violation.
4. `login-form.test.tsx` mocks `useLoginForm`, so the real `onComplete` → `handleCodeSubmit()` path is not exercised end to end. `use-login-form.test.tsx` covers `handleCodeSubmit` itself.
5. The status dot is found in the test by `data-testid="two-factor-status-dot"`. It is `aria-hidden`, so a test id is the only handle; the visible text (`app.on`) carries the status for assistive technology.

# Verification Evidence

Scope note: sprints 01–04 are committed on this branch, and sprint 05 is uncommitted. `git diff devs...HEAD` therefore shows only the earlier sprints. I reviewed sprint 05 as the working tree against `HEAD` (all under `apps/dashboard`, `_config/design_system.html`, `pnpm-lock.yaml` and the planning ROADMAP).

This is a second round after REWORK_CODE. `find apps/dashboard/src _config -newer <previous report>` lists exactly three files: `components/ui/settings-section.tsx`, `two-factor-section.tsx` and `two-factor-section.test.tsx`. Everything else is unchanged since the first round, so its findings and checks stand (listed below as carried over).

Re-verification of finding 1:
- `two-factor-section.tsx:51–56` renders `<span data-testid="two-factor-status-dot" aria-hidden="true" className="size-2 rounded-full bg-status-live" />` beside the label only when `status === "active"`, with the label text next to it, as Task 8 requires.
- `settings-section.tsx:57` widens `SettingsRow.label` from `string` to `ReactNode`. The `<Label>` / `<p>` branches at the call site are unchanged, so existing rows behave as before. Adding that file is a small, deliberate widening outside the plan's file list; it is the first of the two options the previous report offered.
- `two-factor-section.test.tsx:49–59` is an `it.each` over `none` / `pending` / `active` asserting 0 / 0 / 1 dots. It was not conditional and has one act.

SECTION 5 commands, re-run by me this round:

| Command | Observed |
|---|---|
| `pnpm install` | exit 0, "Already up to date" |
| `pnpm --filter @beechcms/core run build` | `tsc` ok |
| `pnpm --filter @beechcms/api run build` | esbuild ok, `dist/index.js` 764.8kb |
| `cd apps/dashboard && npx tsc -b` | "TypeScript: No errors found" |
| `pnpm --filter @beechcms/dashboard test` | 2533 tests passed (2533), exit 0 (2530 before the rework, plus the 3 `it.each` rows) |
| `node scripts/check-design-tokens.mjs --format agent <every changed/new file under apps/dashboard/src>` | printed nothing, exit 0 |
| `pnpm lint:design` | exit 0 |
| `pnpm --filter @beechcms/dashboard run build` | exit 0 |
| `pnpm lint` | "ESLint: No issues found", exit 0 |
| `pnpm beech test --diff` | "PASS Tests", "PASS Coverage: all 32 changed file(s) meet the changed-line threshold", exit 0 |
| `graphify update .` | not re-run (it only refreshes the knowledge graph) |

Invariant audit (re-run):
- `git status --short apps/api packages` is empty: nothing under `apps/api` or `packages/` changed.
- Grep for `features/settings` inside `features/auth` and `pages/reset-password`, and for `features/auth` inside `features/settings`, returns nothing: no cross-slice import.
- Grep for `console.*`, `localStorage`, `sessionStorage` over `mfa-enrolment-dialog.tsx`, `two-factor-section.tsx`, `confirm-credentials-dialog.tsx` and `use-login-form.ts` returns nothing.
- `design-ok`: the only added lines are the two in `components/ui/qr-code.tsx:44,46`. The one at `profile-tab.tsx:128` is not in the diff (`git diff HEAD -U0` on that file shows 0 `design-ok` lines).
- No D1 access, hardcoded field name or Branch ID code in the diff; the sprint writes no SQL.

Carried over from round 1 (files unchanged since):
- Verbatim building blocks compared against the plan and matching: `TotpCodeInputProps`, `ApiErrorBody.code`, the seven `useLoginForm` members, `StrongReauthPayload`, `MfaEnrolment`, the `MfaStatus` re-export, the five `settingsApi` members, `SECURITY_PROBLEM_MESSAGES` (11 rows), `SecurityProblem`, `securityProblem`, `securityProblemMessageKey`, `ConfirmCredentialsDialogProps`, `MfaEnrolmentDialogProps`, `QrCodeProps`, `NO_REFRESH_PATHS`.
- Secret handling: `useStartMfaEnrolment` has `gcTime: 0`; `TwoFactorSection` drops the `MfaEnrolment` on every close; the challenge is held in a `useRef` only.
- Locales: 55 new keys of `en.json` present in `it`, `de`, `es`, `fr`; copy rules hold (`errors.notConfigured` names `npx beech init` and `wrangler secret put MFA_ENCRYPTION_KEY`; `errors.invalidCredentials` says "password or code"; `login.mfa.invalid` does not say which of code or challenge failed; `disable.desc` and `enrol.desc` mention other sessions being signed out).
- Design system: three component entries and the "Sensitive operations" pattern are in `_config/design_system.html`; `#design-tokens` untouched.
- Test audit (§8): SPDX header, one tier, four zones, one act; no `any`, fake timers, `.skip` / `.only`, `try/catch` or conditional assertions. Every case listed in the plan's Tests section exists.
- Acceptance criteria: all 14 items met, including the status dot rule inside Task 8.

Runtime verification: **not performed.** I did not start `pnpm beech dev`, Docker or a browser. Nothing in this review observed the login code step, the enrolment dialog (QR scan, nested re-auth), the turn-off dialog, the reset-page code field, the status dot, or the password form against a live API. The stage contract asks for this on user-visible sprints; your saved preference is to look at UI yourself unless asked. The test suite does not substitute for it.

# Sprint Documentation
- Sprint 05 `MfaDashboard` builds the dashboard half of optional TOTP two-factor authentication. No API or core change; it calls the contracts of sprints 03–04.
- Login gets a code step. After a correct password for an account with active MFA, the challenge is held in a `useRef` only and the form posts `/auth/mfa/verify`. A 401 keeps the step open, a 429 returns to the password step, and "Start over" always works. `/auth/mfa/verify` joins `NO_REFRESH_PATHS`, so a wrong code never triggers a refresh or a redirect.
- The reset page asks for the code when the API answers `mfa_required`, and keeps the token and the typed password.
- Settings: a two-factor section on the account tab, with a status dot beside the label when active. Enrolment runs in a dialog with a locally encoded QR (`uqr`), a copyable secret and an `otpauth://` link. The secret lives only in that dialog's props and is never shown again.
- `reauth-required` on confirm opens the reusable `ConfirmCredentialsDialog`, then confirm is retried once. Turning two-factor off always asks for fresh password plus code and never uses the 5-minute window. The password form sends `mfaCode` when MFA is active and shows security problems inline.
- Shared UI: `TotpCodeInput` (over a hand-written shadcn `input-otp.tsx`), `QrCode` and the "Sensitive operations" pattern, registered in the design system.
- Deviations: the shadcn CLI was not run (the plan's manual fallback was used); work stayed on `feature/mfa-core-foundation` because sprints 01–04 are not in `devs`; `SettingsRow.label` widened to `ReactNode` to carry the status dot (not in the plan's file list); dependency ranges are `^1.5.0` / `^0.1.3`.
- Known limitations: no client-side challenge timer, no "current session" marker, no cancel of a pending enrolment. Runtime behaviour has not been verified against a live stack.
