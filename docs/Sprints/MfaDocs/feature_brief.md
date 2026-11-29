# 1. Feature Definition and Core Value

Dashboard access today rests on a single factor: email and password. A stolen or guessed password (phishing, reuse, leak) is enough to take over an administrative account, with full control of content, schema and users. ISO/IEC 27001:2022 A.8.5 (Secure Authentication), A.5.15 (Access Control) and the NIS2 expectations on strong authentication are not met by a password alone.

This feature adds an **optional time-based one-time-password (TOTP) second factor** to the dashboard login. Any dashboard user can enrol an authenticator app. Once enrolled, a correct password is no longer enough to sign in, to reset the password, or to perform the most sensitive account operations.

The feature is **opt-in for every user**. It is not enforced on any role in this version. The value is the capability itself: an instance owner can protect their account today, and an auditor can see the control exists and is traceable.

The feature also covers its own operational prerequisites: a dedicated encryption key for the stored secrets, generated automatically by the project scaffolder and documented, so that enabling MFA does not become a manual cryptography chore for whoever installs BeechCMS.

# 2. Domain Boundaries and Business Rules

## Logical entities

* **User account**: the dashboard identity. Owns the password credential and, optionally, one MFA enrolment.
* **MFA enrolment**: the per-user TOTP state. It is either *absent*, *pending* (a secret was generated but never confirmed) or *active*. It carries the encrypted secret and the last accepted time step (for replay protection).
* **Login challenge**: the short-lived proof, valid for 5 minutes, that the password step succeeded and the second factor is still owed. It grants nothing by itself.
* **Confirmation window**: a fixed 5-minute period opened by a successful password and code confirmation, during which selected sensitive operations do not ask again. It is never renewed by activity.
* **Session**: an authenticated dashboard session backed by a rotating refresh credential.
* **Security event**: an entry in the existing activity log describing an authentication-relevant action.
* **MFA encryption key**: a deployment-level secret, distinct from every other secret, used only to protect stored TOTP secrets. It is not stored in the database.
* **Rate limiters**: the existing token-bucket limiters, used per client address and per account.

## Component boundaries

* **Core package**: owns the TOTP provider contract and its implementation, and the key-versioned encryption of the secret. It must run on Cloudflare Workers using only the Web Crypto API. No Node-only cryptography, no third-party TOTP service.
* **API, authentication slice**: owns the two-phase login, the login challenge, the second-factor verification and the password reset interplay.
* **API, settings slice**: owns enrolment, confirmation and disabling, and the confirmation window consumed by sensitive operations.
* **Dashboard**: owns the code-entry experience, the enrolment panel and the QR rendering. It consumes the API only through its public contracts.
* **Scaffolder and CLI**: own generating the new key for new projects and filling it in for existing ones, and listing it among the production secrets.
* Password hashing stays behind the existing hashing abstraction. This feature never fixes or depends on a specific hashing algorithm.
* The security events expose an **extension point** so that notifications (email) can be attached later without touching the authentication slice again. No notification is sent by this feature.

## Business rules

1. MFA is **optional** for every user. No role is forced to enrol and there is no "must enrol" state.
2. A pending enrolment never counts at login. Only an active enrolment (confirmed with a valid first code) triggers the second factor.
3. With an active enrolment, a correct password alone never yields a usable session. The second factor is always required.
4. **Strong re-authentication** means: password, plus a TOTP code if MFA is active. The same meaning applies everywhere a flow asks for "credentials".
5. A given TOTP code is accepted **at most once**. A code already used in its time window is rejected even if still mathematically valid.
6. Clock drift tolerance is plus or minus one 30-second step.
7. The TOTP secret is stored **encrypted**, with a dedicated key kept outside the database, and the ciphertext carries a **version prefix** (starting at v1) so that a future key rotation does not require re-engineering. Rotation itself is not implemented.
8. The TOTP secret is shown to the user only during enrolment. It is never returned afterwards, and neither secrets nor codes are ever written to logs.
9. The encryption key must be cryptographically random, generated from a secure random source, never derived from time, user input or another secret.
10. Disabling MFA **always** requires fresh strong re-authentication, even inside the confirmation window.
11. All other sensitive operations that require re-authentication may be satisfied by an open confirmation window.
12. Changing the MFA state or the password revokes every **other** session of that user and keeps the current one. A password reset by email revokes **all** sessions.
13. The password reset by email requires the TOTP code when MFA is active. A reset must never be a way around the second factor.
14. Rate limiting of the second-factor step uses the existing token-bucket approach, per client address and per account, with a **dedicated limiter that is stricter than the login one**.
15. There is **no in-product recovery** for a lost authenticator. Access is restored out of band by the project developer, who has direct access to the database and can force a new credential.
16. Authentication in the public content API (API keys) is unrelated and untouched.

# 3. Primary Requirements (User Stories)

* AS A dashboard user I WANT to enrol an authenticator app by scanning a QR code or copying the secret SO THAT my account is protected by a second factor.
* AS A dashboard user I WANT to confirm enrolment with the first valid code before MFA becomes active SO THAT I cannot lock myself out with a misconfigured app.
* AS A dashboard user with MFA active I WANT to sign in with my password and then a 6-digit code SO THAT a stolen password alone cannot open my account.
* AS A dashboard user I WANT a code-entry field that auto-focuses, accepts a pasted code and shows clear errors SO THAT signing in with a code is fast and never confusing.
* AS A dashboard user with MFA active I WANT the password reset by email to also require my code SO THAT access to my mailbox alone cannot take over my account.
* AS A dashboard user I WANT to confirm my credentials once and then perform sensitive operations for 5 minutes without being asked again SO THAT protection does not turn into repeated friction.
* AS A dashboard user I WANT disabling MFA to always require my password and a fresh code SO THAT a hijacked session cannot silently remove my protection.
* AS A dashboard user I WANT my other sessions to be signed out when I change my password or my MFA setting SO THAT any session I do not control is cut off.
* AS A project developer I WANT the MFA encryption key to be generated automatically at project creation and filled in for existing projects SO THAT enabling MFA requires no manual cryptography work.
* AS A project developer I WANT clear documentation of the key, the production setup and the lost-authenticator procedure SO THAT I can operate and support MFA without guessing.
* AS A security auditor I WANT MFA enabling, disabling, failed verifications and password resets completed with a code to be recorded as security events SO THAT I can demonstrate the control and investigate abuse.
* AS A future feature developer I WANT a reusable confirmation mechanism and a notification extension point SO THAT operations like email change and security emails can be added without redesigning authentication.

# 4. Secondary Requirements and Logical Constraints

## Two-phase login

* After a correct password, a user with active MFA receives a login challenge valid for 5 minutes and no usable session. Users without MFA sign in as today.
* The login challenge is **not single use**. Reuse after a successful sign-in gives an attacker nothing, because a fresh valid code is still required and a used code is rejected.
* Failed code attempts are bounded by the dedicated limiter (client address and account). Once the limit is hit the user must repeat the password step.
* An expired, malformed or foreign challenge is rejected with the same generic error. Responses must not reveal whether the password, the challenge or the code was the failing element beyond what the user needs.
* The wrong-password path and the wrong-code path must not be distinguishable by timing or message in a way that helps enumeration.
* Parallel logins by the same user are independent. Replay protection is per user and per time step, not per login.

## Enrolment states

* Starting enrolment stores a **pending** encrypted secret. Starting again overwrites the previous pending secret. A pending secret has no expiry and is useless for login.
* Confirming requires a valid code for the pending secret. Only then does the enrolment become active.
* Starting enrolment while MFA is already active is refused. To change device the user disables MFA (strong re-authentication) and enrols again.
* Enrolment and disabling require an authenticated session. Disabling removes the secret and the replay state.

## Confirmation window

* Opened only by a successful strong re-authentication. Fixed at 5 minutes, **not extended** by use.
* Satisfies password change. It does **not** satisfy disabling MFA.
* It is bound to the user who earned it and must not survive that user's sign-out or the revocation of their sessions. Where its state lives is left to the Architect.
* Using a code to open the window consumes that code like any other. Two back-to-back strong re-authentications within the same 30-second step therefore require waiting for the next code. This is accepted.

## Password reset interplay

* The reset by email keeps its existing link-based flow. When the account has active MFA, completing the reset additionally requires a valid code.
* A user who has lost the authenticator can neither sign in nor reset the password. The out-of-band developer procedure is the only path. This is an accepted consequence and must be documented.
* Completing a reset revokes all sessions and records a security event.

## Encryption key and deployment

* A dedicated MFA key is added to the secrets already generated by the project scaffolder, to the production secrets list printed at the end of setup, and to the backfill that the CLI initialisation performs on existing projects (never overwriting an existing value).
* Production projects must set the key through the platform's secret mechanism. The documentation must say so next to the existing secrets.
* If the key is missing, enabling MFA fails with an explicit, actionable error. The rest of the login keeps working for users without MFA.
* Changing the key makes every stored MFA secret unreadable. The same warning as the existing privacy master key applies and must be documented.
* The development default for other secrets is publicly known. MFA must not reuse any of them, and the development environment must not ship a known MFA key.
* A bounded, versioned ciphertext format is part of the contract. Key rotation, re-encryption and multiple active keys are not.

## Rate limiting

* Reuses the existing token-bucket mechanism and the dual-key (address and account) pattern. The numeric thresholds are decided by the Architect with the constraint that they are stricter than the login ones.
* Known risk to be assessed: the per-account limiter of the login lives in the memory of a single worker instance, so it is not shared across instances. For a 6-digit code space this weakens brute-force protection and the Architect must decide whether the second factor needs a shared limiter.

## Security events

* Recorded in the existing activity log: MFA enabled, MFA disabled, failed second-factor verification at login, password reset completed with a code.
* Events identify the user and the client address. They never contain the code, the secret, the challenge or the key.
* The event emission point must allow an additional consumer (for example email notifications) to be attached later.

## Dashboard experience

* The code-entry field is the shadcn **Input OTP** component, restyled with the tokens and rules of `_config/design_system.html` and registered there. Other shadcn components already in the dashboard (dialog, field, card, settings section, confirm dialog, button) are composed as they are.
* Where a piece does not exist in shadcn or in the dashboard, it is built as a **complete, reusable system component** and registered in the design system. No one-off screens.
* The code field auto-focuses, accepts digits only, supports pasting a full code and shows an error state with a clear message. The login screen and the settings panel are both covered, and all texts are translated like the rest of the dashboard.
* The QR code is generated **locally in the browser** with a lightweight library. The secret must never be sent to an external QR service. The secret is also shown as copyable text and as the standard authenticator link.
* The UI never displays a previously stored secret.

## Documentation

* The documentation covers: what MFA protects, how to enrol, how to sign in, the new key and where it comes from, production setup, the lost-authenticator procedure for developers, and the 5-minute confirmation behaviour.
* The existing documentation of secrets and environments is updated, not duplicated.

## Test expectations

* Standard test vectors for the TOTP algorithm and drift behaviour, replay rejection, login challenge expiry and limiter behaviour, state transitions of the enrolment, session revocation rules, and the key-missing error. Tier and placement follow the project's testing conventions.

# 5. Out of Scope (Discarded during sparring)

* **Password hardening**: minimum length of 12 characters for admins and breached-password checking (online range query or offline filter). Different problem, separate delivery, adds an external dependency.
* **Mandatory MFA**: enforcement by role or by instance policy, and the "must enrol before access" state.
* **Recovery codes** and the endpoint, storage, screens and tests that come with them.
* **In-product recovery** of a lost authenticator, including one admin resetting the MFA of another. Handled out of band by the developer.
* **Argon2** instead of the current password hashing, because of the CPU limits of the free Worker plan. The hashing abstraction keeps the change possible later. Worth a separate check of the current hashing cost on the free plan.
* **Secure email change**. It does not exist today. This feature only provides the reusable confirmation mechanism it will need.
* **Email notifications** for security events. Only the extension point is provided here.
* **OAuth or SSO login** for the dashboard. None exists today, and any future one must handle the second factor on its own.
* **Key rotation** of the MFA encryption key and multiple active keys. Only the version prefix is provided.
* **Single-use login challenge** with server-side state. Replay protection and rate limiting are considered sufficient.
* **Sliding or renewable confirmation window**, and a confirmation window for disabling MFA.
* **Other second factors**: SMS, email codes, passkeys, hardware keys, push approval.
* **Trusted devices** and "remember this browser".
* **A hosted key-management service** or hardware module for the encryption key.
* **Dedicated notification of failed attempts to the user**.

## Follow-up issues to propose (not yet opened)

1. Secure email change, built on the confirmation mechanism.
2. Security email notifications for authentication events, attached to the extension point.
3. Password hashing review: Argon2 feasibility and current hashing cost on the free Worker plan.
