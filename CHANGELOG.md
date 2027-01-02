# Changelog

## 0.13.4 — unreleased

### Added

- **Your own email service**: `createBeechWorker` takes `emailProvider`, which sends every email of a project through a service other than Resend. The [reference of `EmailProvider`](https://docs.beechcms.com/api/@beechcms/core/interfaces/EmailProvider) has a complete example. Nothing changes for a project that uses Resend.
- **Emails are tried again**: when the email service has a temporary problem, BeechCMS makes up to three attempts within about 20 seconds. A wrong key or a used-up quota is not retried, and an idempotency key keeps Resend from delivering the same email twice. A service passed as `emailProvider` receives the key as `idempotencyKey` and marks a failure as temporary with `EmailSendError`.
- **Failed emails in the logs**: every email that could not be sent leaves one line in the logs of the Worker, with the reason and without addresses. Password reset and invitation emails left none in production.
- **Activity log retention** (#953): **Settings** → **Site** → **Activity log** sets how long entries are kept, with one period for routine work and one for sign-ins, accounts and permissions. Both keep everything forever unless you change them, and the shortest period is 30 days. `GET` and `PUT /api/settings` carry them as `activityRetentionDays` and `securityActivityRetentionDays`.

### Security

- Search excerpts, card texts and template placeholders are now read in time proportional to their length.
- **Changing your email** (#1067): a new email counts only after you open the link sent to it and confirm, within one hour. Asking for it takes your password, and a code when two-factor authentication is on. Your current address gets a message when the change is requested and when it is done, and the change signs out your other sessions. On a site without an email provider the email cannot be changed, and the account page says why. `PUT /api/settings/profile` no longer accepts `email`: use [`POST /api/settings/email-change`](https://docs.beechcms.com/reference/account-api#email).
- **Security emails** (#1068): the owner of an account gets an email when two-factor authentication is turned on or off, as for a password change or reset. The message says when it happened and where the request came from, and holds no code or access link. If the email cannot be sent, the change still goes through.
- **Too many wrong attempts** (#1118): when sign-in is paused after too many wrong passwords or codes, **Recent activity** shows it once per pause, and the owner gets one email. An address without an account gets the same answer as before, and no email.
- **Sites without email**: the account page, the sign-in page and the automation editor say what does not work without an email provider, and link to [Configure email](https://docs.beechcms.com/build/configure-email). On such a site, the message for too many sign-in attempts no longer suggests a reset link that is not there.

### Added

- **Emails in five languages** (#1068): password reset, invitation and security emails are written in English, Italian, Spanish, German and French. They were in English or Italian. The Dashboard stores your language with your account; `GET /api/settings/me` returns it as `language`, and `PUT /api/settings/language` changes it.

### Fixed

- **Delete key on a selection across pages**: **Delete** and **Backspace** on a table now include the rows you selected on other pages, as the **Delete** item of the row menu does. Only the rows of the page on screen were proposed for deletion.
- **Order of the Drafts list**: sorting by date follows the time too. Drafts modified on the same day were left in the order they arrived in.
- **New draft**: **New** in the Drafts list follows your permissions when one content type has drafts, and no longer opens an empty window when none has. It is available to those who can create entries of some types only.
- **Recent content as cards**: a field that holds a link no longer shows a broken picture on the card of the home widget.
- **Your initials**: the sidebar shows the initials of first and last name, as the profile page does.
- **Small Dashboard defects** (#1247): the button on the invitation page says that the invitation is being accepted. Over plain HTTP outside localhost, the Drafts list shows initials instead of failing once per row, and a row never keeps another user's avatar.
- **Copyable examples** (#1247): in the example widget settings and in `ClientiTestPage`, each label is tied to its field, so a screen reader announces it.
- **Saving an automation** (#1248): editing an automation in the Dashboard keeps what the editor has no control for. Saving it dropped the sort of a variable and a filter on the entry id, and turned lists, objects and numbers set through the API into text.
- **Dashboard language** (#1244): dates, numbers, currencies, percentages and alphabetical order follow the language you choose for the Dashboard. Many were fixed to Italian or to English, or followed the browser. Messages, buttons and tooltips written in Italian or English in the code are now translated into all five languages. A change of language applies without reloading the page.
- **Empty relation or number in the editor**: creating an entry with an optional single relation left empty, or a number field you had cleared, also inside a group or a repeater, failed with a validation error. The entry is now saved with the field empty.
- **Search index and browser storage** (#1245): `@beechcms/search-client` loads the index when the browser refuses its cache, for example because the storage quota is full or storage is blocked. It failed and semantic search did not start. A cached copy of an older index is downloaded again instead of being revalidated as the current one.
- **Bulk edit of JSON** (#1198): a `json` field, or a `json` sub-field of a group or a repeater, is sent as the parsed value. Every such edit was refused. **Next** stays disabled while the text is not valid JSON.
- **Bulk edit results** (#1199): a refused edit shows the reasons and lets you go back with the value kept. When the server does not confirm, the Dashboard says that some entries may have changed, and reloads the list.
- **Bulk edit values** (#1199): a checkbox or a slider you leave untouched writes the value it shows. It cleared the field. A file still uploading blocks **Next**, and never lands in another field.
- **Edits in the same second** (#1196): every write to an entry raises its `updated_at`, so a second save that holds the old version answers `409` even within the same second. It overwrote the first one.
- **Unsaved changes in the editor** (#1205): closing an entry editor opened from a relation field or a table widget now asks before it drops your edits.
- **Required relations** (#1233, #1218): the delete rule of a required relation is the same in the definition, the database, `beech schema audit` and `beech schema diff`, the API and the Dashboard. It was `SET NULL`, which a required field cannot satisfy, so the linked entry went to the Trash and could then not be erased.
- **Blocked deletions** (#1233): when other entries hold an entry, the Dashboard says which relations block it, in the list, in a bulk deletion and in the Trash, and links to those entries. An entry that only references itself can go to the Trash.
- **Concurrent draft saves** (#1206): a save based on an older draft answers `409 draft-save-conflict` instead of overwriting it. `GET` and `PUT .../draft` return the draft's `updated_at`; send it as `If-Match`, or send `If-None-Match: *` when there is no draft yet.
- **Unique slugs** (#1213): a field called `slug_active`, or a content type `post_slug` next to `post`, no longer stops the database from keeping entry slugs unique. Save the affected content type once to restore the check. If entries already share a slug, the save answers `422` and names the slugs to change.
- **Deleting a content type or a field** (#1215): purging `p` no longer deletes the entries of a content type `p_drafts`, and dropping the relation `b` no longer deletes the links of `b_drafts`. Dropping a field of `p` leaves the same field of `p_drafts` in place.
- **Colliding names** (#1215): a slug or an alias that would share a table with another content type is refused with the name to change. This covers drafts, relations and search tables, and content types that are deactivated but not purged.
- **Aliases the database cannot hold** (#1216): an alias that differs from a system column or another field only in case, `rowid`, and the names used by drafts, search and encrypted fields are refused with a message, also in a rename. The save ended in a database error. See [Names that collide](/build/schema-modeling#names-that-collide).
- **Media usage** (#1215): the media library no longer fails to load its usage when a content type is called like the drafts table of another one.
- **Images in rich text** (#1243): an image you drop or paste in a rich text field is uploaded like the ones from the toolbar. It was written inside the content, and the save was refused. Images embedded in a pasted page are uploaded too, and text copied from a spreadsheet or a word processor is no longer replaced by a picture of it.
- **Images that cannot be added** (#1243): the editor names the file and the reason, and keeps the rest of what you pasted. A failed upload can be retried from the text.
- **Several images in a row** (#1243): the cursor moves after an image you add, so the next one you paste no longer replaces it. An image keeps the size of its file: some were saved 120 pixels wide.
- **Saving during an upload** (#1243): **Save** in the entry editor waits for files still uploading, in rich text and in file fields. The entry was saved without the file, or refused.
- `beech schema diff` accepts any index on a relation column, whatever its name (#1213).
- **Deleting a content type with relations** (#1214): a type whose `RESTRICT` relation to itself links its entries can be deleted permanently. Junction tables and columns left by removed relations are deleted with the type they point at, and no longer block writes on other types. The Worker removes the ones that an earlier deletion left pointing at a missing type; their links were already gone.
- **Orphan relations** (#1214): the junction table of a removed multi-relation is listed with the orphan columns, and can be dropped from the Danger zone.
- **Approving an agent's request** (#1197): the approval is refused when the entry or its draft changed after the agent asked, and nothing is written. It overwrote the later edit. A request keeps its `If-Match` and `If-None-Match` headers, so an approved reset of the dashboard layout now runs.
- **Publishing a draft** (#1197): a save that lands while the draft is being published answers `409 draft-save-conflict` instead of being lost. `POST .../draft/publish` and `DELETE ...?purge=true` accept `If-Match`.
- **Disconnected apps** (#1199): disconnecting an app expires the requests it left waiting. They could still be approved for up to 10 minutes.
- **Old agent requests** (#1199): requests are deleted 30 days after they expire, with their body and result. They were kept until the user was deleted.
- **Search and pending drafts with more than five content types** (#1196): both answered `500` from the sixth content type on. They now work with any number.
- **Filters with many values** (#1194): a relation filter, `in`, `not_in` and the tag filters work with more than 100 values. The request answered `500`, and a filter with more than 50 tags was ignored.
- **Bulk removal of relations** (#1196): removing about 100 relations or more in one bulk edit no longer fails.
- **Purging a content type with many files** (#1196): the background job no longer stops when one page of entries holds more than 50 files.
- **Requests on the same entry at the same time** (#1196): an entry restored during its purge is kept, and a later reconcile does not erase it. Saving or publishing an entry that someone moves to the Trash meanwhile answers `404` and writes nothing. Of two simultaneous deletions, one answers `404`, and `afterDelete` runs once.
- **Bulk failures** (#1196): an unexpected failure reports `Database error`. The text of the database is only in the Worker log.
- **Field type changes** (#1217): a stored value keeps what it says, or the change is refused before anything is written. A number becomes `5` and not `5.0`, a boolean becomes `true`, a date becomes its ISO form. Numbers a field cannot hold, dates out of range, booleans other than 0 and 1, and text that is not valid JSON, tags or a file URL stop the change. The error names the entries.
- **Database rules** (#1218): a required field and a boolean are checked the same way whether the field was created with the content type, added later, changed or converted. A field that stops being required can be left empty. Stored values are not changed, and an entry that breaks a rule can still be edited.
- **Numbers with a decimal step** (#1228): `0.3` passes a `step` of `0.1`. It was refused because of floating point rounding.
- **Dates** (#1228): `T24:00` and offsets such as `+23:00` are refused, years below 100 are kept, and a `format: 'date'` field stores the day as written, whatever the offset.
- **Text values** (#1228): plain text that contains `javascript:` is accepted. Link and image addresses with that scheme are still refused in rich text.
- **Lengths** (#1228): `minLength` and `maxLength` count characters, so an emoji counts once.
- **Markdown** (#1228): leading indentation is kept, so a code block at the start of a value survives.
- **Groups** (#1228): a group with only switches keeps a switched-off value. A sub-field called `constructor` is checked like any other.
- **Public forms** (#1228): `null` is accepted on an optional field. A honeypot submission without a valid time-trap token gets the time-trap error and writes no activity log row.
- **Create entry automation** (#1228): localized fields are stored with their language, as the API does.
- **Search on encrypted fields** (#1228): an encrypted or hashed field with `search: true` stays out of the search index. The index held its encrypted value, which matched nothing. The next apply rebuilds the index of the content type.
- **Cost of saving a searchable entry** (#1228): changing a searchable field, or erasing an entry, reads the same few D1 rows whatever the number of entries. It read the whole search index: about 10,000 rows per entry in a content type of 10,000. Search results do not change.
- **`beech schema apply` and the search index** (#1228): a content type whose index has to be rebuilt is applied even when its definition did not change. It was skipped.
- **Sorting by a multi-relation** (#1228): the list uses the default order. It answered with a database error.
- **One error per field** (#1228): a `richtext` or `json` value that is refused reports one detail instead of two or more.

### Changed

- **Pie chart widget**: a ring with the total in the centre. Point at a slice to read its value and share, or click its name in the legend to hide it. Without a limit of your own it shows the five largest values and groups the rest as **Other**, which was eight values and no rest. New settings: sum a number field instead of counting entries, filters, and a half circle.
- **Percentage bar widget**: a new widget that shows the same shares as the pie chart in one horizontal bar, for a lower card.
- **Statistic widget**: a more compact card with the change from the previous period and a line drawn from your entries. The line was decorative before. New settings: icon, prefix and suffix, a target with its progress bar, a trend drawn as a line or as bars, and **Lower is better** for figures that are meant to fall. The **Show trend** switch appears only once you choose a content type. Saved home pages keep their layout.
- **Widget API**: `/api/widget/timeseries/:seed` takes `filters` and the JSON formula of the other routes. `/api/widget/distribution/:seed` takes `filters` and a `count` or `sum` formula, and also returns `total`.

### After you update

1. Apply migrations `0063`, `0064` and `0065`.
   - `0063` expires the agent requests that are waiting for an approval, because they were stored without a version. Ask the agent to repeat them.
   - `0064` changes `SET NULL` to `RESTRICT` on the required single relations of your content types. No content table is rebuilt.
   - `0065` adds the language of each user. It stays empty until the user opens the Dashboard.
2. If `beech.schema.ts` declares `onDelete: 'SET NULL'` on a required relation, change it to `RESTRICT` or `CASCADE` before the next apply.

Then save each content type once from the Dashboard. This brings the database rules of its tables up to date (#1218) and rebuilds its search index in one step, so search keeps working (#1228). Until then the old index works as before, at the old cost. For the content types of `beech.schema.ts`, run `npx beech schema apply`, which rebuilds the index of the searchable ones.

### Breaking changes

- `PUT /api/settings/profile` with a new `email` needs a Dashboard session and `currentPassword`, plus `mfaCode` when two-factor authentication is active, or an open confirmation window. Without them it answers `403`. Changing only the name is as before.
- Two fields of a content type with the same alias are an error. They were a warning (#1216).
- A content type that already holds a colliding name keeps working, but the next save answers `422` until you rename or remove one of the two (#1215, #1216).
- The indexes of a content type are named `idx_{slug}:{column}`, and the one on slugs is `uq_{slug}:slug`. Saving a content type replaces the old ones. Change any SQL of yours that names them (#1213).
- In `@beechcms/core`, `planFtsRebuild()`, `generateDropFts()` and `generateDropTable()` need the state of the database as second argument, and `SeedPhysicalState` has a new `foreignTables`. `seedTables()` replaces `seedTableNames()`, and `generateStaleIndexDrops()` replaces `generateFreeIndexNames()` and `generateDropCiphertextIndexes()` (#1213, #1215).
- A required single relation with no `onDelete` now means `RESTRICT`, for existing content types too. While an active entry points at a record through it, `DELETE /api/content/:slug/:id` answers `409 relation-in-use` instead of moving the record to the Trash (#1233).
- `onDelete: 'SET NULL'` on a required relation is rejected when a definition is validated (#1233).
- Making a required relation optional through the API needs an explicit `onDelete: 'RESTRICT'`, or answers `422 relation-change-not-supported`: the foreign key keeps its rule (#1233).
- `IBackrefRepository` gains `countActiveReferences()`, and `EntryReference` gains `trashed` (#1233).
- `ContentRepository` has two new methods, `getEntryVersion()` and `getPublishVersion()`, and `IAgentIntentRepository` has `expirePendingForClient()` and `deleteExpiredBefore()`. A custom implementation must add them. `AgentIntentRecord` and `NewAgentIntentInput` carry `ifMatch` and `ifNoneMatch` (#1197, #1199).
- Changing a field type answers `422 retype-data-incompatible` for conversions that passed before, and the error carries `errors`. A `confidential` or `restricted` field that holds values can only become `text` (#1217).
- Required fields and booleans are enforced by triggers named `rule_content_<slug>_*`, not by `NOT NULL` and `CHECK` on the column. A boolean out of range is now refused with `CHECK constraint failed: content_<slug>.<field>` (#1218).
- In `@beechcms/core`, `SeedPhysicalState` needs `notNullColumns`, and `ISchemaMutator` needs `getNotNullColumns()`, `getTriggers()` and `findRetypeBlockers()`. `generateRetypeBlockers()` replaces `generateRetypeIncompatibleCount()` (#1217, #1218).
- `PUT /api/content/:slug/:id/draft` answers `409 draft-save-conflict` when it carries `If-Match` or `updated_at` and the entry has no pending draft. The version was ignored before. Send the `updated_at` of the draft, not the one of the entry (#1206).
- `PUT /api/seeds/:slug` answers `422 relation-removal-not-supported` when a relation is missing from the definition. Delete it with `DELETE /api/seeds/:slug/branches/:branchId` (#1214).
- `ISchemaMutator` requires `getForeignKeys()` (#1214).
- In `@beechcms/core`, `SeedPhysicalState` needs `triggers`, and the triggers of `generateFtsTriggers()` need the table of `generateSearchRowTable()` (#1228).
- `IDeletionLedger` in `@beechcms/core` has a new method, `withdraw()`, which removes the event of an erasure that did not happen (#1196).
- `ContentRepository.saveDraft()` returns the new version of the draft, and `getVersionedDraft()` replaces `getDraftUpdatedAt()`. In `DraftSaveConflictError`, `expectedUpdatedAt` and `actualUpdatedAt` can be `null` (#1206).
- A `file` URL longer than 8192 characters is refused (#1228).
- A `json` value, or an object, with a `__proto__` key is refused. The key was silently lost (#1228).
- `generateEntrySlug()` is removed from `@beechcms/core` and nothing replaces it. Use `slugify()` (#1228).
- `@beechcms/core`: `IWidgetRepository.distribution` takes an options object and resolves to `{ slices, total }` instead of the list of slices.

## 0.13.3 — unreleased

A security release from an internal review, with performance and test groundwork. Apply migrations `0061` and `0062`, then repair the stored values of protected fields. Read **Breaking changes** before you upgrade.

### After you update

1. Apply migrations `0061` and `0062`.
2. In a project created with an earlier version, add the background jobs. Without them, imports stay pending, scheduled automations never fire and the Trash is not emptied.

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

   From its first run, the Worker erases the entries whose Trash retention has passed, 14 days by default, and fires the scheduled automations that are active. Before you deploy, restore what you want to keep and turn off the automations you do not want. An import that was already pending does not start again: upload the file once more.
3. If `APP_URL` in `wrangler.jsonc` is `http://localhost:5173`, set it to your public address. For local links, add `APP_URL=http://localhost:8789` to `.dev.vars`.
4. Add a `db:migrate:remote` script to `package.json`: copy `db:migrate:local` and write `--remote` in place of `--local`.
5. Set `PRIVACY_MASTER_KEY` if your automations use webhook headers and it is missing.
6. Turn off the automations you created with `enabled: false`: they were stored as on.
7. Run `beech types generate`: the generated types now match what the Public API returns and accepts. `beech types check` reports the old file as stale. The new types are stricter, so your project can stop compiling: fix what the type check reports before you deploy. See **Breaking changes**.
8. Once the new version is deployed, save once each content type where drafts were turned on after it was created, where a field was renamed or dropped, or where an encrypted, filterable field was added after the type was created: the update repairs its tables without deleting data, and adds the missing blind index column. If search misses entries after a field was dropped, rebuild it with `POST /api/seeds/<slug>/fts/rebuild`.
9. Then repair each content type that has `confidential`, `restricted` or masked fields. It covers its drafts and Trash, and needs `PRIVACY_MASTER_KEY` and an account with `manage_seeds`. Stored values that are still in clear are encrypted or hashed, blind indexes are recomputed, and activity log titles that may quote a protected field are replaced with the entry id.

   ```
   POST /api/seeds/<slug>/privacy-repair    { "dryRun": true }
   GET  /api/seeds/<slug>/privacy-repair
   POST /api/seeds/<slug>/privacy-repair    {}
   ```

   The first call only counts. Run the last one, read the job until `phase` is `done`, and go through `report.issues`: `slug_exposure` lists entries whose slug contains a protected value, so change those slugs, and `masked_value` lists entries where the mask was stored instead of a value, so type the value again. See [Repair stored values](/reference/seed-builder#repair-stored-values).
10. Review the slugs of existing entries: a slug created before this version may come from a field that is not public. Stored slugs are not changed, and notifications already sent keep their text.
11. Treat export files made before this version as sensitive: they can hold the values of protected fields.

### Security

- Discarding an entry that was never published follows the rules of a deletion: it needs `content:delete`, and the entry goes to the Trash.
- System content types, such as import jobs, are served only by the feature that owns them, not by the content routes. Automations cannot run on them or write to them.
- Files keep the `Content-Security-Policy` of the media routes.
- Every value of a `restricted` field is hashed, whatever it looks like.
- Webhook header values saved before 0.13.1 are also encrypted the first time their automations are read, so projects without a cron trigger are covered. `PRIVACY_MASTER_KEY` must be set.
- Every value written to an encrypted or hashed field is protected before it is stored, whether it comes from a request, an import, an automation or a queued job.
- An export leaves protected fields out. `confidential` fields are included only when the caller asks for them, `restricted`, masked and hidden fields never are, and each export is recorded in the activity log.
- The activity log and notifications never quote the value of a protected field.
- A slug is derived only from a public field that shows its full value. Otherwise the server generates one that holds no field value: the entry id for the admin API, another generated value for public submissions and imports.
- An anonymous submission can name only published entries, outside the trash, of a content type with `allowPublicRead`.
- Lists in a write are bounded before their items are validated: a repeater without `maxItems` accepts 500 items, a multiple relation 1000 ids, and a rejected payload lists at most 100 errors.
- Rich text keeps the address of a link or image only when it is a string with an allowed protocol.
- A Time-Trap token is accepted only in the form it was issued.
- A content type definition is refused when a field type, a delete rule or a target slug is not one of the known values.

### Breaking changes

- Password reset and invitations use `EMAIL_API_KEY` when both it and `RESEND_API_KEY` are set, as automations already did. They used `RESEND_API_KEY` before: check that `EMAIL_API_KEY` is valid (#1182).
- `beech deploy` stops with exit code `1` when migrations are pending and there is no interactive terminal. In CI, run `npx wrangler d1 migrations apply DB --remote` first (#1179).
- `@beechcms/forms-react` uses English when `locale` is not set. The default was Italian: pass `locale="it"` to keep it (#1183).
- `beech forms --yes` and `beech forms --json` need `--seed <slug>`. The default was `clienti`, a content type of the demo data (#1184).
- `DELETE /api/content/:slug/:id/draft` answers `403` without `content:delete` when the entry was never published and has no pending draft.
- `/api/content/import_jobs` answers `404`. Read an import with `GET /api/content/import-jobs/:id`.
- A `restricted` field no longer accepts a value hashed elsewhere: it is hashed again.
- `POST /api/content/:slug/:id/draft/publish` answers `400 content-validation-failed` when a required field would be empty in the published entry (#1186).
- `ContentRepository.deleteDraft()` returns whether a pending draft was removed, and never deletes the entry.
- Generated types: an empty field is `null`, not absent (`?`), and a `date` field is an ISO string, not a number. `status` no longer includes `'archived'`, and `BeechDatabase` no longer lists `import_jobs`. An optional asset list is `string[] | null` (#1001).
- With generated types, `create()` requires the required fields and `include()` accepts only public relations. A hand-written row type that declares `_includes` accepts only the declared names (#1016).
- `POST /api/v1/public/:seed/add` returns the stored entry under the public read rules, on create and on replay. Fields that are not public are no longer echoed.
- Public forms take no files. `POST /api/v1/public/:seed/add` answers `400 attachments-not-supported` when the body carries `attachments` or a file written inline, and stores nothing. A `file` field still accepts the URL of a file hosted elsewhere. Uploads are tracked in #628.
- `@beechcms/forms-react` does not send a chosen file and says so on the field, so a required `file` field needs a URL set with `setFieldValue`. `fileToAttachment`, `verifyClientMagicBytes`, `FormFileAttachment` and `maxSizeMb` are removed, and so are the translation keys `invalidFileType` and `fileTooLarge`.
- The VirusTotal lookup is removed, because it only covered those attachments. `VIRUSTOTAL_API_KEY` is ignored, and `@beechcms/core` no longer exports the antivirus interface and providers, nor does `createBeechApp` accept `antivirusProvider`.
- An export no longer has `confidential` fields unless you send `confidential=include` (in the Dashboard, **Include confidential fields**), and they are named `confidential:<alias>`. `restricted`, masked and hidden fields are not exported at all.
- A group with only unknown keys answers `400 content-validation-failed`. It was accepted as empty.
- A repeater without `maxItems` refuses more than 500 items in one write: declare `maxItems` to set another bound. A multiple relation refuses more than 1000 ids.
- An anonymous submission that names a draft, a trashed entry or an entry of a content type without `allowPublicRead` answers `422 relation-target-not-found`. A secret-key write can name any existing entry.
- A secret-key submission with a `status` other than `draft`, `review` or `published` answers `400 invalid-status`.
- A write that sends the mask `••••••••` back to a masked field answers `400`. Leave the field out to keep its value.
- A second request with the same `Idempotency-Key` answers `409 idempotency-in-progress` with `Retry-After` while the first is unfinished.
- A stored value that cannot be decrypted answers `500 content-unreadable-field`, naming the entry and the field, instead of looking empty. The entry can still be deleted.
- A content type definition is also refused when it makes a single relation `confidential` or `restricted`, moves a field out of `restricted`, or turns a `confidential` field `public` or `internal`: stored values would become unreadable.
- `@beechcms/core`: `planExtendSeed`, `planRenameBranch` and the column generators that change an existing table take the state of the database as an argument. `ISchemaMutator` needs `getIndexes`, and `IdempotencyRepository` needs `reserve` and `release`.

### Changed

- **Search index** (#696): a burst of writes compiles a content type's semantic search index once per 15-second window, not once per entry. Changes reach the index within about 30 seconds, and the every-minute cron recovers a lost compile. See [Search](/features/search).
- **Time-trap functions** (#879): `generateTimeTrapToken` and `verifyTimeTrapToken` in `@beechcms/core` now require a clock, placed before the optional arguments. The public API judges its tokens on the clock of the app.
- **Imports**: the schema decides which values are encrypted or hashed, an empty CSV cell or an NDJSON `null` counts as absent, and CSV cells of `number` and `boolean` fields are read with their type. See [Import and export](/reference/import-export-api).
- **Protecting a field** that already holds data queues a job that encrypts or hashes the stored values. See [Field policies](/build/field-policies#change-the-classification-of-a-branch).
- **Generated types** (#1016, #1001): rich text is a TipTap document or a string, asset lists are arrays, `_includes` is typed by target, and each Seed has `_Create` and `_Update` input types. See [Client SDK](/reference/client-sdk#generated-types).

### Added

- **Alt text in rich text** (#1187): the editor asks for the alt text of an image when you insert it, and **Edit alt text** changes it later. An image marked as decorative renders `alt=""`, and one without a text renders no `alt`. See [Rich text editor](/features/richtext-editor).
- **Migrations at deploy** (#1179): `beech deploy` lists the pending migrations of the remote database and asks before it applies them. New projects have a `db:migrate:remote` script. See [Deploy a project](/build/deploy#deploy).
- **Delayed jobs** (#696): `enqueue` accepts `{ delaySeconds }`. See [Business rules](/build/business-rules).
- **Test seams** (#869, #1094): `createBeechApp` accepts an `idGenerator`, and the test harness client can run requests with an execution context, so tests reach the edge cache and background work. See [Testing](/testing).
- **MFA load test** (#1083): `pnpm beech test:perf mfa` measures sign-in with two-factor authentication, and the rate-limit scenario covers the code step.
- **Privacy repair**: `POST` and `GET /api/seeds/:slug/privacy-repair` start a job that brings stored values in line with the classification of their fields, and report on it. Agents and the CLI script SDK reach them as `seeds.privacyRepair`, which needs human approval, and `seeds.privacyRepairStatus`. See [Repair stored values](/reference/seed-builder#repair-stored-values).
- **Confidential export**: a checkbox in the export dialog, `confidential=include` in the API and `confidential: 'include'` in the CLI script SDK. An import accepts the `confidential:` columns back.

### Fixed

- **Deleting a referenced entry forever** (#1233): when another entry still points at it through a relation the database will not clear, the API answers `409 relation-in-use` and names the relation, instead of `500`. Nothing is written to the deletion log. The automatic purge leaves such entries in the Trash, and reconcile lists them in `blocked`.
- **Forms for React** (#1183): `@beechcms/forms-react/styles.css` is published. An `includeFields` or `excludeFields` array written inline no longer loads the schema without end, and the empty option of a select follows `locale`.
- **Email key** (#1182): password reset and invitations also read `EMAIL_API_KEY`, as automations already did. The invitation routes answer `emailQueued`, and the Dashboard asks you to copy the link when no email was sent.
- **`enabled` on automations** (#1181): `POST` and `PUT /api/automations` store the `enabled` they receive.
- **Search by meaning** (#1180): `@beechcms/search-client` reads the vector that the embedding route returns, so a query finds titles that share no word with it. An answer without a usable vector is reported to `onEmbedError`. See the [search client](/reference/search-client).
- **CLI in new projects** (#1184): `beech agent setup` prints and writes `npx beech` commands, which work in every project. Run `npx beech agent setup --force` to refresh existing files.
- **`beech setup:cloudflare`** (#1178): the command reads the generated `wrangler.jsonc` and keeps the database and bucket names in it. It stops, instead of guessing a name, when the file is not valid.
- **Links in new projects** (#1177): a new project no longer sets `APP_URL` to port 5173, where nothing answers. Reset, invitation and consent links open the project itself. `CORS_ORIGINS` starts empty.
- **Background jobs in new projects** (#1176): a project created with `npx @beechcms/cms` runs imports, scheduled automations, Trash retention, the removal of content types and the periodic clean-up. `@beechcms/api` exports `createBeechWorker`, which returns the `fetch`, `queue` and `scheduled` handlers. An existing project needs the changes under "After you update".
- **Required fields at publish** (#1186): publishing a draft checks the required fields, sub-fields included, so an image cannot go live without its required alt text. The draft is kept, and the Dashboard marks the fields. See [Drafts](/features/drafts).
- **Requests from another origin** (#1185): the API accepts the `X-Time-Trap`, `If-None-Match` and `If-Match` headers in CORS requests, so a public form, the search client and the Dashboard work from an origin listed in `CORS_ORIGINS`. See [Add a public form](/build/add-forms).
- **`test:diff`** (#990): it no longer fails when a tier has nothing to run for the change, such as an integration test alone or a types-only edit. Untested changes still fail.
- **Clearing a required field**: clearing a field with `requiredOnCreate` answers `400` and names the field. It was a `500` on the public edit and in the Dashboard. A bulk edit now refuses the whole request.
- **Required fields that cannot be sent back**: an update may leave out a masked, hidden or `restricted` field, and a public edit any field that route refuses. The stored value is kept.
- **Encrypted fields**: the blind index follows the value on every write (#1189), a filter matches numbers, dates and booleans (#1190), and they read back with their own type. A new field that needs an index gets its column (#1208), also in a migration written by the CLI. A protected boolean field accepts its encrypted value.
- **Masked fields** (#1200): saving an entry no longer writes the mask over the stored value.
- **Editing in the Dashboard**: a draft form opens once the draft is read (#1204), unsaved edits survive a refresh of server data (#1202), **Publish draft** saves them first (#1201), a new entry keeps its form when the content type changes (#1203), and field errors leave with the values they describe (#1207).
- **Refused writes**: a write refused for a stale version changes no relation or card position (#1191), and a draft publish the database refuses changes neither the entry nor the draft (#1192).
- **Lists**: trashed entries are not listed as pending drafts (#1193), and facets answer for protected tags fields and for a field named `value` (#1195).
- **Schema changes**: rename and drop act on the indexes and columns the database holds (#1210, #1212), the draft table follows the content table and is created when drafts are turned on (#1209), and dropping a field rebuilds full-text search over the others (#1211).
- **Field rotation** (#1226): it works on content types with a relation field.
- **Public submissions**: an idempotent retry with repeater rows is replayed (#1220), a missing relation target answers `422` (#1221), a failure after the entry is stored still answers `201` (#1222), a derived slug that is taken gets a suffix (#1223), a honeypot name declared as a field is that field (#1224), an invalid `status` is refused (#1225), and simultaneous requests with one key create one entry.

## 0.13.2 — 2026-12-27

A maintenance release with five small fixes. No migrations and no breaking changes.

### Added

- **Superseded searches** (#1012): `isSupersededSearch()` in `@beechcms/search-client` tells an empty list that only means "a newer search replaced this one" from a search with no results. See [Search](/features/search).

### Changed

- **Notification retention** (#875): read in-app notifications are deleted 90 days after creation, by an hourly job that removes up to 500 per run. Unread ones are kept. See [Data handling](/manage/data-handling).
- **Unknown role icons** (#988): `POST` and `PUT /api/rbac/roles` add a `warnings` list with the closest valid names when `icon` is not a dashboard icon. The role is still saved as sent. See the [RBAC API](/reference/rbac-api).

### Fixed

- **Encrypted fields** (#969): they no longer get an index on their encrypted value, which no query could use. An existing one is removed the next time the content type is saved.
- **Widget icons** (#989): the icon names a widget accepts come from one list in `@beechcms/core` (`WIDGET_ICON_NAMES`), also given to agents, so a documented name always draws its icon.
- **Search client errors** (#1012): a failed index load names the URL, the status and the sizes it found.

## 0.13.1 — 2026-12-27

Security release from an internal review of sign-in, permissions, the public API, files, webhooks and automations. Update as soon as you can, and apply migrations `0058` to `0060`.

### After you update

- Review the automations you already have: they keep running with the access they were saved with.
- Give `manage_automations` to the roles that need it. Roles with all four `content:*` permissions receive it by themselves.
- Set `PRIVACY_MASTER_KEY` if your automations use webhook headers and it is missing.

### Breaking

- **Automations need `manage_automations`:** every `/api/automations` route, and the `automations:read` and `automations:write` OAuth scopes, now require it at the global scope.
- **Webhook headers are write-only:** automation reads show each header name with `null`. Send `null` back to keep a stored value. Saving headers without `PRIVACY_MASTER_KEY` answers `503 privacy-not-configured`.
- **Public writes are bounded:** a body over 10 MiB or more than 5 attachments answers `413`. An anonymous submission that references a file already stored in BeechCMS answers `422 media-reference-not-allowed`.
- **Dashboard list and export:** a filter or sort on a hidden or masked field answers `400 content-field-not-queryable`, unless the field sets `policies.filter` or `policies.sort` to `true`.

### Security

- An automation cannot do more than its author could: saving one checks the author's rights on every content type it reads or writes, and hidden or masked fields need `manage_seeds`, checked again at each run.
- Webhook header values are encrypted at rest. Values saved by earlier versions are encrypted within an hour of the upgrade.
- Hidden and masked fields can no longer be probed through dashboard filters, sorting, facets or relation search.
- Anonymous submissions cannot change who may read a stored file.
- Public submissions have a size and attachment limit (#628, partial: attachments still pass through the Worker).
- Idempotency records no longer hold submitted fields; existing ones are scrubbed, and expired records and time-trap tokens are deleted every hour (#1117).
- In-app notifications are limited to the content types their reader may read. Notifications created before the upgrade are visible only to readers of all content.
- Hidden and masked titles stay out of notifications, the activity log and the slugs generated for public submissions.

### Fixed

- Publishing a draft that references an entry in the Trash now answers `422 relation-target-not-found`, as it already did for a deleted entry. Restore the entry or change the field to publish.
- `GET /api/agent/intents/:id` reports an undecided intent as `expired` once its deadline has passed, instead of `pending`.
- The advanced cron field of an automation no longer disappears while typing an expression that starts like a preset, such as `0 9 * * 1-5`.
- The Vue component generated by `beech forms` compiles: its `defineEmits` had one `>` too many.

### Documentation

- A runbook to find and delete stored files that have no record, and to purge the CDN once ([Sweeping files with no record](/features/media-engine#sweeping-files-with-no-record), #895).
- The Threat Map and Data Handling pages describe private media, the password attempt window and the setup token as they work since 0.13.0.

## 0.13.0 — 2026-12-25

Views & starting points (#1110): the Media Library, entry templates, redesigned import/export, draft comparison and bulk edit, dashboard widget contracts and filters, field constraints, and typed client queries. Also ships group fields with localized sub-fields and stable repeater rows, private media signed URLs and CDN hardening, security fixes, and dashboard polish merged on `devs` since `0.12.1`.

Ships `@beechcms/core`, `@beechcms/client`, `@beechcms/widget-sdk`, `@beechcms/cli`, `@beechcms/api`, `@beechcms/dashboard` and `@beechcms/cms` `0.13.0`, `@beechcms/forms-react` `1.5.0`, and `@beechcms/mcp` `2.3.0`. `@beechcms/search-client` stays at `0.4.0`.

### Added

- **Media library** (#1108, #1109, #1144): a **Media library** page with folders, search, an **All files** view, an **Unused** filter, upload, rename, move and delete. File details list where each file is used: entries (including drafts, trash, and files inside `group` and `repeater` fields), entry templates and avatars. `file` fields offer **Choose from library** (also inside a group or repeater row).
- **Media permissions and API** (#1144): five global media permissions (`media:read`, `media:upload`, `media:organize`, `media:delete`, `media:delete_any`), backfilled for existing roles from their content permissions (see [Roles and permissions](/manage/roles-permissions)), and the `/api/media-library` routes (see [Media Engine reference](/reference/media-engine)).
- **Entry templates** (#1104, #1106): shared, named, per-seed templates stored in `entry_templates` (`0051_entry_templates.sql`) with five management routes under `/api/content/:slug/entry-templates`, confidential values sealed via `IPrivacyService`, name uniqueness and a 20-per-seed cap. Adds `GET /:slug/entry-templates/:templateId/prefill` and `POST /:slug/entry-templates/:templateId/entries`, plus dynamic date expressions (`{{today}}`, `{{today±N}}`, `{{now}}`) resolved against the site timezone. The **New** split button lists templates, opens the create dialog pre-filled (with omitted values surfaced as errors) and lets content managers create, edit and delete templates. Template media is counted as a reference across storage reports and purges. See [Entry templates](/build/entry-templates).
- **Entry templates for agents** (#1105, #1149): agents can list, create, edit, delete and use entry templates through MCP via `beech_search` (`entrytemplates.*`) and `beech run` scripts. The `beechcms-mcp` and `beechcms-scripts` agent skills document entry templates, field aliases, date expressions and overrides.
- **Import, export, drafts and bulk edit** (#1033, #1155):
  - Export applies the view's search and filters, can neutralize spreadsheet formulas and explains the row limit.
  - Import previews the first rows with the columns that will be ignored, shows a progress bar against the file's row count and offers a downloadable error report.
  - Drafts offer side-by-side comparison with the current version, a pending / never-published badge and an explained publish conflict.
  - Bulk edit combines field and value in one step with a confirmation stating the new value, entry names and when a field is emptied.
- **Field constraints on branches** (#975, #1154): `policies.unique` (partial unique index over active rows, blind index for encrypted fields), `default`, and `textOptions` (`pattern`, `minLength`, `maxLength`). Enforced by seed validation, payload validation and DDL (`409 content-unique-conflict` naming the field, `duplicate_value` on import, `422 unique-violates-existing-data` when turning `unique` on over duplicates and reported by `mcp-plan`). Public schema exposes `default` and `textOptions`; the seed builder gains controls for all three, and dashboard and `@beechcms/forms-react` create forms prefill defaults. See [Field policies](/build/field-policies) and [Schema modeling](/build/schema-modeling).
- **Dashboard widget filters and catalog** (#973, #1150, #1151): filters on the number and table widgets comparing a field with a value, a relative day (`{{today+7}}`) or another field, available in the builder, layout API and `useWidgetAggregate`, `useWidgetGrowth` and `useWidgetList` hooks (see [Filters](/reference/widget-api#filters)). Adds the built-in widget catalog (`GET /api/dashboard-layout/widgets`, `beech.layout.widgets()`) with JSON Schema options and examples; `beech_search` also reports which operations require `{ ifMatch }`.
- **Group fields, localized sub-fields and stable repeater rows** (#1142):
  - A `group` field type (`defineField.group`) storing named sub-fields as JSON (`null` when absent), and `file` sub-fields in `group` and `repeater` fields with the same `accept`/`maxSize` rules and purge cleanup as top-level files.
  - Every `repeater` row gets a stable `_id` preserved across edits, moves and additions (rows saved earlier derive one from position without migration).
  - `text`, `richtext` and `json` sub-fields of a `group` or `repeater` can be `localized`, with per-language merges, repeater pairing by `_id`, default-language required checks and Public API flattening. Writes without `_id` that would drop translations answer `400`; bulk edit and `edit_field` refuse these fields.
  - Dashboard support across the seed builder (including **Localized** switches and ready-made **Image with alt text**, **SEO** and **Button** groups), Entry Editor (grouped layout, file uploads, per-language editing with **Copy from default**), table summaries, entry templates, and cover rendering for groups holding an image (`seo`/`seo_*` groups go to the SEO tab).
  - Added guide [Choosing a Field Structure](https://github.com/fdemusso/BeechCMS/blob/devs/docs/build/choosing-field-structure.md).
- **Client SDK** (#1003, #1146): `.latest(n)` on the fluent builder, and `.listAll()`, which reads every page past the 100-entry limit of one request.
- **Private media exposure report** (#1132, #1135): `GET /api/settings/storage` adds a `mediaExposure` report probing whether private files are reachable through a public bucket or bucket-fronting CDN; Storage settings displays an alert when `exposed`.
- **Date picker calendar grids**: click the calendar caption to pick months and years from grids (years 1900 to 100 years ahead; typing dates outside that range still works).

### Breaking

- **First-run setup needs `SETUP_TOKEN` (#1112, #1147):** outside `ENV=development`, `POST /auth/setup` requires `SETUP_TOKEN` in `X-Setup-Token` and answers `503 setup-token-not-configured` if unset. Existing installations with an account are unaffected; pending, new or wiped databases must set the secret. Update `@beechcms/api` and `@beechcms/cli` together.
- **Private media uses signed grants (#1114, #1125; #1131, #1134):** unused uploads, drafts, entry templates and avatars are now private and answer `404` anonymously; only files referenced by a public field of a published, non-trashed entry in an `allowPublicRead` seed remain public. Grants carry `kid` (grants issued before `kid` answer `404` until re-minted on the next read).
- **`MEDIA_CDN_URL` must front the Worker route (#1123, #1130):** `getUrl()` now returns `${cdn}/api/media/<key>` instead of `${cdn}/<key>`, and media extractors no longer recognize previously stored bucket-fronting CDN URLs.
- **VirusTotal `AntivirusStatus` adds `unknown` (#1113, #1145):** custom code switching exhaustively on `AntivirusStatus` must handle `unknown`.
- **`DraftSummary` requires `hasPendingChanges` (#1033, #1155):** custom content repositories must return it.
- **Export from the dashboard (#1033, #1155):** now applies the view's search and filters instead of exporting every entry.
- **Widget filter contract (#973, #1151):** `filters` of `GET /api/widget/list/:seed` uses `compare` in place of `value` (and `/aggregate` and `/growth` accept it too). Operators `=`, `!=`, `neq`, `like`, `>` and `<` are removed, and unknown operators or fields answer `400` instead of being ignored.
- **Dashboard layout validation (#973, #1150):** saving a dashboard layout refuses built-in widgets with wrong options or unknown widget types/fields with `422` and one `errors` item per issue.
- **Media deletion and stats endpoints (#1144):** `DELETE /api/upload/:key` has no confirmation and answers `409 media_file_in_use` when referenced. `GET /stats/media-library` and `GET /stats/unused-media` are removed: use `GET /api/media-library/files` (with `unused=true`).
- **Client SDK `.where()` (#1001, #1146):** with a typed registry, `.where()` no longer compiles with a field name that is neither a key of the row nor a system column.

### Changed

- The **Create New** sidebar entry and its placeholder page (`/content/create-new`) are removed (#1030, #1107, #1148). Use the **New** button of a list, BeechPal's **New content** (`Alt+N`) or a draft; the **Nuovo Contenuto** quick action now opens BeechPal.
- Deleting a file that is still in use in the dashboard asks for confirmation (#1144).
- Saving a dashboard layout returns a warning for custom widgets; a stored invalid built-in widget shows an error in its place and blocks saving until fixed or removed (#973, #1150).
- The `cover` of the **Article** seed template is now a group (image, alt text, caption, credits) instead of a single file; existing content types are not changed (#1142).
- Outgoing automation webhooks and emails grant private media URLs for 24 h at delivery time without persisting them (`webhook` signs the rendered body after granting; `send_mail` HTML-escapes the query separator) (#1124, #1129).
- Dashboard focus rings are standardized to a thinner `ring-2` at 30% opacity across fields, buttons, tabs, toggles, editors and Kanban cards.

### Security

- **Private media signed URLs** (#1114, #1125): `GET /api/media/:key` inherits visibility from content (`media_public_references` index maintained by `mref_content_<slug>_*` triggers). Private files require a valid short-lived HMAC grant (`exp`, `sig`, `kid`, 15–30 min), are served `private` and never hit the shared edge cache; missing or invalid grants return `404` with `no-store`. `mediaGrantMiddleware` adds grants in authenticated JSON responses and strips them from JSON request bodies; `@beechcms/client` `media()` / `mediaSrcSet()` preserve grants. See [Who can read a file](/features/media-engine#who-can-read-a-file).
- **Rotatable media signing keys** (#1131, #1134): `MEDIA_SIGNING_KEYS` accepts up to 3 `id:secret` pairs (first signs, all verify) so grant keys can be rotated or revoked without rotating `JWT_SECRET` or signing users out.
- **Media CDN behind Worker and cache purge** (#1123, #1130; #1133, #1136): CDN links go through `/api/media/<key>` so access checks apply. Files that stop being public or are deleted are purged by prefix from the Cloudflare CDN cache (original and preset variants, batches of 30, queued in D1 and retried on rate limits or failures) when `CF_ZONE_ID` and `CF_API_TOKEN` (Cache Purge only) are set.
- **VirusTotal hash-only lookup** (#1113, #1145): public form attachments are no longer uploaded to VirusTotal; only the SHA-256 hash is looked up. Unknown files return `unknown` and, like failed lookups, raise an **Attachment not verified** warning. Files uploaded by earlier releases stay at VirusTotal. See [Malware check](/features/forms#malware-check).
- **First-run setup operator token** (#1112, #1147): `POST /auth/setup` requires `SETUP_TOKEN` in `X-Setup-Token` outside `ENV=development`. `beech setup:cloudflare` and `beech deploy` issue the token, and the setup wizard reads it from the URL fragment or asks for it.
- **Durable per-account password attempt window** (#1115, #1120): password sign-in and `/api/settings` password re-checks share a limit of 10 checks per account per 15 minutes stored in D1 and shared across Worker isolates. The 11th check answers `429` with `Retry-After` (even with the right password); unknown addresses count the same way to avoid enumeration. A correct password or completed password reset clears the window; the dashboard displays a dedicated 429 message. See [Password attempt window](/reference/security-stack#password-attempt-window).
- **Dependency security update** (#1140): bumped `hono` from `4.13.23` to `4.13.26` (GHSA-fchq-xxfc-3c5m in AWS Lambda adapters).

### Fixed

- Dashboard widget rename input is opaque in dark theme (`dark:bg-background`) and stays inside the card (`w-[calc(100%-2rem)]`) (#1156, #1157).
- Number widget no longer shows "+100%" for the "All time" period, and its settings display the effective period when none was chosen (#973, #1151).
- Italian list filter wording for "is empty" / "is not empty" now reads "È vuoto" / "Non è vuoto" (#973, #1151).
- Demo releases are dated a few weeks before load time instead of December 1969 (#1152).
- Date box no longer shifts a stored day back by one west of Greenwich (#973, #1151).
- Dashboard table columns are picked from a list instead of a free-text alias box, and **Group by** / **Order by** include system columns (#973, #1151).
- Dashboard chart widgets offer only count, sum and average (previously min, max, count where and percentage rendered a count) (#973, #1151).
- View settings menu (**Filter**, **Sort**, **Visible columns**, and Kanban **Group by column** / card size) is usable from the keyboard (#1143).
- Group summary in the content table is no longer truncated at 20 characters when there is room for more (#1142).
- Adding a sub-field from the seed builder no longer makes saving the seed fail (#1142).

### Upgrade

1. Apply migrations `0051_entry_templates`, `0052_password_attempts`, `0053_media_public_references`, `0054_media_purge_pending`, `0055_media_permissions`, `0056_media_library_folders` and `0057_import_jobs_total_rows`. Locally, run `npm run db:migrate:local` (or `pnpm beech db:migrate` in the monorepo). Remotely, run `npx wrangler d1 migrations apply <your-db> --remote`.
2. For any deployment outside `ENV=development` whose first-run setup is still pending (or any fresh/wiped database), set `SETUP_TOKEN` via `npx beech deploy` or `npx wrangler secret put SETUP_TOKEN` and send it in `X-Setup-Token`.
3. If `MEDIA_CDN_URL` is set, ensure the CDN fronts the Worker route rather than the bucket directly. Optionally configure `MEDIA_SIGNING_KEYS` for independent key rotation and `CF_ZONE_ID` + `CF_API_TOKEN` (Cache Purge only) for automatic CDN cache purging.
4. Run `beech agent setup --force` in existing projects to refresh agent skills with entry templates and field constraints.

### Internal

- Restored green CI on `devs`: fixed 9 dashboard `type-check` errors (including `createEntry` and entry-template handler return types), mapped the 7 `entrytemplates.*` operations in CLI `sdk-parity`, and rendered template date expressions literally in the VitePress docs build (#1119, #1121, #1122, #1128).
- Renumbered duplicate `0052_media_public_references.sql` to `0053` and added `scripts/check-migration-numbering.mjs` (`pnpm lint:migrations`, pre-commit hook and CI) to fail on malformed, duplicate or gapped migration numbers (#1137, #1138).
- Moved `packageManager` from `pnpm@11.25.0` to `pnpm@12.30.1` and aligned five stale `workspace:^` version specs to `0.12.0` (#1155).

## 0.12.1 — 2026-12-07

A maintenance release: refreshed dependencies and a docs fix, with no new features, no API changes and no migrations. It ships `@beechcms/dashboard` and `@beechcms/cms` 0.12.1 with the new dependencies built in. `@beechcms/api` 0.12.1 carries no code change and is versioned to stay in step with them. `core`, `client`, `cli`, `mcp`, `forms-react` and `widget-sdk` stay at 0.12.0.

### Changed

- The dashboard bundle takes the routine dependency updates: React Router 7.18.7 (the advisories against React Router below 7.18.5 no longer apply), Tiptap 3.35, Radix UI 1.8.2, i18next 26.7, Recharts 3.11 and `reicon-react` 1.2.7 (#1101).
- `reicon-react` 1.2.7 formats each icon's SVG markup over several lines. Nothing changes on screen, but the `textContent` of an element that holds an icon now starts with whitespace, so eight dashboard tests compare it trimmed.

### Fixed

- The docs deploy failed its CLI check because `pnpm beech test:perf` was missing from [CLI workflows](/build/cli-workflows). It is documented now (#1100).

### Internal

- The pnpm overrides require the patched versions of `cross-spawn`, `nanoid`, `ws`, `react-router` and `minimatch`, so `pnpm audit` reports nothing for the workspace. Most of them reach only development tooling (ESLint, VitePress, the test runner), not the published packages (#1100).
- The routine group is a lockfile-only update: no version range in any `package.json` changed.

## Two-factor authentication — 2026-12-05

An optional TOTP second factor for dashboard sign-in, password reset and account security. It ships with `core`, `api`, `cli`, `client`, `cms` and the dashboard, together with the fixes below: see [Two-Factor Authentication](/manage/two-factor-authentication).

### Highlights

- Authenticator-app setup with a QR code drawn in the browser.
- A code step at sign-in.
- Reset by email requires the code.
- The 5-minute confirmation.
- Turning off always needs the password and a code.
- Other sessions are signed out on activate, disable and password change.
- Security events in the activity log: see [Security events](/manage/two-factor-authentication#security-events).
- A per-project `MFA_ENCRYPTION_KEY` generated automatically.
- The lost-authenticator procedure: see [Lost authenticator](/manage/two-factor-authentication#lost-authenticator).

### Added

- `@beechcms/mcp` 2.2.0 teaches the agent about business rules (#972). The new read-only tool `beech_automations` returns the automation rule schema (triggers, `WhenNode` conditions, action shapes, interpolated fields and limits) and, given a `seed`, lists the automations of that seed. Writing stays on `beech.automations.*` scripts behind the existing approval policy. `beech_search` now adds partial matches after the exact ones and finds the new [Business Rules, Hooks & Automations](/build/business-rules) page for queries such as "validation rule" or "custom endpoint". The agent skill and the generated agent templates say when to use hooks, automations or scripts, and state the limits: `after*` hooks cannot roll back, and `mutateField` and `runBatch` skip document hooks. Two tasks join the eval suite, which now has ten.
- `npx beech hooks init [--force]` scaffolds a typed `hooks.ts` and wires it into an unmodified starter `worker.ts`. A customized `hooks.ts` is kept unless you pass `--force`, a customized `worker.ts` is never overwritten, and the command prints the import to add by hand instead: see [CLI workflows](/build/cli-workflows).

### Breaking

- Public reads send `Cache-Control: public, max-age=0, must-revalidate` and an `ETag`, instead of `public, max-age=60`, and answer `304` to a matching `If-None-Match`. A change is visible on the next read, so a client or CDN that relied on the 60-second window now revalidates on every use. Set `PUBLIC_READ_MAX_AGE` to keep a window: see [Response headers and caching](/reference/public-api#response-headers-and-caching) (#1050).
- `PUT /api/settings/password` answers `403 invalid-credentials` for a wrong current password (was `401`), and now keeps the current session while signing out the others.
- Dashboard access tokens carry `sid`, and account-security routes answer `403 session-required` to tokens without it (OAuth, agent intents, and tokens issued before the upgrade), so signed-in users sign in again once.
- `POST /auth/login` can answer `200 { mfaRequired, challenge, expiresIn }` instead of a session, so a custom client must handle it: see [`POST /auth/login`](/reference/auth-endpoints#post-auth-login).
- Webhook deliveries are signed over `${timestamp}.${rawBody}` and the `X-BeechCMS-Signature` header is now `t=<unix_sec>,v1=<hex>` (#1005). `verifyBeechWebhookSignature` in `@beechcms/client` rejects events outside a tolerance window (300 seconds by default), so a captured delivery can no longer be replayed. A receiver that checks an HMAC of the body alone must switch to the client helper or sign `timestamp.body` itself: see [Webhooks](/features/webhooks).
- `@beechcms/client` results are flat (#1002), like Supabase: `.list()` resolves `{ data: Row[], meta, error }` and `.first()`, `.create()` and `.update()` resolve `{ data: Row, error }`. Replace `result.data.data` with `result.data` and `result.data.meta` with `result.meta`; `meta.seed` is gone from single reads and writes. `.first()` with no match now resolves `data: null` and `error: null` instead of a `404` problem: call the new `.firstOrError()` to keep the `404`. The types are `BeechListResult<T>` for `.list()` and `BeechResult<T>` for the rest; `Listable<T>` and `Single<T>` describe the HTTP body only. The HTTP API did not change: see [Result Shape](/reference/client-sdk#result-shape).

### Deprecated

- `@beechcms/client`: `createBeechClient` in `/browser` and `/server`, `BrowserContentResource` and `ServerContentResource` are deprecated and will be removed in the next breaking release (#1004). The alias meant a read-only client in one entrypoint and a read-and-write client in the other, and the two types were never used by either client. Use `createBeechBrowserClient` or `createBeechServerClient`: see [Client SDK](/reference/client-sdk).

### Upgrading

1. Apply migrations `0047_user_mfa`, `0048_user_mfa_attempts`, `0049_refresh_token_confirmation_window` and `0050_content_revisions`. Locally, run `npm run db:migrate:local` (or `pnpm beech db:migrate` in the monorepo). Remotely, run `npx wrangler d1 migrations apply <your-db> --remote`.
2. Run `npx beech init` to generate the local key.
3. In production, set a fresh `npx wrangler secret put MFA_ENCRYPTION_KEY` before anyone turns two-factor on, and never change it.
4. Without the key, everything except two-factor keeps working.
5. If you use `@beechcms/mcp`, approve one new consent in the browser on the next call: the server now requests `automations:read`, and a grant cached by 2.1 is dropped once.

### Fixed

**API & Public API**
- Publishing, editing, trashing or deleting an entry is visible on the next public read instead of up to 60 seconds later, in every Cloudflare location. Each seed has a revision, bumped by database triggers in the same transaction as the write, and the edge cache key includes it, so nothing needs purging. Seeds created before this release get their triggers on the first request after the migration (#1050).
- A public read answers `503 service-overloaded` with `Retry-After: 5` when D1 reports it is overloaded, instead of a `500` that looks like a bug (#1080). Writes keep their `500` path.
- `/admin/` is served by the Worker first, so the dashboard carries the security headers (#1077).
- Role lookups use one D1 round trip instead of two on every authorized request (#1076).

**MCP (`@beechcms/mcp`)**
- A plan from `beech_schema_plan` survives a restart of the MCP server. Plans are kept in `~/.beechcms/mcp-plans/`, one file per plan, single use, with a 10-minute lifetime and readable only by your user, and a plan is never applied to a different API than the one that produced it (#1025).

**Client (`@beechcms/client`)**
- Rich text rendering warns once per call on an unknown node and emits `thead` for tables (#1006).
- The docs state which query-builder and config errors throw and which come back as a `BeechResult` (#1008).

**Dashboard**
- The login form is translated in all five languages and the auth screens follow the design system (#1031).
- Button group corners line up, and the squircle control radius drops to 14 px.
- Icon-only buttons have an accessible name, and `aria-label` and `placeholder` go through `t()`: 13 new keys in English, Italian, Spanish, German and French, plus the pagination, breadcrumb, sidebar and rich text link and image labels.
- Secondary text and meaningful icons use solid colour tokens instead of alpha.
- In the activity feed, the target of a content entry links to its page, and the account menu shows the email only when it differs from the name.

### Measured

- **Public reads** (Cloudflare free plan, custom domain with the edge cache, about 1,000 rows): 10 visits/s held for 10 minutes with 0 failed of 24,000 requests and p95 90.7 ms. Errors start between 40 and 80 visits/s, where D1 sheds load (#430, #1081). Method and numbers in [`docs/testing.md`](https://github.com/fdemusso/BeechCMS/blob/devs/docs/testing.md).
- **Password hashing CPU**: `bcryptjs` at 10 rounds costs 80 to 240 ms of CPU per login on a deployed Worker, and the free plan's documented 10 ms cap was not enforced in those runs. Pure-JS Argon2id exceeded the CPU budget, so the algorithm and the cost factor stay as they are (#1069).

### Internal

- The Botanical Engine generates `rev_*` revision triggers beside the FTS ones, and `ensureRevisionTriggers` installs them on existing seeds (#1050).
- A k6 load suite with `pnpm beech test:perf` and a throwaway Worker for runs against the real platform (`tests/k6/cloud.mjs`) (#430).
- `test:diff` covers every vitest workspace and fails on an untracked source file (#1052).
- `apps/api` tests moved from the deprecated `@cloudflare/vitest-pool-workers` to `@cloudflare/vitest-plugin`, and the whole workspace runs on vitest 5 (#829).
- The unit tier of `apps/api` has a 30-second test timeout, like the flow tier. Tests that log in take about 100 ms alone but can pass the 5-second default when the whole suite runs in parallel, because of the bcrypt cost.
- `check-design-tokens` has three new error rules: an icon-only button without a name (D10), a string literal in `aria-label` or `placeholder` (D11), and opacity or alpha on text (D12). The dashboard has no violations.

## Bug fixes & hardening — 2026-11-25

Follow-up fixes and hardening across the Public API, client SDKs, forms, CLI, MCP, and dashboard.

### Breaking

- **Client**: removed the no-op `validate` option on `list()`, which previously did nothing (#1000).

### Fixed

**API & Public API**
- Public API now answers `404` consistently for private seeds and unpublished entries without leaking other seed slugs (#1015).
- Anonymous public add now defaults to `draft` (while respecting `defaultPublicStatus`), and secret-key writes skip `allowPublicPost` (#1022).
- Public edit leaves `status` unchanged unless the request explicitly sets it, preventing concurrent publishes from being overwritten (#1018).
- Content `PUT /api/content/:slug/:id` leaves `status` unchanged unless the body sends one, preventing concurrent publishes from being overwritten (#1049).
- Public `operation-not-allowed` `403` errors now name the seed flag to enable (#1007).
- Public reads send the same `Cache-Control` on cache miss and hit, with the 60s edge cache window documented (#1017).
- `beech db:migrate` / `bootstrap-d1` now tracks applied migrations in `d1_migrations` and applies pending migrations on an already-initialized local DB (#967).
- RBAC agent intent summaries now resolve and name the account, role, and scope instead of showing raw IDs, and `invitations.create` / `invitations.regenerate` are now `destructive` so OAuth callers require human approval in every environment (#979).

**Client & Search (`@beechcms/client`, `@beechcms/search-client`)**
- Non-JSON `2xx` responses now return an `invalid-response` problem instead of `{ data: null, error: null }` (#998).
- Schema drift check compares `X-Schema-Revision` against a `schemaFingerprint` passed in the client config instead of an empty stub (#999).
- `SearchClient` now sends the publishable key on index and embed requests and reports embed failures (#1009).

**Forms (`@beechcms/forms-react`)**
- Refreshes the single-use time-trap token after answered submits and before expiry (#1013).
- Maps per-field API validation errors onto the corresponding form fields (#1014).
- Replaces the hardcoded Italian loading text with translations and adds accessible draft-dismiss and error references (#1011).
- Keeps classified fields out of local `localStorage` drafts and expires saved drafts (#1010).

**MCP, CLI & Dashboard**
- MCP adds intent readback and `awaiting_result` resilience for clients without form elicitation (#1027).
- OAuth consent screen deduplicates access presets and groups domain permissions (#968).
- Seed builder preserves `defaultPublicStatus` when saving a seed (#1041).
- Quick-start and framework guides drop the reserved `slug` branch (#1023), and `npx` specs pin `@latest` to avoid stale cached versions (#1024).

## Publishable and secret keys — 2026-11-25

Two key roles replace the per-method keys of the Public API: a read-only **publishable** key that is safe in a browser, and a **secret** key for server code. Fixes #995, #996 and #997. Ships with `api`, `client`, `cli` and `cms`.

### Breaking

- **The Worker reads only `BEECH_PUBLISHABLE_KEY` and `BEECH_SECRET_KEY`.** The client takes `publishableKey` (browser) or `secretKey` (server), and passing `apiKey` throws. The browser client refuses `beech_sk_…` values.
- **Two new 403 problem types**: `public-api-secret-key-required` (a publishable key on a write) and `public-api-dev-secret-key` (`beech_sk_dev` while `ENV` is not `development`). The dev secret key is refused outside `ENV=development`.
- **New projects keep their secrets in `.dev.vars`**: `JWT_SECRET`, `BEECH_SECRET_KEY`, `PUBLIC_TIME_TRAP_SECRET` and `PRIVACY_MASTER_KEY`. `vars` in `wrangler.jsonc` holds only `ENV`, `CORS_ORIGINS`, `BEECH_PUBLISHABLE_KEY` and `APP_URL`.

### Upgrading from 0.10.x

1. Run the migration from the project root:

   ```bash
   npx beech keys:migrate
   ```

   It removes `PUBLIC_READ_API_KEY`, `PUBLIC_WRITE_API_KEY`, `JWT_SECRET` and `PUBLIC_TIME_TRAP_SECRET` from the `vars` of `wrangler.jsonc`, adds `BEECH_PUBLISHABLE_KEY` there, and writes `JWT_SECRET`, `BEECH_SECRET_KEY` and `PUBLIC_TIME_TRAP_SECRET` to `.dev.vars`.
2. **Treat the old values as compromised.** They are in the git history. The command writes fresh `JWT_SECRET` and `PUBLIC_TIME_TRAP_SECRET` values, so every session ends, and it never rewrites history.
3. **Production order:** run `npm run deploy` first (Cloudflare refuses a secret whose name is still a plain-text var, error 10053), then `npx wrangler secret put` for `JWT_SECRET`, `BEECH_SECRET_KEY` and `PUBLIC_TIME_TRAP_SECRET`. Never set a new `PRIVACY_MASTER_KEY`.
4. In client code, replace `apiKey` with `publishableKey` and `createBeechBrowserClient`, or with `secretKey` and `createBeechServerClient`, and rename the env vars as in the [client SDK reference](/reference/client-sdk#keys-and-roles).

### Fixed

- The first documented request no longer fails: local keys are fixed values (`beech_pk_dev`, `beech_sk_dev`) and the docs use them.
- One `createBeechServerClient` instance reads and writes.
- Public add and edit no longer answer 500 on seeds with relations.
- `beech setup:cloudflare` merges the R2 credentials into `.dev.vars` instead of overwriting it.
- `beech init` shows the publishable key and reports only whether the secret key is set, and it flags legacy names.

## First run in minutes — 2026-11-25

A new project now goes from nothing to a working admin in two commands, with no Docker and no Cloudflare account: `npx @beechcms/cms my-app`, then `npm run dev`. Fixes #1019, #1020 and #1021. Ships as a minor bump of `cms`, `cli` and `api`.

### Highlights

- **`npm run dev` applies the migrations.** It runs `wrangler d1 migrations apply --local` and then serves the API and dashboard on `http://localhost:8789`; the first admin is created at `/admin`. `beech onboard` is no longer needed.
- **Media uploads work locally.** With only the `MEDIA_BUCKET` binding (wrangler emulates R2), the dashboard falls back to uploading through the Worker. No S3 credentials, no MinIO.
- **The scaffolder installs the project's dependencies** (`--no-install` skips it).
- **A release smoke test.** `scripts/smoke-release.mjs` packs the packages, installs the scaffolder from its tarball, scaffolds a project, installs it with plain npm, type-checks the worker, runs `npm run dev`, creates the admin and uploads an image. It runs in the release pipeline (skip with `--skip-smoke`) and as a CI job; the whole path takes about a minute.

### Breaking

- **The `beech` bin moves from `@beechcms/cms` to `@beechcms/cli`.** Scaffolded projects now depend on `@beechcms/cli`. A project that lists `@beechcms/cms` only to get `beech` must depend on `@beechcms/cli` instead. `@beechcms/cms` keeps a single `cms` bin (`npx @beechcms/cms`); the `@beechcms/cms` and `beechcms` bin aliases are gone.
- **`beech onboard` is removed, and `beech init` no longer touches the database** (`--db`, `--db-name`, `--yes` are gone). Both applied an embedded copy of `0000_v040_base.sql` and never the later migrations. Use `npm run db:migrate:local` or `beech db:migrate`. `beech update` now runs `beech db:migrate` instead of `init --db`.
- **`beech seed:load`, `seed:create`, `validate` and `build` are removed.** They only printed a notice.
- **Monorepo-only commands leave the published CLI**: `dev`, `dev:stop`, `dev:reset`, `dev:tunnel`, `mailpit:clear`, `logs`, `test`, `lint`, `doctor` and `reset` need this repository (Docker stack, Turborepo, test tiers). They run through `pnpm beech` (`scripts/beech.mjs`); `npx beech dev` outside the repository now reports an unknown command.
- A scaffolded project's `deploy` script passes `--var ENV:production`, and `wrangler.jsonc` sets `ENV` to `development` locally. `ENV` decides dev-only behaviour (relaxed rate limits, reset links in responses), so a deploy must say it is production.

### Fixed

- `npx @beechcms/cms` aborted on a clean machine: the published manifest carried the monorepo's `postinstall` (`node scripts/check-docker.mjs`) without shipping the script, and the same hook ran again on the new project's `npm install` (#1019). `@beechcms/cms` is now published from a staging directory with a whitelisted manifest: no scripts, no devDependencies.
- The first `npm install` of a scaffolded project failed with `ERESOLVE`: the template pinned `@cloudflare/workers-types@^4` against the `wrangler@^4.100` the CLI installs (#1020). The template now takes `wrangler` and `workers-types` from the ranges the CLI and API are built against, and the `@beechcms/*` ranges from the versions being released.
- The scaffolded `tsconfig.json` pulled in `lib.dom`, which clashes with `workers-types`; it now sets `lib: ["ES2022"]`.
- `resolveDbName` stripped `//` inside JSON strings, so `"APP_URL": "http://localhost:5173"` broke the parse and the CLI silently fell back to `beech-db` (#1021). It now reads JSONC string-aware (comments and trailing commas), and throws when a config exists but names no D1 database. Only a missing config falls back to the default.
- On Windows, a project path past about 130 characters pushes wrangler's local D1 file over the 260 character limit and wrangler answers `internal error`. The scaffolder warns about long folders and `beech db:migrate` explains the failure.
- Storage messages: a `MEDIA_BUCKET` binding alone no longer logs a warning in development (it warns once in production, where uploads need S3 credentials), and the unconfigured-storage messages no longer point at the monorepo's MinIO stack.
- The dashboard setup checklist hinted `npx beech init --db --local` and `npx beech seed:load --local`; both are gone. The first now says `npm run db:migrate:local`, the second hint is dropped.

### Internal

- `bin/create.mjs` is split: the template builders live in `bin/template.mjs`, the dependency ranges in `scripts/lib/template-versions.mjs` (shipped as `bin/template-versions.json`). The root keeps `@beechcms/api`, `core` and `cli` as devDependencies so a release cascade republishes the scaffolder.
- The monorepo command tests moved to `scripts/dev-cli/__tests__/commands` and now run in CI (`pnpm test:dev-commands`); they were never wired in before. `docs-fact-check` covers both command tables.

## MCP 2.0 — 2026-11-23

`@beechcms/mcp@2.0.0` turns the MCP server from a set of schema tools into an **agent control plane**: an agent can see who it is and what it may do, search the whole operation catalog, and ask the owner to approve anything destructive or publishing, without ever approving for itself. Released with `core`, `api`, `cli`, `widget-sdk` and `cms` at `0.10.1`. Base: `@beechcms/mcp@1.2.0`. Two migrations (`0045`, `0046`).

### Highlights

- **Agent intents** — destructive requests, and publishes in production, made by an OAuth agent are no longer refused with `403 confirmation_required`. The API stores them as an intent (`agent_intents`, migration `0046`), answers `202`, and runs the stored request once the owner approves. Intents expire after 10 minutes.
- **New MCP tools** — `beech_whoami`, `beech_search`, `beech_intents` and `beech_confirm` sit next to the existing schema tools. `beech_confirm` shows one dialog built from the intents the server stored, so an agent cannot reword what the owner approves.
- **Script SDK and `beech run`** — a typed SDK over the operation catalog (`@beechcms/cli/sdk`) and a runner for scripts kept in the project.
- **Measured** — an eval harness runs eight tasks against `@beechcms/mcp@1.2.0` and the working tree: **v1 passes 2 of 8, v2 passes 8 of 8**.

### Breaking

- **OAuth scopes v2** (migration `0045`). Grants issued under the 1.x scopes are dropped once, so every MCP client signs in again after upgrading.
- Agent requests that used to receive `403 confirmation_required` now receive `202` with a pending intent. Clients must treat `202` as "waiting for the owner", not as success.
- `agent:approve` is held only by `beech-mcp`. Other OAuth clients, including the CLI, cannot approve intents.

### Added

**MCP** (`@beechcms/mcp`)
- `beech_whoami`: client, frozen scopes, environment policy and schema version, from the new `GET /api/agent/session`.
- `beech_search`: finds operations in the catalog by what they do.
- `beech_intents` and `beech_confirm`: list pending intents and ask the owner. Decline, cancel, an unsupported client or a failure never approve or reject, and return the dashboard link instead.
- Tool annotations, the real package version in the handshake, and a rewritten `SKILL.md` and README.

**API** (`@beechcms/api`)
- Intent gate after RBAC, with `POST /api/agent/intents/:id/approve` and reject; the stored request replays through the full middleware chain.
- Operation catalog and consent templates for the agent scopes.

**CLI** (`@beechcms/cli`)
- `@beechcms/cli/sdk`: `BeechSdk` covering 108 operations, checked against `OPERATION_CATALOG` in CI. Writes return a `WriteOutcome` (executed, pending intent or dry run). Helpers: `listAll`, `uploadFile`, `importFile`, `waitForImport`.
- `beech run <name|path>` runs `.beech/scripts/<name>.ts` and prints a versioned report (`--json`, `--out`, `--dry-run`, `--arg`).
- `beech agent setup` writes the `.mcp.json` entry, the agent skill, a scripts README and an example script. It is idempotent and never overwrites without `--force`.

**Dashboard**
- Pending agent actions section, an intent review dialog, and connected-apps and activity updates.

**Docs**
- MCP server reference rewritten, a local-agent guide, the confirm dialog `Decision` field, and `ifMatch` for `layout.update` / `layout.reset` (#976).

### Fixed

- `beech_confirm`: a `200` with an unreadable body on approve no longer aborts the loop and hides intents already executed. It is reported as an error item and the rest are still decided.
- Dashboard: a table wider than 2200px no longer stretches the app shell and leaves a gap on the left.
- Dashboard: one icon list for registry, validation and docs (#978, #980).

## 0.10 — 2026-11-23

Covers work on `devs` not yet on `master` (2026-11-04 → 2026-11-20, ~60 commits, 5 locale files, 2 migrations). Base: `core@0.9.9`, `api@0.9.11`, `dashboard@0.9.10`.

### Highlights

- **Dashboard UI/UX foundations** — a written design system contract with a token lint, a refreshed palette, an inset sidebar with icon rail, and a rebuilt Settings area and content type editor. Together they set the visual language the 1.0 UI will build on. Not every screen has been moved onto it yet (see [Known gaps](#known-gaps)).
- **Language support** — the dashboard now ships in five languages: English, Italian, **Spanish, German and French** (#963).
- **BeechPal** — command palette with content search, context actions, quick notes and pins.
- **Content type editor** — guided wizard and a redesigned Danger zone, moved to a dedicated Studio page.
- **Settings** — rebuilt from scratch with a searchable sidebar, semantic pages and an activity feed that reads as sentences.

### Languages

- New dashboard languages: **es, de, fr** next to **en** and **it** (`supportedLngs: en, it, es, de, fr`, fallback `en`).
- Keys standardized across the dashboard (#963). Locale files grew from 1,518 to 1,726 keys per language, and every locale has the same keys as `en`, plural forms aside (`es` and `fr` carry extra plural forms).
- Guard rails in tests: every locale must answer the same keys as `en.json`, every key named in source code must exist in `en.json` (no hardcoded-string fallback), interpolation syntax must match, key naming conventions are enforced.
- Translation glossary (`locales/glossary.json`) lists terms that must not be translated (Slug, Seed, Webhook, API, URL, ID, JSON, …) and a test checks they survive translation.
- Settings has a Language page; the language picker and timezone selector announce names correctly to assistive tech.

### Added

**Design system**
- Design system contract (`_config/design_system.html`) and a design-token lint, with rules for motion, chart palette and status tints.
- Applied across `apps/dashboard`: chart palette, coral signal colour, status tints, builder colours, softer light greys, grey active item, firmer input edge.
- `StatusBadge` used for recent content statuses.

**Navigation**
- Inset sidebar with icon rail, shared page layout and faster navigation (#943).
- Collapsible sidebar groups, pinned settings and a toggle with tooltip.
- Studio section between Main and Content.

**BeechPal command palette** (#961)
- Search, actions, notes and pins; new `users.ui_prefs` column (migration `0044`) holds per-user UI preferences, validated against `uiPreferencesSchema` from `@beechcms/core`.
- Single settings registry feeds both the settings dialog and the palette; the content type builder opens from Cmd-K (new / edit).

**Content type editor** (#949)
- Creation wizard (General → Fields → Dashboard) with starter templates, drafts that survive a reload and a live sidebar preview; fields are added by typing a name and picking a type, alias derived from the name.
- Danger zone for stored content types: Maintenance (search index rebuild, orphan columns) and Field operations (rename, change type, drop), with the impact stated up front and server refusals mirrored as disabled options with a reason. Deleting the whole content type is the footer's red button and asks for the slug.
- Field badges: required, localized (translation icon), privacy tier (globe = public).
- Moved out of Settings into a Studio page.

**Settings**
- Discord-style sidebar: families, search, bookmarks that stay unfolded until the parent is clicked again, log out; tabs merged into Preferences and Team.
- My account, Site and Users & roles rebuilt as sections and rows; order Users → Roles → Invitations; Appearance, Language, Notifications, Connected apps and Storage in the same style.
- Photo circle doubles as the change button with a remove back to initials; password fields get the login eye and strength bar.
- Sessions and activity lists scroll after 3 / 5 rows; revoke shows on hover; lists scroll in `ScrollArea` past five rows.
- Dialog fades in over 220 ms and out 20% quicker.

**Activity log**
- Wider action/entity vocabulary and a `logActivity` helper that records request origin; index on entity (migration `0043`).
- Recorded: sign-ins (IP and place), account and settings changes, people, roles, invitations, connected apps, layout, views and automations; trash, purge, restore, publish, discard, import and media deletes are distinct events.
- Recent activity reads as sentences for every kind of event; the dashboard feed only shows content, media and schema work.

**Content views**
- Table: grouped table scrolls inside with sticky headers, groups animated and persisted; redesigned Layout & style settings; column-header context menu; long cells grow to a cap then wrap, with a themed horizontal scroll.
- Kanban: tinted columns, dynamic card height, card display options.
- Relation labels resolved in gallery and kanban card titles.

**Other**
- Demo data: entry timestamps spread over the last week, brand palette for option colours.
- `ContentRepository.exists()`, used by `draftGuard` (#861).
- Docs: BeechPal sprint documents, activity events, settings history, `limitBytes`; contributing guide updated.

### Changed

- **Removed LaTeX/KaTeX formula support** from the rich text editor (#813).
- System seeds (`import_jobs`) are hidden from `GET /api/seeds` and the Content Types page; the seeds router refuses mutation of system seeds by slug (#947).
- Content type dialog: sliding tab underline, directional content animation, 220 ms fade in / 176 ms out; outside click asks before discarding unsaved edits while the close button closes deliberately.
- Charts redraw once after a resize instead of every frame.
- Editor toolbar: one icon family, steady buttons, keycap tooltips; platform-aware shortcut hint (⌘ on macOS, Ctrl elsewhere) and squared `Kbd` keys.
- `core`: `resolveCandidateIds` returns branches with ids (#946).
- Tooling: `pnpm type-check` exits 0 and the husky pre-push type check is workspace-wide (#944, #948, #951); blocking type-check of every package including tests in CI; `fast-uri` 3.1.9.

### Fixed

- Orphan columns: the `<alias>_bidx` blind-index column of a confidential field was reported as orphan and could be dropped from the Danger zone.
- Entry editor: layout ghosts match the real controls; tag remove overlay sized to the chip; the dialog toolbar stays out of the animated wrapper.
- Recent content widget: unused import dropped, statuses use `StatusBadge`.
- Settings: `pnpm type-check` regression, activity endpoint now sends `entity_id`, Users & roles keep their column headers, timezone selector scrolls with `ScrollArea`, password eye swaps instantly.

### Accessibility

- Content type dialog: tabs, lists and footers use native elements and Radix primitives; labels and hints bound to controls; manifest-owned seeds inert instead of only click-proof; field type picker is a `ToggleGroup` with arrow-key navigation.
- Settings: semantic, autofill-friendly My account markup.

### Known gaps

Not yet on the new design language or not finished. Planned before 1.0:

- **Placeholder pages**: Analytics, Scheduled and Create new render a static "this page will…" box with an untranslated English description (`pages/analytics.tsx`, `pages/scheduled.tsx`, `pages/create-new.tsx`).
- **Auth and onboarding** (login, setup, forgot / reset password, accept invite): only small edits so far (~50 lines changed in total), not yet rebuilt in the new style.
- **Rich text editor**: toolbar polish only (icons, tooltips); no redesign.
- **Import / export, drafts, bulk edit**: light touches only (~100 lines changed in total).
