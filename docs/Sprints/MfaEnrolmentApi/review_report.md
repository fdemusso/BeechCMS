# Verdict
PASS

# Findings

None. The two blocking findings of the previous review (`settings.schema.test.ts`, `verify-second-factor.test.ts`) are fixed, and no new defect was found.

Non-blocking notes, for the record:
- `rejectInvalidBody` (`settings.schema.ts`) repeats the body of `isNotAnObject` (`settings.handler.ts:41`) instead of sharing it. The behaviour is identical. No action needed.
- Two deviations from the plan were ratified in the previous review and are unchanged: `strongReauthFailure` has an inferred return type (`strong-reauth.ts:84`), and `actorOf` is exported (`strong-reauth.ts:47`) because `security.router.ts` needs it.

# Verification Evidence

Independent runs of SECTION 5, on the working tree of `feature/mfa-core-foundation`:

| Command | Result |
|---|---|
| `pnpm --filter @beechcms/core run build` | exit 0 |
| `pnpm --filter @beechcms/core test` | exit 0, 80 files, 1505 tests passed |
| `pnpm --filter @beechcms/testing run build` | exit 0 |
| `cd apps/api && npx tsc --noEmit` | exit 0 |
| `pnpm beech db:reset` | exit 0, "Local database reset completed" |
| `pnpm beech db:migrate` | exit 0, "Migrations applied successfully" |
| `pnpm --filter @beechcms/api run build` | exit 0 |
| `cd apps/dashboard && npx tsc -b` | exit 0 |
| `pnpm beech test --diff` | exit 0, integration 112 files / 858 tests passed, changed-line coverage PASS for all 28 files |
| `pnpm lint` | exit 0, 20/20 tasks, 0 cached |

`graphify update .` was not re-run. It only refreshes documentation and affects no verdict.

Further checks:
- `factory.operations-parity`, `permission.middleware` and the other `factory.*` suites run alone: 5 files, 33 tests passed, and none is modified in the diff.
- `git status -- apps/dashboard` shows 0 changed files.
- Grep over `features/settings` and `src/auth` found no cross-slice imports.
  - `strong-reauth.ts` is imported only inside `features/settings`; the only other `features/settings` importer is `routes.ts`.
  - No SQL on `refresh_tokens` or `user_mfa` appears outside the repositories. The one hit is the pre-existing table-name list in `stats.handler.ts:189`.
- Grep over the new tests found no `any`, `console.*`, `.skip`, `.only`, fake timers, `setTimeout`, `Math.random`, `Date.now` or `it('should`.

Code review against the plan:
- **Building blocks:**
  - All match verbatim:
    - the DDL, `sid`, the three `session.repository.ts` additions and the `changePasswordAndRevokeSessions` signature;
    - `totpCodeSchema`, `MfaVerifyFlow` and `SecurityEvent`, and the mapping rows (`op: event.flow` for non-login failures);
    - `CONFIRMATION_WINDOW_SECONDS`, `StrongReauthCredentials` and `StrongReauthResult`, and the four signatures;
    - the eleven `SECURITY_PROBLEMS` rows, the three request schemas, the five permission rows;
    - `SECOND_FACTOR`, the five catalog rows and the `asUser` option.
  - Only the two ratified deviations differ.
- **Behaviour:**
  - Login and refresh both mint `sid` equal to the saved row id, and refresh copies `confirmedUntil` (`auth.app.ts`).
  - `POST /reauth` checks the session before any credential (`security.router.ts:44`) and re-checks it when opening the window (`:54`).
  - Confirm requires an open window (`:101`).
  - Disable calls `verifyStrongReauth` and never reads the window (`:129`). It emits `mfa_disabled` only for a previously active status (`:137`).
  - `PUT /password` keeps the current session through `session?.tokenHash ?? null` (`settings.handler.ts`), and skips credentials only inside an open window.
  - Every strong re-auth failure maps to 403, 429 or 503.
  - The secret leaves only in the start response, with `Cache-Control: no-store`.
  - Error paths print nothing.
- **Test audit (§8):**
  - All five new test files have the SPDX header, no conditional assertions, and no forbidden pattern from §7.
  - The new test counts match the plan's listed cases: 11 reauth, 13 mfa, 2 session-confirmation integration cases.
  - The two reworked edits are legitimate: `settings.schema.test.ts` drops the two cases whose rule moved to the handler (covered by the handler test, and the previous report authorised the edit), and `verify-second-factor.test.ts` passes `{}` as env.
- **Acceptance criteria (SECTION 6):** all 14 hold. The first item holds apart from the ratified inferred return type.
- **Runtime verification:** there is no dashboard or UI change. The API behaviour is exercised end to end against real D1 through the full middleware chain by the 858 integration tests, including the login regression guard (`mfaRequired: true` after an HTTP enrolment). Docker is up, but I did not start `pnpm beech dev` and call the routes by hand.

# Sprint Documentation
- Sprint 04 `MfaEnrolmentApi` makes an active TOTP enrolment reachable over HTTP. New routes under `/api/settings`: `reauth`, `mfa`, `mfa/enrolment`, `mfa/enrolment/confirm` and `mfa/disable`.
- Dashboard access tokens now carry `sid`, the `refresh_tokens.id` of the issuing session. Migration `0049` adds `refresh_tokens.confirmed_until`, which refresh rotation copies. The window lasts a fixed 300 s, belongs to its session, and is closed by revocation, sign-out or expiry.
- Confirming an enrolment needs the window. Disabling MFA never accepts it and always needs the password plus the code. Activating, disabling and changing the password revoke the user's other sessions and keep the current one (a token without `sid` keeps none).
- `PUT /api/settings/password` accepts the window, or inline strong re-auth with `mfaCode`. A wrong current password changed from 401 to 403 `invalid-credentials`, so the dashboard's refresh-and-replay on 401 cannot verify a wrong code twice. `docs/reference/auth-endpoints.md` records the contract.
- Deviations from the plan: `strongReauthFailure` has an inferred return type, because an explicit `Response` erased the typed RPC output and broke the dashboard `tsc -b`. `actorOf` is exported for the router. The plan omitted `settings.schema.test.ts` from its edit list.
- Known limitations: a token minted before a refresh carries a rotated, now revoked `sid`, so it gets `session-required` until the client uses the new token. There is no limiter on the password half of strong re-auth. Losing `MFA_ENCRYPTION_KEY` also blocks disabling; the developer procedure belongs to sprint 06.
