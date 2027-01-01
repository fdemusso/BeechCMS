---
title: Drafts and Trash API
description: Routes that save, publish and discard drafts, and that list, restore and purge trashed entries.
type: reference
---

# Drafts and Trash API

These routes hold the unpublished changes of an entry and the entries you deleted.

They need `Authorization: Bearer <access_token>`, and errors are [problem details](/reference/error-model). Each permission is checked on the Seed's scope, see [Roles and permissions](/manage/roles-permissions).

## Drafts {#drafts}

A draft is a saved set of changes that does not touch the live entry until you publish it. The Seed needs `allowDrafts: true`.

Every per-entry draft route can answer:

| Status | `type` | When |
| --- | --- | --- |
| `404` | `content-seed-not-found`, `content-not-found` | Unknown Seed or entry |
| `405` | `draft-not-allowed` | The Seed does not allow drafts |

### List drafts

`GET /api/content/drafts`

Any signed-in user. The list covers the draft-enabled Seeds you can read, newest first. It includes entries whose status is `draft` and that have no saved changes.

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "seedSlug": "posts",
    "seedLabel": "Post",
    "title": "Hello World",
    "updatedAt": 1713605000,
    "lastModifiedBy": { "name": "Ada", "email": "ada@example.com" },
    "hasPendingChanges": true
  }
]
```

`title` is the entry id when the title field is concealed. `lastModifiedBy.name` can be `null`.

### Save a draft

`PUT /api/content/:seed/:id/draft`

Permission: `content:update`. The body holds field values by alias. `slug`, `status` and `updated_at` are not stored in the draft. Fields you send are added to the changes already saved. Required fields are not enforced until the draft is published.

```json
{ "title": "New title" }
```

Response `200`: `{ "success": true, "updated_at": 1713605000 }`. `updated_at` is the version of the draft after this save, and it grows on every save.

To avoid overwriting a concurrent save, send one of these:

| You read | Send |
| --- | --- |
| A draft | `If-Match` with its `updated_at`, or `updated_at` in the body |
| No draft (`404 draft-not-found`) | `If-None-Match: *` |

A version also fails when the draft was published or discarded in the meantime. Without either one, the save is added to whatever draft exists. The exception is a `localized` field: if another save lands while yours is merging translations, the answer is `409`.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-json`, `content-validation-failed` | Invalid input |
| `409` | `draft-save-conflict` | The version you sent is stale, or you sent `If-None-Match: *` and a draft exists. Read the draft again |
| `422` | `content-sensitive-field-edit` | The body writes a field with `privacy: 'hash'` |
| `422` | `content-dangerous-content` | Dangerous markup |

### Get a draft

`GET /api/content/:seed/:id/draft`

Permission: `content:read`. Response `200`: `{ "data": { "title": "New title" }, "updated_at": 1713605000 }`, with field visibility applied to `data`. An entry without saved changes answers `404 draft-not-found`.

### Publish a draft

`POST /api/content/:seed/:id/draft/publish`

Permission: `content:update`. Applies the saved changes to the live entry, sets it to published and removes the draft. An entry with status `draft` and no saved changes is set to published. The `update` automations run. Response `200`: `{ "success": true }`.

The first publication checks the fields with `requiredOnCreate`. For an entry that is already published, the check covers the fields with `requiredOnUpdate`, and the draft cannot empty a field with `requiredOnCreate`.

To publish only the version you read, send `If-Match` with the `updated_at` of the draft, or of the entry when it has no saved changes. Without the header, a write that lands while the draft is being published still answers `409`.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-validation-failed` | A required field would be empty. `errors` names each one, for example `cover.alt`. The draft is kept |
| `404` | `draft-not-found` | There is nothing to publish |
| `409` | `draft-save-conflict` | The draft was saved or started after you read it. Nothing is written |
| `409` | `content-update-conflict` | The entry has no saved changes and was modified after you read it. Nothing is written |
| `409` | `draft-publish-conflict` | The live entry changed after the draft was created. Nothing is written: discard the draft and edit the current version |
| `409` | `content-unique-conflict` | A unique value is taken |
| `422` | `relation-target-not-found` | A related entry is gone or in the Trash |

### Discard a draft

`DELETE /api/content/:seed/:id/draft`

Permission: `content:update`. Removes the saved changes. Response `200`: `{ "success": true }`.

When the entry was never published and has no saved changes, discarding it is a deletion: it needs `content:delete`, otherwise the answer is `403`, and the entry goes to the Trash.

## Trash {#trash}

[Deleting an entry](/reference/internal-content#delete-entry) moves it to the Trash. Trashed entries are excluded from every other read, including the [Public API](/reference/public-api) and relation expansion. An unknown Seed answers `404 content-seed-not-found` on all these routes. See [Trash](/features/trash) for the feature.

### List trash {#list-trash}

`GET /api/content/:seed/trash`

Permission: `content:read`.

| Parameter | Default | Description |
| --- | --- | --- |
| `page` | `1` | Page number |
| `limit` | `25` | Page size, at most 100 |

The newest deletion comes first. Search, sort and filters are not available.

```json
{
  "items": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "slug": "hello-world_old_1713686400000",
      "status": "published",
      "created_at": 1713600000,
      "updated_at": 1713600000,
      "deleted_at": 1713686400,
      "data": { "title": "Hello World" }
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 25,
  "retentionDays": 30
}
```

`retentionDays` is the Seed's retention, or else the site setting. `0` means entries are never purged automatically.

The automatic purge runs from the Worker's `scheduled` handler. It needs [`createBeechWorker` and a cron trigger](/reference/app-config). It skips entries that other entries [still hold](#referenced-entries), so they stay in the Trash after their retention ends.

### Referenced entries

The database does not erase an entry while another one points at it through a [`RESTRICT` relation](/features/backrefs#what-ondelete-does), the default for a required one. Entries in the Trash count too. The same applies when a `CASCADE` relation would remove an entry that is held in this way.

[`?purge=true`](/reference/internal-content#delete-entry) then answers `409 relation-in-use`, with one item in `errors` for each relation. Its `references` object counts the `active` and the `trashed` entries. Point the referencing entries to another record, or delete them permanently, and purge again.

### Restore an entry

`POST /api/content/:seed/:id/restore`

Permission: `content:update`. The `update` automations run.

```json
{ "success": true, "slug": "hello-world" }
```

If a live entry took the slug in the meantime, the restored entry is renamed `<slug>-restored-<first 8 characters of the id>`. Read `slug` from the response.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `content-not-found` | No trashed entry has this id |
| `409` | `content-unique-conflict` | A live entry holds one of its unique values |

### Restore or purge many entries

`POST /api/content/:seed/trash/bulk-restore`, permission `content:update`

`POST /api/content/:seed/trash/bulk-purge`, permission `content:delete`

Both take `{ "ids": [...] }` with up to 500 ids. A purge is irreversible and removes what [`?purge=true`](/reference/internal-content#delete-entry) removes.

```json
{
  "succeeded": ["550e8400-e29b-41d4-a716-446655440000"],
  "failed": [
    {
      "id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      "problem": { "status": 404, "type": "content-not-found", "detail": "not-found" }
    }
  ]
}
```

A failed id does not fail the request. Its `problem.type` is `content-not-found`, `bulk-restore-error`, `bulk-purge-error`, on restore `content-unique-conflict` or, on purge, `relation-in-use` for a [referenced entry](#referenced-entries).

| Status | `type` | When |
| --- | --- | --- |
| `400` | `content-invalid-json` | The body is not JSON |
| `400` | `bulk-invalid-ids` | `ids` is not a non-empty list of strings |
| `400` | `bulk-size-exceeded` | More than 500 ids |

### Reconcile purges

`POST /api/content/:seed/trash/reconcile`

Permission: `content:delete`. Purges again any entry that the deletion log records as erased but that is in the database, for example after you restore a database backup. The Dashboard has no control for it.

| Parameter | Default | Description |
| --- | --- | --- |
| `limit` | `100` | Log events to read, at most 500 |
| `cursor` | | `nextCursor` of the previous response |

```json
{
  "scanned": 100,
  "repurged": ["550e8400-e29b-41d4-a716-446655440000"],
  "blocked": [
    { "id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8", "references": [{ "field": "tickets.customer", "total": 2 }] }
  ],
  "nextCursor": "..."
}
```

`blocked` lists the recorded entries that are still [referenced](#referenced-entries). They stay in the database: free them and call reconcile again. `nextCursor` is absent on the last page.
