---
title: Troubleshoot
description: Causes and fixes for problems with the first run, sign-in, uploads, CORS and missing configuration.
type: how-to
---

# Troubleshoot

Find your symptom, then apply the fix. Every variable named here is described in [Configuration](/reference/configuration). For the log of a deployed Worker, run `npx wrangler tail`.

## First run

### `npm run dev` fails on the database after `setup:cloudflare`

Cause: `beech setup:cloudflare` renamed the database in `wrangler.jsonc`. It does so with `--name`, and before 0.13.3 also without it, to `<project-name>-api-db`. The `db:migrate:local` and `db:reset:local` scripts still name `<project-name>-db`.

Fix: put the same name in `database_name` and in both scripts.

### Wrangler reports `internal error` on Windows

Cause: the project path is too long for the local database files.

Fix: move the project to a short path, such as `C:\dev\my-site`.

### `/admin` answers `Dashboard not configured`

Cause: the `ASSETS` binding is missing.

Fix: restore this block in `wrangler.jsonc`. The message mentions `wrangler.toml`, but your project uses `wrangler.jsonc`.

```jsonc
"assets": {
  "binding": "ASSETS",
  "directory": "node_modules/@beechcms/api/assets/dashboard",
  "run_worker_first": ["/admin/", "/admin/index.html"]
}
```

### The setup wizard answers `rbac-not-provisioned`

Cause: the database migrations have not all been applied.

Fix: run `npx beech db:migrate` locally, or `npx wrangler d1 migrations apply <database-name> --remote` in production. The message suggests a command of the BeechCMS repository that your project does not have.

### The setup wizard says the setup token is missing or wrong

| Response | Cause and fix |
| :--- | :--- |
| `503 setup-token-not-configured` | No `SETUP_TOKEN` secret. Run `npx beech deploy`, or `npx wrangler secret put SETUP_TOKEN`, then reload. |
| `403 setup-token-invalid`, **The setup token is wrong.** | The value differs from the secret. A later `beech deploy` replaces the token: use the newest link. |
| `403 setup-already-done` | An administrator exists. Sign in instead. |

### `JWT secret must be at least 32 bytes (256-bit)`

Cause: `JWT_SECRET` is shorter than 32 bytes. Set a longer value in `.dev.vars` or with `npx wrangler secret put JWT_SECRET`. If it is not set at all, set it the same way.

## Sign-in

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `401 Invalid credentials` | Wrong email or password, or a deactivated account. | Reset the password, or ask an administrator to reactivate the account. |
| **Too many sign-in attempts. Wait up to 15 minutes, or choose "Forgot your password?" to sign in now.** | 10 password checks for one account within 15 minutes. | Wait, or reset the password, which clears the count. |
| **Two-factor sign-in is unavailable right now.** (`503`) | `MFA_ENCRYPTION_KEY` is missing or is not the key the user enrolled with. | Restore the original key. See [Lost or changed key](/manage/two-factor-authentication#lost-or-changed-key). |
| Reset link opens nothing on your machine | `APP_URL` is `http://localhost:5173`, as in projects created before 0.13.3, or your production address. | Add `APP_URL=http://localhost:8789` to `.dev.vars`. |
| `503 Service not available` on password reset | No email provider. | [Configure email](/build/configure-email). |

## Uploads

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `503 storage_not_configured` | No `MEDIA_BUCKET` binding and no `R2_*` credentials. | Add one of them. Production needs the credentials. |
| `501 presigned_urls_required` in production | The `R2_*` credentials are not all set. | Set the four with `npx wrangler secret put`. |
| **The file could not be stored** | The browser could not send the file to R2. | Check the bucket's [CORS policy](/build/deploy#allow-uploads-from-the-browser) and the four `R2_*` values. |
| **The file is too large** | Over `MAX_UPLOAD_BYTES`, 50 MiB by default. | Raise the variable, up to 500 MiB. |
| **The file content does not match its type** | The bytes are not of the declared type. | Export the file again in the right format. |
| Files uploaded locally appear in the production bucket | `.dev.vars` holds the `R2_*` credentials. | Remove them from `.dev.vars`. |
| **Direct upload is not configured on this deployment.** on import | Import needs the `R2_*` credentials. | Set them. |
| An import stays **Pending** | The Worker has no queue handler. | [Add the background jobs](/build/upgrade#run-background-jobs) to a project created before 0.13.3. |

## CORS and origins

The browser reports a CORS error when its origin is not allowed. The API allows its own origin, the origins in `CORS_ORIGINS`, and `localhost` while `ENV` is not `production`.

Fix: add the exact origin, with scheme and port and no trailing slash, to `CORS_ORIGINS` and deploy.

A form submission answering `403 forbidden-origin` is a different list: add the origin to `ALLOWED_ORIGINS`.

## Missing configuration

| Response | Missing | Fix |
| :--- | :--- | :--- |
| `503 time-trap-not-configured` | `PUBLIC_TIME_TRAP_SECRET` | `npx wrangler secret put PUBLIC_TIME_TRAP_SECRET` |
| `503 mfa-not-configured` | `MFA_ENCRYPTION_KEY` | Locally `npx beech init`, in production `npx wrangler secret put MFA_ENCRYPTION_KEY` |
| `503 privacy-not-configured` | `PRIVACY_MASTER_KEY` | `npx beech init` locally, or set the secret |
| `403 public-api-not-configured` | `BEECH_PUBLISHABLE_KEY` or `BEECH_SECRET_KEY` | Set the key |
| `403 public-api-dev-secret-key` | `beech_sk_dev` used outside development | Set a generated `BEECH_SECRET_KEY` |

`503 service-overloaded` is not a configuration problem: D1 is shedding load. Retry after the seconds in `Retry-After`.

## Lost administrator access

Try these in order.

1. Use **Forgot your password?**. It needs an [email provider](/build/configure-email), which you can add at any time.
2. Ask another administrator to invite a new account for you.
3. Set a new password directly in the database. This needs your Cloudflare account.

For the third way, save this as `reset-password.mjs` in the project folder:

```js
import { writeFileSync } from 'node:fs'
import bcrypt from 'bcryptjs'

const [email, password] = process.argv.slice(2)
const hash = bcrypt.hashSync(password, 10)
const user = `lower(email) = lower('${email.replaceAll("'", "''")}')`

writeFileSync('reset.sql', [
  `UPDATE users SET password_hash = '${hash}', is_active = 1 WHERE ${user};`,
  `UPDATE refresh_tokens SET revoked_at = unixepoch() WHERE revoked_at IS NULL AND user_id = (SELECT id FROM users WHERE ${user});`,
  'DELETE FROM password_attempts;',
].join('\n'))
```

Then run it with a password of at least 8 characters and apply the file:

```bash
node reset-password.mjs you@example.com "<new-password>"
npx wrangler d1 execute <database-name> --remote --file=reset.sql
rm reset-password.mjs reset.sql
```

This does not remove two-factor. If the authenticator is lost too, see [Lost authenticator](/manage/two-factor-authentication#lost-authenticator).
