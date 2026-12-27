---
title: Deploy a project
description: Put a BeechCMS project in production on Cloudflare and create the first administrator.
type: how-to
---

# Deploy a project

This guide takes a project created with `npx @beechcms/cms` to a Cloudflare Worker with its own database and bucket.

You need a Cloudflare account and a project that runs with `npm run dev`. Run every command from the project folder.

## What does not run in production

A new project has only the request handler of the API. These features need a scheduled or queue handler, which the published package does not provide:

- automations with a schedule trigger
- CSV and JSON import, which stays pending
- semantic indexing
- periodic clean-up, including emptying the Trash after its retention period

Scheduled publishing does not exist, and the **Scheduled** and **Analytics** pages of the Dashboard are placeholders.

## Create the database and the bucket

Sign in to Cloudflare, then run the setup command with the name of your project folder:

```bash
npx wrangler login
npx beech setup:cloudflare --name <project-name>
```

Pass `--name`. Without it the command takes the Worker name, `<project-name>-api`, and renames the database to `<project-name>-api-db`, while the scripts in `package.json` still use `<project-name>-db`.

The command creates the D1 database `<project-name>-db` and the R2 bucket `<project-name>-media`, and writes their names and the database id into `wrangler.jsonc`. If the database already existed, copy its id from `npx wrangler d1 list` into `database_id` yourself.

In an interactive terminal it then asks for your account ID and an [R2 API token](https://developers.cloudflare.com/r2/api/s3/tokens/) with read and write access to the bucket. It stores the four `R2_*` values as production secrets and in `.dev.vars`. Last, it creates the `SETUP_TOKEN` secret and shows it.

Once the `R2_*` values are in `.dev.vars`, `npm run dev` uploads files to the real bucket. Remove the four lines from `.dev.vars` to go back to the local emulation.

## Set the production address

In `wrangler.jsonc`, set `APP_URL` to the address the project will have, and add the origins of your websites to `CORS_ORIGINS`:

```jsonc
"vars": {
  "ENV": "development",
  "CORS_ORIGINS": "https://www.example.com",
  "BEECH_PUBLISHABLE_KEY": "beech_pk_live_replace_me",
  "APP_URL": "https://cms.example.com"
}
```

Keep `ENV` as it is: `npm run deploy` overrides it with `production`. Replace `beech_pk_dev` with a key of your own. To keep a separate staging Worker as well, see [Separate environments](/manage/environments).

If you do not know the `workers.dev` address yet, deploy once, copy the address from the output, set `APP_URL` and deploy again.

The `APP_URL` in `wrangler.jsonc` also applies to `npm run dev`. To keep local links working, add `APP_URL=http://localhost:8789` to `.dev.vars`.

## Allow uploads from the browser

In production the browser sends files straight to R2, so the bucket needs a CORS policy that allows your Dashboard origin. Save this as `cors.json`:

```json
{
  "rules": [
    {
      "allowed": {
        "origins": ["https://cms.example.com"],
        "methods": ["PUT"],
        "headers": ["content-type"]
      }
    }
  ]
}
```

```bash
npx wrangler r2 bucket cors set <project-name>-media --file cors.json
npx wrangler r2 bucket cors list <project-name>-media
```

Without this policy the browser blocks the upload. See [Configure CORS](https://developers.cloudflare.com/r2/buckets/cors/).

## Create the tables

No BeechCMS command applies migrations to the production database. Run:

```bash
npx wrangler d1 migrations apply <project-name>-db --remote
```

## Set the production secrets

Generate new values: do not copy the local ones.

```bash
npx wrangler secret put JWT_SECRET
npx wrangler secret put BEECH_SECRET_KEY
npx wrangler secret put PUBLIC_TIME_TRAP_SECRET
npx wrangler secret put PRIVACY_MASTER_KEY
npx wrangler secret put MFA_ENCRYPTION_KEY
```

Each command asks for the value. This prints a random 64-character hex value, which suits `JWT_SECRET`, `PUBLIC_TIME_TRAP_SECRET` and the two keys:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

For `BEECH_SECRET_KEY`, put `beech_sk_live_` in front of 32 hex characters. The development value `beech_sk_dev` is refused in production.

Store `PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY` outside Cloudflare before you write any data: they cannot be replaced. See [Back up and restore](/build/backup-and-restore#keys-to-keep).

For password reset and invitation emails, also [configure email](/build/configure-email).

## Deploy

```bash
npx beech deploy
```

The command runs `npm run deploy`, then requests `/admin` on the deployed address. `--skip-check` leaves that request out. If it fails, check that the migrations above ran.

## Create the first administrator

While no administrator exists, `beech deploy` issues a new `SETUP_TOKEN` and prints a link of this form:

```
https://<your-address>/admin/setup#token=<token>
```

Open it and fill in the wizard. The link fills the **Setup token** field. The password needs 8 to 128 characters.

Outside an interactive terminal no token is generated. Set it yourself, then type it into the wizard:

```bash
npx wrangler secret put SETUP_TOKEN
```

Once an administrator exists, the token is not used again.

## Check the result

1. Open `https://<your-address>/admin` and sign in.
2. Upload a file in **Media library**.
3. Read the content types with your publishable key:

```bash
curl -H "X-API-Key: <publishable-key>" https://<your-address>/api/v1/public/<seed-slug>
```

A content type answers only if public reads are turned on for it. See the [Public API](/reference/public-api).

If a step fails, see [Troubleshoot](/build/troubleshoot).
