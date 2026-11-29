# Follow-up issue drafts (not opened)

## Secure email change on top of the confirmation window

**Context.** Changing the account email is not offered in the dashboard. `POST /api/settings/reauth` and the per-session `confirmed_until` window (slice-local `features/settings/strong-reauth.ts`) already prove recent possession of the password and second factor. An email change can reuse that window.

**Proposal**
- Accept the change only inside the confirmation window.
- Send a verification link to the new address. The change applies only after the link is used.
- Send a notice to the old address.
- Revoke the user's other sessions, as the password change does.

**Out of scope**
- Changing the email of another user.
- Email change without a confirmation window.
- Recovery flows for a lost mailbox.

**Acceptance**
- The email stays unchanged until the verification link is used.
- Both addresses receive a message, and neither contains a secret.
- Other sessions are signed out after the change.
- A request outside the confirmation window is refused.

## Security email notifications for authentication events

**Context.** `emitSecurityEvent` (`apps/api/src/shared/services/security-events/emit-security-event.ts`) is the single attachment point for security events. Today it only writes the activity log. No email is sent for these events.

**Proposal**
- Add a second consumer inside `emitSecurityEvent` that sends mail through the existing email module.
- Events: two-factor turned on or off, password reset completed with a code, repeated wrong codes.
- Keep it fire-and-forget. A mail failure never changes the outcome of the request.

**Out of scope**
- Notification preferences per user.
- Channels other than email.
- Changing the activity log rows.

**Acceptance**
- Each listed event sends one email to the account owner.
- No email contains a code, secret, challenge or key.
- A failing mail provider does not fail sign-in, reset or settings requests.

## Password hashing review: Argon2 feasibility and bcrypt cost on the Workers free plan

**Context.** Passwords are hashed with `BcryptHashProvider` (10 rounds) behind `IHashProvider`. The CPU cost on the Workers free plan is not measured.

**Proposal**
- Measure the current bcrypt cost against the free-plan CPU limit.
- Assess Argon2id (WASM) behind `IHashProvider`.
- Plan a migration to the new hash on the user's next login.

**Out of scope**
- Password length and breached-password checks (a separate item, brief §5 "Password hardening").
- Changing the hash without a migration path.

**Acceptance**
- A written measurement of bcrypt cost per login on the free plan.
- A go or no-go for Argon2id with its CPU and bundle-size numbers.
- A migration plan that keeps existing users able to sign in.
