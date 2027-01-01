---
title: Handle personal data
description: Answer export and erasure requests, set retention and clean up stored files on a BeechCMS site you run.
type: how-to
---

# Handle personal data

This guide is for the owner of a site that runs on BeechCMS. The software runs in your Cloudflare account and sends data only to the providers you configure. The BeechCMS project receives none of it, so requests from the people in your data are yours to answer.

Which law applies, what your privacy notice must say and which contracts you need with Cloudflare and other providers are questions for a lawyer. This page is not legal advice.

You need an administrator account. The steps that run `wrangler` also need access to the Cloudflare account and the project folder.

## Know where the data is

| Where | What | Kept |
| :--- | :--- | :--- |
| D1 `content_<slug>` | Entries: whatever your content types define, including form submissions | Until deleted |
| R2 and `media_objects` | Files, their names and uploader | Until deleted |
| R2 `_deletion-ledger/` | Id and slug of erased entries, who erased them | Always |
| `users`, `user_role_assignments` | Staff email, name, avatar, password hash, roles | Accounts are never deleted |
| `email_change_requests` | The new email an account asked for, with the hash of its link (1 hour) | One row per account, until the change is confirmed or cancelled or the password changes |
| `refresh_tokens`, `password_reset_tokens` | Token hashes of sessions (7 days) and resets (30 minutes) | Rows stay after expiry |
| `invitations`, `user_mfa`, `oauth_*` | Invited addresses, two-factor secrets, connected apps | Until revoked, turned off or deleted |
| `activity_logs` | Staff actions, with IP address, country, city and browser on sign-in and account events | Always, unless you set [retention](#set-retention) |
| `content_event_log` | Changes to entries, with user id | Always |
| `notifications` | In-app notifications, which can name the title of a form submission | See [retention](#set-retention) |
| `agent_intents` | Actions AI agents asked to run, with the request and its result. They can hold emails and entry values | See [retention](#set-retention) |
| `public_idempotency_keys`, `public_time_trap_tokens` | Digests of form submissions, id and slug of the entry created | See [retention](#set-retention) |
| Caches | Copies of public API responses and public files | Files up to a year |

D1 also keeps [history](/build/backup-and-restore#time-travel) of the whole database for 7 or 30 days. If your users must stay in a region such as the EU, choose it when you create the database and the bucket, before the first deploy.

Protect what you store: set [field policies](/build/field-policies) to `encrypt` or `hash` for data such as tax ids or phone numbers, and keep `PRIVACY_MASTER_KEY` [outside Cloudflare](/build/backup-and-restore#keys-to-keep). BeechCMS has no payment feature: never make a field for a card number or bank credential.

## Export a person's data

1. Open each content type that can hold the person. Search or filter the list for them.
2. Open **Export / Import** and choose **Export…**. The export follows the current search and filters. If the dialog shows **Include confidential fields**, check it: without it, those fields are left out. Click **Download**. Restricted, masked and hidden fields are never exported.
3. Open the entries and note the files they use. Download those files.
4. For a staff member, also read their account and log:

   ```bash
   npx wrangler d1 execute DB --remote --json --command "SELECT email, name, surname, avatar_url, created_at FROM users WHERE email = '<email>'"
   npx wrangler d1 execute DB --remote --json --command "SELECT action, entity_type, entity_slug, details, created_at FROM activity_logs WHERE user_email = '<email>'"
   ```

## Erase a person's data

1. In each content type, delete their entries. Then open **Trash** and use **Delete forever**. Deleting alone leaves the entry in the Trash. See [Restore or erase deleted entries](/manage/trash).
2. Check the files those entries used. Deleting forever removes the files nothing else uses. Delete any other file of theirs in **Media library**, then check that its address answers `404`.
3. Purge caches. With `CF_ZONE_ID` and `CF_API_TOKEN` set, Cloudflare's cache is purged for you. Otherwise, and for any other CDN, purge it yourself.
4. Remove copies of their name in notifications and logs:

   ```bash
   npx wrangler d1 execute DB --remote --command "DELETE FROM notifications WHERE title LIKE '%<name>%' OR message LIKE '%<name>%'"
   npx wrangler d1 execute DB --remote --command "DELETE FROM activity_logs WHERE entity_id = '<entry-id>'"
   npx wrangler d1 execute DB --remote --command "DELETE FROM content_event_log WHERE entry_id = '<entry-id>'"
   ```

5. Note the request. A database restore can bring entries back: the [deletion ledger](/build/backup-and-restore#erase-again-what-was-erased) lets you erase them again.

Also delete the copies you made: exports, backups and the mailbox of your forms.

## Remove a staff member

In **Settings** → **Users & roles**, turn off the account's **Account active** switch. This ends all their sessions. The last global administrator cannot be deactivated.

No screen or endpoint deletes an account. To erase a staff member, you have to edit the `users` and `activity_logs` rows in D1 yourself.

## Set retention

**Settings** → **Site** → **Trash** sets how long deleted entries are kept, and a content type can set its own `retentionDays`.

The Worker's cron trigger empties the Trash after that time. It also removes read notifications after 90 days, requests of AI agents 30 days after they expire, and expired form submission records and sign-in attempt counts.

The activity log is kept forever until you give it a period in **Settings** → **Site** → **Activity log**. There are two, each `0` for forever or 30 days and more:

- **Activity (days)**: work on content, media, content types, automations, views and settings.
- **Security events (days)**: sign-ins, sessions, accounts, roles, invitations and connected apps. These are the entries with IP address and location.

The Worker erases older entries once an hour, up to 500 of each kind per run, so a large log takes a while to shrink. The Drafts list shows no last editor for a draft once the log entries about it are erased.

Nothing prunes sessions, password reset tokens and unconfirmed email changes. Run the statements you need on a schedule of your own:

```sql
DELETE FROM refresh_tokens WHERE expires_at < unixepoch();
DELETE FROM password_reset_tokens WHERE expires_at < unixepoch();
DELETE FROM email_change_requests WHERE expires_at < unixepoch();
```

Save them as `retention.sql`, change the periods to yours, then run:

```bash
npx wrangler d1 execute DB --remote --file=retention.sql
```

## Delete files with no record

`media_objects` is the list of files BeechCMS serves. A bucket object with no row there answers `404` and does not appear in **Media library**, but it is still stored. Such objects come from uploads that were never confirmed. Nothing deletes them, so run these steps whenever you want the space back.

You need the [AWS CLI](https://developers.cloudflare.com/r2/examples/aws/aws-cli/), `jq` and an R2 API token with **Object Read & Write** on the media bucket. Run every step in one Bash shell, from the folder of your `wrangler.jsonc`.

> [!WARNING]
> R2 keeps no previous versions: a deleted object is gone. Use the bucket and the database of the same environment. Do not run this on a bucket that other applications or environments write to, because their files have no row here.

1. Set up:

   ```bash
   export AWS_ACCESS_KEY_ID="<r2-access-key-id>" AWS_SECRET_ACCESS_KEY="<r2-secret-access-key>" AWS_DEFAULT_REGION=auto
   ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
   BUCKET="<project-name>-media"
   SWEEP="$HOME/beech-media-sweep" && mkdir -p "$SWEEP/backup"
   d1() { npx wrangler d1 execute DB --remote --json --command "$1"; }   # add --env <name> for another environment
   ```

2. List the bucket, then the registered files. Keep this order, so that a file confirmed in between is not taken for a leftover. The first command skips objects of the last 7 days and the `_deletion-ledger/` prefix, which must never be deleted. The second keeps the files of unfinished imports.

   ```bash
   aws s3api list-objects-v2 --endpoint-url "$ENDPOINT" --bucket "$BUCKET" --output json \
     | jq -r '(now - 7 * 86400) as $cutoff | .Contents[]?
         | select((.LastModified[0:19] + "Z" | fromdateiso8601) < $cutoff)
         | .Key | select(startswith("_deletion-ledger/") | not)' \
     | LC_ALL=C sort > "$SWEEP/bucket.txt"

   d1 "SELECT key FROM media_objects UNION SELECT object_key FROM content_import_jobs WHERE finished_at IS NULL" \
     | jq -r '.[0].results[].key' | LC_ALL=C sort > "$SWEEP/registered.txt"

   LC_ALL=C comm -23 "$SWEEP/bucket.txt" "$SWEEP/registered.txt" > "$SWEEP/orphans.txt"
   wc -l "$SWEEP"/*.txt
   ```

   Stop if `registered.txt` is empty or much shorter than your Media library: the query failed or read another database, and `orphans.txt` would list files in use.

3. Look for leftovers that content still names. Their links have been broken since the file stopped being served.

   ```bash
   d1 "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'content\_%' ESCAPE '\' OR name = 'entry_templates') AND name <> 'content_import_jobs'" \
     | jq -r '.[0].results[].name' \
     | while read -r table; do d1 "SELECT * FROM \"$table\"" < /dev/null; done > "$SWEEP/content.json"
   d1 "SELECT avatar_url FROM users WHERE avatar_url IS NOT NULL" >> "$SWEEP/content.json"

   grep -oFf "$SWEEP/orphans.txt" "$SWEEP/content.json" | sort -u
   ```

   For each key printed, download the file from the bucket, check it, upload it again from the entry and save. `content.json` holds your content in clear: delete it when you finish.

4. Review `orphans.txt` and remove any line you want to keep. Then back up and delete. An object is deleted only after its copy has been downloaded.

   ```bash
   while IFS= read -r key; do
     aws s3 cp --endpoint-url "$ENDPOINT" "s3://$BUCKET/$key" "$SWEEP/backup/$key" < /dev/null \
       && aws s3 rm --endpoint-url "$ENDPOINT" "s3://$BUCKET/$key" < /dev/null
   done < "$SWEEP/orphans.txt"
   ```

5. Purge the CDN once. The automatic purge covers only files that BeechCMS deletes itself, so copies of these files can stay in cache for up to a year. In the Cloudflare dashboard use **Caching** > **Configuration** > **Purge Everything**, or:

   ```bash
   curl -X POST "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache" \
     -H "Authorization: Bearer $CF_API_TOKEN" -H "Content-Type: application/json" \
     --data '{"purge_everything":true}'
   ```

6. Repeat step 2: `orphans.txt` must hold only the lines you chose to keep. Check that pages with images still load, then delete `$SWEEP`.

Files with a row but of a type that uploads now refuse are not touched. List the types with `d1 "SELECT mime_type, COUNT(*) AS files FROM media_objects GROUP BY mime_type"` and delete the files you do not want in **Media library**.

## Third parties that receive data

| Provider | Configured by | Receives |
| :--- | :--- | :--- |
| Cloudflare | Always | Everything |
| Resend, or the [email service of your project](/reference/app-config#emailprovider) | `RESEND_API_KEY`, or `emailProvider` | Recipient, reset and invitation links, message content |
| Upstash QStash | `QSTASH_TOKEN` | Notification titles and messages, which can include the title of a form submission |
| Your webhook receivers | Automations | What the body template sends |

> [!WARNING]
> Releases up to 0.12.1 uploaded the whole file, with its name, when VirusTotal did not know it. Those files stay at VirusTotal, where partners and paying users can download them, and upgrading does not remove them. If you had `VIRUSTOTAL_API_KEY` set on forms that received personal files, treat it as a disclosure and ask VirusTotal to delete them.
