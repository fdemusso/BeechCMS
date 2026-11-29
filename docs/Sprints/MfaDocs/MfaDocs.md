# Sprint 06 — `MfaDocs`

Roadmap entry: `output/backlog/ROADMAP.md` § 06. Last sprint of the optional TOTP second factor feature (brief: `stages/00_ideation/output/feature_brief.md`).

> **Re-plan 2026-11-29 (rejection on Task 9).** The first plan reused proof harness IDs `S06`, `C03` and `M07`, which already exist (`S06` npm install, `C03` init missing secret key, `M07` keys:migrate output), and its `proof.mjs` line pointers were stale. Task 9 now uses the unused IDs `S08`, `C04` and `M13`, and the pointers are rechecked against the current file. Tasks 1-8 are already done: the executor resumes at Task 9 and then runs Validation in full.

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` ("Code graph updated") before every query below.

**a) God nodes (via `graphify explain`)**

| Node | Source | Degree | Why it matters for the docs |
|---|---|---|---|
| `MfaService` | `packages/core/src/auth/mfa/mfa.service.ts:L55` | 13 | Owns pending/active/replay and the durable attempt window. Every behaviour the user page describes ends here (`startEnrolment`, `confirmEnrolment`, `verifyCode`, `disable`, `getStatus`). |
| `verifySecondFactor()` | `apps/api/src/shared/services/second-factor/verify-second-factor.ts:L23` | 11 | The single code check shared by login (`mfaVerifyHandler`), password reset (`resetPassword`) and strong re-auth (`verifyStrongReauth`). Calls `checkDualKeyRateLimit` and `emitSecurityEvent`. It is why one attempt window covers all three flows. |
| `emitSecurityEvent()` | `apps/api/src/shared/services/security-events/emit-security-event.ts:L22` | 9 | The audit trail and the extension point named in brief §2. Imported by `reset.ts`, `security.router.ts`, `verify-second-factor.ts`. Its `switch` is the source of truth for the "Security events" table. |

`logActivity` resolved only to a test helper of the same name (`stats-recent-activity.integration.test.ts:L28`, degree 1), so it is not a usable node. The real one is `apps/api/src/shared/services/activity-log/log-activity.ts`, read directly.

**b) Architectural boundaries affected**

- `@beechcms/core`: **none.** Read only, as the source of the documented constants: `MFA_VERIFY_ATTEMPT_LIMIT = { maxAttempts: 5, windowSeconds: 900 }` (`mfa.service.ts:L21`), `MFA_DEFAULT_ISSUER = 'BeechCMS'` (`mfa.service.ts:L33`, passed at `apps/api/src/middleware/repository.middleware.ts:L163`), `TOTP_PERIOD_SECONDS = 30`, `TOTP_DIGITS = 6` (`totp.ts:L6-7`).
- `apps/api`: **none.** Read only: migrations `0047_user_mfa.sql`, `0048_user_mfa_attempts.sql`, `0049_refresh_token_confirmation_window.sql`, `Env.MFA_ENCRYPTION_KEY` (`apps/api/src/types.ts:L140-141`), the `wrangler.jsonc` secret comments (`L109`, `L142`), the D1 binding `DB` (`wrangler.jsonc:L22`).
- `apps/dashboard`: **none.** Read only: the UI labels in `src/locales/en.json` (`settings.security.twoFactor.*`, `login.mfa.*`, `settings.activity.*`). The section is in the **My account** tab (`settings-registry.ts:L83`, `security: "account"` at `L216`), rendered by `security-tab.tsx:L189`.
- `packages/cli`, `bin/`, `scripts/dev-cli/`: **none.** Read only: `PRODUCTION_SECRETS` (`bin/template.mjs:L11`), the end-of-setup warning (`bin/create.mjs:L288-293`), `GENERATED_ENCRYPTION_KEYS` (`packages/cli/src/lib/key-model.ts:L25-28`), the `init` backfill loop (`packages/cli/src/commands/init.ts:L115-117`), `MIGRATED_PRODUCTION_SECRETS` without the MFA key (`key-model.ts:L15`).
- **Written:** `docs/` (Markdown + `docs/.vitepress/config.mts` sidebar), `CHANGELOG.md`, the out-of-repo proof harness `C:\Users\flavi\Desktop\beech-docs-proof\proof.mjs`, and one stage file with the follow-up issue drafts.

**c) `graphify affected` impact analysis**

```
graphify affected "MFA_VERIFY_ATTEMPT_LIMIT" --depth 2
- mfa.service.test.ts [imports] packages/core/src/auth/mfa/mfa.service.test.ts:L1

graphify affected "PRODUCTION_SECRETS" --depth 2
- create.mjs [imports] bin/create.mjs:L1
- create.test.mjs [imports] scripts/lib/create.test.mjs:L1
- template.test.mjs [imports] scripts/lib/template.test.mjs:L1

graphify affected "GENERATED_ENCRYPTION_KEYS" --depth 2
- init.ts [imports] packages/cli/src/commands/init.ts:L1
- ensure-dev-vars-key.test.ts, key-model.test.ts, init.test.ts (packages/cli/src/test/)
- dbMigrate() packages/cli/src/commands/db-migrate.ts:L18, dbReset() db-reset.ts:L10
- index.ts re-exports (packages/cli/src/index.ts, packages/testing/src/index.ts)
```

This sprint modifies none of these symbols, so the reverse graph has no breaking edge. The only consumers of the edited files are `scripts/docs-fact-check.mjs` (internal links §1 and sidebar links §4) and VitePress. Both run in Validation. The docs only quote the constants above, so they are documentation readers of these nodes and not code dependents.

### VETO Audit

Evaluated against `_config/ponytail_arch.md`:

1. **YAGNI / ruthless veto.** The brief requires the docs (user story "clear documentation of the key, the production setup and the lost-authenticator procedure"; §4 "Documentation") and the follow-up proposals (§5). Rejected while planning:
   - a new `docs-fact-check` section for MFA (the existing link and sidebar checks plus the proof harness cover it);
   - a CLI command to clear a user's MFA row (brief rule 15: out of band, no in-product recovery);
   - opening the GitHub issues (outward-facing, the user decides; the sprint ships drafts only);
   - translations of the docs (the docs site is English only).
2. **Botanical invariant.** No code touches D1. The SQL in the docs is an operator procedure run by hand through `wrangler d1 execute` against system tables (`user_mfa`, `users`). These are not content tables, so `apiToDb`/`dbToApi` and Branch IDs do not apply. Nothing in any runtime path bypasses `@beechcms/core`.
3. **VSA.** Zero source files change, so there are zero new imports and no cross-slice import between `apps/api/src/features/*` or `apps/dashboard/src/features/*`. The docs describe the slices as they are: the auth slice (login, verify), password-reset, settings (enrolment, re-auth), and the shared `second-factor` / `security-events` services.
4. **Cloudflare purity.** The procedures use only `wrangler secret put` and `wrangler d1 execute`. There is no new service, no job and no schema change.
5. **Minimal blueprint.** One new page (`docs/manage/two-factor-authentication.md`). Everything else is an edit of an existing page, as the brief asks ("updated, not duplicated"). Endpoint details stay in `docs/reference/auth-endpoints.md` and are linked, never copied.

Verdict: **approved**. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprints 01–05 shipped the feature: core primitives, key provisioning, the login gate, the enrolment API and the dashboard. Three things the brief makes part of the feature are still missing:

- **Operators can't run it safely.** No doc page says that `MFA_ENCRYPTION_KEY` exists, that production needs `wrangler secret put`, that the key must never change, or how to restore an account when the authenticator or the key is lost. The brief (rule 15, §4 "Password reset interplay") accepts "no in-product recovery" only on the condition that the out-of-band procedure is documented. Without this sprint, a user who loses their phone has no documented way back in.
- **Users have no guide** to enrolment, the code step, the reset with a code, or the 5-minute confirmation.
- **The release record is empty.** `CHANGELOG.md` has no entry for a feature that changes a public contract (`PUT /api/settings/password` 401 → 403, the new `sid` claim, `session-required`) and adds three migrations.

It comes last because it documents what actually shipped (roadmap: "Depends on: 02–05"). Every fact in this plan was read from the merged code, not from earlier plans.

VSA and Botanical: the sprint changes no source file. It describes the slice boundaries as built: the auth slice owns login and verify; the password-reset slice owns reset; the settings slice owns enrolment, re-auth and disable; the shared `second-factor` and `security-events` services are used by all three. No procedure it documents goes through a runtime path that bypasses `@beechcms/core`.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Branch.** Work stays on `feature/mfa-core-foundation`. Sprints 01–05 are not in `devs` (commits `7ddd9f77` … `c5c6d153`, and sprint 05's dashboard changes are uncommitted in the working tree). The docs describe that code, so a branch from `devs` would document code it does not contain. This is the same deviation sprint 05 recorded. Do not commit; do not touch the uncommitted sprint 05 files.

**Docs that already exist (do not duplicate):**
- `docs/reference/auth-endpoints.md` is complete for MFA: `POST /auth/login` challenge row (L28, L36), `POST /auth/mfa/verify` (L42-70), reset with `mfaCode` (L164-204), and "Account security (`/api/settings`)" with the problem table and the window (L223-307). **Not edited.** Every endpoint detail is linked from here.
- `docs/manage/environments.md`: the secrets table (L60-68), the `.dev.vars` sample (L97-107), the `wrangler secret put` list (L123-145) and its note (L147). None of them mention the MFA key.
- `docs/build/field-policies.md` § "Master Key Provisioning" (L76-101) is the model for the key warning ("Do not change the key once…").
- `docs/build/cli-workflows.md:L23` says `beech init` "Verifies project config…". It does not say that it generates the missing encryption keys. `L83` says `keys:migrate` never touches `PRIVACY_MASTER_KEY`, and does not mention the MFA key (also never touched: `MIGRATED_PRODUCTION_SECRETS` at `key-model.ts:L15`).
- `docs/reference/security-stack.md` § "Security Hardening Summary" (L114-127) lists the login and refresh limiters, with no second-factor row.
- `docs/manage/index.md:L11-16` lists the Manage pages. `docs/.vitepress/config.mts:L157-164` is the `/manage/` sidebar.
- `CHANGELOG.md`: newest-first `## <Title> — <date>` sections with `### Breaking` / `### Upgrading …` / `### Fixed` subsections (model: "Publishable and secret keys", L40-69). An unreleased section is titled `— Unreleased` and dated at release time (release flow).

**Facts the docs must state (verified in code):**

| Fact | Source |
|---|---|
| Key: 64 hex chars (32 random bytes), only for TOTP secrets, never stored in D1 | `apps/api/src/types.ts:L140` |
| Generated in `.dev.vars` by `npx @beechcms/cms` (scaffold), `npx beech init` (backfill when absent or blank, never overwrites) and `pnpm beech dev` (monorepo bootstrap) | `bin/template.mjs:L98`, `init.ts:L115-117`, `scripts/dev-cli/orchestrator.ts:L219-224` |
| Listed in the end-of-setup production secrets and warned "never change it" | `bin/create.mjs:L288-292` |
| `keys:migrate` never touches it | `key-model.ts:L14-15` |
| Missing key: users without MFA sign in as before; starting an enrolment → `503 mfa-not-configured`; sign-in, reset or re-auth of an **enrolled** user → `503 mfa_unavailable` / `mfa-unavailable` | `auth-endpoints.md:L68, L204, L238-239` |
| Code: 6 digits, 30-second step, ±1 step drift, each code accepted once | `totp.ts:L6-7`, brief rules 5–6 |
| Authenticator entry issuer `BeechCMS` | `mfa.service.ts:L33`, `repository.middleware.ts:L163` |
| Sign-in challenge: 5 minutes; reusable; 429 → back to the password step | `auth-endpoints.md:L36, L67, L70` |
| Durable attempt window: 5 code checks per account per 15 minutes, shared across Worker instances and across login, reset and re-auth; a success clears it; deleting the `user_mfa` row clears it | `mfa.service.ts:L21`, `0048_user_mfa_attempts.sql`, `verify-second-factor.ts:L23` |
| Confirmation window: exactly 5 minutes, per session, never extended, survives refresh, closed by sign-out or revocation; accepted by enrolment confirm and password change; never by disable | `auth-endpoints.md:L227`, `0049_…sql` |
| Dashboard password form always asks for the current password (+ code when on). It never uses the window | ROADMAP 05 "Decided at planning" |
| Activation and disable sign out the user's other sessions; a reset by email signs out all of them | `auth-endpoints.md:L189, L274, L288`, brief rule 12 |
| Lost-authenticator procedure = delete the user's `user_mfa` row | `0047_user_mfa.sql` header |
| Security events (action / entity / details) | `emit-security-event.ts:L25-57`, table in Task 1 |
| UI path and labels: Settings → **My account** → **Two-factor authentication** → **Set up**; dialog "Setup key", "Copy setup key", "Open in an authenticator app on this device", "Code from the app", **Activate**; "Confirm it is you"; **Turn off**; login step "Two-factor code", **Verify**, **Start over** | `apps/dashboard/src/locales/en.json` |
| D1 binding `DB`; scaffolded DB name `<project>-db` | `wrangler.jsonc:L22`, `bin/create.mjs:L76` |

**Proof harness.** `C:\Users\flavi\Desktop\beech-docs-proof\proof.mjs` (not a git repo) has `claim(id, doc, text, fn)` (`L46`). Its scaffold claims are near `S05` (`L194-202`: `.dev.vars` keys are 64 hex). Its `beech init` claims are in stage "2. CLI: beech init" (`L233-264`, `C01`-`C03`; `C03` at `L256-264` is the remove-a-line-then-restore pattern). The legacy fixture `.dev.vars` is `legacyDevVars` (`L599`) and the legacy-project claim `M06` is at `L642-646` (`PRIVACY_MASTER_KEY` untouched). IDs already taken: `S01`-`S07`, `E01`, `C01`-`C03`, `R01`-`R02`, `K01`-`K13`, `Z01`-`Z07`, `D01`-`D11`, `P01`-`P06`, `M01`-`M12`, `X01`-`X02`. Last `RESULTS.md` (2026-11-25): 64 passed, 0 failed, 2 not provable.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Documentation only. **No file under `apps/`, `packages/`, `bin/`, `scripts/` or `_config/` changes.**

| # | File | Action |
|---|---|---|
| 1 | `docs/manage/two-factor-authentication.md` | create |
| 2 | `docs/.vitepress/config.mts` | edit (one sidebar row) |
| 3 | `docs/manage/index.md` | edit (one bullet) |
| 4 | `docs/manage/environments.md` | edit |
| 5 | `docs/build/cli-workflows.md` | edit (L23, L83) |
| 6 | `docs/reference/security-stack.md` | edit (hardening table + one short section) |
| 7 | `CHANGELOG.md` | edit (new top section) |
| 8 | `stages/02_execution/output/follow_up_issues.md` | create (three issue drafts, not opened) |
| 9 | `C:\Users\flavi\Desktop\beech-docs-proof\proof.mjs` | edit (three claims; out of repo, so not in the git diff) |

`stages/01_sprint_planning/output/backlog/ROADMAP.md` already marks 06 as `[~]` (set by this planning run). The executor does not edit it. The review stage flips it to `[x]` when it archives the sprint.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

Style rules for every doc file: plain English, short sentences, active voice, no marketing words. Use the dashboard's exact English labels in **bold** (table in Section 2). Link endpoint details to `docs/reference/auth-endpoints.md` instead of restating status codes. Follow the existing page shape: frontmatter `title` + `description`, one `#` heading, `---` between major parts (copy `docs/manage/environments.md:L1-12`). Never put a real-looking key in an example. Use `<64 hex characters>` or the `4a2f8c9b...` placeholder already used at `environments.md:L100`.

### Task 1 — New page `docs/manage/two-factor-authentication.md`

One page for users and operators, because the brief's audience for both is the instance owner. Frontmatter, verbatim:

```yaml
---
title: Two-Factor Authentication (TOTP)
description: Turn on an authenticator-app second factor for the dashboard, sign in with a code, and restore access when a phone or the encryption key is lost.
---
```

H1 `# Two-Factor Authentication (TOTP)`. The `##` headings are verbatim and in this order, because other pages link to their anchors:

| Heading | Anchor (linked from) |
|---|---|
| `## What it protects` | — |
| `## Turn it on` | — |
| `## Sign in with a code` | — |
| `## Reset a forgotten password` | — |
| `## The 5-minute confirmation` | — |
| `## Turn it off` | — |
| `## Security events` | `#security-events` (CHANGELOG) |
| `## The encryption key` | `#the-encryption-key` (environments.md) |
| `## Lost authenticator` | `#lost-authenticator` (CHANGELOG, environments.md) |
| `## Lost or changed key` | `#lost-or-changed-key` (environments.md) |
| `## Attempt limits and the lockout trade-off` | `#attempt-limits-and-the-lockout-trade-off` (security-stack.md) |
| `## Not in this version` | — |

Content per section (state every bullet; nothing beyond them):

- **What it protects.** It is optional for every user and no role is forced. Once it is on, a correct password alone never opens a session: it is needed to sign in, to complete a password reset by email, and to turn two-factor off. Changing the password asks for it too. A pending setup (started, never activated) does nothing at sign-in. It covers the dashboard only. Public API keys (`BEECH_PUBLISHABLE_KEY` / `BEECH_SECRET_KEY`) are unaffected. Only authenticator apps (TOTP: Google Authenticator, 1Password, Authy, any RFC 6238 app) are supported.
- **Turn it on.** Numbered steps: Settings → **My account** → **Two-factor authentication** → **Set up**. Scan the QR code, or copy the **Setup key**, or use **Open in an authenticator app on this device**. The app shows the account under **BeechCMS**. Enter the code under **Code from the app** → **Activate**. If you have not confirmed your password in the last 5 minutes, **Confirm it is you** asks for it first and activation continues. Rules to state:
  - activation signs out every other session and keeps this one;
  - the QR code is drawn in the browser, so the key is never sent to a QR service;
  - the setup key is shown only in this dialog and never again; closing it discards it; **Set up** again makes a new key and replaces the unconfirmed one;
  - to move to a new phone, turn two-factor off and set it up again (setup is refused while it is on);
  - if the server has no encryption key, setup fails with "not configured on this server". Point to [The encryption key](#the-encryption-key).
- **Sign in with a code.** After the password, the **Two-factor code** step asks for the 6-digit code; pasting a full code works. Rules:
  - codes change every 30 seconds and one step before or after is accepted;
  - each code works once, so if one was just used (for example a moment ago in another tab), wait for the next one;
  - a wrong code, or a sign-in older than 5 minutes, shows the same message, then retry or **Start over**;
  - "Too many attempts" means wait, then sign in again from the password (link to the lockout section).
- **Reset a forgotten password.** The email link flow is unchanged. With two-factor on, the reset page also asks for a current code. A reset never gets around the second factor. Completing it signs out **all** sessions. A user without the authenticator cannot reset either. Link to [Lost authenticator](#lost-authenticator).
- **The 5-minute confirmation.** **Confirm it is you** (password, plus a code when two-factor is on) opens a window of exactly 5 minutes on the current session only. Rules:
  - it is fixed, so using it does not extend it;
  - it ends at sign-out or when the session is revoked; another session never inherits it;
  - the code used to open it is spent like any other, so a second confirmation within the same 30 seconds needs the next code;
  - in the dashboard it covers activating two-factor; the password form asks for the current password (and code) every time;
  - turning two-factor off never uses it.
  - One sentence pointing API callers to [Account security](/reference/auth-endpoints#account-security-api-settings) for `POST /api/settings/reauth` and the endpoints that accept the window. Verify that anchor slug against VitePress output during Validation.
- **Turn it off.** **Turn off** always asks for the password and a current code, even right after a confirmation. It signs out every other session. It deletes the stored secret and its replay state.
- **Security events.** Recorded in the activity log with the user, client IP and, when known, country, city and user agent (`requestOrigin`, `log-activity.ts:L33`). Never the code, the secret, the challenge or the key. Table, verbatim:

  | Event | `action` | `entityType` | `details` |
  |---|---|---|---|
  | Wrong code at sign-in | `login_failed` | `auth` | `reason: "wrong-code"` |
  | Wrong code at password reset or confirmation | `security_alert` | `auth` | `reason: "wrong-code"`, `op: "password-reset"` or `"reauth"` |
  | Password reset completed with a code | `update` | `user` | `op: "password-reset"`, `mfa: true`, `sessionsRevoked: true` |
  | Two-factor turned on | `update` | `user` | `op: "mfa-enabled"`, `sessionsRevoked: true` |
  | Two-factor turned off | `update` | `user` | `op: "mfa-disabled"`, `sessionsRevoked: true` |

  Add one sentence: in the dashboard, these rows appear in **Recent activity** with labels such as "Wrong two-factor code" and "Two-factor authentication turned on". Add one sentence saying no email is sent for these events in this version.
- **The encryption key.** Short. Secrets are encrypted with `MFA_ENCRYPTION_KEY` (AES-GCM, ciphertext prefixed `v1:`, bound to the user id) and the key is never stored in D1. Where it comes from: `npx @beechcms/cms` writes it, `npx beech init` fills it in when missing and never overwrites it, `pnpm beech dev` does the same in the monorepo. Production uses `wrangler secret put`. Link to [Environments](/manage/environments) for the commands. Do not repeat them here. One warning block in the shape of `field-policies.md:L95` (`> **Warning:**`): never change the key once a user has turned two-factor on. Point to [Lost or changed key](#lost-or-changed-key).
- **Lost authenticator.** For the project developer (direct D1 access). Opens with:
  - the identity rule: confirm the request really comes from the account owner, through a channel other than the account's email (email access plus the password reset is exactly what the second factor guards against);
  - there is no in-product recovery and no recovery codes; one administrator cannot reset another's second factor from the dashboard.

  Then the command, verbatim (production; drop `--remote` for `--local`, and add `--env production` in the BeechCMS monorepo):

  ```bash
  npx wrangler d1 execute DB --remote --command "DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('user@example.com'));"
  ```

  Then state: the user then signs in with the password alone, and should set up two-factor again right away. Deleting the row also clears the attempt window.
- **Lost or changed key.** Changing or losing `MFA_ENCRYPTION_KEY` makes every stored secret unreadable. Enrolled users then get "unavailable" at sign-in, at reset and at re-auth, and cannot turn two-factor off either, because turning it off checks a code. Users without two-factor are unaffected. Rotation is not supported in this version (the `v1:` prefix only reserves the format). Recovery, numbered:
  1. set a new key with `npx wrangler secret put MFA_ENCRYPTION_KEY` (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`, the generator already shown by `bin/create.mjs:L293`);
  2. delete every enrolment;
  3. tell the users to set up two-factor again.

  Command verbatim, with the same flag rules as above:

  ```bash
  npx wrangler d1 execute DB --remote --command "DELETE FROM user_mfa;"
  ```

  End with one sentence: never do this to "rotate" a key that still works, because it removes everyone's second factor.
- **Attempt limits and the lockout trade-off.** Limits:
  - an IP and an account limiter, both stricter than login (link to the [`POST /auth/mfa/verify`](/reference/auth-endpoints#post-authmfaverify) numbers, do not copy them);
  - a durable window of 5 code checks per account per 15 minutes, shared by every Worker instance and by sign-in, reset and confirmation; a success clears it.

  The trade-off, stated plainly: someone who knows the password cannot get in, but can keep the account in that window by sending wrong codes, and so block the real user's code step. The signal is repeated "Wrong two-factor code" sign-in failures from an address the user does not recognise. It means the password is known to someone else. Response for the developer, verbatim command (same flag rules), then: the user signs in at once and changes the password (Settings → **My account**; this signs out the other sessions).

  ```bash
  npx wrangler d1 execute DB --remote --command "UPDATE user_mfa SET attempt_count = 0, attempt_window_started_at = NULL WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('user@example.com'));"
  ```

  State that this command leaves the second factor in place, unlike the lost-authenticator command.
- **Not in this version.** One bullet list: mandatory two-factor by role; recovery codes; administrator reset of another user's second factor; trusted devices / "remember this browser"; other factors (SMS, email codes, passkeys, hardware keys); email alerts for security events; key rotation.

### Task 2 — Sidebar `docs/.vitepress/config.mts`

In the `/manage/` group (`L161-164`), insert after the `Roles & Permissions` row, verbatim:

```ts
            { text: 'Two-Factor Authentication', link: '/manage/two-factor-authentication' },
```

### Task 3 — `docs/manage/index.md`

Add one bullet after the Roles & Permissions bullet (`L15`), in the same shape: `- **[Two-Factor Authentication](/manage/two-factor-authentication)**: Optional authenticator-app second factor, the 5-minute confirmation, and the lost-authenticator and lost-key procedures.`

### Task 4 — `docs/manage/environments.md`

Update in place, do not add a new page section.
- **Secrets table** (`L62-68`): add a row after `PRIVACY_MASTER_KEY`, in its shape. Variable `MFA_ENCRYPTION_KEY`; Required "Required for two-factor"; description: 256-bit key (64 hex chars) that encrypts stored TOTP secrets. Without it, users without two-factor sign in as before, starting a setup answers `mfa-not-configured`, and enrolled users cannot complete sign-in. Ends with: See [Two-Factor Authentication](two-factor-authentication.md#the-encryption-key).
- **`.dev.vars` sample** (`L99-107`): add `MFA_ENCRYPTION_KEY=4a2f8c9b... # 64 hex characters, see Two-Factor Authentication` after the `PRIVACY_MASTER_KEY` line. After the code block, add one sentence: `npx @beechcms/cms`, `npx beech init` and `pnpm beech dev` generate `PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY` when they are missing or empty, and never overwrite a value. Each project gets its own random value, and no shared development value exists.
- **Production list** (`L123-145`): append, after the `PRIVACY_MASTER_KEY` block, verbatim:

  ```bash
  # Set the two-factor encryption key (once, never replaced)
  npx wrangler secret put MFA_ENCRYPTION_KEY --env production
  ```

- **Note** (`L147`): after the `PRIVACY_MASTER_KEY` sentence, add: `MFA_ENCRYPTION_KEY` is also set once, with a fresh value (not the local one), and never replaced. Changing it locks out every user with two-factor on: see [Lost or changed key](two-factor-authentication.md#lost-or-changed-key).

### Task 5 — `docs/build/cli-workflows.md`

- `L23`, `npx beech init` row, description: keep the existing text and add that it generates `PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY` in `.dev.vars` when they are missing or empty, without overwriting a value. Do not touch the command name cell: `docs-fact-check` §3 parses this table.
- `L83`: change the end to "`PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY` are never touched."

### Task 6 — `docs/reference/security-stack.md`

- **Hardening table** (`L116-127`): add two rows after `Rate limiting (refresh)`:
  - `Rate limiting (second factor)`: an IP and an account token bucket stricter than login, plus a durable window of 5 code checks per account per 15 minutes stored on `user_mfa` and shared across Worker instances. See [the lockout trade-off](/manage/two-factor-authentication#attempt-limits-and-the-lockout-trade-off).
  - `TOTP secrets at rest`: AES-GCM with `MFA_ENCRYPTION_KEY` (never in D1), `v1:` version prefix, bound to the user id; codes accepted once per 30-second step.
- **New `## Second Factor (TOTP)` section**, placed before `## Security Hardening Summary` (`L114`). It has at most 6 lines of prose and no diagram:
  - with an active enrolment, `POST /auth/login` returns a 5-minute challenge instead of a session, and `POST /auth/mfa/verify` exchanges it plus a code for the normal session above;
  - dashboard access tokens carry a `sid` claim naming their session, which `/api/settings` uses for the 5-minute confirmation window;
  - one link to the [auth endpoints](/reference/auth-endpoints#post-authmfaverify) and one to [Two-Factor Authentication](/manage/two-factor-authentication).
  - Also add `sid?: string` to the `JwtClaims` snippet (`L39-46`) with the comment `// refresh_tokens.id of the dashboard session (absent on OAuth / agent tokens)`, so the snippet matches the token.

### Task 7 — `CHANGELOG.md`

New section at the top (before `L3`), title verbatim `## Two-factor authentication — Unreleased`. Shape of the "Publishable and secret keys" section (`L40-69`). No PR numbers: none exist yet. Content:
- **Intro (2 sentences):** optional TOTP second factor for dashboard sign-in, password reset and account security. It ships with `core`, `api`, `cli`, `cms` and the dashboard. Link to [Two-Factor Authentication](/manage/two-factor-authentication).
- `### Highlights`:
  - authenticator-app setup with a QR code drawn in the browser;
  - a code step at sign-in;
  - reset by email requires the code;
  - the 5-minute confirmation;
  - turning off always needs password + code;
  - other sessions signed out on activate, disable and password change;
  - security events in the activity log (link `#security-events`);
  - a per-project `MFA_ENCRYPTION_KEY` generated automatically;
  - the lost-authenticator procedure (link `#lost-authenticator`).
- `### Breaking`:
  - `PUT /api/settings/password` answers `403 invalid-credentials` for a wrong current password (was `401`), and now keeps the current session while signing out the others;
  - dashboard access tokens carry `sid`, and account-security routes answer `403 session-required` to tokens without it (OAuth, agent intents, and tokens issued before the upgrade), so signed-in users sign in again once;
  - `POST /auth/login` can answer `200 { mfaRequired, challenge, expiresIn }` instead of a session, so a custom client must handle it (link `/reference/auth-endpoints#post-authlogin`).
- `### Upgrading`, numbered:
  1. apply migrations `0047_user_mfa`, `0048_user_mfa_attempts`, `0049_refresh_token_confirmation_window` (locally: `npm run db:migrate:local`, or `pnpm beech db:migrate` in the monorepo; remotely: `npx wrangler d1 migrations apply <your-db> --remote`);
  2. run `npx beech init` to generate the local key;
  3. in production, set a fresh `npx wrangler secret put MFA_ENCRYPTION_KEY` before anyone turns two-factor on, and never change it;
  4. without the key, everything except two-factor keeps working.

### Task 8 — `stages/02_execution/output/follow_up_issues.md`

Three drafts from brief §5, each with `## <title>`, a **Context** paragraph, **Proposal** bullets, **Out of scope** bullets, and **Acceptance** bullets. Draft only: **do not run `gh issue create`** or any other GitHub write. The user opens them.
1. `Secure email change on top of the confirmation window`. Builds on `POST /api/settings/reauth` and the per-session `confirmed_until` window (slice-local `features/settings/strong-reauth.ts`). It needs a verification link to the new address and a notice to the old one. It revokes other sessions, as the password change does.
2. `Security email notifications for authentication events`. Attach a second consumer inside `emitSecurityEvent` (`apps/api/src/shared/services/security-events/emit-security-event.ts`) and send it through the existing email module. Events: two-factor on/off, reset completed with a code, repeated wrong codes. It must stay fire-and-forget and must never include a code, secret or challenge.
3. `Password hashing review: Argon2 feasibility and bcrypt cost on the Workers free plan`. Measure the current `BcryptHashProvider` cost (10 rounds) against the free-plan CPU limit. Assess Argon2id (WASM) behind `IHashProvider`, and plan a migration on next login. Password length and breached-password checks stay a separate item (brief §5, "Password hardening").

### Task 9 — Proof harness claims (`C:\Users\flavi\Desktop\beech-docs-proof\proof.mjs`)

Saved practice: every new doc statement about the key model gets a claim. Add three `claim(...)` calls with **new, unused IDs** (`S08`, `C04`, `M13`; never reuse an ID from the taken list in Section 2). Existing claims are not renumbered or edited. Copy the shape of `S05` (`L194-202`), `C03` (`L256-264`) and `M06` (`L642-646`). IDs, docs and texts are verbatim:
- `S08`, `'environments.md / two-factor-authentication.md'`, `'.dev.vars holds MFA_ENCRYPTION_KEY: 64 hex characters, different from PRIVACY_MASTER_KEY'`. Place it right after `S05` (before `S06`), reading the scaffolded `.dev.vars` with the same `get` helper as `S05`.
- `C04`, `'cli-workflows.md \`beech init\`'`, `'init generates a missing MFA_ENCRYPTION_KEY and keeps an existing one'`. Place it in stage 2 right after `C03` (before the stage 3 banner at `L266`). Follow `C03`: read the original `.dev.vars`, write it back without the `MFA_ENCRYPTION_KEY=` line, run `beech(['init'], appDir)`, assert a `MFA_ENCRYPTION_KEY=` line with 64 hex now exists. Run `init` again and assert the value is unchanged. Write the original `.dev.vars` back afterwards, so stage 3 sees the scaffold state.
- `M13`, `'cli-workflows.md / CHANGELOG step 3'`, `'keys:migrate never touches MFA_ENCRYPTION_KEY'`. Add `MFA_ENCRYPTION_KEY=${'cd'.repeat(32)}\n` to `legacyDevVars` (`L599`), so it is seeded before `M02` runs `keys:migrate`. Place the claim right after `M06` (before `M07`), and assert the exact seeded line survives. Adding the line does not affect `M04` (it checks named keys only) or `M08` (idempotence compares before/after a second run).

Rerun the harness (Validation). Expected result: 67 passed, 0 failed, 2 not provable. `README.md` there lists no claim IDs, so leave it alone.

### Tests

No test file is added or changed. The sprint changes no executable code. Its checks are `docs-fact-check` (links and sidebar) and the proof harness claims (Task 9).

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

From the repository root unless stated:

1. `pnpm docs:check`: exit 0, with no `✖` line (link integrity §1 covers the new relative links and anchors' target files; sidebar §4 covers the new row; §3 covers the `beech init` row).
2. `pnpm docs:build`: exit 0 (VitePress fails on dead links, including anchors). Open `docs/.vitepress/dist/reference/auth-endpoints.html` and confirm the ids `account-security-api-settings`, `post-authmfaverify` and `post-authlogin` exist (`grep -o 'id="post-authmfaverify"'`). If a slug differs, fix the link, not the heading.
3. Before the first edit, save `git status --short apps packages bin scripts _config` to a scratch file. After the last edit, run it again: the output is identical (only the pre-existing sprint 05 changes).
4. `pnpm build`, then `node proof.mjs` in `C:\Users\flavi\Desktop\beech-docs-proof`: `RESULTS.md` shows `S08`, `C04` and `M13` as PASS, the summary reads 67 passed, 0 failed, 2 not provable, and the existing `S06`, `C03` and `M07` keep their original texts and still pass.
5. `graphify update .` (stage contract; no code change expected).

`pnpm beech test` is not required: no executable file changes. Run it only if step 3 shows an unexpected change.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `docs/manage/two-factor-authentication.md` exists with the verbatim frontmatter, the 12 `##` headings in order, and every bullet of Task 1.
- [ ] The three SQL commands appear verbatim. Each states the `--local` / `--env production` flag rule. The lockout command is explicitly marked as leaving the second factor in place.
- [ ] The security events table matches `emit-security-event.ts:L25-57` field for field.
- [ ] Every UI label quoted in the docs exists verbatim in `apps/dashboard/src/locales/en.json`.
- [ ] No endpoint status table from `auth-endpoints.md` is copied. Endpoint details are links. `auth-endpoints.md` is unchanged.
- [ ] `environments.md` has the `MFA_ENCRYPTION_KEY` row, the `.dev.vars` line plus the generation sentence, the `wrangler secret put` block and the never-replace note, all linking to the new page.
- [ ] `cli-workflows.md` L23 and L83 mention `MFA_ENCRYPTION_KEY`. The command cells are unchanged.
- [ ] `security-stack.md` has the two hardening rows, the `## Second Factor (TOTP)` section (≤ 6 lines of prose) and `sid` in `JwtClaims`.
- [ ] `CHANGELOG.md` starts with `## Two-factor authentication — Unreleased` with Highlights, Breaking (three items) and Upgrading (four steps).
- [ ] Sidebar row and `manage/index.md` bullet added.
- [ ] `follow_up_issues.md` has the three drafts. No GitHub issue was created.
- [ ] Proof harness: new claims `S08`, `C04` and `M13` pass. No existing claim ID was reused, renumbered or edited, and there are no new failures.
- [ ] `pnpm docs:check` and `pnpm docs:build` exit 0.
- [ ] No file under `apps/`, `packages/`, `bin/`, `scripts/`, `_config/` was changed by this sprint. No commit was made.
- [ ] No example contains a real-looking key, code or secret.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Any source, test, migration or config change in `apps/`, `packages/`, `bin/`, `scripts/` or `_config/`. If a doc statement turns out false against the code, stop and reject the plan (`rejections.md`) instead of changing code or writing around it.
- Editing `docs/reference/auth-endpoints.md`: sprints 03 and 04 keep it current.
- A new `docs-fact-check` section, a CLI command or script to clear a user's MFA row or attempt window, or any dashboard "reset another user's 2FA" (brief rule 15).
- Opening the follow-up GitHub issues, or any other `gh` write (Task 8 ships drafts).
- Translating the docs or the changelog. Writing the GitHub release notes (release flow, done by hand at release time).
- Dating the changelog section or bumping versions.
- Documenting features the brief puts out of scope (§5) as if they existed: recovery codes, mandatory MFA, key rotation, email notifications, trusted devices.
- Committing the uncommitted sprint 05 files or rebasing the branch onto `devs`.
- Roadmap: this is the last entry. There are no further sprints to plan.
