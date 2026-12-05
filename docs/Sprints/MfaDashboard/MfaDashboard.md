# Sprint 05 — MfaDashboard

Feature: optional TOTP second factor for the dashboard. Roadmap: `output/backlog/ROADMAP.md` (sprint 05 of 06). Already shipped:
- 01 `MfaCoreFoundation`: `mfaService`, `TOTP_DIGITS`, `MfaStatus`.
- 02 `MfaKeyProvisioning`: `MFA_ENCRYPTION_KEY` in every environment.
- 03 `MfaLoginGate`: the challenge from `POST /auth/login`, `POST /auth/mfa/verify`, and `mfaCode` on `POST /auth/reset-password`.
- 04 `MfaEnrolmentApi`: `/api/settings/reauth`, `/api/settings/mfa*`, the 5-minute window, `mfaCode` on `PUT /api/settings/password`, and the `SECURITY_PROBLEMS` vocabulary.

Every server contract this sprint calls exists and is documented in `docs/reference/auth-endpoints.md`. This sprint builds only the dashboard.

### Pre-Computation Analysis

**Graph refreshed** with `graphify update . --force` before any query.

**a) God nodes found with the CLI**
- `createApiFetch()` (`lib/http/api-fetch.ts:51`). `affected --depth 2` returns `lib/api.ts` / `buildFetch()` and, through it, every `*.api.ts` module of every feature (content, trash, transfer, views, automations, backrefs, media, `use-login-form.ts`) and their tests. It is the highest fan-in node the sprint touches. The change is one string in `NO_REFRESH_PATHS`, so the refresh-and-replay behaviour of every other path stays as it is.
- `settingsApi` (`features/settings/api/settings.api.ts:17`). Fan-in: `use-settings.ts`, `profile-tab.tsx`, `security-tab.tsx`, `storage-tab.tsx`, `use-general-tab.ts`, `use-content-languages.ts`, `use-notification-pref-toggle.ts`, `index.ts`, and their tests. The sprint only adds members, plus one optional field on `changePassword`'s payload.
- `SecurityTab()` (`security-tab.tsx:185`). Fan-in: `account-tab.tsx`, `settings-dialog.tsx`, `settings-dialog-host.tsx`, `index.ts`, `account-tab.structure.test.tsx`, `settings-dialog.test.tsx`. The new section renders inside it.
- `describeActivity()` (`lib/activity-presentation.ts:93`). Fan-in: `security-tab.tsx` / `ActivityRow()`, `activity-presentation.test.ts`.
- `useLoginForm()` (`use-login-form.ts:41`). Fan-in: `login-form.tsx` / `LoginForm()`, `index.ts`, `App.tsx`, `use-login-form.test.tsx`, `login-form.test.tsx`.
- `rpc` (`lib/rpc.ts:16`) is typed as `hc<AppType>`. The server routes for this sprint are already in `AppType`, so the dashboard needs no server change.

**b) Architectural boundaries affected**
- `@beechcms/core`: **no change.** The dashboard imports `TOTP_DIGITS` (runtime) and `type MfaStatus` from the package root (`index.ts:41,44`). Other dashboard files already import runtime values from there (`relation.tsx:7`).
- `apps/api`: **no change.** The dashboard only needs `pnpm --filter @beechcms/api run build` to refresh `dist/routes.d.ts`.
- `apps/dashboard`:
  - Shared UI: two new system components, `components/ui/totp-code-input.tsx` (built on the new shadcn `input-otp.tsx`) and `components/ui/qr-code.tsx`.
  - `lib/http/`: `NO_REFRESH_PATHS`, and `ApiErrorBody.code`.
  - `features/auth/`: the code step of the login form.
  - `pages/reset-password/`: the code field.
  - `features/settings/`: the API members and hooks, a two-factor section, an enrolment dialog, a reusable confirm-credentials dialog, the security problem mapping, the password form, the activity labels and the registry bookmark.
  - Locales: all five.
- `_config/design_system.html`: three component entries and one pattern.

**c) `graphify affected` impact output**
- `affected "useLoginForm" --depth 2` → `login-form.tsx`, `LoginForm()`, `use-login-form.test.tsx`, `login-form.test.tsx`, `index.ts`, `App.tsx`. The hook keeps every returned member and adds new ones, so `LoginForm` and `App.tsx` compile unchanged. `use-login-form.test.tsx:114` (the sprint 03 placeholder case) is replaced on purpose.
- `affected "createApiFetch" --depth 2` → the full API-module fan-in listed in (a). Only `/auth/mfa/verify` changes behaviour. `api-fetch.test.ts` gets one new case and none of its existing cases change.
- `affected "SecurityTab" --depth 2` → `account-tab.tsx`, `settings-dialog.tsx`, `settings-dialog-host.tsx`, `index.ts`, and two test files:
  - `account-tab.structure.test.tsx:20–29,42–44` mocks `../hooks/use-settings` without the new hooks and asserts exactly four headings. Both are deliberate contract changes and are edited here.
  - `settings-dialog.test.tsx` mocks the tab modules, so it is unaffected.
- `affected "describeActivity" --depth 2` → `security-tab.tsx`, `activity-presentation.test.ts`. Its output for existing rows does not change, except that an `auth` row with an `op` gains that label in `detail`.
- `affected "settingsApi" --depth 2` → see (a). `profile-tab.test.tsx:8` mocks `../hooks/use-settings` and must gain `useMfaStatus`, because `PasswordSection` will call it.
- `affected "PasswordSection"` → "No affected nodes found" (private component). Grep: it is reached only through `ProfileTab`. `affected "ResetPasswordPage"` → "No unique node match". Grep: its only importers are `lazy-pages.tsx` and `pages/reset-password.test.tsx`.
- `path "useLoginForm" "settingsApi"` → 4 hops, joined only through the shared `rpc.ts`. `features/auth` and `features/settings` do not import each other.
- **Not visible in the graph, found by grep:**
  - The 401 from `/auth/mfa/verify` is a verdict. Today `apiFetch` would refresh, fail, and call `onSessionExpired()` (`lib/api.ts:77`). That is a full-page redirect to `/login` and a lost challenge. This is why Task 2 exists.
  - `ApiErrorBody` (`api-error.ts:18`) has no `code` member, but `/auth/*` answers `{ error, code: 'mfa_required' | 'mfa_invalid' | 'mfa_unavailable' }`.
  - `describeActivity`'s `auth` case (`activity-presentation.ts:139–148`) never reads `op`, so an `op: 'reauth'` label added only to the locales would never show.
  - The locale tests fail on any key deeper than 5 segments, on a translated copy of a generic verb (`locales.test.ts:103–108`), and on a source key missing from `en.json` (`locale-keys.test.ts:38`).

### VETO Audit

- **Botanical invariant.** The sprint writes no SQL and no repository code, and touches no `content_*` table or Branch ID. All data comes through the typed `rpc` client against `@beechcms/api` routes that reach D1 only through `@beechcms/core` contracts. **PASS.**
- **VSA.**
  - `features/auth` (login code step) and `features/settings` (enrolment, credentials dialog, password form) never import each other.
  - What both need is shared UI (`components/ui/totp-code-input.tsx`), and `TOTP_DIGITS` comes from `@beechcms/core`.
  - The reset page (`pages/`) imports only `components/ui` and `lib`.
  - The security problem mapping is slice-local (`features/settings/lib/`). Its only consumers are in that slice, and the auth and reset flows use the different `{ error, code }` vocabulary of `/auth/*`.
  - **PASS.**
- **Cloudflare purity.** No new binding, worker or migration. The QR code is computed in the browser (brief §4). The secret never leaves the page except to the user's own authenticator. **PASS.**
- **YAGNI, and the decisions it forced.**
  - *Dependencies:* `input-otp@1.4.2` (required by the shadcn Input OTP, brief §4) and `uqr@0.1.2` (zero-dependency QR encoder that returns a boolean matrix). Rejected: `qrcode` (much larger, ships a canvas renderer we do not need) and any hosted QR service (forbidden by the brief).
  - *One code field component* (`TotpCodeInput`) for five call sites. Without it, the 6-slot composition, digit pattern, paste cleaning and `one-time-code` autocomplete would be copied five times.
  - *The reusable confirmation mechanism is one dialog* (`ConfirmCredentialsDialog`) used by two consumers:
    - re-auth (`POST /api/settings/reauth`), opened when confirm answers `reauth-required`;
    - disable (`POST /api/settings/mfa/disable`), which always needs fresh credentials.
    Rejected: a promise-based "gate" hook. It has one consumer today, and the retry is three lines in that consumer.
  - *Re-auth is reactive, not up front.* Confirm is the only route that answers `reauth-required`. Asking only then means one mechanism and no guessing about a window state the API never exposes. After a successful re-auth the confirm is retried once with the same code, because the code was not consumed (the window check runs first, `security.router.ts:101`).
  - *No client-side challenge timer.* A 401 on the code step says "wrong code or expired sign-in" and the step always offers "Start over". The API never says which of the two failed (brief §4), so the dashboard does not guess either.
  - *The password form keeps inline credentials.* It sends `mfaCode` when MFA is active and never uses the window. That flow needs no dialog.
  - *Not built:* a "current session" marker in the sessions list. It is not in the brief or the roadmap entry, and the API has no `current` flag.
- **Design system.**
  - Every new view has one filled primary Button: the enrolment dialog's "Activate", the credentials dialog's submit (`destructive` for disable), the login code step's submit and the reset submit.
  - The settings section's actions are `outline`, because the account page already has "Save changes".
  - Errors use `FieldError` / `SettingsFieldError` with no raw colours.
  - The QR uses `// design-ok`: a scannable code must stay dark-on-light in both themes.

**Verdict: approved, no VETO.**

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprints 03 and 04 gave the API a complete second factor that no person can use yet:
- login answers a challenge the dashboard turns into a generic error (`use-login-form.ts:107–112`);
- the reset page treats `mfa_required` as an invalid link;
- nothing in the UI can enrol.

This sprint closes the loop, and it must land before 06 (`MfaDocs`), because the docs describe the screens that ship here.

VSA: `features/auth` owns the login code step and `features/settings` owns enrolment, disabling and the credentials dialog. They share only `components/ui` primitives and `@beechcms/core` constants. Every server interaction goes through the typed `rpc` client, so the Botanical Engine stays the only path to D1.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**HTTP layer.**
- `rpc` = `hc<PickResponseByStatusCode<AppType, 2xx>>('/')`, which goes through `apiFetch` (`lib/rpc.ts:16–20`).
- `apiFetch` = `createApiFetch({ getAccessToken, refreshAccessToken, onSessionExpired })` (`lib/api.ts:83–88`).
- On a 401 outside `NO_REFRESH_PATHS = ['/auth/login', '/auth/refresh']` (`api-fetch.ts:27`) it refreshes once and replays. If the refresh fails it calls `onSessionExpired`, which is `location.replace('/login')` (`api.ts:77–81`).
- Every non-2xx throws `ApiError { status, data }` (`api-error.ts:33`).
- `problemCode(error)` returns the last segment of `data.type` (`api-error.ts:51`).

**Login.**
- `useLoginForm` (`features/auth/components/login-form/use-login-form.ts`) owns state, client validation and `rpc.auth.login.$post`.
- `"mfaRequired" in data` is a placeholder (`:107–112`).
- It stores the token with `useAuth().setToken` and navigates to `safeReturnTo(searchParams.get('returnTo'))`.
- `LoginForm` (`login-form.tsx`) renders the Card, the two columns and the illustrations.

**Reset.**
- `ResetPasswordPage` (`pages/reset-password/ResetPasswordPage.tsx`) posts `{ token, password, locale }` (`:76`).
- Any 400 becomes `resetPassword.invalidToken` (`:80–81`).

**Settings, account tab.**
- `AccountTab` = `ProfileTab` (profile, password) + `SecurityTab` (sessions, activity) (`account-tab.tsx`).
- The sections use `SettingsSection` / `SettingsRow` / `SettingsActions` / `SettingsFieldError` (`components/ui/settings-section.tsx`). The bookmarks come from `SETTINGS_ENTRIES[0].sections` (`settings-registry.ts:86–90`).
- `PasswordSection` (`profile-tab.tsx:209–309`) sends `{ currentPassword, newPassword }` and toasts `err.data?.detail`.
- Hooks are in `hooks/use-settings.ts`, with keys under `SETTINGS_QUERY_KEYS` (`:10–19`).
- `describeActivity` maps `op` through `settings.activity.ops.*` for every entity except `auth`, which maps only `reason` through `settings.activity.reasons.*`.

**UI primitives.**
- The following exist: `Dialog*` (`dialog.tsx`), `Field*` (`field.tsx`), `InputGroup*` (`input-group.tsx`), `PasswordInput`, `Input`, `Button`, `Skeleton`, `toast` (`sonner`).
- There is no OTP input and no QR component. The `input-otp` and `uqr` packages are not installed.
- Icons come from `@/components/icons` (`reicon-react`).
- The radius token `--radius-control` (`index.css:153`) yields `rounded-control`, `rounded-l-control` and `rounded-r-control`.

**Tests.**
- Vitest with `happy-dom` and real English i18n (`src/test/setup.ts:14–33`).
- Component tests mock `../hooks/use-settings` or `@/lib/rpc` with `vi.hoisted` (`reset-password.test.tsx:13–17`).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Dashboard and design system only. No change under `apps/api`, `packages/*` or `docs/`.

**Dependencies** (`apps/dashboard/package.json`): `input-otp@^1.4.2`, `uqr@^0.1.2`.

**Create**
- `apps/dashboard/src/components/ui/input-otp.tsx`
- `apps/dashboard/src/components/ui/totp-code-input.tsx` + `totp-code-input.test.tsx`
- `apps/dashboard/src/components/ui/qr-code.tsx` + `qr-code.test.tsx`
- `apps/dashboard/src/features/settings/lib/security-problems.ts` + `security-problems.test.ts`
- `apps/dashboard/src/features/settings/components/confirm-credentials-dialog.tsx` + `confirm-credentials-dialog.test.tsx`
- `apps/dashboard/src/features/settings/components/mfa-enrolment-dialog.tsx` + `mfa-enrolment-dialog.test.tsx`
- `apps/dashboard/src/features/settings/components/two-factor-section.tsx` + `two-factor-section.test.tsx`

**Edit**
- `apps/dashboard/src/index.css` (the `caret-blink` keyframes and the `--animate-caret-blink` theme entry, which the shadcn component ships with)
- `apps/dashboard/src/lib/http/api-fetch.ts`, `api-fetch.test.ts`, `api-error.ts`
- `apps/dashboard/src/features/auth/components/login-form/use-login-form.ts`, `login-form.tsx`
- `apps/dashboard/src/features/auth/test/unit/use-login-form.test.tsx`, `login-form.test.tsx`
- `apps/dashboard/src/pages/reset-password/ResetPasswordPage.tsx`, `apps/dashboard/src/pages/reset-password.test.tsx`
- `apps/dashboard/src/features/settings/api/settings.api.ts`, `settings.api.test.ts`
- `apps/dashboard/src/features/settings/types/settings.types.ts`
- `apps/dashboard/src/features/settings/hooks/use-settings.ts`
- `apps/dashboard/src/features/settings/components/security-tab.tsx`, `profile-tab.tsx`, `profile-tab.test.tsx`, `account-tab.structure.test.tsx`
- `apps/dashboard/src/features/settings/lib/activity-presentation.ts`, `activity-presentation.test.ts`, `settings-registry.ts`
- `apps/dashboard/src/locales/en.json`, `it.json`, `de.json`, `es.json`, `fr.json`
- `_config/design_system.html`
- `pnpm-lock.yaml` (from the install)

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Input OTP and the TOTP code field (shared UI)

**Approach:** add the shadcn component as-is, restyle it with tokens, and wrap it once as the only code field of the dashboard. *Why:* the brief mandates Input OTP, and five call sites need the same 6-digit behaviour.

1. In `apps/dashboard`, run `pnpm dlx shadcn@latest add input-otp`. It adds `input-otp` and writes `components/ui/input-otp.tsx` with the exports `InputOTP`, `InputOTPGroup`, `InputOTPSlot`, `InputOTPSeparator`. Answer **no** to every overwrite prompt. If the CLI cannot reach the registry, run `pnpm --filter @beechcms/dashboard add input-otp@^1.4.2` and write those four exports by hand with the same structure (`OTPInput` + `OTPInputContext`).
2. Restyle `input-otp.tsx` to the contract. Add the SPDX header and drop any `'use client'` directive:
   - slot: `border-input`, `text-base font-medium`, joined slots `rounded-l-control` / `rounded-r-control`;
   - active slot: the focus classes of `components/ui/input.tsx:11` (`focus-visible:border-ring focus-visible:ring-ring/50`, applied for `isActive`);
   - invalid: `aria-invalid:border-destructive` exactly as in `input.tsx:11`;
   - fake caret: `bg-foreground` with `animate-caret-blink`. Add the keyframes to `index.css` the way the shadcn install writes them. If the install did not, add `--animate-caret-blink: caret-blink 1.25s ease-out infinite` in `@theme` plus `@keyframes caret-blink { 0%,70%,100% { opacity: 1 } 20%,50% { opacity: 0 } }`;
   - separator: a `Minus` icon from `@/components/icons`, `text-muted-foreground`.
   No palette class, no `rounded-md`, no `text-lg`.
3. `components/ui/totp-code-input.tsx`, verbatim props:

```ts
export interface TotpCodeInputProps {
  readonly id: string
  readonly value: string
  readonly onChange: (value: string) => void
  /** Fires once when the TOTP_DIGITS-th digit is entered or pasted. */
  readonly onComplete?: (code: string) => void
  readonly invalid?: boolean
  readonly disabled?: boolean
  readonly autoFocus?: boolean
  /** Id of the element that explains an error or what to type (FieldError, FieldDescription). */
  readonly "aria-describedby"?: string
}

export function TotpCodeInput(props: TotpCodeInputProps): React.JSX.Element
```

Rules:
- `maxLength={TOTP_DIGITS}` (from `@beechcms/core`) and `pattern={REGEXP_ONLY_DIGITS}` (from `input-otp`).
- `inputMode="numeric"`, `autoComplete="one-time-code"`.
- `pasteTransformer` strips whitespace and `-`, so `"123 456"` and `"123-456"` paste whole.
- Rendered as two `InputOTPGroup`s of 3 slots with one `InputOTPSeparator`. `invalid` sets `aria-invalid` on the input.
- `id` goes on the real input, so a `FieldLabel htmlFor` / `SettingsRow htmlFor` labels it.
- No internal state: the parent owns `value`.

### Task 2 — HTTP layer

- `lib/http/api-fetch.ts:27`: `NO_REFRESH_PATHS` becomes `['/auth/login', '/auth/refresh', '/auth/mfa/verify']`. Extend the comment above it: a 401 there is a wrong code or an expired challenge, and refreshing would redirect away from the code step.
- `lib/http/api-error.ts`, inside `ApiErrorBody`, verbatim:

```ts
  /** Machine code of the legacy `{ error, code }` bodies of `/auth/*` (`mfa_required`, `mfa_invalid`, `mfa_unavailable`). */
  code?: string
```

### Task 3 — Login code step (`features/auth`)

**Approach:** the existing hook gains a second step. The component swaps the email and password fields for the code field inside the same Card. *Why:* the challenge must never leave memory, and the step is one more state of the same form.

`useLoginForm` additions to its returned object, verbatim:

```ts
  /** `code` after a correct password for an account with active MFA. */
  step: "password" | "code"
  codeValue: string
  /** Translated message under the code field, or null. */
  codeError: string | null
  handleCodeChange: (value: string) => void
  /** Posts the challenge and the code; also called by the field's onComplete. */
  handleCodeSubmit: (event?: React.SyntheticEvent<HTMLFormElement>) => Promise<void>
  /** Drops the challenge and returns to the password step, keeping the email. */
  startOver: () => void
```

Rules:
- The hook calls `useTranslation()` and stores **translated** strings, the same shape as today's `passwordError`. The existing English `ERROR_MESSAGES` are not touched.
- The challenge lives in a `useRef<string | null>`. It is never in state that is returned, never in `localStorage` and never logged.
- **Password-step success.** `"mfaRequired" in data` stores `data.challenge`, clears `passwordValue`, sets `step = "code"`, `codeValue = ""` and `codeError = null`, and stops loading. No `setToken`, no navigation.
- **`handleCodeSubmit`:**
  - It does nothing while loading or while `codeValue.length !== TOTP_DIGITS`.
  - Otherwise it calls `rpc.auth.mfa.verify.$post({ json: { challenge, code: codeValue } })`.
  - Success: `setToken(data.token)`, then the same navigation as the password step (`safeReturnTo`).
  - `ApiError` 401: `codeError = t("login.mfa.invalid")`, `codeValue = ""`, stays on `code`.
  - `ApiError` 429: return to `password`, drop the challenge, `passwordError = t("login.mfa.tooManyAttempts")`. Sprint 03: the attempt window outlives the challenge.
  - `ApiError` 503: `codeError = t("login.mfa.unavailable")`.
  - Any other `ApiError`: `codeError = t("login.mfa.error")`.
  - A non-`ApiError`: `codeError = t("login.mfa.connection")`.
- `handleCodeChange` sets the value and clears `codeError`.
- `startOver` sets `step = "password"`, the challenge to null, and clears `codeValue`, `codeError` and `passwordError`.

`LoginForm` (`login-form.tsx`):
- When `step === "code"`, the `<form>` renders, inside the same `FieldGroup`:
  - the heading `login.mfa.title` (same classes as `login.title`) and the subtitle `login.mfa.desc`;
  - a `Field` with `FieldLabel htmlFor="login-code"` (`login.mfa.code`) and `TotpCodeInput` (`id="login-code"`, `autoFocus`, `onComplete` → `handleCodeSubmit()`, `invalid={!!codeError}`, `aria-describedby` set to the error id when shown);
  - `FieldError` with `codeError`;
  - the submit `Button` (`login.mfa.submit` / `login.mfa.verifying`), disabled until all 6 digits are present or while loading;
  - a `Button variant="ghost"` `type="button"` "Start over" (`login.mfa.startOver`) → `startOver`.
- `onSubmit` is `handleCodeSubmit` on this step.
- The password step's markup does not change.

### Task 4 — Reset page code field (`pages/reset-password`)

`ResetPasswordPage`:
- New state: `codeRequired` (false), `mfaCode` ("").
- The post body becomes `{ token, password, locale, ...(codeRequired ? { mfaCode } : {}) }`.
- Error mapping, in order, on `ApiError`:
  1. 400 with `data.code === "mfa_required"`: `codeRequired = true`, `error = t("resetPassword.mfa.required")`. Then focus moves to the code field, through `autoFocus` on first render.
  2. 400 with `data.code === "mfa_invalid"`: `error = t("resetPassword.mfa.invalid")` and clear `mfaCode`.
  3. Any other 400: `resetPassword.invalidToken`, as today.
  4. 429: `resetPassword.mfa.tooManyAttempts`.
  5. 503 with `data.code === "mfa_unavailable"`: `resetPassword.mfa.unavailable`.
  6. Else: the generic error, as today.
- When `codeRequired`, a `Field` under the confirm field holds `FieldLabel htmlFor="rp-code"` (`resetPassword.mfa.code`) and `TotpCodeInput` (`id="rp-code"`, `autoFocus`). The single `FieldError` stays under the last field.
- `isFormValid` also requires `mfaCode.length === TOTP_DIGITS` while `codeRequired`.
- The password fields keep their values across the code round-trip. The token was not consumed (sprint 03).

### Task 5 — Settings API, types, hooks

`types/settings.types.ts`, verbatim:

```ts
export type { MfaStatus } from "@beechcms/core"

/** Strong re-authentication: the password, plus the TOTP code when two-factor is active. */
export interface StrongReauthPayload {
  password: string
  code?: string
}

/** The one-time answer of `POST /api/settings/mfa/enrolment`. Lives only in component state, never in a query. */
export interface MfaEnrolment {
  secret: string
  otpauthUri: string
}
```

`api/settings.api.ts`:
- `changePassword`'s payload becomes `{ currentPassword: string; newPassword: string; mfaCode?: string }`.
- New members, verbatim signatures:

```ts
  getMfaStatus: async (): Promise<MfaStatus> => …            // rpc.api.settings.mfa.$get() → (await json()).status
  startMfaEnrolment: async (): Promise<MfaEnrolment> => …    // rpc.api.settings.mfa.enrolment.$post()
  confirmMfaEnrolment: async (code: string): Promise<void> => … // rpc.api.settings.mfa.enrolment.confirm.$post({ json: { code } })
  disableMfa: async (payload: StrongReauthPayload): Promise<void> => … // rpc.api.settings.mfa.disable.$post({ json: payload })
  reauth: async (payload: StrongReauthPayload): Promise<void> => …     // rpc.api.settings.reauth.$post({ json: payload })
```

`hooks/use-settings.ts`:
- `SETTINGS_QUERY_KEYS.mfa: () => [...SETTINGS_QUERY_KEYS.all, 'mfa'] as const`.
- `useMfaStatus()`: `useQuery({ queryKey: mfa(), queryFn: settingsApi.getMfaStatus, staleTime: 60_000 })`.
- `useStartMfaEnrolment()`: `useMutation({ mutationFn: settingsApi.startMfaEnrolment, gcTime: 0 })`. With `gcTime: 0` the secret does not stay in the mutation cache after the dialog unmounts. On settle it invalidates `mfa()` (the status becomes `pending`).
- `useConfirmMfaEnrolment()`, `useDisableMfa()`: on success they invalidate `mfa()`, `sessions()` and `activity()`, because other sessions were revoked and an event was written.
- `useReauth()`: a plain mutation, no invalidation.
- `useChangePassword()` gains `onSuccess`, which invalidates `sessions()` and `activity()`.

### Task 6 — Security problem mapping (`features/settings/lib/security-problems.ts`)

Verbatim:

```ts
/** Problem `type`s of the account-security routes (API `SECURITY_PROBLEMS`) → locale key of the message shown in the form. */
export const SECURITY_PROBLEM_MESSAGES = {
  "invalid-credentials": "settings.security.twoFactor.errors.invalidCredentials",
  "mfa-code-required": "settings.security.twoFactor.errors.codeRequired",
  "reauth-required": "settings.security.twoFactor.errors.reauthRequired",
  "session-required": "settings.security.twoFactor.errors.sessionRequired",
  "rate-limited": "settings.security.twoFactor.errors.rateLimited",
  "mfa-unavailable": "settings.security.twoFactor.errors.unavailable",
  "mfa-not-configured": "settings.security.twoFactor.errors.notConfigured",
  "mfa-already-active": "settings.security.twoFactor.errors.stale",
  "mfa-no-pending-enrolment": "settings.security.twoFactor.errors.stale",
  "mfa-not-enrolled": "settings.security.twoFactor.errors.stale",
  "mfa-invalid-code": "settings.security.twoFactor.errors.invalidCode",
} as const

export type SecurityProblem = keyof typeof SECURITY_PROBLEM_MESSAGES

/** The known problem of `error`, or null for anything else (network, 500, a non-security 4xx). */
export function securityProblem(error: unknown): SecurityProblem | null

/** Locale key for `error`: its problem's message, else `settings.security.twoFactor.errors.generic`. */
export function securityProblemMessageKey(error: unknown): string
```

`securityProblem` uses `problemCode` (`api-error.ts:51`) and checks membership with `Object.hasOwn`. Every settings consumer below goes through these two functions. None of them compares a `type` string inline.

### Task 7 — `ConfirmCredentialsDialog` (the reusable confirmation)

`features/settings/components/confirm-credentials-dialog.tsx`, verbatim props:

```ts
export interface ConfirmCredentialsDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly description: string
  readonly submitLabel: string
  /** `destructive` for an irreversible action (turning two-factor off). */
  readonly submitVariant?: "default" | "destructive"
  /** Ask for the code up front: true when the user's two-factor status is `active`. */
  readonly codeExpected: boolean
  /** Sends the credentials. A rejection is shown inside the dialog; a resolution closes it. */
  readonly onSubmit: (credentials: StrongReauthPayload) => Promise<void>
}
```

Rules:
- It is built from `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription` and `DialogFooter`, with a `<form noValidate>` inside. It is not an `AlertDialog`, because it holds a form.
- Fields, as `Field` + `FieldLabel`:
  - `PasswordInput` (`id="reauth-password"`, `autoComplete="current-password"`, `autoFocus`);
  - when the code is shown, `TotpCodeInput` (`id="reauth-code"`).
- The code is shown when `codeExpected`, or after a `mfa-code-required` answer (sticky until close).
- One `FieldError` (`id="reauth-error"`) under the last field, with `t(securityProblemMessageKey(error))`.
- Footer: `Button variant="outline"` `common.action.cancel`, plus the submit `Button` (`variant={submitVariant ?? "default"}`, the spinner pattern of `profile-tab.tsx:302`). Submit is disabled while pending, with an empty password, or with an incomplete code when the code is shown.
- Submit sends `{ password, code }`, with `code` only when the code is shown.
  - On rejection with `mfa-code-required`: show the code field and move focus there.
  - On `invalid-credentials`: clear the code and keep the password.
  - On any rejection the dialog stays open.
- On resolution: `onOpenChange(false)`.
- Whenever `open` becomes false, the password, code, error and the sticky code flag are reset. A credential never survives a close.
- The dialog never decides what the action is. It only collects and maps.

### Task 8 — Two-factor section and enrolment dialog

`features/settings/components/two-factor-section.tsx` exports `TwoFactorSection()`. `security-tab.tsx`'s `SecurityTab` renders `<TwoFactorSection />` before `<SessionsSection />`. `settings-registry.ts:87–88` gains `section("two-factor", "settings.sections.twoFactor", "Two-factor authentication")` between `password` and `sessions`, and `"2fa"`, `"mfa"`, `"totp"` join that entry's `keywords`.

`TwoFactorSection`:
- `SettingsSection id="two-factor"`, with title `settings.security.twoFactor.title` and description `settings.security.twoFactor.desc`.
- While `useMfaStatus` loads: one `Skeleton className="h-12 w-full"` in a `role="status"` box with an sr-only `common.loading`. This is the `Loading` shape of `security-tab.tsx:45–52`. Do not import that private helper; repeat its four lines.
- One `SettingsRow` labelled `settings.security.twoFactor.app.label`. Its description is `...app.on` for `active`, and `...app.off` for `none` and for `pending`. A pending enrolment is "not set up", and setting up again restarts it. The control column `controlClassName="sm:w-auto"` holds one `outline` Button:
  - `none` / `pending` → "Set up" (`settings.security.twoFactor.setUp`): calls `useStartMfaEnrolment().mutateAsync()`. On success it keeps the `MfaEnrolment` in section state and opens `MfaEnrolmentDialog`. On failure it shows `SettingsFieldError` (`id="two-factor-error"`) in the row with `t(securityProblemMessageKey(error))`. `mfa-not-configured` therefore tells the operator which command to run.
  - `active` → "Turn off" (`settings.security.twoFactor.turnOff`): opens `ConfirmCredentialsDialog` with `codeExpected`, `submitVariant="destructive"`, title `...disable.title`, description `...disable.desc`, submit `...disable.submit`, and `onSubmit = (c) => disableMfa.mutateAsync(c)`. On success it shows `toast.success(t("...disable.success"))`.
- A status dot sits beside the row label only when active: `size-2 rounded-full bg-status-live`, with the text label beside it (design system "Showing a status").
- When the enrolment dialog closes, for any reason, the section drops its `MfaEnrolment`. The secret is never shown again (brief rule 8), and "Set up" starts a fresh enrolment.

`features/settings/components/mfa-enrolment-dialog.tsx`, verbatim props:

```ts
export interface MfaEnrolmentDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly enrolment: MfaEnrolment
  /** Called once two-factor is active; the parent drops the enrolment. */
  readonly onActivated: () => void
}
```

Rules:
- A `Dialog` with title `...enrol.title` and description `...enrol.desc`.
- Body, in order:
  1. `QrCode value={enrolment.otpauthUri} label={t("...enrol.qrLabel")}`.
  2. A `Field` (not a `SettingsRow`) "Setup key" (`...enrol.secretLabel`): `InputGroup` with `InputGroupInput` (`id="mfa-secret"`, `readOnly`, value = `enrolment.secret`) and an `InputGroupButton` with a copy icon. The button has `aria-label` `...enrol.copy` and a `Tooltip` (design system rule for icon-only buttons). It calls `navigator.clipboard.writeText(secret)`, then `toast.success(t("...enrol.copied"))` or `toast.error(t("common.copyFailed"))`, the pattern of `lib/dynamic-columns.tsx:427–429`.
  3. A link `<a href={enrolment.otpauthUri}>` with `...enrol.openApp` (`text-sm font-medium text-foreground underline`). It opens an installed authenticator on the same device.
  4. A `Field` with `FieldLabel htmlFor="mfa-code"` (`...enrol.codeLabel`), `TotpCodeInput` (`id="mfa-code"`), and `FieldError`.
- Footer: `outline` `common.action.cancel`, and the default Button "Activate" (`...enrol.activate`), disabled until 6 digits are present or while pending.
- Activate → `confirmMfaEnrolment(code)`:
  - success → `toast.success(t("...enrol.success"))`, then `onActivated()` and `onOpenChange(false)`;
  - `reauth-required` → open a nested `ConfirmCredentialsDialog` with `codeExpected={false}` (the status is `pending`, so the password alone suffices), title `...reauth.title`, description `...reauth.desc`, submit `common.action.confirm`, and `onSubmit = async (c) => { await reauth(c); await confirm(sameCode) }`. The confirm is retried exactly once. Its own failure (a code that went stale meanwhile) rejects inside the credentials dialog, so the dialog closes only when both calls succeed. On that rejection the enrolment dialog also shows the mapped error and clears its code;
  - `mfa-invalid-code` → error, code cleared, focus back to the field;
  - anything else → `t(securityProblemMessageKey(error))`.
- No `useEffect` fetches anything. Every request starts from a user action.

### Task 9 — Password form with the code

`profile-tab.tsx` `PasswordSection`:
- Reads `useMfaStatus()`. When the status is `active`, a fourth `SettingsRow` "Two-factor code" (`settings.profile.mfaCode`, `htmlFor="password-mfa-code"`) sits after "Current password", with `TotpCodeInput id="password-mfa-code"`.
- The payload is `{ currentPassword, newPassword, ...(active ? { mfaCode } : {}) }`.
- On failure, `securityProblem(err)`:
  - `mfa-code-required` → refetch the status (the enrolment changed elsewhere), then show the error;
  - every known problem → `SettingsFieldError id="password-form-error"` above `SettingsActions`, with `t(securityProblemMessageKey(err))`, plus clear `mfaCode`;
  - an unknown error → today's toast (`err.data?.detail ?? settings.profile.password.error`).
  The form-blocking error now shows in the form (design system "Empty states, Skeleton, toasts").
- Success also clears `mfaCode`. The window is never used here: the form always sends inline credentials.

### Task 10 — Activity labels

- `activity-presentation.ts` `auth` case (`:139–148`): `detail` becomes `join([place ? ip : null, describeUserAgent(...), reasonLabel, opLabel])`. `opLabel` is already computed at `:102`.
- Locale keys: `settings.activity.reasons.wrong-code`, `settings.activity.ops.mfa-enabled`, `settings.activity.ops.mfa-disabled`, `settings.activity.ops.reauth`. `ops.password-reset` already exists.

### Task 11 — `QrCode` (shared UI)

`components/ui/qr-code.tsx`, verbatim props:

```ts
export interface QrCodeProps {
  /** The text to encode (an `otpauth://` URI). Encoded in the browser; never sent anywhere. */
  readonly value: string
  /** Accessible name: what the code is for. */
  readonly label: string
  readonly className?: string
}

export function QrCode(props: QrCodeProps): React.JSX.Element
```

Rules:
- `encode(value, { ecc: "M", border: 4 })` from `uqr`, memoised on `value`. Check the option names against `uqr`'s `dist/index.d.ts` before use.
- The result is drawn as one `<svg role="img" aria-label={label} viewBox="0 0 {size} {size}" shapeRendering="crispEdges">`, with a background `<rect>` and a single `<path>` whose `d` has one `M{x} {y}h1v1h-1z` per dark module. No `dangerouslySetInnerHTML`.
- The default size class is `size-48` (192 px). The surface is `rounded-lg`.
- Colours: `fill-black` for the modules and `fill-white` for the background, each with `// design-ok: a QR code must stay dark-on-light in both themes to be scannable`.
- The same `value` always produces the same `d`.

### Task 12 — Locales (all five files)

Add to `en.json`, then translate the same keys into `it`, `de`, `es` and `fr`. Respect the glossary `hard_dnt` terms, the 5-segment depth limit and the generic-verb rule (reuse `common.action.*`, never a copy of "Cancel"/"Confirm").
- `login.mfa.{title, desc, code, submit, verifying, invalid, tooManyAttempts, unavailable, error, connection, startOver}`
- `resetPassword.mfa.{code, required, invalid, tooManyAttempts, unavailable}`
- `settings.sections.twoFactor`
- `settings.profile.mfaCode`
- `settings.security.twoFactor.{title, desc, setUp, turnOff}`
- `settings.security.twoFactor.app.{label, on, off}`
- `settings.security.twoFactor.enrol.{title, desc, qrLabel, secretLabel, copy, copied, openApp, codeLabel, activate, success}`
- `settings.security.twoFactor.disable.{title, desc, submit, success}`
- `settings.security.twoFactor.reauth.{title, desc}`
- `settings.security.twoFactor.errors.{invalidCredentials, codeRequired, reauthRequired, sessionRequired, rateLimited, unavailable, notConfigured, stale, invalidCode, generic}`
- `settings.activity.reasons.wrong-code`, `settings.activity.ops.{mfa-enabled, mfa-disabled, reauth}`

Copy rules:
- `errors.notConfigured` names the fix: run `npx beech init`, or `wrangler secret put MFA_ENCRYPTION_KEY` in production.
- `login.mfa.invalid` never says which of code or challenge failed.
- `errors.invalidCredentials` says "password or code".
- `disable.desc` says that other sessions will be signed out. So does `enrol.desc`, for activation.

### Task 13 — Design system registration (`_config/design_system.html`)

In `#components`, add three `<div class="comp" data-availability="exists">` entries in the existing format:
- **InputOTP / TotpCodeInput.** Import paths. Use `TotpCodeInput` for every TOTP code and never compose `InputOTP` slots by hand. Behaviour: digits only, paste-cleaning, `one-time-code`, `invalid` → `aria-invalid`, labelled through `id`. Styling: `rounded-control`, `border-input`, `text-base font-medium`.
- **QrCode.** Encoded locally with `uqr`, never a remote service. Dark-on-light in both themes (the documented `design-ok`). Always pair it with the same data as copyable text.
- **ConfirmCredentialsDialog** (`features/settings/components/`). A strong re-auth form: password, plus the code when active. The caller owns the action, so `onSubmit` rejects to show an error. Use `submitVariant="destructive"` for irreversible actions.

In `#patterns`, add **Sensitive operations**:
- confirm with `ConfirmCredentialsDialog` when the API answers `reauth-required`, then retry once;
- disabling a protection always asks fresh credentials;
- a form-blocking error uses `SettingsFieldError`, not a toast;
- never show a stored secret again.

Do not touch `#design-tokens`. No token is added; the caret animation is not a colour or size token.

### Tests

Dashboard unit tier (happy-dom, real English i18n from `src/test/setup.ts`). Use double quotes and the SPDX header. Mocks go at the top with `vi.hoisted` + `vi.mock`, and `beforeEach(() => vi.clearAllMocks())`. Fixtures are hand-written response objects, the same as in the existing dashboard suites (there is no canonical dashboard fixture). Assertions read the problem `type` or `code`, never message text, except where the rendered copy IS the contract: an accessible name or label. There, assert the English label, as `account-tab.structure.test.tsx` does.

**`components/ui/totp-code-input.test.tsx`** (`describe("TotpCodeInput")`, `@testing-library/user-event`):
- typing `12a4` passes only digits to `onChange` (the last call is `"124"`);
- pasting `"123-456"` passes `"123456"` and calls `onComplete` once with `"123456"`;
- `invalid` sets `aria-invalid="true"` on the input labelled through `id`;
- `autoFocus` focuses the input on mount.

**`components/ui/qr-code.test.tsx`** (`describe("QrCode")`):
- renders one `img` named by `label`;
- the same `value` yields the same path `d` across two renders, and a different `value` yields a different `d`.

**`lib/http/api-fetch.test.ts`** (one new case, in the existing style): a 401 from `/auth/mfa/verify` throws `ApiError` 401 without calling `refreshAccessToken` or `onSessionExpired`.

**`features/auth/test/unit/use-login-form.test.tsx`.** Mock `rpc.auth.mfa.verify.$post` next to `loginPost`. Replace the case at `:114` with the first case below:
- a challenge body switches `step` to `code`, clears the password, and neither stores a token nor navigates;
- a code submit posts `{ challenge, code }`, then stores the token and navigates to the validated `returnTo`;
- a 401 on verify keeps `step` `code`, clears the code and sets `codeError`;
- a 429 on verify returns to `password` with `passwordError` set, and a following code submit posts nothing;
- a 503 on verify sets `codeError` and stays on `code`;
- `handleCodeSubmit` with fewer than 6 digits posts nothing;
- `startOver` returns to `password`, keeps `emailValue` and drops the challenge (the next code submit posts nothing).

**`features/auth/test/unit/login-form.test.tsx`** (new cases):
- after a challenge, the form shows a focused field labelled "Code" (`login.mfa.code` in English) and a "Start over" button, and no password field;
- entering 6 digits submits without a click (verify called once).

**`pages/reset-password.test.tsx`** (new cases, in the existing `mocked.resetPassword` style):
- a 400 `{ code: "mfa_required" }` shows the code field. The next submit carries `mfaCode` plus the same token and password;
- a 400 `{ code: "mfa_invalid" }` keeps the code field and clears it;
- a plain 400 without `code` still shows the invalid-link message. Regression guard: `mfa_*` must not swallow the link error;
- a 429 shows the too-many-attempts message, and no navigation happens.

**`features/settings/lib/security-problems.test.ts`** (`describe("securityProblemMessageKey")`):
- every `SECURITY_PROBLEM_MESSAGES` type maps to its key (a matrix built from the constant);
- an unknown `type`, a non-`ApiError` and an `ApiError` without `type` map to `errors.generic`, and `securityProblem` returns null for them (a matrix).

**`features/settings/api/settings.api.test.ts`** (in the existing rpc-mock style):
- each new member calls its route with the documented body, and `getMfaStatus` returns `status` (a matrix over the five members);
- `changePassword` forwards `mfaCode` when given.

**`features/settings/components/confirm-credentials-dialog.test.tsx`** (`describe("ConfirmCredentialsDialog")`):
- `codeExpected={false}` shows only the password, and submit calls `onSubmit({ password })`;
- `codeExpected` shows the code field, and submit is disabled until 6 digits are present;
- a rejection with `mfa-code-required` reveals the code field, keeps the dialog open and does not call `onOpenChange`;
- a rejection with `invalid-credentials` clears the code, keeps the password and renders the `#reauth-error` element;
- a resolution calls `onOpenChange(false)`;
- reopening after a close shows empty fields.

**`features/settings/components/mfa-enrolment-dialog.test.tsx`** (mocks `../hooks/use-settings`):
- renders the QR `img`, the read-only secret input holding `enrolment.secret`, and a link whose `href` is `enrolment.otpauthUri`;
- Activate calls confirm with the typed code, then `onActivated` and `onOpenChange(false)`;
- a `reauth-required` rejection opens the credentials dialog. Submitting it calls reauth with `{ password }`, then retries confirm once with the same code;
- a `mfa-invalid-code` rejection clears the code and keeps the dialog open.

**`features/settings/components/two-factor-section.test.tsx`** (mocks `../hooks/use-settings`):
- status `none` and `pending` show "Set up", and `active` shows "Turn off" (a matrix);
- "Set up" calls the start mutation and opens the enrolment dialog with the returned secret;
- a `mfa-not-configured` rejection from start renders `#two-factor-error`, and no dialog opens;
- "Turn off" opens the credentials dialog with the code field, and submitting calls the disable mutation with `{ password, code }`;
- closing the enrolment dialog and pressing "Set up" again calls start again. The old secret is not shown.

**`features/settings/components/profile-tab.test.tsx`.** Add `useMfaStatus` (default `none`) to the mock. New cases:
- status `active` shows a field labelled "Two-factor code", and the submit payload carries `mfaCode`;
- status `none` shows no code field, and the payload has no `mfaCode`;
- a 403 `invalid-credentials` rejection renders `#password-form-error` and no toast.

**`features/settings/components/account-tab.structure.test.tsx`:**
- Add `useMfaStatus`, `useStartMfaEnrolment`, `useConfirmMfaEnrolment`, `useDisableMfa` and `useReauth` to the mock.
- The heading case becomes five sections, in bookmark order: "Profile information", "Change password", "Two-factor authentication", "Active sessions", "Recent activity". This is a deliberate contract change: the page gained a section.

**`features/settings/lib/activity-presentation.test.ts`** (new cases):
- `update` / `user` with `op: "mfa-enabled"` titles the row with the `ops.mfa-enabled` label;
- `security_alert` / `auth` with `reason: "wrong-code"` and `op: "reauth"` shows both labels in `detail`.

The locale suites (`locales.test.ts`, `locale-keys.test.ts`) need no edit. They prove parity, depth and the generic-verb rule for the new keys.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
pnpm install                                          # after the input-otp / uqr additions
pnpm --filter @beechcms/core run build
pnpm --filter @beechcms/api run build                 # refreshes dist/routes.d.ts read by rpc
cd apps/dashboard && npx tsc -b
pnpm --filter @beechcms/dashboard test
node scripts/check-design-tokens.mjs --format agent <every changed file under apps/dashboard/src>   # prints nothing
pnpm lint:design
pnpm --filter @beechcms/dashboard run build
pnpm beech test --diff                                # changed-line coverage PASS
pnpm lint
graphify update .
```

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Every verbatim building block in SECTION 4 exists with exactly that name and signature: `TotpCodeInputProps`, `ApiErrorBody.code`, the seven `useLoginForm` members, `StrongReauthPayload`, `MfaEnrolment`, the `MfaStatus` re-export, the five `settingsApi` members, `SECURITY_PROBLEM_MESSAGES` with its eleven rows, `SecurityProblem`, `securityProblem`, `securityProblemMessageKey`, `ConfirmCredentialsDialogProps`, `MfaEnrolmentDialogProps` and `QrCodeProps`.
- [ ] `/auth/mfa/verify` is in `NO_REFRESH_PATHS`. A wrong code never triggers a refresh or a redirect.
- [ ] Login with active MFA shows the code step. The challenge is held only in a ref, a 429 returns to the password step, and "Start over" always works.
- [ ] Reset with active MFA asks for the code on `mfa_required`, without losing the token or the typed password.
- [ ] Settings can enrol (QR rendered locally, copyable secret, `otpauth://` link, first code), ask for re-auth on `reauth-required` and retry once, and turn off with password plus code, never through the window.
- [ ] The secret exists only in the enrolment dialog's props while it is open. It is not in a query, `localStorage` or a log, and it is never shown after the dialog closes.
- [ ] The password form sends `mfaCode` when MFA is active and shows security problems inside the form.
- [ ] `mfa-enabled`, `mfa-disabled`, `reauth` and `wrong-code` render as labels in the activity list.
- [ ] Every string is in all five locales and the locale suites pass. Icons come only from `@/components/icons`.
- [ ] `check-design-tokens` prints nothing for the changed files. The only `design-ok` lines are the two in `qr-code.tsx`. Each new view has one filled primary Button.
- [ ] `TotpCodeInput`, `QrCode`, `ConfirmCredentialsDialog` and the "Sensitive operations" pattern are registered in `_config/design_system.html`.
- [ ] `features/auth` and `features/settings` do not import each other. No file under `apps/api` or `packages/` changes.
- [ ] All new and edited tests follow `_config/testing_conventions.md` (one tier, four zones, one act, named result, no `any`, no fake timers, no conditional assertions, codes rather than messages).
- [ ] Every command in SECTION 5 exits 0.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- `docs/manage/environments.md`, the MFA user and operator page, the lost-authenticator and lost-key procedures, the changelog and the follow-up issue proposals → **ROADMAP 06 `MfaDocs`**.
- Any change to `apps/api`, `packages/core`, `packages/testing` or `docs/reference/auth-endpoints.md`. The contracts are final from sprint 04.
- A "current session" marker or a `current` flag in the sessions list. It is not in the brief, and the API does not expose it.
- Translating the existing English `ERROR_MESSAGES` of `use-login-form.ts`. That is a separate, pre-existing gap. New strings only.
- Using the confirmation window in the password form, an up-front re-auth before enrolment, or a generic "re-auth gate" hook.
- A client-side challenge timer, or a countdown of the confirmation window.
- Cancelling a pending enrolment from the UI. A pending secret is useless, and "Set up" overwrites it.
- Recovery codes, remember-device, mandatory MFA, admin reset of another user's MFA, and key rotation (brief §5).
- New design tokens. Editing `#design-tokens`.
