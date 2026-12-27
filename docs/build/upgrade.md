---
title: Upgrade a project
description: Move a BeechCMS project to a newer version and go back if something fails.
type: how-to
---

# Upgrade a project

This guide moves a project created with `npx @beechcms/cms` to the latest version. It assumes the project is already [deployed](/build/deploy).

## Read what changed

Open [CHANGELOG.md](https://github.com/fdemusso/BeechCMS/blob/master/CHANGELOG.md) and read every entry between your version and the new one, in particular the **Breaking** and upgrade sections. Your versions are in `package.json`.

## Back up

Note the time and the current position of the production database, so that you can return to it:

```bash
npx wrangler d1 time-travel info <project-name>-db
```

Commit `package.json` and `package-lock.json`. For a copy of the files too, see [Back up and restore](/build/backup-and-restore).

## Update the packages

```bash
npx beech update
npm install --save-dev @beechcms/cli@latest
```

`beech update` does two things:

1. runs `npm install @beechcms/api@latest @beechcms/core@latest`
2. applies the migrations to your local database

It does not update the CLI or Wrangler, and it does not touch the production database. If the install fails, the command suggests `npm install --legacy-peer-deps`.

If the project has agent files from `beech agent setup`, refresh them:

```bash
npx beech agent setup --force
```

## Check locally

```bash
npm run dev
```

Sign in at `http://localhost:8789/admin` and open the content types you use. If your code reads content through `@beechcms/client`, update it too and regenerate the [types](/build/cli-workflows#types-generate).

## Update production

```bash
npx beech deploy
```

The command lists the pending migrations, asks before it applies them, and then deploys. From CI, [apply them first](/build/deploy#deploy-from-ci). A project created before 0.13.3 has no `db:migrate:remote` script: add it to `package.json`, next to `db:migrate:local`, with `--remote` in place of `--local`.

Then check the result as in [Deploy a project](/build/deploy#check-the-result).

## Steps for particular versions

Apply every row newer than the version you come from.

| To reach | What to do, besides the steps above |
| :--- | :--- |
| 0.13.3 | Migration `0061`. [Run background jobs](#run-background-jobs), if you created the project with an earlier version. If `APP_URL` in `wrangler.jsonc` is `http://localhost:5173`, set it to your public address. Set `PRIVACY_MASTER_KEY` if automations use webhook headers. If you wrote values hashed elsewhere to `restricted` fields, send the clear value instead: every value is now hashed. If you call `generateTimeTrapToken` or `verifyTimeTrapToken` from `@beechcms/core`, pass a clock before the optional arguments. Read imports from `/api/content/import-jobs/:id`, because `/api/content/import_jobs` answers `404`. If both email keys are set, check that `EMAIL_API_KEY` is valid: every message now uses it. If CI runs `beech deploy`, [apply the migrations first](/build/deploy#deploy-from-ci). If a form of `@beechcms/forms-react` relied on Italian as the default, set `locale="it"`. Turn off the automations you created with `enabled: false`: they were stored as on. |
| 0.13.2 | Nothing. It has no migrations and no breaking changes. |
| 0.13.1 | Security release with migrations `0058` to `0060`. Review your existing automations, give `manage_automations` to the roles that need it, and set `PRIVACY_MASTER_KEY` if automations use webhook headers. |
| 0.13.0 | Migrations `0051` to `0057`. If no administrator exists yet, set `SETUP_TOKEN`. If you set `MEDIA_CDN_URL`, the CDN must forward to the Worker, not to the bucket. |
| Release with two-factor authentication | Migrations `0047` to `0050`. Run `npx beech init`, then set the `MFA_ENCRYPTION_KEY` secret. Users sign in again. |
| From 0.10.x | Run `npx beech keys:migrate`. See [Move a 0.10.x project](/build/cli-workflows#moving-a-0-10-x-project-to-publishable-and-secret-keys). |

## Run background jobs

A project created before 0.13.3 answers HTTP requests only. Imports stay pending, scheduled automations never fire and the Trash is not emptied. After you update the packages:

1. In `worker.ts`, replace `createBeechApp` with `createBeechWorker`, in the import and in the call. The fields stay the same:

   ```ts
   /// <reference types="@cloudflare/workers-types" />
   import { createBeechWorker } from '@beechcms/api'

   export default createBeechWorker({ seeds: [] })
   ```

2. In `wrangler.jsonc`, add the queue and the cron trigger next to `r2_buckets`:

   ```jsonc
   "queues": {
     "producers": [{ "binding": "QUEUE", "queue": "<project-name>-jobs" }],
     "consumers": [
       { "queue": "<project-name>-jobs", "max_batch_size": 10, "max_batch_timeout": 5, "max_retries": 3 }
     ]
   },
   "triggers": {
     "crons": ["* * * * *"]
   }
   ```

3. Create the queue, because a deploy fails without it:

   ```bash
   npx wrangler queues create <project-name>-jobs
   ```

4. Deploy with `npx beech deploy`.

> [!WARNING]
> From the first run, the Worker erases the entries whose Trash retention has passed, 14 days by default, and fires the scheduled automations that are active. Before you deploy, restore what you want to keep and turn off the automations you do not want.

An import that was already pending does not start again: upload the file once more.

## Go back

Migrations only go forward: BeechCMS ships no down migrations. To return to the previous version:

1. Restore `package.json` and `package-lock.json` from Git and run `npm install`.
2. Restore the database to the position you noted:

   ```bash
   npx wrangler d1 time-travel restore <project-name>-db --bookmark=<bookmark>
   ```

3. Deploy with `npx beech deploy`.

> [!WARNING]
> Restoring the database discards everything written after that position, including form submissions received in the meantime. Read [what to run after a restore](/build/backup-and-restore#after-a-restore).
