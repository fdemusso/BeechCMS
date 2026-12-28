---
title: Back up and restore
description: Recover the database, the files and the keys of a BeechCMS project.
type: how-to
---

# Back up and restore

A deployment has three things to keep: the D1 database, the files in the R2 bucket and the secrets.

You need the project folder, `npx wrangler login` done, and [rclone](https://developers.cloudflare.com/r2/examples/rclone/) 1.59 or later for the files.

## Keys to keep

Cloudflare does not show a secret again after you set it. Keep a copy of these in a password manager or a vault.

| Secret | If you lose it or change it |
| :--- | :--- |
| `PRIVACY_MASTER_KEY` | Encrypted field values and webhook headers cannot be read again, and hashed values no longer match. No recovery. |
| `MFA_ENCRYPTION_KEY` | Users with two-factor cannot sign in. Recovery means [deleting every enrolment](/manage/two-factor-authentication#lost-or-changed-key). |
| `JWT_SECRET` | Set a new one. Everyone signs in again and links to private files stop working until the page is reloaded. |
| `BEECH_SECRET_KEY` | Set a new one and update your servers. |
| `PUBLIC_TIME_TRAP_SECRET` | Set a new one. Forms already open in a browser are refused once. |
| `R2_*`, `RESEND_API_KEY` and other provider keys | Create new ones at the provider. |

A database backup without `PRIVACY_MASTER_KEY` does not give you the encrypted data back.

Keep `wrangler.jsonc`, `worker.ts` and `package-lock.json` in Git.

## The database

### Time Travel

D1 keeps its own history: 30 days on the Workers Paid plan, 7 days on Free. There is nothing to turn on. See [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).

To record the current position before a risky change:

```bash
npx wrangler d1 time-travel info <project-name>-db
```

### Exports

`wrangler d1 export` does not work on a database that contains virtual tables, and BeechCMS creates one for the full-text search of a content type. See [Import and export data](https://developers.cloudflare.com/d1/best-practices/import-export-data/).

To keep rows for longer than Time Travel does, save them table by table. Content is in `content_<slug>`, content types in `seeds`, accounts in `users`:

```bash
npx wrangler d1 execute <project-name>-db --remote --json --command "SELECT * FROM content_posts" > content_posts.json
```

This is a copy of the data, not a file you can restore in one step. It holds personal data in clear, apart from protected fields.

## The files

Set up an rclone remote named `r2` with an R2 API token, as in the [Cloudflare guide](https://developers.cloudflare.com/r2/examples/rclone/). Then copy the bucket to a second bucket or to a disk:

```bash
npx wrangler r2 bucket create <project-name>-media-backup
rclone copy r2:<project-name>-media r2:<project-name>-media-backup
rclone copy r2:<project-name>-media ./backup/media
```

Use `copy`, not `sync`: `sync` removes from the destination whatever you deleted from the source. The bucket also holds `_deletion-ledger/`, the record of erased entries. Keep it.

## Restore

Restore in this order.

1. Stop whatever writes to the project, such as public forms and scripts. Anything written after the restore point is lost.
2. Restore the database. The command asks you to confirm and prints the bookmark that undoes it.

   ```bash
   npx wrangler d1 time-travel restore <project-name>-db --timestamp=<unix-seconds>
   ```

3. Copy back the files that are missing:

   ```bash
   rclone copy r2:<project-name>-media-backup r2:<project-name>-media
   ```

4. If you rebuilt the project, set the [secrets](/build/deploy#set-the-production-secrets) again with the saved values.
5. Run the code version that matches the data. If the restore point is older than your last upgrade, deploy again and confirm the migrations:

   ```bash
   npx beech deploy
   ```

## After a restore

### Erase again what was erased

A restore brings back entries deleted for good after the restore point. The deletion ledger in the bucket still records them. Sign in as an administrator and call the reconcile endpoint once per content type:

```bash
curl -X POST https://<your-address>/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"<email>","password":"<password>"}'

curl -X POST "https://<your-address>/api/content/<seed-slug>/trash/reconcile?limit=100" \
  -H "Authorization: Bearer <token>"
```

Use the `token` of the first response. An account with two-factor gets a challenge instead: see [Authentication endpoints](/reference/auth-endpoints). While the second response has a `nextCursor`, repeat the call with `&cursor=<nextCursor>`. See [Reconcile purges](/reference/drafts-and-trash-api#reconcile-purges).

The ledger covers erased entries only, and reconcile does not delete files. Entries listed in `blocked` were not erased again, because other entries still point at them. Free them and repeat the call.

### Check accounts and files

- Accounts you deactivated, roles you removed and sessions you revoked after the restore point are back as they were. Deactivate and remove them again.
- Files deleted after the restore point are listed in the database again. If step 3 copied them back, delete them again in **Media library**, above all those of an erasure request.
- Files uploaded after the restore point have no record any more. Do not [delete files with no record](/manage/data-handling#delete-files-with-no-record) until you have checked whether you need them.
- If a CDN serves your media, purge it.
