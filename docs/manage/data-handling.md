---
title: Data Handling
description: What personal data a BeechCMS deployment keeps, where it lives, how long it stays, how to delete it, and what the operator is responsible for.
---

# Data Handling

This page is for whoever runs a BeechCMS deployment for a business: an agency building a site for a client, or a company running its own. It lists what the software stores, where, for how long, and how each item is deleted, so that the operator can write their own data rules and privacy notice. Every statement here was checked against `apps/api/migrations` and `apps/api/src`.

> [!IMPORTANT]
> This is technical documentation, not legal advice. Which law applies, what the privacy notice must say and which contracts you need (a data processing agreement with Cloudflare and with each provider below) are questions for a lawyer in the countries where your users live.

---

## Who Is Responsible

BeechCMS is self-hosted. The software runs in **your** Cloudflare account, writes to **your** D1 database and R2 bucket, and sends email through **your** provider. The BeechCMS project receives none of it.

In GDPR terms the operator, or their client, is the **controller**; Cloudflare and the other providers you configure are **processors**. BeechCMS is the tool. That makes the operator responsible for:

- deciding which content types (Seeds) hold personal data, and modelling only the fields the service needs;
- the privacy notice shown on forms and sites that feed BeechCMS;
- answering access and erasure requests with the procedures below;
- the retention periods, including the ones BeechCMS does not enforce yet (see [Known Gaps](#known-gaps)).

---

## Where the Data Lives

| Store | What it holds | Where it is decided |
| :--- | :--- | :--- |
| **D1** (`DB`) | Every table below: content, accounts, sessions, logs | Location hint or jurisdiction chosen when the database is created in Cloudflare |
| **R2** (`MEDIA_BUCKET`) | Uploaded files, import files, the [deletion ledger](/features/trash#the-deletion-ledger) | Bucket jurisdiction chosen when the bucket is created |
| **R2** (`SEARCH_R2`) | Compiled search vectors and manifests, when semantic search is on | Same as above |
| **Edge and CDN caches** | Copies of public API responses and media files | Cloudflare cache, and the CDN behind `MEDIA_CDN_URL` if set |

If your users are in the EU, create the D1 database and the R2 buckets with an EU jurisdiction **before** the first deploy: an existing database or bucket cannot be moved. Check Cloudflare's current documentation for the jurisdictions available to your plan.

---

## What BeechCMS Stores

### Content you model

| Data | Table | Personal data | Kept | Deleted by |
| :--- | :--- | :--- | :--- | :--- |
| Entries of each Seed | `content_{slug}` | Whatever the Seed defines: names, emails, messages from forms | Until deleted | Trash, then *Delete forever* or the retention sweep |
| Uploaded files | R2 + `media_objects` | Whatever the file contains; filename; uploader id | Until deleted | Media library delete; purge of the entry or Seed that owns them |
| Erasure records | R2 `_deletion-ledger/` | Entry id and slug, actor id | Forever, by design | Not deletable: evidence of erasure, holds no content |
| Search index | `SEARCH_R2` | Embeddings and text of searchable fields | Until rebuilt | Rebuilt from content |

Deleted entries go to the Trash first. They are purged after the Seed's `retentionDays`, or else after the global `trashRetentionDays` setting (default **14 days**; `0` means never). See [Trash, Soft Delete & GDPR Purge](/features/trash#retention-windows).

### Staff accounts

| Data | Table | Kept | Deleted by |
| :--- | :--- | :--- | :--- |
| Email, name, surname, avatar URL, UI preferences, bcrypt password hash | `users` | Forever | **No deletion path**: accounts are deactivated, not removed |
| Role assignments | `user_role_assignments` | While the account exists | Unassigning |
| Sessions (SHA-256 of the refresh token) | `refresh_tokens` | Valid 7 days; rows stay after expiry | Not pruned |
| Password reset tokens (SHA-256) | `password_reset_tokens` | Valid 30 minutes; rows stay | Not pruned |
| Invitations: invitee email, role, scope | `invitations` | Until used or revoked | Revoking; a new invitation to the same address replaces the unused one |
| Second-factor secret (AES-GCM with `MFA_ENCRYPTION_KEY`) | `user_mfa` | While enrolled | Disabling the second factor |
| OAuth clients, consents and tokens (hashed) | `oauth_*` | Refresh tokens valid 30 days | Revoking under **Settings → Connected apps** |
| Agent intents: the stored request body (up to 256 KiB) | `agent_intents` | Expire after 10 minutes; rows stay | Deleted with the account (`ON DELETE CASCADE`) |

### Logs and system tables

| Data | Table | Personal data | Kept |
| :--- | :--- | :--- | :--- |
| Activity log: who did what, with **IP address, country, city and user agent** on sign-ins, sign-outs, password reset requests, setup and invitation redeem | `activity_logs` | Yes: staff email and name, request origin | **Forever**: no retention, no purge |
| Content event log | `content_event_log` | User id | Forever |
| In-app notifications, including the title of each public form submission | `notifications` | Possibly: the submitted title or name | Read: 90 days after creation. Unread: until a user deletes them |
| Idempotency records of public form submissions, including a **copy of the submitted fields** in the stored response | `public_idempotency_keys` | Yes, when the form collects it | `expires_at` is set (default 24 h) but expired rows are not pruned |
| Time-Trap tokens (hashes) | `public_time_trap_tokens` | No | Expired rows not pruned |
| Request counters per day and Seed | `analytics` | No | Forever |

Passwords are never stored or logged in plaintext. Changes to confidential and hashed fields are written to the activity log as `[REDACTED]`.

---

## How It Is Protected

| Layer | Protection |
| :--- | :--- |
| In transit | HTTPS to the Worker, enforced by Cloudflare. The refresh cookie is `Secure` on HTTPS. |
| At rest, whole store | D1 and R2 are encrypted at rest by Cloudflare. That protects the disks, not against anyone with access to your Cloudflare account. |
| At rest, per field | Field [privacy policies](/features/confidential-data#privacy-policy-modes): `hash` (HMAC-SHA256, never readable again) and `encrypt` (readable only by authorised roles), keyed by `PRIVACY_MASTER_KEY`. Plain fields are readable by anyone who can query the database. |
| Who can read | [Roles & Permissions](/manage/roles-permissions): fail-closed, per Seed, checked on every request. The Public API never returns `internal`, `restricted`, hashed or encrypted fields. |
| Media | **Public by URL.** Anyone with a file's link can download it, whatever the field that references it. See the [Threat Map](/reference/threat-map#_9-media-serving). |

Use `encrypt` for anything that identifies a person beyond a name and an email (tax ids, phone numbers, addresses, dates of birth), and `hash` for values you only need to compare. Back up `PRIVACY_MASTER_KEY` outside Cloudflare: without it, encrypted fields cannot be read again.

### Payments

BeechCMS has no payment feature and never needs card data. **Never model a card number, CVC or bank credential as a field.** Keep payments with the payment provider and store only its customer or transaction id.

---

## Third Parties That Receive Data

Data leaves your Cloudflare account only towards the providers you configure:

| Provider | Configured by | What it receives |
| :--- | :--- | :--- |
| Cloudflare (Workers, D1, R2, Images, Workers AI, Queues) | Always | Everything; Workers AI receives the text of searchable fields when semantic search is on |
| Resend, or your SMTP server | `EMAIL_PROVIDER`, `RESEND_API_KEY`, `SMTP_HOST` | Recipient email, reset and invitation links, email content |
| Upstash QStash | `QSTASH_TOKEN` | Notification titles and messages, which can include the title of a form submission |
| **VirusTotal** | `VIRUSTOTAL_API_KEY` | The SHA-256 hash of every public form attachment. Never the file or its filename |
| Your webhook receivers | Automation `webhook` actions | Whatever the automation's body template sends |

> [!WARNING]
> Releases up to 0.12.1 uploaded the **whole file**, with its filename, when VirusTotal had not seen it before. Files uploaded that way stay at VirusTotal, where they are shared with its security partners and can be downloaded by its paying users; upgrading does not remove them. If you had `VIRUSTOTAL_API_KEY` set on forms that received personal files, assess it as a disclosure to a third party and ask VirusTotal to delete them.

---

## Answering Requests

### A person asks for their data

1. Search every Seed that can hold them (search, or a filtered list on the email field) and export the entries.
2. List the media files those entries reference.
3. If they are a staff member, add their `users` row and their `activity_logs` entries (filter by `user_id`).

### A person asks to be erased

For someone stored in your content:

1. Find their entries in every Seed and delete them, then **Delete forever** from the Trash. Waiting for the sweep also works, within the retention window.
2. Check the media those entries used: delete the files no other entry needs, and **purge the Cloudflare cache** (and your CDN) for their URLs, since media is cached for up to a year.
3. Remove notifications that name them.
4. If they used a form with an `Idempotency-Key`, delete their rows from `public_idempotency_keys` (see [Known Gaps](#known-gaps)).
5. Remember backups: D1 Time Travel keeps up to 30 days of history (7 on the free plan). A restore is reconciled against the [deletion ledger](/features/trash#reconciliation-after-a-restore), so purged entries stay erased.

For a staff member: deactivate the account (this revokes every session at once). Removing the `users` row and anonymising their `activity_logs` entries has no endpoint yet and must be done in D1 directly.

---

## Known Gaps

Things BeechCMS does not do yet. Until they are fixed, your data rules must cover them by hand.

| Gap | Effect | Manual workaround |
| :--- | :--- | :--- |
| No retention on `activity_logs` | IP addresses, locations and user agents are kept forever | Delete old rows on a schedule you choose, for example 12 months |
| Expired `refresh_tokens`, `password_reset_tokens`, `public_idempotency_keys` and `public_time_trap_tokens` are never pruned | Tables grow; idempotency rows keep copies of form data past their `expires_at` | Run `DELETE ... WHERE expires_at < unixepoch()` on a schedule; the repositories already have unused `cleanup()` methods |
| No staff account deletion | Erasure requests from staff need direct database work | Deactivate, then delete in D1 |
| Media is public by URL | Personal files are reachable by anyone with the link, and cached for a year | Keep personal files out of the media library and `file` fields |
| The antivirus check is a hash lookup after saving | New or personal files get no verdict, and nothing is quarantined | Treat every attachment as untrusted and scan downloads on the machine that opens them |

---

## Checklist for the Operator

- [ ] Every Seed that holds personal data listed, with a reason for each field
- [ ] Sensitive fields set to `encrypt` or `hash`; `PRIVACY_MASTER_KEY` backed up outside Cloudflare
- [ ] D1 and R2 created in the jurisdiction your users need
- [ ] Trash retention set (`trashRetentionDays` or per-Seed `retentionDays`)
- [ ] A written retention period for activity logs and a job or routine that enforces it
- [ ] Processing agreements in place with Cloudflare and every provider in [Third Parties](#third-parties-that-receive-data)
- [ ] Privacy notice on every public form that writes to BeechCMS
- [ ] The erasure procedure above tried once on a test entry, including the cache purge
