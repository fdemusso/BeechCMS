# Sprint Plan: MediaFoldersApi (ROADMAP entry 3)

Feature brief: `stages/00_ideation/output/feature_brief.md` (rules 2, 3, 4, 9, 13; §4 "Listing, search and scale",
"Folders and moving", "Upload", "Observability and agents", "Quality").
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 3. Entries 1 (`MediaUsageDetection`, `06b5e4e6`)
and 2 (`MediaPermissions`, `3e35e45b`) have shipped and are archived in `docs/Sprints/MediaUsageDetection/` and
`docs/Sprints/MediaPermissions/`. The decisions this plan takes are recorded in the ROADMAP under "Decisions recorded
at planning time".

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` before any query.

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `protectedRoutes` | `apps/api/src/routes.ts:L62` | 27+ dependents at depth 2 (factory, every flow test, both parity tests) | The new router mounts here. `AppType` derives from it, so the dashboard's `hc` client sees the routes with no further work. |
| `repositoryMiddleware()` | `apps/api/src/middleware/repository.middleware.ts` | `createBeechApp()` + every app-level test | Binds the new `mediaLibraryRepository` per request, next to `contentViewRepository` (L201). |
| `D1MediaRepository` | `apps/api/src/shared/db/repositories/media.repository.d1.ts:L11` | factory, index.ts, repository middleware, 2 purge integration tests, its unit test | `registerUpload` gains the folder guard. Every other method is unchanged. |
| `PROTECTED_ROUTES` / `resolveRouteRule()` | `apps/api/src/middleware/permission.middleware.ts:L68`, `L223` | every `/api/*` request; read by both parity tests | Gains seven rows. |
| `OPERATION_CATALOG` | `packages/core/src/operations/catalog.ts:L93` | graph: `match.ts` + 2 tests; grep adds `factory.operations-parity.test.ts`, `packages/cli/src/sdk/create-sdk.ts`, `sdk-parity.test.ts`, `packages/mcp/src/catalog-search.ts` | Gains seven `agent` entries. The SDK parity test then requires seven SDK methods. |

**b) Architectural boundaries affected**

- `@beechcms/core` (pure, zero I/O):
  - new `media/media-library.ts` (constants, types, error codes, zod inputs, MIME→type, cursor codec, folder paths);
  - new `media/media-library.repository.ts` (`IMediaLibraryRepository` and its records);
  - `media/media.repository.ts`: `registerUpload` signature gains an optional `folderId`;
  - `oauth/role-guard.ts`: `SCOPE_GRANT_REQUIREMENTS['media:write']` gains `media:organize`;
  - `operations/catalog.ts`: seven entries;
  - `index.ts`: two re-exports.
- `apps/api`:
  - migration `0053_media_library_folders.sql`;
  - new slice `features/media-library/` (router + handlers);
  - new `shared/db/repositories/media-library.repository.d1.ts`;
  - `shared/db/repositories/media.repository.d1.ts` (folder guard);
  - `features/upload/index.ts` + `upload.schema.ts` (confirm `folderId`);
  - `middleware/permission.middleware.ts` (seven rows), `middleware/repository.middleware.ts`, `types.ts`, `routes.ts`;
  - tests in `features/media-library/test/integration/`, `features/upload/test/integration/`, `middleware/`,
    `shared/db/repositories/`, plus `factory.docs-parity.test.ts`.
- `packages/cli`: `src/sdk/operations.ts`, `src/sdk/types.ts` (seven methods, `confirm` body).
- `packages/testing`: two shared fixture helpers + a harness reset.
- `apps/dashboard`: **nothing** (rollout invariant: no dashboard change until Sprint 5).
- `docs/`: `reference/media-engine.md`, `manage/roles-permissions.md`.

**c) `graphify affected` impact analysis**

```
graphify affected "D1MediaRepository" --depth 2
- content-media-purge.integration.test.ts, trash-retention.integration.test.ts [imports]
- index.ts, repository.middleware.ts, factory.ts / createBeechApp() [imports, calls]
- media.repository.d1.test.ts [imports]          → its registerUpload test pins the bound values (L33-55): update.
- repository-privacy-middleware.test.ts          → constructs it; signature of the class unchanged.
  The two purge tests only construct the class and never call registerUpload. They keep passing.

graphify affected "MediaRepository" --depth 2
- No affected nodes found.
  → graph miss. grep finds the implementers and callers:
      apps/api/src/features/upload/media-transform.test.ts:L75   FixtureMediaRepository implements MediaRepository
      apps/api/src/features/upload/index.ts:L169, L263          the two registerUpload calls
      apps/api/src/shared/storage/upload.ts, stats.handler.ts, settings.handler.ts   getByKey/list/count/untrack only
  The new parameter is optional, so the fixture still satisfies the interface and the other callers do not change.

graphify affected "protectedRoutes" --depth 2
- factory.ts, index.ts, factory.operations-parity.test.ts, factory.docs-parity.test.ts, factory.csp.test.ts,
  factory.custom-routes.test.ts, 2 auth integration tests, 20+ flow tests [imports_from]
  → only the two parity tests depend on the route list itself. The others build the app and keep passing.

graphify affected "repositoryMiddleware()" --depth 2
- createBeechApp(), repository-privacy-middleware.test.ts / buildApp() + the same app-building tests
  → one more `context.set`. Nothing reads the variable outside the new slice.

graphify affected "OPERATION_CATALOG" --depth 1
- catalog.test.ts, match.ts, match.test.ts
  → graph miss on the consumers listed in a). Checked by hand:
      catalog.test.ts:L44   outsideApiProtected = /^\/api\/(v1\/public|webhooks|media|custom)(\/|$)/
                            `(\/|$)` does NOT match `/api/media-library/...`, so the new ops count as protected. Correct.
      sdk-parity.test.ts:L41 every agent op is an SDK method or one of the two reasoned omissions → T9.
      catalog-search.test.ts asserts only `media.downloadUrl` / `media.presign` lookups. Unaffected.

graphify path "uploadRoutes" "contentViewsApp"
- uploadRoutes <-- routes.ts --> contentViewsApp (2 hops). Slices meet only at the composition root.
```

Found by reading, not by the graph:

- **Test-side regression trap.** `permission.middleware.test.ts:L16` excludes
  `/^\/api\/(v1\/public|custom|webhooks|media)\b/` from the fail-closed completeness check. `\b` matches between
  `media` and `-`, so `/api/media-library/*` would be skipped silently. T5 changes `\b` to `(\/|$)`, the form
  `catalog.test.ts:L44` already uses.
- **Why the prefix is not `/api/media`.** `factory.ts:L259` registers `GET /api/media/:key{.+}` (public serving)
  before `app.route('/api', apiProtected)` (L275), so any `GET /api/media/...` is answered as a file. Hence
  `/api/media-library`.
- **`SCOPE_GRANT_REQUIREMENTS` is derived.** `factory.operations-parity.test.ts:L80` recomputes it from the route
  rule of every `agent` operation. With four `media:organize` routes in `media:write`, the test demands
  `media:organize` in that row.

### VETO Audit

- **Botanical invariant.**
  - All new SQL sits in `D1MediaLibraryRepository` and `D1MediaRepository`, behind core contracts, on two system
    tables (`media_folders`, `media_objects`) with no engine representation.
  - No `content_*` table, Branch ID, `apiToDb` or `dbToApi` path is touched. Handlers never see `D1Database`.
  - **PASS.**
- **VSA.**
  - The new slice `features/media-library/` imports only `@beechcms/core`, `shared/*` and `types`.
  - The upload slice learns about folders only through `MediaRepository.registerUpload(…, folderId)` and the error
    code constant in core. It never imports the library slice.
  - Test helpers needed by two files move to `@beechcms/testing` (Rule 1.1, 3.12).
  - **PASS.**
- **Cloudflare purity.**
  - One numbered migration. Every invariant that two requests can race on is enforced inside one SQL statement or one
    D1 batch: the sibling-unique index, the cycle and depth guards, the empty-folder guard, the folder-exists guard of
    confirm and move. D1 serializes writes, so a guarded statement sees a consistent state.
  - Foreign keys are a backstop only.
  - No transaction API, no background job.
  - **PASS.**
- **YAGNI cuts applied before drafting:**
  1. **No folder id at presign.** The folder is only needed when the row is written, so only confirm takes it.
  2. **No folder on the dev multipart upload.** `POST /api/upload` is a dev-only fallback. Its multipart contract stays
     as it is.
  3. **No separate rename and move routes for folders.** One `PATCH` handles name and parent, and one guarded
     statement applies both.
  4. **No total count on the file listing.** No consumer needs it before Sprint 4's `unused` filter, which brings its
     own exact total.
  5. **No uploader name join.** The listing returns the user id. The detail panel (Sprint 6) resolves names.
  6. **No Unicode case folding.** `COLLATE NOCASE` and `LIKE` fold ASCII only, the same precedent as `entry_templates`
     (`0051_entry_templates.sql`). Uploaded file names are already ASCII (`sanitizeFilename`, `upload/index.ts:L36`).
  7. **No per-folder size, no folder in the activity feed presentation.** The brief and Sprint 5 own them.
- **Decisions this plan takes (recorded in the ROADMAP):** the `/api/media-library` prefix; the folder is chosen at
  confirm; the folder rules and limits; `MEDIA_BULK_LIMIT = 50`; the `{ error: 'media_*' }` envelope; the activity
  shapes; `media:organize` added to `media:write`.

No violation remains. HANDOFF → executor.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

The dashboard page (Sprint 5), the "used by" and delete path (Sprint 4) and the picker (Sprint 7) all address files
through a listing and a folder model that do not exist yet. Sprint 4 attaches usage counts to a listing page and
filters it to `unused`, and Sprint 5 renders folders, breadcrumbs and paged lists. Both need the cursor contract, the
folder table and the file wire shape fixed first. Sprint 2 made `media:organize` a permission that gates nothing.
This sprint gives it its routes, so the `media:write` OAuth scope means what the role editor already shows.

The sprint follows VSA. The new surface is one slice, `features/media-library/`, with thin handlers over one core
contract, `IMediaLibraryRepository`. Its D1 implementation lives in `shared/db/repositories/` next to the saved views
implementation it copies. The upload slice joins in through the existing `MediaRepository` contract, not through an
import. No content table is involved, so the Botanical Engine is not touched. Keys, stored objects and public URLs
never change: a folder is a database row and a display name is a column (brief rules 2, 3, 4).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Request pipeline.** App-level middleware runs in this order: `repositoryMiddleware` (`factory.ts:L120`),
`seedRegistryMiddleware` (L139), `storageMiddleware` (L142), `queueMiddleware`, `authProvidersMiddleware`,
`rateLimiterMiddleware`, `observabilityMiddleware` (L150). Then the protected API: `authMiddleware({ acceptOAuth: true })`
(L231), `oauthScopeMiddleware()` (L234, fail-closed on `OPERATION_CATALOG`), `permissionMiddleware()` (L238,
fail-closed on `PROTECTED_ROUTES`), `agentIntentGate` (L240), then `protectedRoutes` (L243, order in `routes.ts:L62-83`).
`GET /api/media/:key{.+}` is served at L259, before `/api` is mounted at L275.

**Context variables used** (`apps/api/src/types.ts`): `mediaRepository` (L205), `jwtPayload`, `clock`, `idGenerator`,
`bucket` (`getUrl(key)`), `activityLogger`. New: `mediaLibraryRepository`.

**Media today.**
- `media_objects` (`0000_v040_base.sql:L181-191`): `key` PK, `filename`, `mime_type`, `size_bytes`, `uploaded_by`,
  `created_at`; indexes on `uploaded_by` and `created_at DESC`. No folder, no display name.
- `MediaRepository` (`packages/core/src/media/media.repository.ts:L16`) and `D1MediaRepository`: `registerUpload`
  (L34) is a two-statement batch. A storage bump guarded by "key absent" runs first, then `INSERT OR IGNORE`, and the
  method returns `changes === 1`.
- `POST /api/upload/confirm` (`features/upload/index.ts:L215-288`): an already tracked key answers 200 at once
  (L230-231). Then head, size, MIME and magic-byte checks, then `registerUpload`. If that returns false (a lost race),
  it answers 200 with no log. The body schema is `confirmRequestSchema` (`upload.schema.ts:L31`).
- Allowed MIME types (`isMimeAccepted`, `packages/core/src/media/file-types.ts:L448`) are images, documents and
  archives. There is no audio or video, so those types can only come from older rows.
- `DOCUMENT_MIME_TYPES` is exported from `file-types.ts:L348`.

**Patterns to copy.**
- Core contract + D1 implementation with injected id generator and clock: `IContentViewRepository`
  (`packages/core/src/dashboard-layout/content-view.repository.ts`), `D1ContentViewRepository`
  (`apps/api/src/shared/db/repositories/content-view.repository.d1.ts`). Unique-name clash detection: `isNameClash`
  in `entry-template.repository.d1.ts:L52`.
- Router as one method chain with `zodJson` ahead of the handler: `features/content/views.router.ts`. Query
  validation: `zodQuery(schema, onInvalid)` (`shared/utils/zod-query.ts:L23`). Body validation:
  `zodJson(schema, onInvalid)` (`shared/utils/zod-json.ts:L25`).
- Handlers: `features/content/handlers/views.ts`. Activity: `logActivity(context, …)`
  (`shared/services/activity-log/log-activity.ts`). The precedent for logging a bulk action once with a count is
  `settings.handler.ts:L483` (`op: 'orphans', count`).
- Wiring: `repository.middleware.ts:L75` (override type), `L201` (`context.set`); `types.ts:L259` (variable).
- Route rows: `permission.middleware.ts:L192-195` (the media block). Catalog entries: `catalog.ts:L261-265`.
- SDK: `packages/cli/src/sdk/operations.ts:L156-161` (`media` namespace), `types.ts:L153-160` (`MediaNamespace`).
  `create-sdk.ts` builds every method from the catalog, so a method is two lines and no code.
- Harness resets: `packages/testing/src/harness.ts:L71-72`, `seeds/provision.ts:L54-60` (`resetEntryTemplates`, with
  the try/catch for databases from before the migration).
- Integration test with real D1 + R2 and custom roles: `features/upload/test/integration/media-permissions.integration.test.ts`
  (`grantEditor` L30-41, `trackFile` L43-49).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Create:
- `apps/api/migrations/0053_media_library_folders.sql`
- `packages/core/src/media/media-library.ts`
- `packages/core/src/media/media-library.repository.ts`
- `packages/core/src/media/media-library.test.ts`
- `apps/api/src/shared/db/repositories/media-library.repository.d1.ts`
- `apps/api/src/features/media-library/index.ts` (router `mediaLibraryApp`)
- `apps/api/src/features/media-library/media-library.handlers.ts`
- `apps/api/src/features/media-library/test/integration/media-library-files.integration.test.ts`
- `apps/api/src/features/media-library/test/integration/media-library-folders.integration.test.ts`
- `apps/api/src/features/media-library/test/integration/media-library-permissions.integration.test.ts`
- `packages/testing/src/seeds/media.provision.ts`

Edit:
- `packages/core/src/index.ts`, `media/media.repository.ts`, `oauth/role-guard.ts`, `operations/catalog.ts`
- `apps/api/src/shared/db/repositories/media.repository.d1.ts` (+ its `.test.ts`)
- `apps/api/src/features/upload/index.ts`, `upload.schema.ts`, `test/integration/upload-confirm.integration.test.ts`,
  `test/integration/media-permissions.integration.test.ts` (helpers only)
- `apps/api/src/middleware/permission.middleware.ts` (+ its `.test.ts`), `middleware/repository.middleware.ts`,
  `types.ts`, `routes.ts`, `factory.docs-parity.test.ts`
- `packages/cli/src/sdk/operations.ts`, `packages/cli/src/sdk/types.ts`
- `packages/testing/src/seeds/provision.ts`, `packages/testing/src/harness.ts`, `packages/testing/src/index.ts`
- `docs/reference/media-engine.md`, `docs/manage/roles-permissions.md`

No dashboard file, no `docs/api/**` and no `packages/mcp/resources/**` file is touched.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1. Migration `0053_media_library_folders.sql`

The header comment follows `0051_entry_templates.sql`. It says what a folder is, that keys never encode folders, and
why the foreign keys have no `ON DELETE` (below). DDL, verbatim:

```sql
CREATE TABLE IF NOT EXISTS media_folders (
    id          TEXT    NOT NULL PRIMARY KEY,                     -- IIdGenerator.uuid()
    parent_id   TEXT    REFERENCES media_folders(id),             -- NULL = root
    name        TEXT    NOT NULL COLLATE NOCASE,                  -- trimmed, 1..80; unique among siblings (ASCII case-insensitive)
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_by  TEXT    NOT NULL                                  -- users.id of the last writer
);

-- NULL parents compare distinct in a plain UNIQUE index, so root siblings are folded to ''.
CREATE UNIQUE INDEX IF NOT EXISTS idx_media_folders_parent_name ON media_folders(IFNULL(parent_id, ''), name);

ALTER TABLE media_objects ADD COLUMN display_name TEXT;                                  -- NULL = show filename
ALTER TABLE media_objects ADD COLUMN folder_id    TEXT REFERENCES media_folders(id);     -- NULL = root

CREATE INDEX IF NOT EXISTS idx_media_folder ON media_objects(folder_id, created_at, key);
```

- **No `ON DELETE` (NO ACTION)** on purpose. Code never deletes a non-empty folder: the guard in T3 refuses it. NO
  ACTION is checked at the end of the statement, so the test reset's single `DELETE FROM media_folders` works.
  `RESTRICT` is checked row by row and would refuse it.
- Existing rows get `NULL` in both columns, so they sit at the root under their file name. No key changes.
- `ALTER … ADD COLUMN` is not idempotent. The migration runner applies each file once (`database_workflow.md`
  Step 3), like `0032`.

### T2. Core: `packages/core/src/media/media-library.ts` and `media-library.repository.ts`

MIT header, as the other core files. No I/O. Re-export both from `packages/core/src/index.ts` after L72.

Constants and vocabulary (verbatim):

```ts
export const MEDIA_FOLDER_NAME_MAX = 80
export const MEDIA_DISPLAY_NAME_MAX = 255
/** A root folder has depth 1. */
export const MAX_MEDIA_FOLDER_DEPTH = 8
export const MAX_MEDIA_FOLDERS = 1000
/** Keys per bulk request; same bound as the reviewed orphan cleanup (`STORAGE_ORPHAN_PAGE_LIMIT`). */
export const MEDIA_BULK_LIMIT = 50
export const MEDIA_LIBRARY_PAGE_DEFAULT = 50
export const MEDIA_LIBRARY_PAGE_MAX = 100
export const MEDIA_LIBRARY_SEARCH_MAX = 100

export const MEDIA_LIBRARY_TYPES = ['image', 'video', 'audio', 'document', 'other'] as const
export type MediaLibraryType = (typeof MEDIA_LIBRARY_TYPES)[number]
export const MEDIA_LIBRARY_SORTS = ['date', 'name', 'size'] as const
export type MediaLibrarySort = (typeof MEDIA_LIBRARY_SORTS)[number]
export type MediaLibraryOrder = 'asc' | 'desc'

export const MEDIA_LIBRARY_ERRORS = {
  INVALID_REQUEST: 'media_invalid_request',
  FILE_NOT_FOUND: 'media_file_not_found',
  FOLDER_NOT_FOUND: 'media_folder_not_found',
  FOLDER_NAME_TAKEN: 'media_folder_name_taken',
  FOLDER_NOT_EMPTY: 'media_folder_not_empty',
  FOLDER_CYCLE: 'media_folder_cycle',
  FOLDER_TOO_DEEP: 'media_folder_too_deep',
  FOLDER_LIMIT_REACHED: 'media_folder_limit_reached',
} as const
```

Pure functions (signatures verbatim, behaviour in prose):

```ts
export function mediaLibraryTypeOf(mimeType: string): MediaLibraryType
export interface MediaLibraryCursor { sort: MediaLibrarySort; order: MediaLibraryOrder; value: number | string; key: string }
export function encodeMediaLibraryCursor(cursor: MediaLibraryCursor): string
export function decodeMediaLibraryCursor(raw: string): MediaLibraryCursor | null
export interface MediaFolderPathSegment { id: string; name: string }
export function resolveMediaFolderPaths(
  folders: readonly Pick<MediaFolderRecord, 'id' | 'name' | 'parentId'>[],
): ReadonlyMap<string, readonly MediaFolderPathSegment[]>
```

- `mediaLibraryTypeOf`:
  - It reads the base type: the part before `;`, trimmed and lowercased, the same normalization as `isMimeAccepted`.
  - `image/*` → `image`, `video/*` → `video`, `audio/*` → `audio`; a member of `DOCUMENT_MIME_TYPES` → `document`;
    anything else, archives included → `other`.
  - The T3 SQL type filter must classify every row the same way. The integration matrix in T10 proves it.
- Cursor codec: base64url of the JSON object (`btoa`/`atob`, available in Workers and Node).
  - `decode` returns `null` for anything that is not base64url JSON of exactly that shape: unknown sort or order,
    `value` of the wrong primitive for its sort (number for `date`/`size`, string for `name`), or an empty `key`.
  - It never throws.
- `resolveMediaFolderPaths` maps each folder id to its path from the root down to that folder, the folder itself
  included. A folder whose parent is missing starts a path. A corrupt cycle stops at the first repeat instead of
  looping. Same input → same output.

Zod inputs (exported, parsed by the API; the shapes are the contract):

- `mediaFolderNameSchema`: string, trimmed, 1..`MEDIA_FOLDER_NAME_MAX`, refuses `/` and any control character
  (U+0000–U+001F, U+007F).
- `mediaLibraryListQuerySchema` (all raw query strings):
  - `folder`: optional; absent or `root` → `null`, otherwise the id.
  - `q`: optional, trimmed, max `MEDIA_LIBRARY_SEARCH_MAX`; empty → `null`.
  - `type`: optional member of `MEDIA_LIBRARY_TYPES` → `null` when absent.
  - `sort`: optional, default `date`.
  - `order`: optional; the default is `desc` for `date` and `size`, `asc` for `name` (an object-level transform).
  - `cursor`: optional raw string → `null` when absent.
  - `limit`: optional integer string 1..`MEDIA_LIBRARY_PAGE_MAX`, default `MEDIA_LIBRARY_PAGE_DEFAULT`.
- `renameMediaFileInputSchema`: `{ displayName: string (trimmed, 1..MEDIA_DISPLAY_NAME_MAX) | null }`. `null` resets
  to the file name.
- `moveMediaFilesInputSchema`: `{ keys: string[] (each min 1, 1..MEDIA_BULK_LIMIT, distinct), folderId: string | null }`.
- `createMediaFolderInputSchema`: `{ name: mediaFolderNameSchema, parentId: string | null }`, `parentId` defaults to
  `null`.
- `updateMediaFolderInputSchema`: `{ name?: mediaFolderNameSchema, parentId?: string | null }`, refined to at least one
  key present.

Wire shapes returned by the API (verbatim; Sprints 4, 5 and 7 build on them):

```ts
export interface MediaLibraryFile {
  key: string
  url: string                       // bucket.getUrl(key): the same URL fields store today
  name: string                      // displayName ?? filename
  displayName: string | null
  filename: string
  mimeType: string
  type: MediaLibraryType
  sizeBytes: number
  uploadedBy: string                // users.id; '' for rows tracked without a session
  createdAt: number                 // unix seconds
  folderId: string | null
  folderPath: readonly MediaFolderPathSegment[]   // root → containing folder; [] at the root
}

export interface MediaFolder {
  id: string
  name: string
  parentId: string | null
  fileCount: number                 // files directly inside, not in subfolders
  createdAt: number
  updatedAt: number
}
```

Repository contract, `media-library.repository.ts` (verbatim):

```ts
export interface MediaLibraryFileRecord {
  key: string
  filename: string
  displayName: string | null
  mimeType: string
  sizeBytes: number
  uploadedBy: string
  createdAt: number
  folderId: string | null
}

export interface MediaFolderRecord {
  id: string
  name: string
  parentId: string | null
  fileCount: number
  createdAt: number
  updatedAt: number
  updatedBy: string
}

export interface MediaLibraryQuery {
  /** null = root. Ignored when `search` is set: a search spans every folder. */
  folderId: string | null
  search: string | null
  type: MediaLibraryType | null
  sort: MediaLibrarySort
  order: MediaLibraryOrder
  cursor: MediaLibraryCursor | null
  limit: number
}

export interface MediaLibraryPage {
  items: MediaLibraryFileRecord[]
  /** Cursor of the last item when more items follow, else null. */
  nextCursor: MediaLibraryCursor | null
}

export interface NewMediaFolder { name: string; parentId: string | null }
export interface MediaFolderPatch { name?: string; parentId?: string | null }

export type MediaFolderWriteResult =
  | { ok: true; folder: MediaFolderRecord }
  | { ok: false; reason: 'not-found' | 'parent-not-found' | 'name-taken' | 'cycle' | 'too-deep' | 'limit-reached' }

export type MediaFolderDeleteResult =
  | { ok: true; folder: MediaFolderRecord }
  | { ok: false; reason: 'not-found' }
  | { ok: false; reason: 'not-empty'; files: number; folders: number }

export type MediaFilesMoveResult =
  | { ok: true; moved: number }
  | { ok: false; reason: 'folder-not-found' }
  | { ok: false; reason: 'files-not-found'; keys: string[] }

/**
 * Library view of tracked media (`media_objects`) and its virtual folders (`media_folders`).
 * Never changes a key, never touches storage. Every write is one statement or one D1 batch whose
 * guards decide the outcome; a 0-row write is re-read only to name the reason. Implementations own
 * id minting and timestamps (IIdGenerator / IClock injected).
 */
export interface IMediaLibraryRepository {
  listFiles(query: MediaLibraryQuery): Promise<MediaLibraryPage>
  getFile(key: string): Promise<MediaLibraryFileRecord | null>
  /** null resets to the file name. Returns null when the key is not tracked. */
  renameFile(key: string, displayName: string | null): Promise<MediaLibraryFileRecord | null>
  /** All or nothing. `moved` counts the files whose folder actually changed. */
  moveFiles(keys: readonly string[], folderId: string | null): Promise<MediaFilesMoveResult>
  /** Every folder (bounded by MAX_MEDIA_FOLDERS), ordered by name then id. */
  listFolders(): Promise<MediaFolderRecord[]>
  getFolder(id: string): Promise<MediaFolderRecord | null>
  createFolder(input: NewMediaFolder, updatedBy: string): Promise<MediaFolderWriteResult>
  updateFolder(id: string, patch: MediaFolderPatch, updatedBy: string): Promise<MediaFolderWriteResult>
  /** Deletes only an empty folder; returns the deleted row for the activity entry. */
  deleteFolder(id: string): Promise<MediaFolderDeleteResult>
}
```

`media.repository.ts`: the `registerUpload` signature becomes (verbatim)

```ts
  /**
   * Registers a file and counts its bytes toward total storage in one atomic step, in `folderId`
   * (null or omitted = root). Returns false, counting nothing, when the key is already registered
   * or `folderId` names no folder.
   */
  registerUpload(media: Omit<MediaObject, 'created_at'>, folderId?: string | null): Promise<boolean>;
```

`MediaObject` is unchanged. Its consumers (stats, settings, storage helpers) do not need the new columns.

### T3. `D1MediaLibraryRepository` and the `registerUpload` guard

`apps/api/src/shared/db/repositories/media-library.repository.d1.ts`, class `D1MediaLibraryRepository implements
IMediaLibraryRepository`, constructor `(db: D1Database, ids: IIdGenerator, clock: IClock)`. It copies the shape of
`D1ContentViewRepository` (row interface, `COLUMNS`, `toRecord`, `nowSeconds`) and of `isNameClash`
(`entry-template.repository.d1.ts:L52`).

**`listFiles`**
- Keyset pagination: it fetches `limit + 1` rows. The sort expression and its keyset comparison use the same
  expression:
  - `date` → `created_at`;
  - `size` → `size_bytes`;
  - `name` → `COALESCE(display_name, filename) COLLATE NOCASE`.
- Ties break on `key`, in the same direction as `order`. The cursor condition is `(expr, key)` strictly after the
  cursor in that direction. A file uploaded or deleted between pages therefore never makes another file skip or
  repeat.
- Folder: `folder_id IS ?` (binds NULL for the root). It is skipped entirely when `search` is set.
- Search: `display_name LIKE ? ESCAPE '\'` OR `filename LIKE ? ESCAPE '\'` with `%term%`. `\`, `%` and `_` in the
  term are escaped, so they match literally.
- Type filter: on the base MIME (lowercased, parameters stripped; the same rule as `mediaLibraryTypeOf`).
  - `image` / `video` / `audio`: prefix `image/` / `video/` / `audio/`;
  - `document`: `IN` the `DOCUMENT_MIME_TYPES` list;
  - `other`: none of the four.
- `nextCursor` is built from the last returned row's sort value and key, only when the extra row exists.

**`renameFile`**
One `UPDATE … SET display_name = ? WHERE key = ?`, then `getFile`. Returns `null` when 0 rows changed. Never touches
`key`, `filename` or `folder_id`.

**`moveFiles`**
- One `UPDATE media_objects SET folder_id = ?` whose `WHERE` requires all of:
  - the key is in the list, passed as one JSON array parameter through `json_each(?)` (D1 binds at most 100
    parameters; precedent `content.repository.d1.ts:L1420`);
  - `(SELECT COUNT(*) … WHERE key IN json_each(?)) = <list length>`;
  - the target is NULL or exists in `media_folders`;
  - `folder_id IS NOT ?`.
- The count guard makes it all or nothing. The `IS NOT` guard makes `changes` the number of files actually moved,
  so a move into the current folder is `{ ok: true, moved: 0 }`.
- When the statement changes 0 rows, it re-reads: a missing target folder → `folder-not-found`; missing keys →
  `files-not-found` listing them; otherwise `{ ok: true, moved: 0 }`.

**`listFolders` / `getFolder`**
`fileCount` comes from a `LEFT JOIN` on a grouped count of `media_objects.folder_id`, in the same query.

**`createFolder`**
- One `INSERT INTO media_folders … SELECT … WHERE` with these guards:
  - the parent is NULL or exists;
  - the parent's depth + 1 ≤ `MAX_MEDIA_FOLDER_DEPTH` (depth by a `WITH RECURSIVE` walk up from the parent);
  - `(SELECT COUNT(*) FROM media_folders) < MAX_MEDIA_FOLDERS`.
- A UNIQUE failure → `name-taken`.
- 0 rows → re-read in that order to name `parent-not-found`, `too-deep` or `limit-reached`.
- The id comes from `ids.uuid()`; `created_at` and `updated_at` from `clock`.

**`updateFolder`**
- One `UPDATE media_folders SET name = COALESCE(?, name), parent_id = <new or current>, updated_at, updated_by`
  whose `WHERE` also requires, when `parentId` is in the patch:
  - the new parent is NULL or exists;
  - the new parent is neither the folder nor one of its descendants (`WITH RECURSIVE` walk down from the folder);
  - the new parent's depth + the moved subtree's height ≤ `MAX_MEDIA_FOLDER_DEPTH`.
- The guards and the write are one statement, so two concurrent moves (A into B, B into A) can never both pass and
  form a cycle.
- A UNIQUE failure → `name-taken`.
- 0 rows → re-read to name `not-found`, `parent-not-found`, `cycle` or `too-deep`.
- Patching to the current name and parent succeeds and returns the row.

**`deleteFolder`**
- It reads the row first, for the result and the activity name.
- Then one `DELETE … WHERE id = ? AND NOT EXISTS (child folder) AND NOT EXISTS (file in it)`.
- 0 rows → re-read: gone → `not-found`, else `not-empty` with the direct `files` and `folders` counts.
- A file confirmed or moved into the folder in the meantime makes the guard refuse the delete: the file wins.

**`D1MediaRepository.registerUpload(media, folderId = null)`**
- Both statements of the existing batch gain the guard "`?` is NULL or the folder exists":
  - the storage bump (`media.repository.d1.ts:L36-38`);
  - the insert, which becomes `INSERT OR IGNORE INTO media_objects (key, filename, mime_type, size_bytes,
    uploaded_by, folder_id) SELECT ?, ?, ?, ?, ?, ? WHERE …`.
- A missing folder therefore inserts nothing and counts nothing, and the method returns false. The return rule is
  unchanged.
- `trackUpload`, `getByKey`, `list` and `count` are unchanged.

### T4. The `media-library` slice

`apps/api/src/features/media-library/index.ts` exports `mediaLibraryApp`, one method chain like `views.router.ts`.
Paths are relative to `/api/media-library`:

```ts
export const mediaLibraryApp = new Hono<AppEnv>()
  .get('/files', zodQuery(mediaLibraryListQuerySchema, rejectInvalidQuery), listFilesHandler)
  .post('/files/move', zodJson(moveMediaFilesInputSchema, rejectInvalidBody), moveFilesHandler)
  .patch('/files/:key', zodJson(renameMediaFileInputSchema, rejectInvalidBody), renameFileHandler)
  .get('/folders', listFoldersHandler)
  .post('/folders', zodJson(createMediaFolderInputSchema, rejectInvalidBody), createFolderHandler)
  .patch('/folders/:folderId', zodJson(updateMediaFolderInputSchema, rejectInvalidBody), updateFolderHandler)
  .delete('/folders/:folderId', deleteFolderHandler)
```

`routes.ts`: add `.route('/media-library', mediaLibraryApp)` right before `.route('/', uploadRoutes)` (L83).

`media-library.handlers.ts` holds the handlers above plus `rejectInvalidQuery` / `rejectInvalidBody`. Handlers stay
thin: validate → repository → project → log → respond.

**Error envelope.** `{ error: <code> }` plus the extra fields below. Messages are never part of the contract.

| Status | `error` | Extra fields | When |
|---|---|---|---|
| 400 | `media_invalid_request` | `field`: first issue path joined by `.`, `'body'` for non-JSON | query or body refused by its schema, or a cursor that does not decode or was minted for another `sort`/`order` (`field: 'cursor'`) |
| 404 | `media_file_not_found` | `keys` (move only) | rename of an untracked key; move naming untracked keys |
| 404 | `media_folder_not_found` | none | unknown `folder` query, move target, `parentId`, or `:folderId` |
| 409 | `media_folder_name_taken` | none | a sibling has that name (ASCII case-insensitive) |
| 409 | `media_folder_not_empty` | `files`, `folders` | delete of a non-empty folder |
| 409 | `media_folder_limit_reached` | none | `MAX_MEDIA_FOLDERS` folders exist |
| 422 | `media_folder_cycle` | none | move into itself or a descendant |
| 422 | `media_folder_too_deep` | none | create or move beyond `MAX_MEDIA_FOLDER_DEPTH` |

**Behaviour per handler**
- `listFilesHandler` → 200 `{ items: MediaLibraryFile[], nextCursor: string | null }`.
  - It loads `listFolders()` once, refuses an unknown `folder` with 404 (only when no search is set), and decodes
    the cursor (refused as above).
  - It calls `listFiles`, then projects every record: `url` from `bucket.getUrl`, `name`, `type` from
    `mediaLibraryTypeOf`, and `folderPath` from `resolveMediaFolderPaths`. It encodes `nextCursor`.
- `renameFileHandler` → 200 `MediaLibraryFile`.
  - `:key` is used as Hono hands it over (already decoded). An unknown key → 404.
- `moveFilesHandler` → 200 `{ moved: number }`. The result maps to 404s as in the table.
- `listFoldersHandler` → 200 `{ folders: MediaFolder[] }`.
- `createFolderHandler` → 201 `MediaFolder`.
- `updateFolderHandler` → 200 `MediaFolder`.
- `deleteFolderHandler` → 204.
- Reason mapping: `parent-not-found` → `media_folder_not_found`, `not-found` → `media_folder_not_found`.
- `updatedBy` is `jwtPayload.sub`.

**Activity** (via `logActivity`, after a successful write only; entity type always `media`):

| Route | `action` | `entityId` | `details` |
|---|---|---|---|
| PATCH `/files/:key` | `update` | key | `{ op: 'rename', name: <new effective name>, previous: <old effective name> }` |
| POST `/files/move` (`moved > 0` only) | `bulk_update` | target folder id or `'root'` | `{ op: 'move', count: moved, folderId, name: <target folder name> \| null }` |
| POST `/folders` | `create` | folder id | `{ op: 'folder_create', name, parentId }` |
| PATCH `/folders/:folderId` | `update` | folder id | `{ op: 'folder_update', name, parentId }` |
| DELETE `/folders/:folderId` | `delete` | folder id | `{ op: 'folder_delete', name }` |

### T5. Route gates

`permission.middleware.ts`: insert right after the `--- media: global scope only` block (L192-195), verbatim:

```ts
  // --- media library: global scope only. `files/move` is POST-only, so it never meets PATCH `files/:key`.
  { method: 'GET',    pattern: /^\/api\/media-library\/files$/,              requirement: perm('media:read',     'global') },
  { method: 'POST',   pattern: /^\/api\/media-library\/files\/move$/,        requirement: perm('media:organize', 'global') },
  { method: 'PATCH',  pattern: /^\/api\/media-library\/files\/[^/]+$/,       requirement: perm('media:organize', 'global') },
  { method: 'GET',    pattern: /^\/api\/media-library\/folders$/,            requirement: perm('media:read',     'global') },
  { method: 'POST',   pattern: /^\/api\/media-library\/folders$/,            requirement: perm('media:organize', 'global') },
  { method: 'PATCH',  pattern: /^\/api\/media-library\/folders\/[^/]+$/,     requirement: perm('media:organize', 'global') },
  { method: 'DELETE', pattern: /^\/api\/media-library\/folders\/[^/]+$/,     requirement: perm('media:organize', 'global') },
```

Confirm keeps `media:upload` (L193). Choosing a folder at upload needs no `media:organize`: brief rule 1 lets an
uploader-only role add files "to the library", and uploads go to the current folder (brief §4 Upload).

`permission.middleware.test.ts`:
- L16: `\b` → `(\/|$)` (see the Pre-Computation note).
- Add a `describe('resolveRouteRule — media library routes')` with one matrix `it()`, the shape of L60-77, listing
  the seven method/path pairs with their requirement.

### T6. OAuth scope and catalog

`packages/core/src/oauth/role-guard.ts:L64`, verbatim:

```ts
  'media:write': ['media:delete', 'media:delete_any', 'media:organize', 'media:upload'],
```

`packages/core/src/operations/catalog.ts`: append after `media.delete` (L265), verbatim:

```ts
  agent('media.list', 'GET', '/api/media-library/files', 'media:read', 'read', 'List, search and filter the files of the media library', DOCS_MEDIA),
  agent('media.move', 'POST', '/api/media-library/files/move', 'media:write', 'write', 'Move media files to a folder or to the root', DOCS_MEDIA),
  agent('media.rename', 'PATCH', '/api/media-library/files/:key', 'media:write', 'write', "Set or clear a media file's display name", DOCS_MEDIA),
  agent('media.listFolders', 'GET', '/api/media-library/folders', 'media:read', 'read', 'List the folders of the media library', DOCS_MEDIA),
  agent('media.createFolder', 'POST', '/api/media-library/folders', 'media:write', 'write', 'Create a media library folder', DOCS_MEDIA),
  agent('media.updateFolder', 'PATCH', '/api/media-library/folders/:folderId', 'media:write', 'write', 'Rename or move a media library folder', DOCS_MEDIA),
  agent('media.deleteFolder', 'DELETE', '/api/media-library/folders/:folderId', 'media:write', 'write', 'Delete an empty media library folder', DOCS_MEDIA),
```

`media.deleteFolder` is `write`, not `destructive`. Only empty folders can be deleted and nothing else is lost (the
same reasoning as `views.delete`, L224).

### T7. Confirm into a folder (upload slice)

- `upload.schema.ts:L31`: `confirmRequestSchema` gains `folderId: z.string().min(1).nullable().optional()`. Keep the
  object-level error message.
- `index.ts` confirm handler (L215-288):
  - The "already tracked" early return (L230-231) stays first and ignores `folderId`. Re-confirming never moves a
    file.
  - `registerUpload(…, folderId ?? null)`. When it returns false, `getByKey`:
    - a row exists → the current 200 (lost race);
    - no row → 404 `{ error: MEDIA_LIBRARY_ERRORS.FOLDER_NOT_FOUND }`, with nothing registered or counted. The
      object is **not** discarded, so the client can confirm again into another folder or the root.
  - The import presign prefix and the dev multipart route are unchanged.

### T8. Wiring

- `types.ts`: after L261 add `/** Library view of media files and their virtual folders. */ mediaLibraryRepository: IMediaLibraryRepository`.
- `repository.middleware.ts`:
  - override `mediaLibraryRepository?: IMediaLibraryRepository` next to L76;
  - after L202, `context.set('mediaLibraryRepository', overrides?.mediaLibraryRepository ?? new D1MediaLibraryRepository(database, resolvedIdGenerator, resolvedClock))`.

### T9. SDK (`packages/cli`)

- `src/sdk/operations.ts`, `media` namespace (L156-161): add `list: 'media.list'`, `move: 'media.move'`,
  `rename: 'media.rename'`, `listFolders: 'media.listFolders'`, `createFolder: 'media.createFolder'`,
  `updateFolder: 'media.updateFolder'`, `deleteFolder: 'media.deleteFolder'`. `SDK_OMITTED_OPERATIONS` stays exactly
  two entries.
- `src/sdk/types.ts`, `MediaNamespace` (L153), verbatim additions:

```ts
  confirm(body: { key: string; folderId?: string | null }): Promise<WriteOutcome<{ url: string }>>
  list(query?: SdkQuery): Promise<SdkJson>
  move(body: { keys: string[]; folderId: string | null }): Promise<WriteOutcome<SdkJson>>
  rename(key: string, body: { displayName: string | null }): Promise<WriteOutcome<SdkJson>>
  listFolders(): Promise<SdkJson>
  createFolder(body: { name: string; parentId?: string | null }): Promise<WriteOutcome<SdkJson>>
  updateFolder(folderId: string, body: { name?: string; parentId?: string | null }): Promise<WriteOutcome<SdkJson>>
  deleteFolder(folderId: string): Promise<WriteOutcome<SdkJson>>
```

(`confirm` replaces its current line.) `create-sdk.ts` needs no change. The MCP server finds the seven operations
through `catalog-search.ts`, which reads the catalog, so `packages/mcp/src` needs no change either.

### T10. Test support (`packages/testing`)

- `src/seeds/media.provision.ts` (new):
  - `trackMediaFile(db: D1Database, row: { key: string; filename?: string; mimeType?: string; sizeBytes?: number;
    uploadedBy?: string; createdAt?: number; folderId?: string | null; displayName?: string | null }): Promise<void>`
    inserts one `media_objects` row. Defaults: filename = key, `image/png`, 16 bytes, `''`, 100, NULL, NULL.
  - `resetMediaLibrary(db)`: `UPDATE media_objects SET folder_id = NULL`, then `DELETE FROM media_folders`, inside a
    try/catch for databases from before `0053`, like `resetEntryTemplates`.
- `src/seeds/provision.ts`: `grantCustomRole(db: D1Database, userId: string, permissions: readonly string[], scope?:
  string): Promise<string>` creates a non-system role holding exactly `permissions` and assigns it at `scope` (default
  `'*'`). It returns the role id and mints ids from a module counter: the shape of `grantEditor` in
  `media-permissions.integration.test.ts:L30-41`.
- `harness.ts`: call `resetMediaLibrary(options.db)` after L72. `index.ts`: export the three helpers.
- `media-permissions.integration.test.ts`: `grantEditor` and `trackFile` delegate to the shared helpers (arrangement
  only; no assertion changes).

### T11. Tests (behaviour list; bodies follow `testing_conventions.md`)

The fixture source for every integration file is the canonical users from `createTestHarness`. Permissions come from
`grantCustomRole`, at `*` unless stated. Files come from `trackMediaFile`: direct SQL is allowed because
`media_objects` is a structural table, and controlled `created_at` / size / MIME cannot come through confirm. Each
file needs a Rule 6.2 comment saying so. Each `beforeEach` deletes `media_objects` and non-system roles, as the
media-permissions file does. Every refusal asserts status and `error`. Every write asserts persisted state, and every
refusal asserts that nothing changed.

**Unit — `packages/core/src/media/media-library.test.ts`** (inline input; malformed values are deliberate)
- `mediaLibraryTypeOf` maps image, video, audio prefixes, every `DOCUMENT_MIME_TYPES` member, and archives to their
  type, ignoring case and parameters.
- The cursor codec round-trips each sort, and decoding returns null for non-base64, non-JSON, unknown sort or order,
  a value of the wrong type for its sort, and an empty key.
- `resolveMediaFolderPaths` returns root-to-folder paths, starts a path at a folder with a missing parent, and stops
  on a corrupt cycle.
- `mediaFolderNameSchema` trims, and refuses empty, 81 characters, `/` and a control character (matrix).
- `mediaLibraryListQuerySchema` defaults to `date desc` / `name asc` / limit 50, maps `root` to null, and refuses
  limit 0 and 101 (matrix).
- `moveMediaFilesInputSchema` refuses 0 keys, 51 keys and duplicate keys.
- `updateMediaFolderInputSchema` refuses an empty object.

**Unit — `apps/api/src/shared/db/repositories/media.repository.d1.test.ts`** (existing mock-DB style)
- Update the `registerUpload` case: both statements bind the folder id (NULL when omitted) after their existing
  values.
- Add: `registerUpload` reports false when the guarded insert changes nothing.

**Unit — `apps/api/src/middleware/permission.middleware.test.ts`**
- The completeness test now covers `/api/media-library/*` (L16 fix).
- Every media library route resolves to its own requirement (T5 matrix).

**Integration — `features/media-library/test/integration/media-library-files.integration.test.ts`** (real D1;
`describe('media-library slice — files (real D1)')`, caller holds `media:read` + `media:organize`)
- GET `/files` at the root lists only root files, newest first, each with `name`, `type`, `url` and an empty
  `folderPath`.
- GET `/files?folder=<id>` lists only that folder's direct files, each with its `folderPath`.
- An unknown `folder` answers 404 `media_folder_not_found`.
- Every sort and order, read with `limit=2`, yields the same sequence as one unbounded page, with ties broken by key
  (matrix over date/name/size × asc/desc, rows with equal sort values included).
- A file inserted ahead of the cursor between two pages is neither repeated nor makes a file skip.
- `q` matches display name and file name case-insensitively across every folder, ignoring `folder`, and returns each
  match's `folderPath`.
- `q` containing `%` or `_` matches those characters literally.
- `type` returns exactly the files of each type, and `other` returns the archive (matrix).
- A cursor minted for another sort, and a malformed cursor, answer 400 `media_invalid_request` with `field: 'cursor'`.
- `limit=101` answers 400 with `field: 'limit'`.
- PATCH `/files/:key` sets the display name: `name` changes, `key` / `filename` / `url` do not. The row is
  persisted and one `update` activity row with `op: 'rename'` is written.
- PATCH with `displayName: null` resets `name` to the file name.
- PATCH with 256 characters answers 400 and leaves the row unchanged.
- PATCH of an untracked key answers 404 `media_file_not_found`.
- POST `/files/move` moves every listed file. `moved` equals the count, rows are persisted, and exactly one
  `bulk_update` activity row carries `count`.
- A move naming one untracked key answers 404 with `keys: [<that key>]` and moves none of the others.
- A move to an unknown folder answers 404 `media_folder_not_found` and moves nothing.
- A move into the current folder answers 200 `moved: 0` and writes no activity row.
- After a rename and a move, `GET /api/media/<key>` still serves the same bytes (needs `MEDIA_BUCKET`; regression
  guard for brief rule 2).

**Integration — `media-library-folders.integration.test.ts`** (real D1 + R2 for the race test;
`describe('media-library slice — folders (real D1)')`, caller holds `media:read` + `media:organize` + `media:upload`)
- POST `/folders` at the root answers 201 with `fileCount: 0`. The row is persisted and a `create` activity row with
  `op: 'folder_create'` is written.
- GET `/folders` returns the flat list with `parentId` and direct-only `fileCount`.
- A sibling name differing only in ASCII case answers 409 `media_folder_name_taken` with the folder count unchanged,
  and the same name under another parent answers 201.
- Two concurrent creates of the same name yield one 201 and one 409, and one row.
- Name refusals (empty, 81 characters, `/`) answer 400 (matrix) and create nothing.
- An unknown `parentId` answers 404 `media_folder_not_found`.
- Creating at depth 9 answers 422 `media_folder_too_deep`.
- With `MAX_MEDIA_FOLDERS` rows present (batch-inserted in arrange), a create answers 409
  `media_folder_limit_reached`.
- PATCH renames, and a rename onto a sibling's name answers 409.
- PATCH moving a folder into itself or into its descendant answers 422 `media_folder_cycle`, and the parent is
  unchanged (matrix).
- PATCH moving a subtree so its deepest folder would exceed depth 8 answers 422 `media_folder_too_deep`.
- PATCH to the current parent and name answers 200 with the row unchanged.
- PATCH with `{}` answers 400.
- Renaming and moving a folder leaves every contained file's `key` and `folder_id` unchanged.
- DELETE of an empty folder answers 204. The row is gone and a `delete` activity row with `op: 'folder_delete'` is
  written.
- DELETE of a folder holding one file and one subfolder answers 409 `media_folder_not_empty` with `files: 1,
  folders: 1`, and the folder stays.
- DELETE of an unknown folder answers 404.
- A delete racing a confirm into the same folder never leaves a `media_objects` row pointing at a missing folder.
  Invariant assertion over `Promise.all`; regression guard for "the file wins".

**Integration — `media-library-permissions.integration.test.ts`** (real D1)
- Every media library route refuses a holder of all four content permissions without any media permission with 403
  `forbidden` (matrix; nothing written).
- A `media:read` holder reads `/files` and `/folders`, and every write route answers 403 `forbidden` (matrix;
  nothing written).
- A `media:organize` holder without `media:read` creates a folder (201) and is refused the two reads.
- A holder of `media:read` + `media:organize` at a seed scope is refused every route.

**Integration — `features/upload/test/integration/upload-confirm.integration.test.ts`** (extend; real D1 + R2)
- Confirm with `folderId` registers the file in that folder and counts its bytes once.
- Confirm with an unknown `folderId` answers 404 `media_folder_not_found`, writes no row, leaves the storage counter
  unchanged and keeps the object in the bucket.
- Re-confirming a registered key with another `folderId` answers 200 and leaves its folder unchanged.

**Parity (existing, must stay green with no edits beyond those listed):**
- `factory.operations-parity.test.ts`, with T6's derived row.
- `packages/cli/src/test/sdk-parity.test.ts`, with T9.
- `packages/core/src/operations/catalog.test.ts`.
- `factory.docs-parity.test.ts`: add `'/api/media-library': 'media-engine.md'` to `routeDocMap` (L45-55), so the
  doc must name the prefix.

### T12. Docs

- `docs/reference/media-engine.md`:
  - New section `## Media library — /api/media-library` before "Storage diagnostics" (L214), covering:
    - the seven routes with their permission;
    - the listing query parameters and defaults;
    - the cursor rules (opaque; bound to `sort` + `order`);
    - the `MediaLibraryFile` and `MediaFolder` shapes;
    - the folder rules and limits (T2 constants);
    - the error table (T4);
    - the activity entries (T4);
    - "keys, objects and URLs never change".
  - In the Confirm section (L90), document `folderId` and its 404.
- `docs/manage/roles-permissions.md`, Platform Gates table after "Media delete" (L83):
  - "Media library browse" | `GET /api/media-library/files`, `/folders` | `media:read` at `*`;
  - "Media organize" | `POST /files/move`, `PATCH /files/:key`, `POST`/`PATCH`/`DELETE /folders…` |
    `media:organize` at `*`. Not limited to the uploader.
- `packages/mcp/resources/` is bundled from `docs/`. Never edit it.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
pnpm --filter @beechcms/core run build
npx tsc --noEmit                      # in packages/core, apps/api, apps/dashboard, packages/cli, packages/testing
pnpm beech db:reset                   # applies 0053 on a fresh database
pnpm beech db:migrate                 # second run is a no-op
pnpm beech test --diff
cd apps/api && npx vitest run src/factory.operations-parity.test.ts src/factory.docs-parity.test.ts src/middleware/permission.middleware.test.ts src/shared/db/repositories/media.repository.d1.test.ts
cd apps/api && npx vitest run --config vitest.workers.config.ts media-library upload-confirm media-permissions
cd packages/cli && npx vitest run src/test/sdk-parity.test.ts
cd packages/core && npx vitest run src/media/media-library.test.ts src/operations/catalog.test.ts
pnpm docs:check
pnpm lint
graphify update . --force
```

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `0053_media_library_folders.sql` applies on a fresh database and on one built from `0052`. Existing
      `media_objects` rows keep their key and read as root files under their file name.
- [ ] The T1 DDL, T2 constants / error codes / interfaces / signatures, T5 rows, T6 row and entries and T9 methods
      are present verbatim.
- [ ] `@beechcms/core` stays zero-I/O and builds. `MediaObject` is unchanged.
- [ ] The seven routes answer as T4 specifies. Every sort and order paginates with no skip or repeat, ties are broken
      by key, and a search spans all folders with `folderPath` on each item.
- [ ] No library operation changes a key, `filename`, a stored object or a public URL.
- [ ] The folder rules hold under concurrency: sibling uniqueness, depth ≤ 8, ≤ 1000 folders, no cycle, delete
      only when empty. A file confirmed or moved into a folder wins over its deletion.
- [ ] Move is all or nothing. A move into the current folder is a 200 no-op.
- [ ] Confirm with `folderId` files the upload there. An unknown folder registers and counts nothing and answers 404
      `media_folder_not_found`. Re-confirm never moves.
- [ ] Every write logs exactly the T4 activity entry, and a bulk move is logged once with its count.
- [ ] Reads need `media:read@*`, writes need `media:organize@*`, and seed-scoped grants confer nothing.
- [ ] `SCOPE_GRANT_REQUIREMENTS['media:write']` matches T6, and the operations, docs and SDK parity tests pass.
- [ ] The completeness test in `permission.middleware.test.ts` covers `/api/media-library/*`.
- [ ] No file under `apps/dashboard`, `docs/api/` or `packages/mcp/resources/` changed.
- [ ] Section 5 is green: builds, `tsc --noEmit` in five packages, `pnpm beech test --diff`, `pnpm docs:check`,
      `pnpm lint`.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Any dashboard change: page, tree, picker, activity feed labels for the new `op` values, hooks or locale strings.
  ROADMAP entry 5 (`MediaLibraryDashboard`) and entry 7 (`MediaPickerDashboard`).
- "Used by", usage counts on a page, the `unused` filter and its total, and any delete of files, single or bulk.
  The existing `DELETE /api/upload/:key` and the orphan delete are untouched. ROADMAP entry 4
  (`MediaUsageAndDeleteApi`).
- Retiring or reshaping `/api/content/stats/media-library`, `/unused-media` or the Settings storage routes. ROADMAP
  entry 6.
- A folder on presign or on the dev multipart `POST /api/upload`, and a `folderId` option on the SDK helper
  `media.uploadFile`.
- Uploader names, per-folder sizes, total counts on the listing, Unicode case folding, tags, alt text and any other
  metadata (brief §5).
- Any change to public serving, transforms, caching headers, the MIME allowlist or `MediaObject`.
- Editing `packages/mcp/src`, `docs/api/**` or `packages/mcp/resources/**`.
