## Requirement Context
- **Standard**: ISO/IEC 27001:2022 Control **A.8.5** (Secure Authentication), Control **A.5.15** (Access Control), NIS2 Directive alignment.
- **Scope**: `packages/core` (contracts & crypto), `apps/api` (auth slice & middleware), `apps/dashboard` (settings & login flow).

Currently, BeechCMS relies solely on email + password authentication with refresh token rotation and rate limiting. For ISO 27001 and enterprise compliance, Multi-Factor Authentication (MFA) is mandatory for administrative dashboard access.

---

## 📐 Authentication Flow (Two-Phase Challenge)

<table>
  <thead>
    <tr style="background-color: #0f172a; color: #ffffff;">
      <th width="20%">Phase</th>
      <th width="40%">Client / Dashboard Action</th>
      <th width="40%">API / Worker Response & State</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>Phase 1: Credentials</b></td>
      <td><code>POST /auth/login</code><br/>Sends <code>{ email, password }</code></td>
      <td>
        Checks rate limiter & validates bcrypt hash.<br/>
        If <code>totp_enabled == 1</code>: returns <code>200 OK</code> with:<br/>
        <code>{ mfaRequired: true, tempToken: "...", expiresIn: "5m" }</code>
      </td>
    </tr>
    <tr>
      <td><b>Phase 2: Challenge</b></td>
      <td><code>POST /auth/mfa/verify</code><br/>Sends <code>{ tempToken, code }</code></td>
      <td>
        Verifies ephemeral JWT signature & TOTP time window.<br/>
        Issues production access token (15m TTL) + rotated HTTP-only refresh cookie.
      </td>
    </tr>
    <tr>
      <td><b>Fallback: Backup</b></td>
      <td><code>POST /auth/mfa/recovery</code><br/>Sends <code>{ tempToken, recoveryCode }</code></td>
      <td>
        Verifies single-use backup code against SHA-256 hash.<br/>
        Invalidates used code and logs security alert.
      </td>
    </tr>
  </tbody>
</table>

---

## 🏗️ Technical Specification & Invariants

### 1. Core Abstractions (`packages/core/src/security/totp.ts`)
```typescript
export interface ITotpProvider {
  generateSecret(): string;
  generateKeyUri(accountName: string, issuer: string, secret: string): string;
  verifyCode(code: string, secret: string, timestampSeconds?: number, windowSteps?: number): Promise<boolean>;
}
```
> [!NOTE]
> The TOTP implementation must run on Cloudflare Workers without Node.js native crypto modules. It must strictly utilize Web Crypto API (`crypto.subtle`).

### 2. Database Schema Migration (`apps/api/migrations/`)
Add the following columns to the `users` table via D1 migration:
```sql
ALTER TABLE users ADD COLUMN totp_secret TEXT DEFAULT NULL;
ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN totp_recovery_codes TEXT DEFAULT NULL; -- JSON array of SHA-256 hashed codes
```

### 3. Password Hardening
Enhance `validateLoginInput` and password update endpoints:
- Minimum length: 12 characters for admin roles.
- Integrate k-anonymity breach check (HaveIBeenPwned API range query or offline Bloom filter) to prevent reuse of compromised passwords.

---

## ✅ Acceptance Criteria

- [ ] **Core Provider**: `WebCryptoTotpProvider` implemented in `@beechcms/core` with RFC 6238 unit test vectors.
- [ ] **MFA Onboarding Endpoints**:
  - `POST /api/settings/mfa/setup`: Generates base32 secret and `otpauth://` URI (authenticated).
  - `POST /api/settings/mfa/confirm`: Validates user's first 6-digit code before toggling `totp_enabled = 1`.
  - `POST /api/settings/mfa/disable`: Requires re-authentication with current password.
- [ ] **Login Integration**:
  - `POST /auth/login` returns `{ mfaRequired: true, tempToken }` when 2FA is active.
  - `POST /auth/mfa/verify` consumes `tempToken` and issues final credentials with dual-key rate limiting.
  - Generation and verification of 8 single-use recovery codes.
- [ ] **Dashboard UI**:
  - Responsive 6-digit OTP input box with auto-focus, paste parsing, and recovery code fallback link.
  - Security settings panel with QR code rendering and copyable secret string.
- [ ] **Automated Tests**:
  - Unit tests for TOTP time-drift window calculation (±1 step / 30 seconds).
  - Integration tests for `POST /auth/mfa/verify` preventing code replay within the same time window.
