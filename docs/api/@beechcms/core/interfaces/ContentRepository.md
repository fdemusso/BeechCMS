[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / ContentRepository

# Interface: ContentRepository

Interface defining the standard operations for content persistence.
This is platform-agnostic and should be implemented for specific databases (e.g., D1).

## Methods

### bulkPurge()

> **bulkPurge**(`seed`, `ids`, `options?`): `Promise`&lt;[`BulkDeleteResult`](BulkDeleteResult.md) & `object`&gt;

`purge` applied per id. Returns the purged rows so the caller can collect R2 media keys.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### ids

`string`[]

##### options?

[`RepositoryOptions`](RepositoryOptions.md)

#### Returns

`Promise`&lt;[`BulkDeleteResult`](BulkDeleteResult.md) & `object`&gt;

***

### bulkRestore()

> **bulkRestore**(`seed`, `ids`, `options?`): `Promise`&lt;[`BulkDeleteResult`](BulkDeleteResult.md)&gt;

`restore` applied per id. Never partially fails the batch: each id reports its own outcome.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### ids

`string`[]

##### options?

[`RepositoryOptions`](RepositoryOptions.md)

#### Returns

`Promise`&lt;[`BulkDeleteResult`](BulkDeleteResult.md)&gt;

***

### bulkUpdate()

> **bulkUpdate**(`seed`, `ids`, `fields`): `Promise`&lt;\{ `failed`: `object`[]; `updated`: `number`; \}&gt;

Apply the same field update to many entries. Returns per-id outcome.
Caller is responsible for validation; this method assumes the payload is
already shape-checked against the seed.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### ids

`string`[]

##### fields

`Record`&lt;`string`, [`BulkFieldUpdate`](../type-aliases/BulkFieldUpdate.md)&gt;

#### Returns

`Promise`&lt;\{ `failed`: `object`[]; `updated`: `number`; \}&gt;

***

### create()

> **create**(`seed`, `id`, `slug`, `status`, `data`, `options?`): `Promise`&lt;`void`&gt;

Creates a new content entry in the live table.
Throws SlugConflictError if the slug is already taken.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### slug

`string`

##### status

`string`

##### data

`Record`&lt;`string`, `any`&gt;

##### options?

[`RepositoryOptions`](RepositoryOptions.md)

#### Returns

`Promise`&lt;`void`&gt;

***

### deleteDraft()

> **deleteDraft**(`seed`, `entryId`): `Promise`&lt;`boolean`&gt;

Discards the pending draft. Never touches the live entry.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

`false` when the entry has no pending draft.

***

### exists()

> **exists**(`seed`, `id`, `options?`): `Promise`&lt;`boolean`&gt;

Cheap existence probe by id: no row is loaded or decrypted.
Same `trashed` visibility as [ContentRepository.findById](#findbyid).

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### options?

###### trashed?

[`TrashedMode`](../type-aliases/TrashedMode.md)

#### Returns

`Promise`&lt;`boolean`&gt;

***

### existsSlug()

> **existsSlug**(`seed`, `slug`, `excludeId?`): `Promise`&lt;`boolean`&gt;

Checks if a slug is already taken by another entry.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### slug

`string`

##### excludeId?

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### findById()

> **findById**(`seed`, `id`, `options?`): `Promise`&lt;`Record`&lt;`string`, `any`&gt;&gt;

Finds a single entry by its unique ID.
Trashed rows are invisible unless `options.trashed` says otherwise.
Throws EntryNotFoundError if not found.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### options?

###### trashed?

[`TrashedMode`](../type-aliases/TrashedMode.md)

#### Returns

`Promise`&lt;`Record`&lt;`string`, `any`&gt;&gt;

***

### findBySlug()

> **findBySlug**(`seed`, `slug`): `Promise`&lt;`Record`&lt;`string`, `any`&gt;&gt;

Finds a single entry by its unique slug.
Throws EntryNotFoundError if not found.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### slug

`string`

#### Returns

`Promise`&lt;`Record`&lt;`string`, `any`&gt;&gt;

***

### findExpiredByRetention()

> **findExpiredByRetention**(`seed`, `retentionDays`, `now`, `limit`): `Promise`&lt;`string`[]&gt;

Pure query, no side effects: ids of trashed entries whose retention window has elapsed
(`deleted_at + retentionDays * 86400 <= now`), oldest deletion first, at most `limit`.
Entries `purge` would refuse with `EntryReferencedError` are left out, so they use up no limit.
`retentionDays` is the EFFECTIVE value (`resolveRetentionDays`); `0` = never purge → [] without querying.
`now` is unix seconds supplied by the caller's `IClock`; never read the clock here.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### retentionDays

`number`

##### now

`number`

##### limit

`number`

#### Returns

`Promise`&lt;`string`[]&gt;

***

### findMany()

> **findMany**(`seed`, `options`): `Promise`&lt;\{ `items`: `Record`&lt;`string`, `any`&gt;[]; `total`: `number`; \}&gt;

Retrieves a paginated and filtered list of entries.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### options

[`SelectOptions`](SelectOptions.md)

#### Returns

`Promise`&lt;\{ `items`: `Record`&lt;`string`, `any`&gt;[]; `total`: `number`; \}&gt;

***

### findParentIdsByRelation()

> **findParentIdsByRelation**(`seed`, `branchAlias`, `targetIds`, `limit`): `Promise`&lt;`string`[]&gt;

Resolves the parent entry ids that reference any of `targetIds` through a MULTI relation
branch (junction table). Single-value relations need no lookup — their target id lives in a
column on the parent row and is filterable directly.

Returns at most `limit` distinct parent ids, in no guaranteed order. Callers that must
distinguish "complete" from "truncated" pass `limit = cap + 1` and compare the length.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### branchAlias

`string`

##### targetIds

`string`[]

##### limit

`number`

#### Returns

`Promise`&lt;`string`[]&gt;

#### Throws

RepositoryError if `branchAlias` is not a `multiple: true` relation branch of `seed`.

***

### findPendingDrafts()

> **findPendingDrafts**(`seeds`): `Promise`&lt;[`DraftSummary`](DraftSummary.md)[]&gt;

Aggregates pending drafts across every draft-enabled seed in a single round-trip.
Exists so the unified /drafts view never issues one query per seed.

#### Parameters

##### seeds

[`Seed`](Seed.md)[]

The draft-enabled seeds to scan (caller passes seedRegistry.draftEnabled()).

#### Returns

`Promise`&lt;[`DraftSummary`](DraftSummary.md)[]&gt;

Drafts newest-first; empty array when no seeds or no drafts.

***

### getDraft()

> **getDraft**(`seed`, `entryId`): `Promise`&lt;`Record`&lt;`string`, `any`&gt; \| `null`&gt;

Retrieves the pending draft for a given entry.
Returns null if no draft exists.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

#### Returns

`Promise`&lt;`Record`&lt;`string`, `any`&gt; \| `null`&gt;

***

### getEntryVersion()

> **getEntryVersion**(`seed`, `id`): `Promise`&lt;`number` \| `null`&gt;

`updated_at` of an entry, in the Trash or not. Null when it does not exist.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

#### Returns

`Promise`&lt;`number` \| `null`&gt;

***

### getFacets()

> **getFacets**(`seed`): `Promise`&lt;\{ `statuses`: `Record`&lt;`string`, `number`&gt;; `tagsByColumn`: `Record`&lt;`string`, `string`[]&gt;; \}&gt;

Computes facets (status counts and distinct tags) for a content type.

#### Parameters

##### seed

[`Seed`](Seed.md)

#### Returns

`Promise`&lt;\{ `statuses`: `Record`&lt;`string`, `number`&gt;; `tagsByColumn`: `Record`&lt;`string`, `string`[]&gt;; \}&gt;

***

### getPublishVersion()

> **getPublishVersion**(`seed`, `entryId`): `Promise`&lt;`number` \| `null`&gt;

The version `publishDraft` checks: `updated_at` of the pending draft, else of the entry. Starting a draft always
changes it. Null when the entry does not exist.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

#### Returns

`Promise`&lt;`number` \| `null`&gt;

***

### getVersionedDraft()

> **getVersionedDraft**(`seed`, `entryId`): `Promise`&lt;[`VersionedDraft`](VersionedDraft.md) \| `null`&gt;

`getDraft` with the version of the row the data came from, for callers that save on top of it.
Returns null if no draft exists (or drafts are disallowed for the seed).

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

#### Returns

`Promise`&lt;[`VersionedDraft`](VersionedDraft.md) \| `null`&gt;

***

### hasDraft()

> **hasDraft**(`seed`, `entryId`): `Promise`&lt;`boolean`&gt;

Checks if an entry has a pending draft.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### mutateField()

> **mutateField**(`seed`, `id`, `fieldName`, `operation`, `options?`): `Promise`&lt;\{ `newValue`: `number`; \}&gt;

Atomically increments/decrements a numeric field with optional min/max guards.
Bypasses document-level lifecycle hooks — it's a single UPDATE statement,
used to prevent race conditions on counters (stock, balances).
Throws RepositoryError if `fieldName` is not a numeric branch of `seed`, or
if the guard conditions fail / the row does not exist.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### fieldName

`string`

##### operation

###### type

`"increment"` \| `"decrement"`

###### value

`number`

##### options?

###### max?

`number`

###### min?

`number`

#### Returns

`Promise`&lt;\{ `newValue`: `number`; \}&gt;

***

### publishDraft()

> **publishDraft**(`seed`, `entryId`, `options?`): `Promise`&lt;`void`&gt;

Atomic promotion of a draft to the live table.
Must use a transaction (db.batch) to update live and delete draft.
Must call `options.check` with the values it is about to publish, before writing anything.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

##### options?

[`PublishDraftOptions`](PublishDraftOptions.md)

#### Returns

`Promise`&lt;`void`&gt;

#### Throws

DraftSaveConflictError if the draft was saved, started or discarded since it was read.

#### Throws

EntryConflictError if the entry itself is the draft and was written since it was read.

***

### purge()

> **purge**(`seed`, `id`, `options?`): `Promise`&lt;[`PurgeResult`](PurgeResult.md)&gt;

Irreversible erasure: runs `beforeDelete`, reads the row, deletes it (junction and
`_drafts` rows follow via ON DELETE CASCADE), appends the ledger event, runs `afterDelete`.
Only erases a trashed row unless `PurgeOptions.trashed` is `'any'`.
R2 media deletion is NOT performed here — the caller owns it (VSA: no external I/O in the
repository beyond the ledger port).

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### options?

[`PurgeOptions`](PurgeOptions.md)

#### Returns

`Promise`&lt;[`PurgeResult`](PurgeResult.md)&gt;

#### Throws

EntryNotFoundError if no row matching the `PurgeOptions.trashed` mode with `id` exists.

#### Throws

EntryConflictError if `options.ifMatch` is set and is not the entry's `updated_at`.

#### Throws

EntryReferencedError if the schema would refuse the delete because of rows that point
to the entry, trashed ones included.

***

### restore()

> **restore**(`seed`, `id`, `options?`): `Promise`&lt;\{ `row`: `Record`&lt;`string`, `any`&gt;; \}&gt;

Clears `deleted_at` and restores `fromTrashedSlug(slug)`. When that slug was taken by a live
entry in the meantime the UNIQUE constraint rejects the update; the implementation catches it
and falls back to `<original>-restored-<id8>` rather than failing the operation (feature brief §4).

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### options?

[`RepositoryOptions`](RepositoryOptions.md)

#### Returns

`Promise`&lt;\{ `row`: `Record`&lt;`string`, `any`&gt;; \}&gt;

The restored row, carrying the slug it actually ended up with.

#### Throws

EntryNotFoundError if no TRASHED row with `id` exists.

***

### runBatch()

> **runBatch**(`operations`): `Promise`&lt;`void`&gt;

Executes a list of write operations atomically via a single `db.batch`.
Document-level lifecycle hooks do NOT run for operations inside this call.

#### Parameters

##### operations

[`BatchWrite`](../type-aliases/BatchWrite.md)[]

#### Returns

`Promise`&lt;`void`&gt;

***

### saveDraft()

> **saveDraft**(`seed`, `entryId`, `data`, `options?`): `Promise`&lt;`number`&gt;

Saves or updates a pending draft in the mirror table and returns the version it now has.
Throws DraftSaveConflictError, writing nothing, when a condition of `options` does not hold.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryId

`string`

##### data

`Record`&lt;`string`, `any`&gt;

##### options?

[`SaveDraftOptions`](SaveDraftOptions.md)

#### Returns

`Promise`&lt;`number`&gt;

***

### softDelete()

> **softDelete**(`seed`, `id`, `options?`): `Promise`&lt;\{ `row`: `Record`&lt;`string`, `any`&gt;; \}&gt;

Reversible delete: stamps `deleted_at` and returns the row as it was.
Stamps `deleted_at` from the repository's `IClock` and renames the slug with `toTrashedSlug`.
Runs `beforeDelete`/`afterDelete`.
Leaves junction rows, `_drafts` rows and R2 media untouched — a trashed entry must be
restorable whole.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### options?

[`RepositoryOptions`](RepositoryOptions.md)

#### Returns

`Promise`&lt;\{ `row`: `Record`&lt;`string`, `any`&gt;; \}&gt;

#### Throws

EntryNotFoundError if no live row with `id` exists.

***

### update()

> **update**(`seed`, `id`, `data`, `status?`, `options?`): `Promise`&lt;`void`&gt;

Partially updates an existing entry in the live table.
Throws EntryNotFoundError if the ID does not exist.
Throws EntryConflictError if `options.ifMatch` is set and no longer matches the live row's `updated_at`.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### data

`Record`&lt;`string`, `any`&gt;

##### status?

`string`

##### options?

[`RepositoryOptions`](RepositoryOptions.md)

#### Returns

`Promise`&lt;`void`&gt;

***

### updateWithKanbanPosition()

> **updateWithKanbanPosition**(`seed`, `id`, `patch`, `position`, `axisBranchId`, `ctx`): `Promise`&lt;\{ `success`: `boolean`; \}&gt;

Atomically applies an axis-value patch AND a kanban_positions upsert in one DB batch (KB-S04e).
`patch` is null for same-column reorders (position only).

#### Parameters

##### seed

[`Seed`](Seed.md)

##### id

`string`

##### patch

`Record`&lt;`string`, `unknown`&gt; \| `null`

##### position

`string`

##### axisBranchId

`string`

##### ctx

###### actor

`string`

###### ifMatch?

`number`

Optimistic concurrency guard for the axis-value patch: the `updated_at`
  the caller last read. When set and `patch` is non-null, the write only applies if the live
  row's `updated_at` still matches; otherwise throws [EntryConflictError](../classes/EntryConflictError.md). Ignored when
  `patch` is null, since a position-only reorder does not read-modify-write column data.

#### Returns

`Promise`&lt;\{ `success`: `boolean`; \}&gt;

#### Throws

EntryConflictError if `ctx.ifMatch` is set, `patch` is non-null, and the live row's
  `updated_at` no longer matches it.
