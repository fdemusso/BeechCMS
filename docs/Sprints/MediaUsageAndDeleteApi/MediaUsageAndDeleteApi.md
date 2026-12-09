# Sprint Plan: MediaUsageAndDeleteApi (ROADMAP entry 4)

Feature brief: `stages/00_ideation/output/feature_brief.md` (rules 5, 6, 8, 10, 11, 13; §4 "Usage and 'used by'",
"Deletion", "Listing, search and scale", "Observability and agents", "Quality").
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 4. Entries 1–3 (`MediaUsageDetection`
`06b5e4e6`, `MediaPermissions` `3e35e45b`, `MediaFoldersApi` `ca33c9ba`) have shipped and are archived in
`docs/Sprints/`. The decisions this plan takes are added to the ROADMAP under "Decisions recorded at planning time".

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` (34 997 nodes, 51 483 edges, 3 282 communities) before any query.

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `resolveEffectivePermissions()` | `apps/api/src/shared/rbac/effective-permissions.ts:L27` | degree 41 | The deletion path resolves `media:delete_any` and the "used by" read filter (`content:read` per seed) through it. Not modified. |
| `deleteR2Objects()` | `apps/api/src/shared/storage/upload.ts:L41` | `affected --depth 2`: 27 nodes (content delete, bulk purge, retention sweep, seed purge, settings, upload, their tests, factory, routes) | It gains a non-throwing sibling that reports the outcome of each file. Its own behaviour, signature and error messages must not change, because every purge path depends on them. |
| `D1MediaUsageRepository` | `apps/api/src/shared/db/repositories/d1-media-usage.repository.ts:L32` | degree 16 (repository middleware, `index.ts`, 5 purge integration tests, its unit test) | Gains `readEntryTitles`. Its constructor is unchanged, so the five tests that construct it directly are unaffected. |
| `withoutReferencedMedia()` | `apps/api/src/shared/storage/referenced-media.ts:L12` | degree 10. `affected`: content delete, bulk purge, retention sweep, seed purge | This is the precedent for a shared media decision in `shared/storage/`. The new deletion path goes there too. Not modified. |
| `mediaLibraryApp` | `apps/api/src/features/media-library/index.ts:L33` | `path mediaLibraryApp → uploadRoutes`: 2 hops, only through `routes.ts` | Gains two routes. The two slices meet only in the composition root, so there is no cross-slice import. |

**b) Architectural boundaries affected**

- `@beechcms/core` (pure, zero I/O):
  - `media/media-usage.repository.ts`: `IMediaUsageRepository` gains `readEntryTitles`;
  - new `media/media-usage.ts`: "used by" wire shapes, delete wire shapes, `MEDIA_USAGE_TOKEN_PATTERN`, `mediaUsageToken()`;
  - `media/media-library.ts`: four error codes, `usageCount` on `MediaLibraryFile`, the `unused` list flag, `deleteMediaFilesInputSchema`;
  - `media/media-library.repository.ts`: `excludeKeys` on `MediaLibraryQuery`, plus `getFiles` and `summarizeFiles`;
  - `operations/catalog.ts`: two `agent` entries.
- `apps/api` (shared infrastructure, no slice owns it):
  - `shared/storage/upload.ts`: `deleteMediaObjects` (outcome per file). `deleteR2Objects` is re-expressed on top of it.
  - new `shared/storage/media-usage-report.ts`: builds "used by" from the index, filtered by what the actor may read.
  - new `shared/storage/media-deletion.ts`: the one deletion path (validation, ownership, fresh usage, acknowledgement, deletion).
  - `shared/db/repositories/d1-media-usage.repository.ts` and `cached-media-usage.repository.ts`: `readEntryTitles`.
  - `shared/db/repositories/media-library.repository.d1.ts`: `excludeKeys`, `getFiles`, `summarizeFiles`.
  - `middleware/permission.middleware.ts`: two rows.
- `apps/api` slices:
  - `features/media-library`: two routes, `usageCount` and `unused` in the listing;
  - `features/upload`: `DELETE /api/upload/:key` delegates;
  - `features/settings`: `POST /storage/orphans/delete` delegates.
  - No slice imports another.
- `packages/cli`: two SDK methods. `packages/testing`: media reference helpers.
- `apps/dashboard`: **untouched** (rollout invariant, ROADMAP header).

**c) `graphify affected` impact analysis**

- `affected "deleteR2Objects()" --depth 2` → `content/handlers/delete.ts` (`deleteHandler`), `content/handlers/trash.ts`
  (`bulkPurgeHandler`), `content/jobs/retention-sweep.ts` (`runRetentionSweep`), `seeds/seeds.helpers.ts`,
  `settings/settings.handler.ts`, `upload/index.ts`, `shared/storage/upload.test.ts`, `content-media-purge` and
  `trash-retention` integration tests, `seeds.destructive.ts`, `seeds.mcp.ts`, `setup/index.ts`, `factory.ts`,
  `routes.ts`.
  - **Breaking-change guard:** `deleteR2Objects` keeps its signature and still throws with today's messages, so every
    purge caller and the `upload.test.ts` assertions on those messages stay valid.
  - Only the settings and upload handlers move off it, onto the deletion path.
- `affected "withoutReferencedMedia()" --depth 2` → the four purge paths plus their tests. Not modified.
- `affected "IMediaUsageRepository"` / `affected "IMediaLibraryRepository"` → no nodes, because the graph has no
  type-import edges. A grep shows the real consumers:
  - Every caller takes `Pick<IMediaUsageRepository, 'scan'>` (`retention-sweep.ts:L27`, `seed-media-purge.ts:L27`,
    `referenced-media.ts:L14`), so a new method cannot break them.
  - The implementers are `D1MediaUsageRepository` and `CachedMediaUsageRepository`.
  - One test double must learn the method: `cached-media-usage.repository.test.ts` passes `{ scan }` as the inner
    repository.
  - `IMediaLibraryRepository` has one implementer (`D1MediaLibraryRepository`) and one consumer slice.
  - `listFilesHandler` is the only `listFiles` caller and must now pass `excludeKeys`.
- `path "mediaLibraryApp" "uploadRoutes"` → only via `routes.ts`, so there is no slice-to-slice edge.

### VETO Audit

- **YAGNI:**
  - Two routes: `GET /files/:key/usage` and `POST /files/delete`. One delete route serves single and bulk, because
    the brief demands one path with one set of checks.
  - Usage acknowledgement is a stateless hash. There is no table, no TTL and no server state.
  - The unused filter reuses the existing keyset listing with one extra condition, not a second listing.
  - No reference table: usage stays a scan (ROADMAP decision, Sprint 1).
  - No new permission, no new OAuth scope, no migration.
- **Botanical invariant:**
  - Entry titles are read by `D1MediaUsageRepository.readEntryTitles`, which addresses columns only through the seed
    definition (`seed.displayNameAlias`, resolved to its branch). It decrypts through `IPrivacyService` exactly as
    `scan` does.
  - No handler touches D1. The deletion path uses only repositories and the bucket.
  - No hardcoded field name: titles come from `displayNameAlias`, field labels from the branch definitions.
- **VSA:**
  - Three surfaces consume the deletion path: the library slice, the upload slice and the settings slice. Under
    `ponytail_arch.md` rule 3 it therefore lives in `apps/api/src/shared/storage/`, next to `referenced-media.ts`,
    which is the precedent.
  - The usage report is consumed by the library slice and by the deletion path, so it is shared too.
  - Zero imports between `features/*`. Tests reach other slices over HTTP only.
- **Cloudflare purity:**
  - D1 + R2 only. Bulk lookups bind one JSON text parameter through `json_each`, the pattern
    `media-library.repository.d1.ts:L209` already uses.
  - No background job: deletion is synchronous, bounded by `MEDIA_BULK_LIMIT` (50).
- **Outcome:** no violation. Plan approved as below. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprint 1 built one usage index. Sprints 2 and 3 gave media its permissions and its library API. Two gaps remain before
any dashboard can show the library safely:

1. **Nobody can ask "where is this file used".** The index exists, but it never leaves the server. The library page
   (Sprint 5), its detail panel and cleanup surfaces (Sprint 6) and the picker (Sprint 7) all need a per-file
   "used by" and per-row usage counts. The `Unused` filter needs exact library-wide totals.
2. **Deletion still has three sets of rules.**
   - `DELETE /api/upload/:key` deletes a file without looking at usage (`upload/index.ts:L319-347`).
   - The orphan cleanup checks usage with its own copy of the rules (`settings.handler.ts:L457-490`).
   - Neither reports partial failure: `deleteR2Objects` throws on the first problem and the caller answers 500, even
     though other files were deleted.
   - Brief rule 6 requires one path for every delete. That path refuses a file in use unless the actor acknowledged
     that exact usage, re-reads usage fresh before deleting, and reports per file.

This must land before the dashboard sprints. Sprint 5 lists files with usage counts. Sprint 6 builds its delete dialogs
on the in-use refusal and its acknowledgement, and retires the two old routes, which this sprint routes through the
single path first, so there is never a second set of delete checks (ROADMAP decision).

VSA: all new behaviour is in the `media-library` slice (routes, handlers) or in `shared/storage` (used by three
slices). The upload and settings slices only swap their inline checks for one call. Botanical engine: titles and
fields are resolved from seed definitions. Every D1 read is a repository method in `shared/db/repositories`.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Usage detection (Sprint 1)**
- `IMediaUsageRepository.scan({ fresh? })` → `MediaUsageIndex.references: Map<key, MediaReference[]>`
  (`packages/core/src/media/media-usage.repository.ts:L4-37`).
- A `MediaReference` is `entry` (seedSlug, entryId, fields = aliases, state live/draft/trash), `entry_template`
  (seedSlug, templateId) or `avatar` (userId).
- `D1MediaUsageRepository` (`d1-media-usage.repository.ts:L32-158`):
  - reads every seed from `ISeedRepository.listAll()`, soft-deleted included;
  - decrypts `encrypt`-classified columns and sealed template values;
  - skips hash storage;
  - rejects the whole scan when a value cannot be read.
- `CachedMediaUsageRepository` (`cached-media-usage.repository.ts:L21-47`):
  - 60 s TTL, keyed on the seed registry version;
  - `fresh` bypasses the cache and replaces the cached entry;
  - a failed scan is evicted.
- It is bound per app in `repository.middleware.ts:L157-171` as `c.var.mediaUsageRepository`.

**Library (Sprint 3)**
- `mediaLibraryApp` (`features/media-library/index.ts:L33-40`) is mounted at `/api/media-library` and has seven routes.
- Handlers are in `media-library.handlers.ts`:
  - `projectFiles` (L66-83) maps records to `MediaLibraryFile`;
  - `listFilesHandler` (L102-135) decodes the cursor, which is bound to sort + order;
  - errors use `{ error: MEDIA_LIBRARY_ERRORS.* }`, built by the local helpers `invalidRequest`, `fileNotFound` and
    `folderNotFound`.
- `D1MediaLibraryRepository.listFiles` (`media-library.repository.d1.ts:L137-184`) builds `conditions` + `params`:
  - search ignores the folder;
  - the type filter compares base MIME types;
  - the keyset is `(sort, key)`.
- `moveFiles` (L202-226) is the `json_each(?)` pattern for key lists.
- Core constants, schemas and wire shapes: `packages/core/src/media/media-library.ts`:
  - `MEDIA_BULK_LIMIT = 50` (L14);
  - `MEDIA_LIBRARY_ERRORS` (L25-34);
  - `MediaLibraryFile` (L42-55);
  - list query schema (L152-170);
  - move schema with distinct keys (L176-183).

**Deletion today**
- `deleteR2Objects(context, keys)` (`shared/storage/upload.ts:L41-103`), for each unique key:
  - `getByKey` (a rejection is reported as a lookup failure, a null as `Media object not found: <key>`);
  - `bucket.delete`;
  - `untrack` + `decrementStorage(size)`. A failure after the bucket delete is "out of sync".
  - After every key has been tried, it throws one composite error. `upload.test.ts` asserts those messages.
- `DELETE /api/upload/:key` (`upload/index.ts:L319-347`):
  - sanitizes the key;
  - 404 `{ error: 'Media not found' }`;
  - owner or `media:delete_any@*` (resolved only for a non-owner), else 403 `{ error: 'Forbidden' }`;
  - then `deleteR2Objects`, logs `delete`/`media` and returns `{ success: true }`.
  - It never looks at usage.
  - Dashboard callers ignore the response: `lib/upload.ts:L46` `deleteUpload`, the rich text session cleanup
    (`RichtextEditor.tsx:L50`) and the home media widget (`media-gallery-widget.tsx:L208,217`).
- `POST /api/settings/storage/orphans/delete` (`settings.handler.ts:L457-490`), body `{ keys }`, 1..50 distinct:
  - untracked → 404 `{ type: 'settings-storage-orphan-not-found', keys }`;
  - foreign without `delete_any` → 403 `{ type: 'settings-storage-orphan-forbidden', keys }`;
  - fresh scan, referenced → 409 `{ type: 'settings-storage-orphan-referenced', keys }`;
  - then `deleteR2Objects`, one `purge`/`media` activity row `{ op: 'orphans', count }`, and 200
    `{ deleted, totalBytes, fileCount }`.

**Gates, catalog, SDK**
- `permission.middleware.ts`:
  - L88: orphan delete, `anyGlobal('media:delete', 'media:delete_any')`;
  - L193-195: upload routes, delete via `anyGlobal(...)`;
  - L197-203: library routes.
- `catalog.ts:L261-272`: `media.*` agent entries. Risk `destructive` always requires confirmation
  (`operations/confirmation-policy.ts:L19`).
- `SCOPE_GRANT_REQUIREMENTS['media:write']` already admits `media:delete` / `media:delete_any`, so it is unchanged.
- SDK: `packages/cli/src/sdk/operations.ts:L156-168` (method → operation id), `sdk/types.ts:L153-167` (`MediaNamespace`).

**Titles and read scope**
- An entry's title is its `seed.displayNameAlias` column.
- Backrefs show the precedent (`backrefs.handler.ts:L164-201`):
  - decrypt when `encrypt`-classified;
  - localize with `loadDisplayLocaleConfig` + `resolveDisplayName` (`shared/localization/display-name.ts:L20-41`);
  - mask by `resolvePolicies(branch).visibility`: `hidden` → null, `masked` → `'••••••••'`.
- Read scope: `hasPermission(effective, 'content:read', seedSlug)` (`packages/core/src/rbac/evaluate.ts:L64`). A global
  grant satisfies every seed.
- Templates: `IEntryTemplateRepository.get(seedSlug, id)` → `name`. Users: `IUserRepository.findById` →
  `name`, `surname`.
- Hash helper: `sha256hex` (`packages/core/src/engine/privacy/policies.ts:L14`, exported from core).
- Activity actions (`observability/activity-logger.ts:L20-24`): `delete` for one file, `purge` for an irreversible
  bulk removal (the orphan precedent).

**Middleware order (unchanged):** the protected chain in `factory.ts`/`routes.ts`, as in Sprint 3. The permission
middleware resolves the route row before any handler runs, and an unmapped path is refused with
`route_not_registered`. Both new routes therefore need their rows.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Core (`packages/core/src`):
- EDIT `media/media-usage.repository.ts`: `readEntryTitles` on `IMediaUsageRepository`.
- NEW `media/media-usage.ts`: usage and delete wire shapes, `MEDIA_USAGE_TOKEN_PATTERN`, `mediaUsageToken()`.
- EDIT `media/media-library.ts`: error codes, `usageCount`, `unused` flag, `mediaKeysSchema`, `deleteMediaFilesInputSchema`.
- EDIT `media/media-library.repository.ts`: `excludeKeys`, `MediaLibraryFilter`, `MediaLibrarySummary`, `getFiles`, `summarizeFiles`.
- EDIT `index.ts`: export `media/media-usage.js`.
- EDIT `operations/catalog.ts`: two entries.
- EDIT `media/media-library.test.ts`; NEW `media/media-usage.test.ts`.

API (`apps/api/src`):
- EDIT `shared/storage/upload.ts`: `deleteMediaObjects`, `MediaObjectDeleteOutcome`; `deleteR2Objects` re-expressed on top of it.
- NEW `shared/storage/media-usage-report.ts`, NEW `shared/storage/media-deletion.ts`.
- EDIT `shared/db/repositories/d1-media-usage.repository.ts`, `cached-media-usage.repository.ts`.
- EDIT `shared/db/repositories/media-library.repository.d1.ts`.
- EDIT `features/media-library/index.ts`, `media-library.handlers.ts`.
- EDIT `features/upload/index.ts` (delete route only).
- EDIT `features/settings/settings.handler.ts` (orphan delete only).
- EDIT `middleware/permission.middleware.ts` + `permission.middleware.test.ts`.
- Tests: see T10.

Other:
- EDIT `packages/cli/src/sdk/operations.ts`, `sdk/types.ts`.
- EDIT `packages/testing/src/seeds/media.provision.ts`, `packages/testing/src/index.ts`.
- EDIT `docs/reference/media-engine.md`.
- EDIT `stages/01_sprint_planning/output/backlog/ROADMAP.md`. Planning already did this (entry 4 → **NEXT**, decisions);
  the executor does not touch it.

No migration. No dashboard file. No change to `GET /api/settings/storage`, `/api/content/stats/*` or any purge path.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1. Core contracts — usage

**`media/media-usage.repository.ts`**: add to `IMediaUsageRepository`, and import `Seed` from `../engine/types.js`:

```ts
  /**
   * Display-name values of the given entries of `seed`, keyed by entry id. Live and trashed rows are read.
   * Values are decoded: decrypted when the display branch is `encrypt`-classified. An entry is absent when its
   * row does not exist, when the display branch is hash-classified or missing, or when its value cannot be
   * decrypted. Titles are labels, never a usage decision, so this method never rejects for a value. Never cached.
   */
  readEntryTitles(seed: Seed, entryIds: readonly string[]): Promise<ReadonlyMap<string, unknown>>
```

**NEW `media/media-usage.ts`** (MIT header like its siblings). Copy these building blocks verbatim:

```ts
import type { MediaEntryReferenceState, MediaReference } from './media-usage.repository.js'

/** SHA-256 hex digest acknowledging one exact usage of a selection. */
export const MEDIA_USAGE_TOKEN_PATTERN = /^[0-9a-f]{64}$/

export interface MediaUsageField { alias: string; label: string }

export type MediaUsageSource =
  | {
      kind: 'entry'
      seedSlug: string
      seedLabel: string
      entryId: string
      /** Display name as the dashboard shows it; null when unreadable, hidden or not a string. */
      title: string | null
      fields: MediaUsageField[]
      state: MediaEntryReferenceState
    }
  | { kind: 'entry_template'; seedSlug: string; seedLabel: string; templateId: string; name: string | null }
  | { kind: 'avatar'; userId: string; name: string | null }

export interface MediaUsageReport {
  key: string
  /** Every reference, readable or not: sources.length + hiddenCount. */
  total: number
  sources: MediaUsageSource[]
  /** References in seeds the actor may not read (entries and templates): counted, never named. */
  hiddenCount: number
}

export interface MediaDeleteFailure {
  key: string
  /** not_tracked: no row any more. lookup: the row read failed. storage: the object delete failed (row and
   *  counter unchanged). tracking: the object is gone but the row or the counter update failed. */
  reason: 'not_tracked' | 'lookup' | 'storage' | 'tracking'
}

export interface MediaFilesDeleteResponse {
  deleted: string[]
  failed: MediaDeleteFailure[]
  totalBytes: number
  fileCount: number
}

export interface MediaFilesInUseResponse {
  error: 'media_file_in_use'
  files: MediaUsageReport[]
  usageToken: string
}

/**
 * Digest of the references of every key in `keys` that has any, in `references`. Order of `keys` and of the
 * references does not matter; fields do not count (moving a file between fields of the same entry breaks nothing new).
 */
export function mediaUsageToken(
  references: ReadonlyMap<string, readonly MediaReference[]>,
  keys: readonly string[],
): Promise<string>
```

`mediaUsageToken` rules:
- Keep only the keys of `keys` present in `references`, deduplicated and sorted.
- Map each key to the sorted list of its reference identities:
  - `entry:<seedSlug>:<entryId>:<state>`;
  - `entry_template:<seedSlug>:<templateId>`;
  - `avatar:<userId>`.
- Return `sha256hex(JSON.stringify([[key, identities], …]))`.
- Same usage → same token. Any added or removed source, or a state change, → a different token.

Export the module from `packages/core/src/index.ts` next to the media-library exports.

### T2. Core contracts — library

**`media/media-library.ts`**:
- Add to `MEDIA_LIBRARY_ERRORS` (L25-34), verbatim:
  ```ts
    FILE_IN_USE: 'media_file_in_use',
    DELETE_FORBIDDEN: 'media_delete_forbidden',
    USAGE_UNAVAILABLE: 'media_usage_unavailable',
    DELETE_FAILED: 'media_delete_failed',
  ```
- `MediaLibraryFile` (L42-55) gains, as its last member:
  ```ts
    /** References to the file from a recent scan (≤ 60 s old), readable or not; null when usage is unavailable. */
    usageCount: number | null
  ```
- `mediaLibraryListQuerySchema` gains `unused: z.enum(['true', 'false']).optional().transform((flag) => flag === 'true')`.
  The outer transform keeps it.
- Extract the `keys` schema of `moveMediaFilesInputSchema` (L177-181) into `export const mediaKeysSchema`, and use it
  in both schemas.
- Add:
  ```ts
  export const deleteMediaFilesInputSchema = z.object({
    keys: mediaKeysSchema,
    /** The `usageToken` of a previous `media_file_in_use` refusal; required to delete files in use. */
    confirmUsage: z.string().regex(MEDIA_USAGE_TOKEN_PATTERN).nullable().default(null),
  })
  ```
  Import the pattern from `./media-usage.js`.
- Add the list wire type used by the handler and the docs:
  ```ts
  export interface MediaLibraryFilesResponse {
    items: MediaLibraryFile[]
    nextCursor: string | null
    /** Count and bytes of every file matching the filter, across all folders; only with `unused=true`. */
    unused: { files: number; bytes: number } | null
  }
  ```

**`media/media-library.repository.ts`**, verbatim additions:

```ts
export interface MediaLibraryQuery {
  // …existing members…
  /** Keys never listed. When set, `folderId` is ignored: the result spans every folder (as a search does). */
  excludeKeys: readonly string[] | null
}

export type MediaLibraryFilter = Pick<MediaLibraryQuery, 'folderId' | 'search' | 'type' | 'excludeKeys'>
export interface MediaLibrarySummary { files: number; bytes: number }

export interface IMediaLibraryRepository {
  // …existing members…
  /** Tracked rows among `keys`; untracked keys are absent. Order not guaranteed. */
  getFiles(keys: readonly string[]): Promise<MediaLibraryFileRecord[]>
  /** Count and total size of every file the filter matches (no cursor, no limit). */
  summarizeFiles(filter: MediaLibraryFilter): Promise<MediaLibrarySummary>
}
```

Update the `folderId` doc comment on `MediaLibraryQuery`: "Ignored when `search` or `excludeKeys` is set."

### T3. Repositories

**`D1MediaLibraryRepository`** (`media-library.repository.d1.ts`):
- Move the WHERE construction of `listFiles` (L138-163) into a private `filterConditions(filter: MediaLibraryFilter)`
  that returns `{ conditions, params }`. `listFiles` appends the cursor condition and `summarizeFiles` reuses the rest,
  so the two can never disagree.
- `excludeKeys` non-null adds `key NOT IN (SELECT value FROM json_each(?))`, bound to `JSON.stringify(excludeKeys)`,
  and drops the `folder_id IS ?` condition. An empty array behaves as "exclude nothing", still across all folders.
- `summarizeFiles`: `SELECT COUNT(*) AS files, COALESCE(SUM(size_bytes), 0) AS bytes FROM media_objects WHERE …`. With
  no condition it uses `WHERE 1 = 1`. Root-only (folder null, no search, no exclusion) keeps `folder_id IS NULL`.
- `getFiles`: `SELECT ${FILE_COLUMNS} FROM media_objects WHERE key IN (SELECT value FROM json_each(?))`. An empty
  input returns `[]` without a query.

**`D1MediaUsageRepository.readEntryTitles`** (`d1-media-usage.repository.ts`):
- Resolve the display branch from `seed.branches` by `seed.displayNameAlias`. Return an empty map, with no query, when
  `entryIds` is empty, the branch is missing, or its storage is `hash`.
- Query: `SELECT id, ${alias} AS title FROM content_${seed.slug} WHERE id IN (SELECT value FROM json_each(?))`. No
  `deleted_at` filter, because trashed entries are references too.
- A table that does not exist yields an empty map, using the same "no such table" tolerance as `readRows` (L147-157).
  Any other error rejects.
- `encrypt` storage: decrypt each non-null value through `this.privacy.decrypt`. A value that throws is left out of
  the map; it does not reject.
- Null values are left out.

**`CachedMediaUsageRepository`**: `readEntryTitles` delegates to `inner.readEntryTitles` unchanged. Titles are not
cached.

### T4. Per-file storage deletion (`shared/storage/upload.ts`)

Add, verbatim:

```ts
export type MediaObjectDeleteOutcome =
  | { key: string; status: 'deleted'; sizeBytes: number }
  | { key: string; status: 'failed'; reason: MediaDeleteFailure['reason']; detail: string }

/** Deletes each object and its tracking, never throws: one outcome per unique key, in first-seen order. */
export async function deleteMediaObjects(
  context: DeleteR2ObjectsContext,
  objectKeys: readonly string[],
): Promise<MediaObjectDeleteOutcome[]>
```

Rules:
- Move today's per-key sequence (L50-88) into `deleteMediaObjects` unchanged in order and semantics:
  - `getByKey`: a rejection is `lookup`, null is `not_tracked`;
  - `bucket.delete`: a failure is `storage`, and the row and counter are untouched;
  - `untrack` + `decrementStorage(size > 0)`: a failure is `tracking`.
- `detail` carries the exact message string each branch pushes today. Examples: `Media object not found: <key>`, the
  bucket error message, `Media lookup failed for key, not deleted: <key>`.
- `deleteR2Objects` becomes: run `deleteMediaObjects`. If any outcome failed, throw one `Error` whose message is built
  exactly as today:
  - the non-`tracking` details, in order;
  - then, if any `tracking` failures, the existing "`N media row(s) now out of sync …: k1, k2`" sentence;
  - joined with `'; '`.
- The existing `upload.test.ts` assertions are the regression gate and are **not edited**.
- A retried `tracking` failure converges: R2 deletes of a missing object succeed, then untrack runs.

### T5. "Used by" report (`shared/storage/media-usage-report.ts`)

Signature, verbatim:

```ts
/**
 * "Used by" of each key, from `index`, as the actor may see it. Sources in seeds the actor cannot read
 * (`content:read` at that seed) are counted in `hiddenCount`, never named. Keys without references get an empty report.
 */
export async function buildMediaUsageReports(
  context: Context<AppEnv>,
  index: MediaUsageIndex,
  keys: readonly string[],
): Promise<MediaUsageReport[]>
```

Data flow:
- Resolve `resolveEffectivePermissions(context)` once and `seedRepository.listAll()` once; build a map from slug to
  definition. Return one report per input key, in input order.
- **Visibility:**
  - An `entry` or `entry_template` source is visible iff `hasPermission(effective, 'content:read', seedSlug)`.
  - A source whose seed record is missing (seed hard-deleted after the scan) counts as hidden.
  - `avatar` sources are always visible. The user's name is filled only when the actor is that user
    (`jwtPayload.sub`) or holds `manage_users@*`; otherwise `name: null`. The line still says a profile picture uses
    the file.
- **Entry lines:**
  - `seedLabel = definition.labelPlural ?? definition.label`, the same rule as drafts and backrefs.
  - `fields` maps each alias to `{ alias, label: branch.label ?? alias }`, in the order the index gives.
  - `state` is copied from the reference.
- **Entry titles:**
  - Batch the visible entry ids per seed across all requested keys, and call `readEntryTitles(definition, ids)` once
    per seed.
  - Load the locale config once with `loadDisplayLocaleConfig(siteSettingsRepository, seedsWithVisibleEntries)`.
  - Apply `resolveDisplayName(definition, value, config)`, then the display branch's `resolvePolicies().visibility`:
    `hidden` → null, `masked` → `'••••••••'`, as `backrefs.handler.ts:L181-201` does.
  - A non-string result, or an absent entry, is `title: null`.
- **Template lines:** `entryTemplateRepository.get(seedSlug, templateId)?.name ?? null`.
- **Avatar lines:** `userRepository.findById(userId)`. The name is `[name, surname]` filtered and joined with a space,
  or null.
- **Ordering:**
  - by kind: `entry`, then `entry_template`, then `avatar`;
  - entries by `seedSlug` then `entryId`;
  - templates by `seedSlug` then `templateId`;
  - avatars by `userId`.
- `total = sources.length + hiddenCount`.
- **Never** read `index` for keys not requested. The index never leaves the server: only reports do.

### T6. The deletion path (`shared/storage/media-deletion.ts`)

Signature and result, verbatim:

```ts
export type MediaDeletionResult =
  | { ok: false; reason: 'not-found'; keys: string[] }
  | { ok: false; reason: 'forbidden'; keys: string[] }
  | { ok: false; reason: 'usage-unavailable' }
  | { ok: false; reason: 'in-use'; files: MediaUsageReport[]; usageToken: string }
  | { ok: true; outcomes: MediaObjectDeleteOutcome[]; forcedKeys: string[] }

/**
 * The one deletion path for media (brief rule 6): every route that deletes files calls it.
 * Validates the selection as a whole (existence, then ownership, then fresh usage) before touching storage.
 * `acknowledgedUsageToken` is the `usageToken` of an earlier in-use refusal, or null.
 */
export async function deleteMediaFiles(
  context: Context<AppEnv>,
  keys: readonly string[],
  acknowledgedUsageToken: string | null,
): Promise<MediaDeletionResult>
```

Rules, in this order. A refusal deletes nothing.
1. **Existence:** `mediaLibraryRepository.getFiles(keys)`. If any key is untracked → `not-found` with the missing keys
   in input order.
2. **Ownership:** a file is the actor's own when `uploadedBy === jwtPayload.sub`.
   - If every file is the actor's own, permissions are not resolved; owners pay no extra read, as today.
   - Otherwise resolve `hasPermission(…, 'media:delete_any', GLOBAL_SCOPE)`. Without it → `forbidden` with the
     foreign keys in input order.
3. **Usage:** `mediaUsageRepository.scan({ fresh: true })`.
   - A rejection → `usage-unavailable`. Log it with `console.error`: unknown is never unused.
   - `usedKeys` = the input keys present in `references`.
4. **Acknowledgement:**
   - If `usedKeys` is empty, proceed. A selection that became unused proceeds even with a stale token.
   - Otherwise compute `mediaUsageToken(references, keys)` from **this** fresh index. If it differs from
     `acknowledgedUsageToken` (null included) → `in-use` with
     `files = buildMediaUsageReports(context, index, usedKeys)` and the new token.
   - This one fresh read is both the check and the re-read before deletion. Between it and the bucket delete there
     is only the deletion itself, the same window the orphan cleanup has today.
5. **Delete:** `deleteMediaObjects(context, keys)` → `{ ok: true, outcomes, forcedKeys: usedKeys }`.
   - The function never logs activity and never throws for a storage failure. Each route logs and answers.

### T7. Library slice (`features/media-library`)

**Routes** (`index.ts`): add to the chain. Order inside `/files` does not matter for Hono with distinct methods/paths.

```ts
  .get('/files/:key/usage', fileUsageHandler)
  .post('/files/delete', zodJson(deleteMediaFilesInputSchema, rejectInvalidBody), deleteFilesHandler)
```

**`projectFiles`** (L66-83):
- Gets `usage: MediaUsageIndex | null` and sets `usageCount = usage ? (usage.references.get(key)?.length ?? 0) : null`.
- Callers obtain the index through a local `readUsage(context)`: `mediaUsageRepository.scan()` (cached), and on
  rejection `console.error` + null.
- `renameFileHandler` uses the same path, so a rename response carries `usageCount` too.

**`listFilesHandler`** (L102-135):
- When `query.unused` is false:
  - `readUsage`, then `listFiles({ …, excludeKeys: null })`;
  - response `unused: null`.
  - The folder-existence check stays as today (only when neither `q` nor `unused` is set).
- When `query.unused` is true:
  - scan (cached). A rejection → 503 `{ error: MEDIA_LIBRARY_ERRORS.USAGE_UNAVAILABLE }`.
  - `excludeKeys = [...references.keys()]`, across all folders. `folder` is ignored and not validated, as with `q`.
  - `listFiles(...)` and `summarizeFiles({ folderId: null, search, type, excludeKeys })` both read the same filter,
    so the page and the summary agree.
  - Every item's `usageCount` is `0`.
  - Response `unused: { files, bytes }`.
- The shape is `MediaLibraryFilesResponse`.

**`fileUsageHandler`** (`GET /files/:key/usage`):
- `mediaLibraryRepository.getFile(key)`: null → 404 `media_file_not_found` (the library lists tracked files only,
  brief rule 13).
- Scan (cached): a rejection → 503 `media_usage_unavailable`.
- 200 with the single `MediaUsageReport` from `buildMediaUsageReports(context, index, [key])`.
- Reads may be up to 60 s stale. Every destructive decision re-reads fresh (T6).

**`deleteFilesHandler`** (`POST /files/delete`, body `{ keys, confirmUsage }`):

| Result | Status | Body |
|--------|--------|------|
| invalid body (0 or > 50 keys, duplicates, bad token) | 400 | `{ error: 'media_invalid_request', field }` (existing `rejectInvalidBody`) |
| `not-found` | 404 | `{ error: 'media_file_not_found', keys }` |
| `forbidden` | 403 | `{ error: 'media_delete_forbidden', keys }` |
| `in-use` | 409 | `MediaFilesInUseResponse` |
| `usage-unavailable` | 503 | `{ error: 'media_usage_unavailable' }` |
| `ok` | 200 | `MediaFilesDeleteResponse`: `deleted` and `failed` from the outcomes (failed without `detail`), `totalBytes` = `systemStatsRepository.getStorageUsage()`, `fileCount` = `mediaRepository.count()` |

Activity, only for deleted files:
- Exactly one deleted → `delete`/`media`, `entityId` = key, `details { name, size, type, forced }`. `name` is
  `displayName ?? filename` from the step-1 records; `forced` is true when the key is in `forcedKeys`.
- More than one → one `purge`/`media`, `entityId: 'bulk'`, `details { op: 'bulk_delete', count, forced }`. `count` is
  the deleted count; `forced` is the number of deleted keys in `forcedKeys`.
- Zero deleted → no row. Failures are visible in the response, and the files stay listed.

### T8. Old routes delegate

**`DELETE /api/upload/:key`** (`upload/index.ts:L319-347`):
- Keep the key decoding and sanitizing (L321-329).
- Replace L331-345 with `deleteMediaFiles(context, [key], null)`. The route never deletes a file in use: it has no
  acknowledgement path, and the confirmable path is `POST /api/media-library/files/delete`.
- Mapping:
  - `not-found` → 404 `{ error: 'Media not found' }` (unchanged);
  - `forbidden` → 403 `{ error: 'Forbidden' }` (unchanged);
  - `in-use` → 409 `{ error: 'media_file_in_use' }`;
  - `usage-unavailable` → 503 `{ error: 'media_usage_unavailable' }`;
  - an outcome `deleted` → today's `delete` activity row and `{ success: true }` 200;
  - an outcome `failed` → 500 `{ error: 'media_delete_failed', reason }`.
- Remove the now-unused imports (`deleteR2Objects`, `hasPermission`, `GLOBAL_SCOPE`, `resolveEffectivePermissions`)
  only if nothing else in the file uses them.
- **Behaviour change, intended (brief rule 6):**
  - The rich text session cleanup and the home widget can no longer delete a file that something still uses. They
    ignore the response, so a refused delete is silent.
  - The cleanup case is a fix: an autosaved draft still holding the image kept it alive.
  - The widget is rebuilt in Sprint 6. Record this in the docs (T11).

**`POST /api/settings/storage/orphans/delete`** (`settings.handler.ts:L457-490`):
- Keep the schema and the body.
- Replace L460-482 with `deleteMediaFiles(context, selectedKeys, null)`. Map with the existing envelopes:
  - `not-found` → 404 `settings-storage-orphan-not-found` + keys;
  - `forbidden` → 403 `settings-storage-orphan-forbidden` + keys;
  - `in-use` → 409 `settings-storage-orphan-referenced`, `keys` = `files.map(f => f.key)`;
  - `usage-unavailable` → 503 `{ type: 'settings-storage-usage-unavailable' }`.
- `ok`:
  - the activity row as today, but `count` = the deleted count, and only when it is > 0;
  - 200 `{ deleted, failed, totalBytes, fileCount }`. `failed` is new and additive; it holds `{ key, reason }` items.
- Remove `deleteR2Objects` from the file's imports if it is no longer used there.

### T9. Gates, catalog, SDK

**`permission.middleware.ts`**: insert after the `PATCH /files/[^/]+` row (L199), verbatim:

```ts
  { method: 'GET',    pattern: /^\/api\/media-library\/files\/[^/]+\/usage$/, requirement: perm('media:read', 'global') },
  // Owner, or a holder of media:delete_any at the global scope; the deletion path makes that decision.
  { method: 'POST',   pattern: /^\/api\/media-library\/files\/delete$/,      requirement: anyGlobal('media:delete', 'media:delete_any') },
```

**`catalog.ts`**: after `media.deleteFolder` (L272), verbatim:

```ts
  agent('media.usage', 'GET', '/api/media-library/files/:key/usage', 'media:read', 'read', 'Show where a media file is used', DOCS_MEDIA),
  agent('media.deleteFiles', 'POST', '/api/media-library/files/delete', 'media:write', 'destructive', 'Delete media files; files in use need the usage token of a previous refusal', DOCS_MEDIA),
```

`media.deleteFiles` is `destructive`, so the catalog's confirmation policy always applies. `SCOPE_GRANT_REQUIREMENTS`
is unchanged.

**SDK**:
- `operations.ts` `media` block (L156-168): add `usage: 'media.usage'` and `deleteFiles: 'media.deleteFiles'`.
- `MediaNamespace` (`types.ts:L153-167`), before `// helper`:
  ```ts
    usage(key: string): Promise<SdkJson>
    deleteFiles(body: { keys: string[]; confirmUsage?: string | null }): Promise<WriteOutcome<SdkJson>>
  ```
- Path-parameter handling follows `rename(key, body)` / `downloadUrl(key)`.

### T10. Tests (behaviour list; bodies follow `testing_conventions.md`)

**Test support** (`packages/testing/src/seeds/media.provision.ts`, exported from `index.ts`). These are needed by two
new files in the library slice, so they are shared under Rule 3.12. Each helper goes through the real route and throws
with status and body text on a non-2xx, like the local helpers at `settings-storage.integration.test.ts:L82-114`:
- `localMediaUrl(key: string): string` → `http://localhost/api/media/${key}`.
- `createEntryWith(client: TestClient, seedSlug: string, body: Record<string, unknown>): Promise<string>`: POST the
  entry and return its id.
- `saveDraftWith(client: TestClient, seedSlug: string, entryId: string, body: Record<string, unknown>): Promise<void>`.
- `createEntryTemplateWith(client: TestClient, seedSlug: string, name: string, values: Record<string, unknown>): Promise<string>`.
- `setAvatar(client: TestClient, key: string): Promise<void>`: `PUT /api/settings/avatar`.

Existing suites are not refactored onto these helpers (out of scope).

**Core unit — `packages/core/src/media/media-usage.test.ts`** (NEW). Fixtures are `MediaReference` literals: this is
input to a pure function.
- `mediaUsageToken` returns 64 lowercase hex characters.
- It returns the same token whatever the order of `keys` and of each key's references.
- It ignores keys of the selection that have no references, and keys outside the selection.
- A different `fields` list on the same entry gives the same token.
- An added source, a removed source or a `live`→`trash` change each give a different token.

**Core unit — `packages/core/src/media/media-library.test.ts`** (EDIT):
- `deleteMediaFilesInputSchema`:
  - accepts 1..50 distinct keys and defaults `confirmUsage` to null;
  - rejects 0 keys, 51 keys, duplicates and a token that is not 64 hex characters.
- `mediaLibraryListQuerySchema` parses `unused=true` to true, and an absent or `false` value to false.

**API unit — `apps/api/src/shared/storage/upload.test.ts`** (EDIT: add `describe('deleteMediaObjects')`; the existing
`deleteR2Objects` block stays byte-identical). The fakes follow that file's existing context fakes.
- It deletes a tracked object, untracks it and decrements the counter by its size, returning `deleted` with `sizeBytes`.
- A bucket delete failure returns `storage` for that key, leaves its row and the counter untouched, and still deletes
  the other keys.
- An untrack failure after the bucket delete returns `tracking`.
- A null lookup returns `not_tracked`, and a rejected lookup returns `lookup`. Neither calls `bucket.delete`.
- It never rejects, even when every key fails.
- Duplicate keys produce one outcome each, in first-seen order.

**API unit — `apps/api/src/shared/db/repositories/d1-media-usage.repository.test.ts`** (EDIT; extend `makeDb` with
`bind(...).all()` returning the rows registered for the SQL):
- `readEntryTitles` maps ids to the display column, trashed rows included (no `deleted_at` filter in the SQL).
- It decrypts an `encrypt`-classified display branch with `PrivacyService(TEST_MASTER_KEY)`.
- It leaves out an entry whose value fails to decrypt, and resolves.
- It runs no query for empty ids or a `hash`-classified display branch.
- It returns an empty map when the table does not exist.

**API unit — `cached-media-usage.repository.test.ts`** (EDIT):
- The inner double gains `readEntryTitles`.
- New `it`: `readEntryTitles` is delegated on every call and never cached.

**API unit — `apps/api/src/middleware/permission.middleware.test.ts`** (EDIT): add the two rows to the resolution
matrix. Usage → `media:read` global. Delete → the `deleteGate` the file already defines (L69).

**Integration — `apps/api/src/features/media-library/test/integration/media-library-usage.integration.test.ts`** (NEW).
- **Setup:**
  - real D1 + R2;
  - harness as `media-library-files.integration.test.ts:L58-70`, with `CANONICAL_SEEDS` provisioned;
  - files tracked with `trackMediaFile`, with a docblock saying why (Rule 6.2): `media_objects` is structural, and
    size control is needed for the summary;
  - references created through the new testing helpers;
  - the reader is the canonical `editor` with `grantCustomRole`.
- **`GET /api/media-library/files/:key/usage`:**
  - A file in a live `posts` entry's `image` reports one `entry` source with seedLabel, the title, field
    `{ alias: 'image', label: 'Featured Image' }`, state `live`, and total 1.
  - A file in the same entry's `image` and rich-text `body` is one line with both fields.
  - A file held only by a draft reports state `draft`, and one held by a trashed entry reports state `trash`.
  - A file held by an entry template reports an `entry_template` line with the template name.
  - A file used as a profile picture reports an `avatar` line. The name is filled for the owner and null for an
    editor without `manage_users`.
  - A reader holding `media:read@*` and `content:read@authors` sees a `posts` reference only as `hiddenCount: 1`, with
    an empty `sources` and total 1.
  - A key with no tracking row answers 404 `media_file_not_found`.
  - A reader without `media:read` is refused 403 `forbidden`.
- **`GET /api/media-library/files` — usage counts and the unused filter:**
  - Every item carries `usageCount`: 2 for a file used by an entry and a template, 0 for an unused one.
  - `unused=true` lists only unreferenced files, across folders, with `folderPath`. The `unused` summary is the exact
    count and byte total.
  - `unused=true&type=document` narrows both the items and the summary.
  - Paging `unused=true` with `limit=1` yields every unused file exactly once.
  - Without `unused`, the response carries `unused: null`.
  - **Regression guard (unknown is never unused):** with a confidential value written under one privacy key and the
    app rebuilt without it, `unused=true` answers 503 `media_usage_unavailable`. A plain listing answers 200 with
    `usageCount: null`. Seed the confidential value through a suite-local seed declared like
    `settings-storage.integration.test.ts:L51-59`, because the canonical set has no confidential file field.

**Integration — `apps/api/src/features/media-library/test/integration/media-library-delete.integration.test.ts`** (NEW).
- **Setup:**
  - same harness;
  - objects put in R2 and tracked;
  - the counter read from `system_stats` as `settings-storage.integration.test.ts:L123-126` does;
  - the deleter is the canonical `editor` with a custom role per test.
- **Behaviours:**
  - An own unused file is deleted:
    - 200, `deleted: [key]`, `failed: []`;
    - row gone, object gone, counter decreased by its size;
    - one `delete` activity row with `forced: false`.
  - Three unused files are deleted in one request and logged as one `purge` row with
    `op: 'bulk_delete', count: 3`.
  - A selection with one untracked key is refused 404 `media_file_not_found` naming that key, and no file of the
    selection is deleted.
  - A `media:delete` holder selecting a foreign file is refused 403 `media_delete_forbidden` naming it, and their own
    file in the same selection survives.
  - A holder of only `media:delete_any` deletes a file another user uploaded.
  - A file in use, without `confirmUsage`, is refused 409 `media_file_in_use`:
    - the report names the entry;
    - `usageToken` matches the pattern;
    - the row and the object remain.
  - Confirming with the refusal's `usageToken` deletes the file:
    - 200, and the activity row has `forced: true`;
    - the entry keeps its now-dangling URL. Assert by reading the entry back.
  - **Regression guard:** a reference added between the refusal and the confirmation turns the confirmation into a
    new 409. Its report includes the new source and its token differs; nothing is deleted.
  - A token acknowledging a usage that has since disappeared still deletes the now-unused file.
  - A well-formed token that does not match the current usage is refused 409.
  - A file whose R2 object is already gone is still untracked and reported as `deleted`, and the counter decreases.
  - Invalid bodies are refused 400 `media_invalid_request` with `field: 'keys'` or `'confirmUsage'`, and nothing
    changes. This is a matrix of: no keys, 51 keys, duplicate keys, a malformed token.
  - A docblock records the deliberate omission (Rule 6.2.3): partial storage failure needs a failing bucket, which the
    integration tier cannot fake. It is covered by `deleteMediaObjects` in `shared/storage/upload.test.ts`.

**Integration — `apps/api/src/features/upload/test/integration/upload-delete.integration.test.ts`** (NEW):
- `DELETE /api/upload/:key` refuses a file an entry uses with 409 `media_file_in_use`, and the row and the object remain.
- It still deletes an unused own file with `{ success: true }`. The existing `media-permissions` tests cover owner and
  `delete_any`; this case pins the delegation.

**Integration — `settings-storage.integration.test.ts`** (EDIT):
- Every existing orphan test must stay green unchanged.
- Add one test: a successful orphan delete answers `failed: []` next to `deleted`.

**Unchanged and must stay green:**
- `media-permissions.integration.test.ts`, `settings-storage-scan-cache.integration.test.ts`;
- every purge suite (`content-media-purge`, `trash-retention`, `seed-media-purge`, `seed-repeater-media-purge`,
  `seed-atomicity`);
- `media-library-files` / `-folders` / `-permissions`.

### T11. Docs (`docs/reference/media-engine.md`)

- `## Delete — DELETE /api/upload/:key` (L203):
  - the route now refuses a file in use with 409 `media_file_in_use`, and has no confirmation;
  - `503 media_usage_unavailable`;
  - `500 media_delete_failed`;
  - it is superseded by `POST /api/media-library/files/delete` and retired in a later release.
- Library section (L217+):
  - `usageCount` in the file shape;
  - `unused=true` with the summary, spanning folders;
  - new subsections `### Where a file is used — GET /files/:key/usage` (shape, visibility rule, hidden count, staleness
    ≤ 60 s) and `### Deleting files — POST /files/delete` (order of checks, the usage token round trip, per-file
    outcomes and reasons, permanence);
  - new rows in `### Errors` (L287) and `### Activity` (L302).
- `## Reviewed orphan cleanup` (L348): it runs the same deletion path; the response gains `failed`; 503
  `settings-storage-usage-unavailable`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
pnpm --filter @beechcms/core run build
npx tsc --noEmit                      # in packages/core, apps/api, apps/dashboard, packages/cli, packages/testing
pnpm beech test --diff
cd apps/api && npx vitest run src/factory.operations-parity.test.ts src/factory.docs-parity.test.ts src/middleware/permission.middleware.test.ts src/shared/storage/upload.test.ts src/shared/db/repositories/d1-media-usage.repository.test.ts src/shared/db/repositories/cached-media-usage.repository.test.ts
cd apps/api && npx vitest run --config vitest.workers.config.ts media-library upload-delete media-permissions settings-storage content-media-purge trash-retention seed-media-purge
cd packages/cli && npx vitest run src/test/sdk-parity.test.ts
cd packages/core && npx vitest run src/media/media-usage.test.ts src/media/media-library.test.ts src/operations/catalog.test.ts
pnpm docs:check
pnpm lint
graphify update . --force
```

`sdk-parity.test.ts` was red before this sprint, on the seven `entrytemplates.*` operations (Sprint 3 review,
finding 1). The pass condition here: its failure lists no `media.*` operation.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Every building block in T1, T2, T4, T5, T6, T9 matches verbatim: interfaces, signatures, error codes, schema,
      permission rows, catalog entries, SDK signatures.
- [ ] `@beechcms/core` stays free of I/O. `mediaUsageToken` depends only on `sha256hex`.
- [ ] `DELETE /api/upload/:key`, `POST /api/settings/storage/orphans/delete` and `POST /api/media-library/files/delete`
      all call `deleteMediaFiles`. No other code path decides whether a tracked file may be deleted.
- [ ] No file in use is deleted without a `confirmUsage` equal to the token of a fresh scan taken in the same request.
- [ ] A refused request (400/403/404/409/503) leaves rows, objects and the counter unchanged.
- [ ] `deleteR2Objects` keeps its signature and messages; the existing `upload.test.ts` block is unedited and green.
- [ ] Sources in seeds the actor cannot read appear only in `hiddenCount`; the index itself is never serialized.
- [ ] `usageCount` is null, never 0, when usage is unavailable; `unused=true` then answers 503.
- [ ] `unused=true` items and summary come from the same filter; paging returns each unused file once.
- [ ] Every new or changed test passes the §8 checklist of `testing_conventions.md`.
- [ ] No file under `apps/api/src/features/*` imports another slice; `graphify path` between slices runs only through
      `routes.ts`.
- [ ] No change under `apps/dashboard`, `packages/mcp`, `apps/api/migrations`, the stats slice or any purge path.
- [ ] Section 5 is green, apart from the pre-existing `entrytemplates.*` SDK parity gap.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Any dashboard change: the library page, detail panel, delete dialogs, `Unused` view, storage meter, home widgets and
  picker. These are ROADMAP entries 5, 6 and 7. The home widget's silent refusal of a used file is accepted until
  entry 6 rebuilds it.
- Retiring `DELETE /api/upload/:key`, `POST /api/settings/storage/orphans/delete`, `GET /api/content/stats/media-library`
  and `GET /api/content/stats/unused-media`, or changing their URLs. This is ROADMAP entry 6.
- Changing `GET /api/settings/storage` or the stats routes so they use the library listing (entry 6).
- Changing any purge path, `withoutReferencedMedia` or the scan's coverage (Sprint 1 decisions).
- A trash, undo or versioning for deleted media; deleting untracked bucket objects (brief §5).
- Recording references at write time, or counting content revisions (ROADMAP decisions).
- MCP prompt or tool-definition text beyond the catalog entries: the MCP server reads the catalog.
- Known limit, not addressed:
  - `unused=true` binds every referenced key as one JSON parameter (`json_each`), and D1 caps a bound string at 2 MB
    (about 30 000 keys);
  - the scan is already the dominant cost at that scale;
  - ROADMAP "prefiltered query" is the escape hatch.
