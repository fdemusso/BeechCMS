# Sprint Plan: MediaLibraryDashboard (ROADMAP entry 5)

Feature brief: `stages/00_ideation/output/feature_brief.md` (§1, rules 1, 2, 3, 4, 9, 13; §3 stories 1–8; §4 "Listing,
search and scale", "Folders and moving", "Upload", "Dashboard").
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 5. Entries 1–4 (`MediaUsageDetection`
`06b5e4e6`, `MediaPermissions` `3e35e45b`, `MediaFoldersApi` `ca33c9ba`, `MediaUsageAndDeleteApi` `0c9b99da`) have
shipped and are archived in `docs/Sprints/`. The decisions this plan takes are added to the ROADMAP under "Decisions
recorded at planning time".

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` (35 052 nodes, 51 626 edges, 3 280 communities) before any query.

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `usePermissions()` | `apps/dashboard/src/features/shared/hooks/use-permissions.ts:L60` | degree 72 | Every gate of this sprint (`media:read`, `media:upload`, `media:organize`) is answered by `canGlobally`. Not modified. |
| `rpc` | `apps/dashboard/src/lib/rpc.ts:L16` | degree 46 | The typed client. `rpc.api["media-library"]` already exists because `mediaLibraryApp` is chained into `AppType` (`apps/api/src/routes.ts:L87`). No hand-written DTO. |
| `AppShell()` | `apps/dashboard/src/features/navigation/components/app-shell.tsx:L25` | degree 15 | The page chrome. The new page uses it the same way `pages/schema.tsx` does. Not modified. |
| `uploadFile()` | `apps/dashboard/src/lib/upload.ts:L8` | `affected --depth 2`: 12 nodes (media field, rich text, avatar settings, their tests) | The library needs folder, progress and the key. `uploadFile` is **not** changed, so none of its 12 dependants move. The new `uploadMediaFile` lives beside it. |
| `getContentCategoryMenu()` | `apps/dashboard/src/config/dashboard-menu.ts:L64` | `affected --depth 2`: sidebar, palette navigation provider, the menu test, every page through `AppShell` | Gains the Media library item, so both the sidebar and the command palette show it from one source. |

**b) Architectural boundaries affected**

- `@beechcms/core`: **untouched**. The dashboard consumes the existing exports: `MediaLibraryFile`, `MediaFolder`,
  `MediaLibraryFilesResponse`, `MEDIA_LIBRARY_ERRORS`, `MEDIA_BULK_LIMIT`, `MAX_MEDIA_FOLDER_DEPTH`,
  `MEDIA_DISPLAY_NAME_MAX`, `MEDIA_LIBRARY_SEARCH_MAX`, `mediaFolderNameSchema`, `resolveMediaFolderPaths`,
  `isTransformableMime`, `isMimeAccepted`.
- `apps/api`: **untouched**. Every route this sprint calls shipped in Sprints 3 and 4. `POST /api/upload/confirm` already
  takes `folderId`.
- `apps/dashboard`: NEW slice `src/features/media-library/`; NEW page `src/pages/media-library.tsx` with route, lazy
  chunk and prefetch entry; `src/lib/upload.ts` (NEW `uploadMediaFile`); `src/config/dashboard-menu.ts` (`readMedia`
  gate + item, passed by `app-sidebar.tsx` and `navigation-provider.ts`); `features/settings/lib/activity-presentation.ts`
  (media activity labels, which the ROADMAP assigns to Sprint 5); five locale files.

**c) `graphify affected` impact analysis**

- `affected "uploadFile()" --depth 2` → `media.tsx`, `RichtextEditor.tsx`, `settings.api.ts`, `upload.test.ts`,
  `edit-media.test.tsx`, `registry.ts`, `richtext.tsx`, the richtext barrel, `richtext-editor-cleanup.test.tsx`,
  `use-notification-pref-toggle.test.tsx`, `use-settings.ts`. **Guard:** `uploadFile` and `deleteUpload` keep their
  code, signatures and tests byte-identical; the new function shares no state with them.
- `affected "getContentCategoryMenu()" --depth 2` → `dashboard-menu.test.ts`, `AppSidebar`, `navigation-provider.ts`,
  and every page through `AppShell`.
  - **Breaking-change guard:** `MenuGates` gains a required `readMedia`. Both constructors (`app-sidebar.tsx:L63-68`,
    `navigation-provider.ts:L25-30`) and the test helper `gates()` (`dashboard-menu.test.ts:L19-21`, default `false`)
    are updated in the same change. With `readMedia: false` the existing assertions (`[]`, 3 items) still hold.
- `affected "describeActivity()" --depth 2` → `security-tab.tsx` (`ActivityRow`), `account-tab.tsx`,
  `settings-dialog.tsx`, `activity-presentation.test.ts`, `security-tab.test.tsx`. Only the `media` branch changes;
  rows without an `op` render as today.
- `path "createNavigationProvider()" "AppSidebar"` → 3 hops through `config/dashboard-menu.ts`, no slice-to-slice edge.
  The new slice is imported only by `src/pages/media-library.tsx` (a composition root).

### VETO Audit

- **YAGNI:**
  - One slice, one page. There is no new endpoint, no new permission, no new query library and no new drag-and-drop
    library.
  - Native HTML5 drag and drop serves both desktop files and file-to-folder moves. `@dnd-kit` is for sortable lists
    and cannot receive desktop files.
  - The folder tree is a disclosure list (nested buttons with `aria-expanded`), not an ARIA `tree` widget with its own
    keyboard model. Every action it offers is also reachable by Tab and through the move dialog.
  - There is no detail panel, no delete, no copy-URL action and no "used by". These are Sprint 6.
  - The existing `formatBytes` copies in the settings slice stay where they are. The slice gets its own
    (no cross-slice import).
- **Botanical invariant:** the dashboard never touches D1. Every read and write goes through `rpc` to routes that use
  core repositories. Field and branch names are not involved: the library is not seed content.
- **VSA:**
  - `features/media-library` imports only `@/lib/*`, `@/components/*`, `@/features/shared` (permissions) and
    `@/features/navigation` (page chrome, via the page).
  - Patterns from `features/content-gallery` are **copied in shape**, never imported.
  - The activity labels stay in the settings slice that owns `describeActivity`.
  - The command palette reads the menu builders in `src/config`, not a slice.
- **Cloudflare purity:**
  - Bytes go browser → R2 through the presigned PUT. The Worker never receives them (brief rule 9).
  - Thumbnails use the existing transform preset (`?preset=thumbnail`); without the `IMAGES` binding it passes the
    original through (`media-transform.ts:L142-149`).
- **Outcome:** no violation. Plan approved as below. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprints 1–4 built the whole server side: one usage detection, media permissions, folders, listing, rename, move, "used
by" and one deletion path. No editor can see any of it yet. The rollout invariant held: nothing in the dashboard
changed except the role editor.

This sprint gives the library its first surface: a sidebar page where an editor browses, searches, uploads into and
organizes files. It must come before Sprint 6 (detail panel, deletion, `Unused`, convergence of the old storage
surfaces) and Sprint 7 (the picker in the media field). Both build on the component made here:
- Sprint 6 adds panels and dialogs to this browser.
- Sprint 7 embeds it without page chrome.

So the browser is built **controlled and chrome-free** from day one:
- its location (folder, search, filter, sort) comes in as props, so the page binds it to the URL and the picker will
  bind it to local state;
- the page owns the header and the upload queue.

VSA: one new slice, imported only by its page. Botanical engine: untouched. The dashboard only calls routes that go
through `@beechcms/core` contracts.

**Before you design a screen (design system #patterns), answered:**
1. *Why open it?* To find an upload, put new files somewhere sensible, or tidy folders, without opening an entry.
2. *What were they just doing?* Usually editing content, or holding files on the desktop that they want to put in.
3. *What next?* Open the file, move it, rename it, or create a folder. Deleting and "used by" come in Sprint 6.
4. *Left out:* the detail panel, delete, copy URL, usage counts and the storage meter (Sprint 6), and choosing a file
   for a field (Sprint 7).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**API the dashboard will call** (all shipped; `apps/api/src/features/media-library/index.ts:L36-45`, handlers in
`media-library.handlers.ts`):

| Call | Gate | Success | Failures the UI handles |
|------|------|---------|-------------------------|
| `GET /api/media-library/files?folder&q&type&sort&order&cursor&limit` | `media:read@*` | 200 `MediaLibraryFilesResponse` (`items`, `nextCursor`, `unused: null`) | 404 `media_folder_not_found` (only when neither `q` nor `unused` is set, L131-134); 400 `media_invalid_request` `field: 'cursor'` |
| `GET /api/media-library/folders` | `media:read@*` | 200 `{ folders: MediaFolder[] }` (all of them, ≤ 1000) | — |
| `POST /api/media-library/folders` `{ name, parentId }` | `media:organize@*` | 201 `MediaFolder` | 404 `media_folder_not_found` (parent); 409 `media_folder_name_taken` / `media_folder_limit_reached`; 422 `media_folder_too_deep`; 400 `media_invalid_request` |
| `PATCH /api/media-library/folders/:folderId` `{ name?, parentId? }` | `media:organize@*` | 200 `MediaFolder` | same, plus 422 `media_folder_cycle` |
| `DELETE /api/media-library/folders/:folderId` | `media:organize@*` | 204 | 404; 409 `media_folder_not_empty` `{ files, folders }` |
| `PATCH /api/media-library/files/:key` `{ displayName }` | `media:organize@*` | 200 `MediaLibraryFile` | 404 `media_file_not_found` |
| `POST /api/media-library/files/move` `{ keys, folderId }` (1..50 distinct) | `media:organize@*` | 200 `{ moved }` | 404 `media_folder_not_found`; 404 `media_file_not_found` + `keys` |
| `POST /api/upload/presign` `{ filename, mimeType, sizeBytes }` | `media:upload@*` | 200 `{ uploadUrl, key, expiresIn }` | 400 `{ error: <English text> }` (size or type); 501 / `presigned_urls_require_s3_credentials` → dev fallback |
| `POST /api/upload/confirm` `{ key, folderId? }` | `media:upload@*` | 200 `{ url }` (no key) | 400 (content, size, type); 404 `media_folder_not_found` when the folder was deleted (the object stays) |
| `POST /api/upload` multipart (dev only) | `media:upload@*` | 200 `{ url, key }`, always at the root | 400 |

- Library errors are `{ error: 'media_*' }`, not problem documents. `problemCode()` (`lib/http/api-error.ts:L53`)
  does not read them; `ApiError.data.error` does.
- `MediaLibraryFile.createdAt` is in unix seconds. `RelativeTime` (`components/ui/relative-time.tsx:L9`) accepts
  seconds.
- `url` is `bucket.getUrl(key)` with no query string. The thumbnail is `${url}?preset=thumbnail`: a 200×200 crop,
  default preset (`packages/core/src/media/media-transform.ts:L32`). Only for `isTransformableMime(mimeType)` (L184);
  anything else is refused with 400 `media_not_transformable`.

**Dashboard plumbing**

- Router `App.tsx:L156-323`: gated pages use `loader: prefetchLoader` + `<ProtectedRoute>` (analytics, L203-211). Lazy
  pages: `pages/lazy-pages.tsx:L9-17`, importers `pages/page-chunks.ts:L8-18`, `chunkFor` L27-35. Page wrapper:
  `pages/schema.tsx:L11-27`.
- Menu `config/dashboard-menu.ts` (`MenuGates` L40-45, `getContentCategoryMenu` L64-85) feeds `AppSidebar`
  (`app-sidebar.tsx:L63-68`, L83) and the palette (`navigation-provider.ts:L25-35`), which turns every enabled,
  implemented `NavItem` into a `navigate` row: a menu item **is** the palette entry.
- Permissions: `usePermissions().canGlobally(p)` (`features/shared/hooks/use-permissions.ts:L69`).
- `rpc` (`lib/rpc.ts:L16`) throws `ApiError` on non-2xx. Slice API pattern: `features/entry-templates/api/entry-templates.api.ts:L8-57`;
  fetch-stub tests: `features/entry-templates/test/unit/entry-templates.api.test.ts:L19-33`. `hc` puts a path
  parameter as given, so keys are `encodeURIComponent`-ed (`lib/upload.ts:L42-48`).
- Queries: `features/entry-templates/hooks/use-entry-templates.ts:L24-36` (query), L144-161 (mutation + invalidate);
  `useInfiniteQuery` at `features/content-kanban/hooks/use-kanban-column-query.ts:L29`.
- A 403 on any query triggers one profile refresh (`lib/forbidden-refresh.ts:L27`); a 401 ends in the global redirect
  to `/admin/login` (`lib/api.ts:L77-81`), so "expired session" needs nothing page-level.
- Upload today (`lib/upload.ts:L8-40`): presign → `fetch` PUT (no progress) → confirm without `folderId`; multipart
  fallback on 501.
- UI parts exist and are reused: `Button`, `ConfirmDialog`, `Dialog`, `Sheet`, `DropdownMenu`, `Tooltip`, `Field*`,
  `Input`, `InputGroup*`, `Select*`, `Checkbox`, `ToggleGroup*`, `Breadcrumb*`, `Table*`, `Skeleton`, `Progress`
  (`bg-signal-strong` fill, track overridable, `progress.tsx:L20`), `Empty*` (`small-cta.tsx`), `RelativeTime`, `toast`.
- Shapes to copy from other slices (never imported) are pointed to where Section 4 uses them.
- Activity labels: `features/settings/lib/activity-presentation.ts:L101-104` (`op`, `count`) and L129-135 (`media`).
- Locales: `locales/locales.test.ts` enforces the same keys in all five files, `{{var}}` interpolation, at most 5 key
  levels, and `save/cancel/close/back/confirm/delete` only under `common.action` (L25, L166-174).
  `locales/locale-keys.test.ts:L38` fails on any `t("…")` key missing from `en.json`.
- Icons (`@/components/icons` → `reicon-react`, verified exports):
  `Gallery`, `VideoPlay`, `Music`, `DocumentText`, `Document`, `Folder`, `FolderOpen`, `FolderAdd`, `FolderMove`,
  `DocumentUpload`, `Grid`, `RowVertical`, `Edit`, `Search`, `More`, `ArrowRight2`.

**Middleware order:** unchanged (API untouched).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Dashboard (`apps/dashboard/src`):
- EDIT `lib/upload.ts`: `uploadMediaFile`, `MediaUploadError`, `UploadedMedia`, `UploadMediaOptions`.
- NEW slice `features/media-library/`:
  - `index.ts` (barrel);
  - `api/media-library.api.ts`;
  - `consts/media-library.keys.ts`;
  - `hooks/use-media-library.ts`, `hooks/use-media-upload-queue.ts`, `hooks/use-file-selection.ts`;
  - `lib/media-library-location.ts`, `lib/folder-tree.ts`, `lib/upload-failure.ts`, `lib/media-file-display.ts`,
    `lib/view-mode-storage.ts`, `lib/media-error.ts`;
  - `components/media-library-browser.tsx`, `media-library-toolbar.tsx`, `media-library-breadcrumb.tsx`,
    `media-folder-tree.tsx`, `media-file-grid.tsx`, `media-file-list.tsx`, `media-file-thumbnail.tsx`,
    `media-item-menu.tsx`, `media-selection-bar.tsx`, `media-library-states.tsx`, `upload-files-button.tsx`,
    `media-upload-panel.tsx`, `media-folder-dialog.tsx`, `media-rename-file-dialog.tsx`, `media-move-dialog.tsx`,
    `media-delete-folder-dialog.tsx`.
- NEW `pages/media-library.tsx`.
- EDIT `pages/lazy-pages.tsx`, `pages/page-chunks.ts`, `App.tsx` (route).
- EDIT `config/dashboard-menu.ts`, `features/navigation/components/app-sidebar.tsx`,
  `features/command-palette/providers/navigation-provider.ts`.
- EDIT `features/settings/lib/activity-presentation.ts`.
- EDIT `locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json`.
- Tests: see T10.

Other:
- EDIT `stages/01_sprint_planning/output/backlog/ROADMAP.md`. Planning already did this (entry 4 → SHIPPED, entry 5 →
  **NEXT**, decisions); the executor does not touch it.

No change under `packages/*`, `apps/api`, migrations, the media field, the rich text editor, the home widgets or the
Settings storage section.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1. Library upload (`lib/upload.ts`)

Add beside `uploadFile` (which stays byte-identical), verbatim:

```ts
export interface UploadedMedia { key: string; url: string }

export type MediaUploadStage = 'presign' | 'storage' | 'confirm'

/** A library upload that failed at a known step. `code` is the body's `error` field when the API sent one. */
export class MediaUploadError extends Error {
  constructor(
    readonly stage: MediaUploadStage,
    readonly status: number | null,
    readonly code: string | null,
    options?: { cause?: unknown },
  )
}

export interface UploadMediaOptions {
  /** Folder the confirmed file lands in; null or absent = the root. The dev-only multipart fallback is root-only. */
  folderId?: string | null
  /** Fraction 0..1 of the bytes sent to storage. Never called on the multipart fallback. */
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/** Presign → PUT to storage with progress → confirm into the folder. Returns the key and the URL fields store. */
export function uploadMediaFile(file: File, options?: UploadMediaOptions): Promise<UploadedMedia>
```

Rules:
- **Presign:** same call and body as `uploadFile` (L11-14). A 501, or `data.error === 'presigned_urls_require_s3_credentials'`,
  takes the multipart fallback (L26-33) and returns `{ key, url }` from its body. Any other presign `ApiError`, and any
  fallback `ApiError` (same refusals before storing) → `MediaUploadError('presign', status, data?.error ?? null, { cause })`.
- **PUT:** `XMLHttpRequest`, not `fetch`, because only XHR reports upload progress. `PUT uploadUrl` with
  `Content-Type: file.type`; `xhr.upload.onprogress` → `onProgress(loaded / total)` when `lengthComputable`. Non-2xx →
  `MediaUploadError('storage', status, null)`; `onerror` → `MediaUploadError('storage', null, null)`. `signal` aborts
  the XHR and rejects with the signal's reason (`AbortError`), **not** wrapped.
- **Confirm:** `rpc.api.upload.confirm.$post({ json: { key, folderId: options.folderId ?? null } })`. An `ApiError` →
  `MediaUploadError('confirm', status, data?.error ?? null, { cause })`. Success returns `{ key: presign.key, url }`.
- An unconfirmed object leaves no library entry (as today). Nothing cleans it up client-side.

### T2. Slice API and query keys

**`consts/media-library.keys.ts`**, verbatim:

```ts
import type { MediaLibraryLocation } from "../lib/media-library-location"

export const MEDIA_LIBRARY_QUERY_KEYS = {
  all: ["media-library"] as const,
  folders: () => [...MEDIA_LIBRARY_QUERY_KEYS.all, "folders"] as const,
  files: (location: MediaLibraryLocation) => [...MEDIA_LIBRARY_QUERY_KEYS.all, "files", location] as const,
} as const

/** Files per listing page; the server default and the bulk limit. */
export const MEDIA_LIBRARY_PAGE_SIZE = 50
```

**`api/media-library.api.ts`**: one function per route, `rpc` only, in the shape of `entry-templates.api.ts:L8-57`.
Verbatim signatures:

```ts
export function fetchMediaFolders(): Promise<MediaFolder[]>
export function fetchMediaFiles(location: MediaLibraryLocation, cursor: string | null): Promise<MediaLibraryFilesResponse>
export function createMediaFolder(input: { name: string; parentId: string | null }): Promise<MediaFolder>
export function updateMediaFolder(folderId: string, patch: { name?: string; parentId?: string | null }): Promise<MediaFolder>
export function deleteMediaFolder(folderId: string): Promise<void>
export function renameMediaFile(key: string, displayName: string | null): Promise<MediaLibraryFile>
export function moveMediaFiles(keys: readonly string[], folderId: string | null): Promise<{ moved: number }>
```

- `fetchMediaFiles` query: `folder` = `location.folderId ?? "root"`; `q` only when `location.search` is non-empty;
  `type` only when non-null; `sort`; `order`; `limit` = `String(MEDIA_LIBRARY_PAGE_SIZE)`; `cursor` only when non-null.
- `fetchMediaFolders` returns `body.folders`.
- `renameMediaFile` puts `encodeURIComponent(key)` in the path parameter, as `deleteUpload` does (`lib/upload.ts:L46-48`).

**`lib/media-error.ts`**, verbatim:

```ts
/** The `media_*` code of a library refusal (`{ error: 'media_…' }`), or null. */
export function mediaErrorCode(error: unknown): string | null
```

It reads `isApiError(error) ? error.data?.error : undefined` and returns it only when it starts with `media_`.

### T3. Pure logic (`lib/`)

**`lib/media-library-location.ts`**, verbatim:

```ts
import type { MediaLibraryOrder, MediaLibrarySort, MediaLibraryType } from "@beechcms/core"

/** Where the browser is: the page binds it to the URL, the picker (Sprint 7) to local state. */
export interface MediaLibraryLocation {
  readonly folderId: string | null
  /** Trimmed search term; "" = no search. A search spans every folder. */
  readonly search: string
  readonly type: MediaLibraryType | null
  readonly sort: MediaLibrarySort
  readonly order: MediaLibraryOrder
}

export const DEFAULT_MEDIA_LIBRARY_LOCATION: MediaLibraryLocation = {
  folderId: null, search: "", type: null, sort: "date", order: "desc",
}

/** The six sort choices of the toolbar, in display order. */
export const MEDIA_LIBRARY_SORT_OPTIONS = [
  { sort: "date", order: "desc" }, { sort: "date", order: "asc" },
  { sort: "name", order: "asc" }, { sort: "name", order: "desc" },
  { sort: "size", order: "desc" }, { sort: "size", order: "asc" },
] as const satisfies readonly { sort: MediaLibrarySort; order: MediaLibraryOrder }[]

/** Reads `folder`, `q`, `type`, `sort`, `order`. Unknown or malformed values fall back to the default; never throws. */
export function parseMediaLibraryLocation(params: URLSearchParams): MediaLibraryLocation
/** The inverse; values equal to the default are omitted, so the bare page URL is the root. */
export function toMediaLibrarySearchParams(location: MediaLibraryLocation): URLSearchParams
/** True when a search or a type filter is active: the listing then spans folders and hides folder entries. */
export function isFilteredLocation(location: MediaLibraryLocation): boolean
```

Rules: `q` is trimmed and cut to `MEDIA_LIBRARY_SEARCH_MAX`; `type` must be one of `MEDIA_LIBRARY_TYPES`; a missing
`order` defaults like the server (`asc` for `name`, else `desc`, `media-library.ts:L184`); `folder=root` and an empty
`folder` both mean null; parse(serialize(x)) equals x for every valid location.

**`lib/folder-tree.ts`**, verbatim:

```ts
export interface MediaFolderNode { readonly folder: MediaFolder; readonly children: readonly MediaFolderNode[] }

/** Roots and children sorted by name (base sensitivity). A folder whose parent is missing is a root; cycles are cut. */
export function buildMediaFolderTree(folders: readonly MediaFolder[]): MediaFolderNode[]
/** The folder and every folder below it: what a folder may not be moved into. */
export function mediaFolderDescendantIds(folders: readonly MediaFolder[], folderId: string): ReadonlySet<string>
/** Root → folder, from core's `resolveMediaFolderPaths`; [] for the root or an unknown id. */
export function mediaFolderPath(folders: readonly MediaFolder[], folderId: string | null): readonly MediaFolderPathSegment[]
```

`mediaFolderPath(...).length` is the folder's depth. The "New folder" action is disabled at `MAX_MEDIA_FOLDER_DEPTH`.

**`lib/upload-failure.ts`**, verbatim:

```ts
export type MediaUploadFailure =
  | "empty" | "type_not_allowed" | "too_large" | "content_refused" | "folder_gone" | "storage" | "unknown"

/** Refusals known before any request: an empty file, or a type outside the upload allowlist. */
export function precheckUpload(file: Pick<File, "size" | "type">): MediaUploadFailure | null
/** Maps a failed `uploadMediaFile` to the reason shown on its row. */
export function classifyUploadFailure(error: unknown): MediaUploadFailure
```

Rules:
- **Precheck:** `size === 0` → `empty`; `!isMimeAccepted(type, "any")` → `type_not_allowed`. This is the server's own
  allowlist (`upload/index.ts:L200`), so a precheck refusal is never a false refusal.
- **Classification:**
  - `presign` with 400 → `too_large`. The type was prechecked and the body is well formed, so size is the only
    remaining refusal. This classifies by status, never by the English message.
  - `storage` → `storage`.
  - `confirm` with 404 and `media_folder_not_found` → `folder_gone`.
  - `confirm` with 400 → `content_refused`.
  - anything else, including a non-`MediaUploadError` → `unknown`.

**`lib/media-file-display.ts`**, verbatim:

```ts
/** Thumbnail URL from the `thumbnail` transform preset, or null when the type cannot be transformed. */
export function mediaThumbnailUrl(file: Pick<MediaLibraryFile, "url" | "mimeType">): string | null
/** Locale-aware size: B, KB, MB, GB with the thresholds of the Settings storage tab. */
export function formatMediaBytes(bytes: number, locale: string): string
export const MEDIA_KEYS_DRAG_TYPE = "application/x-beech-media-keys"
```

- `mediaThumbnailUrl` returns `${url}?preset=thumbnail` iff `isTransformableMime(mimeType)`.
- `formatMediaBytes` uses the thresholds of `storage-tab.tsx:L42-47`, formatted with `Intl.NumberFormat(locale)`.

**`lib/view-mode-storage.ts`**, verbatim:

```ts
export type MediaLibraryViewMode = "grid" | "list"
export function readMediaLibraryViewMode(): MediaLibraryViewMode
export function writeMediaLibraryViewMode(mode: MediaLibraryViewMode): void
```

- The key is `beech_media_library_view`, following the shape of `pages/active-view-storage.ts` (which has no
  `try/catch`; this helper adds it).
- Every access is in `try/catch`. Any failure or unknown value reads as `"grid"`, and a failed write is ignored.

### T4. Data hooks (`hooks/use-media-library.ts`)

- `useMediaFolders()`: `useQuery`, key `folders()`, `staleTime: 30_000`.
- `useMediaFiles(location)`: `useInfiniteQuery`, key `files(location)`, `initialPageParam: null`,
  `getNextPageParam: (page) => page.nextCursor`.
  - `retry` is off for 404 and 403: retrying a deleted folder or a denial only delays the state.
- One mutation hook per write: `useCreateMediaFolder`, `useUpdateMediaFolder`, `useDeleteMediaFolder`,
  `useRenameMediaFile`, `useMoveMediaFiles`.
  - Each invalidates `MEDIA_LIBRARY_QUERY_KEYS.all` on settle. Folder counts and listings change together.
  - Each leaves error presentation to its caller (the dialogs need the code). Success toasts are in T8.

**`hooks/use-file-selection.ts`**, verbatim:

```ts
export interface FileSelection {
  readonly selected: ReadonlySet<string>
  /** Plain click toggles one key; with `range`, selects every key between the last toggled one and this one. */
  readonly toggle: (key: string, options?: { range: boolean }) => void
  readonly selectAll: (keys: readonly string[]) => void
  readonly clear: () => void
}
/** `orderedKeys` is the display order (needed for ranges). The selection empties whenever `resetToken` changes. */
export function useFileSelection(orderedKeys: readonly string[], resetToken: string): FileSelection
```

- The browser passes `resetToken = JSON.stringify(location)`, so a folder, search, filter or sort change clears the
  selection.
- Loading more pages keeps it.
- Keys that leave `orderedKeys` (moved out after a refetch) are dropped from `selected`.

### T5. Upload queue (`hooks/use-media-upload-queue.ts`)

Verbatim:

```ts
export type MediaUploadStatus = "queued" | "uploading" | "done" | "failed"

export interface MediaUploadItem {
  readonly id: string
  readonly fileName: string
  readonly status: MediaUploadStatus
  /** 0..1 while the bytes go to storage; null when unknown (the dev multipart fallback). */
  readonly progress: number | null
  readonly failure: MediaUploadFailure | null
}

export interface MediaUploadQueue {
  readonly items: readonly MediaUploadItem[]
  readonly add: (files: readonly File[], folderId: string | null) => void
  readonly dismiss: (id: string) => void
  readonly clearFinished: () => void
}

export const MEDIA_UPLOAD_CONCURRENCY = 3

export function useMediaUploadQueue(): MediaUploadQueue
```

Rules:
- `add` appends one item per file, in order. A file refused by `precheckUpload` enters as `failed` with that reason and
  sends no request. One refusal never blocks the others (brief §4 "Upload").
- At most `MEDIA_UPLOAD_CONCURRENCY` items are `uploading`, the rest wait in FIFO order. Each calls
  `uploadMediaFile(file, { folderId, onProgress, signal })`. Success → `done`; failure → `failed` with
  `classifyUploadFailure(error)`. `progress` starts at 0 and stays null on the fallback (no `onProgress` call arrives).
- When the last active upload settles and at least one item reached `done` since the queue last drained, invalidate
  `MEDIA_LIBRARY_QUERY_KEYS.all` **once**. A batch of 20 files refetches once, not 20 times.
- Item ids come from `crypto.randomUUID()`.
- Unmount aborts every in-flight upload through its `AbortController` and runs nothing more. An aborted upload leaves
  no library entry.
- `dismiss` removes a `done` or `failed` item. `clearFinished` removes every `done` and `failed` item.

### T6. The browser (embeddable, no page chrome)

**`components/media-library-browser.tsx`** props, verbatim:

```ts
export interface MediaLibraryBrowserProps {
  readonly location: MediaLibraryLocation
  readonly onLocationChange: (next: MediaLibraryLocation) => void
  /** Present when the viewer holds media:upload: enables the desktop drop zone and the upload buttons of empty states. */
  readonly onUploadFiles?: (files: readonly File[], folderId: string | null) => void
}
```

**Layout:**
- Two columns from `md`: the folder tree (`w-64`, scrolls on its own) and the main column.
- Below `md`, the tree opens in a left `Sheet` from a "Folders" outline button in the toolbar. Copy the shape of
  `features/automations/components/automation-panel/automation-panel.tsx:L53`.
- The main column holds, top to bottom: toolbar, breadcrumb or search scope line, selection bar (when non-empty),
  content.
- `organize = canGlobally("media:organize")`. Without it there is no menu, no "New folder", no drag source, no drop
  target and no "Move to…".

**Content when not filtered** (`isFilteredLocation` false):
- The current folder's direct child folders come first, then files.
- Folder entries show the name and `fileCount` (`mediaLibrary.folder.fileCount`).
- Activating a folder entry navigates into it.

**Content when filtered:** files only. Each shows its folder path as a button that navigates to that folder; the root
path reads `mediaLibrary.tree.root`.

**Grid view** (`media-file-grid.tsx`):
- Auto-fit columns (`repeat(auto-fill, minmax(160px, 1fr))`, shape of
  `features/content-gallery/gallery-components/gallery-skeleton-grid.tsx:L21`).
- **Tile:**
  - a square `bg-muted rounded-lg` preview (`media-file-thumbnail.tsx`);
  - a `Checkbox` (`aria-label` `mediaLibrary.file.select`), visible on hover or focus, and always while anything is
    selected;
  - the name (`text-sm font-medium truncate`);
  - a meta line (`text-xs text-muted-foreground`: size · type label);
  - the item menu.
- A selected tile is `bg-muted`.
- **The name is a link** (`<a href={url} target="_blank" rel="noreferrer">`): design rule "a named entity is a way
  in". Sprint 6 re-points it to the detail panel.
- Clicking the tile body toggles selection. Shift-click selects a range.

**List view** (`media-file-list.tsx`):
- Plain `Table` parts, not `DataTable`: it is not an entry list and has no column config.
- Columns: checkbox, preview (32px) + name link, type, size, uploaded (`RelativeTime`), folder (only while filtered),
  menu.
- Header `bg-muted text-xs font-medium text-muted-foreground`. Row hover `hover:bg-muted/50`, selected row `bg-muted`.

**Preview** (`media-file-thumbnail.tsx`):
- `<img loading="lazy" alt="" src={mediaThumbnailUrl(file)}>` with `object-cover`.
- On `null` or `onError`, the type icon instead: image `Gallery`, video `VideoPlay`, audio `Music`, document
  `DocumentText`, other `Document`, in `text-muted-foreground`.

**Item menu** (`media-item-menu.tsx`, organize only):
- A ghost icon `Button` with `More`, `aria-label={t("common.action.moreActions")}` and a tooltip (as
  `components/builder/section-shell.tsx:L186`).
- Files: "Rename…", "Move to…".
- Folders: "Rename…", "Move to…", Delete. Delete is disabled with the tooltip `mediaLibrary.folder.notEmpty` when
  `fileCount > 0` or the folder has children.
- The tree's folder rows use the same menu.

**Breadcrumb** (`media-library-breadcrumb.tsx`):
- "Library" → each segment of `mediaFolderPath`. The current one is `BreadcrumbPage`; the others are buttons that
  navigate. Shape of `features/content-gallery/content-gallery.tsx:L97-120`.
- While filtered, the breadcrumb is replaced by `mediaLibrary.search.scope` ("Results from all folders").

**Folder tree** (`media-folder-tree.tsx`), props verbatim:

```ts
export interface MediaFolderTreeProps {
  readonly folders: readonly MediaFolder[]
  readonly selectedFolderId: string | null
  readonly onSelect: (folderId: string | null) => void
  /** Folders that cannot be chosen: the moved folder and its descendants, in the move dialog. */
  readonly disabledIds?: ReadonlySet<string>
  /** The page tree only, for viewers holding media:organize: folder menus and file drops. */
  readonly organize?: {
    readonly onRename: (folder: MediaFolder) => void
    readonly onMove: (folder: MediaFolder) => void
    readonly onDelete: (folder: MediaFolder) => void
    readonly onDropFiles: (keys: readonly string[], folderId: string | null) => void
  }
}
```

- `<nav aria-label={t("mediaLibrary.tree.label")}>` with a nested list.
- The root row is "Library" (`folderId` null).
- Each folder row is a button with `aria-current="page"` and `bg-muted` when selected, plus a chevron button (`ArrowRight2`, rotated 90° when open, `aria-expanded`, `aria-label` `mediaLibrary.tree.expand` or
  `collapse`) when it has children.
- Ancestors of `selectedFolderId` start expanded. Expansion is local state.
- `Folder` icon, `FolderOpen` for the selected row. The selected row is never tinted with a brand colour.
- Rows in `disabledIds` render `aria-disabled` and do not select.
- The same component serves the page (with `organize`) and the move dialog (without).

**Drag and drop** (native HTML5, organize only for moves):
- **Moving files:**
  - A tile or row is `draggable`. `dragstart` sets `MEDIA_KEYS_DRAG_TYPE` to the JSON of the dragged keys: the whole
    selection when the dragged file is selected, else that file alone. `effectAllowed = "move"`.
  - Tree rows (root included) and folder entries are drop targets only for that type. `dragover` →
    `preventDefault` + `bg-muted-strong`; `drop` → `organize.onDropFiles(keys, folderId)`.
  - More than `MEDIA_BULK_LIMIT` keys → `toast.error(mediaLibrary.selection.tooMany)` and no request.
- **Desktop files:**
  - When `onUploadFiles` is set, the main column accepts `dragover` events whose `dataTransfer.types` include
    `"Files"`. It shows an overlay (`bg-muted/80` with the `mediaLibrary.upload.dropHint` text in `text-foreground`).
  - `drop` → `onUploadFiles([...files], location.folderId)`. Copy the handlers' shape from
    `components/fields/edit/media.tsx:L255-272`.
  - Internal drags never carry `"Files"`, so they never show the overlay.

**Toolbar** (`media-library-toolbar.tsx`), all `outline` or `ghost`:
- Search: `InputGroup` with `Search` (shape of `features/seed-builder/components/GeneralStep.tsx:L64`), `maxLength`
  `MEDIA_LIBRARY_SEARCH_MAX`, debounced 300 ms into `onLocationChange({ ...location, search })`. Placeholder and
  `aria-label` are `mediaLibrary.toolbar.search`.
- Type: a `Select` with All + the five types.
- Sort: a `Select` over `MEDIA_LIBRARY_SORT_OPTIONS`. One control sets both sort and order.
- View: a `ToggleGroup` (shape of `features/content-toolbar/toolbar-components/conditional-formats-editor.tsx:L259`)
  with `Grid` / `RowVertical` icons, accessible names and tooltips, persisted by `writeMediaLibraryViewMode`.
- "New folder" (`FolderAdd`, organize only): opens the folder dialog in create mode under `location.folderId`.
  Disabled with the tooltip `mediaLibrary.toolbar.tooDeep` when the current depth is `MAX_MEDIA_FOLDER_DEPTH`.
- "Folders" (mobile only).

**Selection bar** (`media-selection-bar.tsx`):
- `bg-muted rounded-lg` row: `mediaLibrary.selection.count`, "Move to…" (outline, `FolderMove`, organize only), and
  "Clear selection" (ghost).
- "Move to…" is disabled with the tooltip `mediaLibrary.selection.tooMany` when more than `MEDIA_BULK_LIMIT` are
  selected. A move stays atomic, one request, so it is never split.

**Keyboard:**
- On the content container, `Ctrl/Cmd+A` selects every loaded file and `Escape` clears a non-empty selection.
- Both are ignored when the event target is an `input`, `textarea`, `select` or `contenteditable`.
- Dialogs get focus management from Radix.

**Paging:**
- After the last item, a "Load more" outline button (`mediaLibrary.loadMore`) is shown while `hasNextPage`. It shows a
  `Loader` spinner inside while fetching: a spinner only inside a button.
- An `IntersectionObserver` (`rootMargin: "400px"`) on that button calls `fetchNextPage`. It is guarded with
  `typeof IntersectionObserver !== "undefined"`.

### T7. States (`components/media-library-states.tsx`)

Every state is an `Empty` (`small-cta.tsx` exports) or a `Skeleton`. No literal strings.

| Condition | Rendering |
|-----------|-----------|
| folders or first page loading | tree: 5 `Skeleton` rows; content: 12 square tiles (grid) or 8 rows (list) |
| not filtered, root, no folders, no files | `empty.library`: title + description; `EmptyContent` holds an outline `UploadFilesButton` when `onUploadFiles` is set |
| not filtered, folder with no child folders and no files | `empty.folder`: same action |
| filtered, no files | `empty.results` + ghost "Clear search and filters" (resets `search` and `type`) |
| files query 404 `media_folder_not_found` | `error.folderGone` + outline "Open the library root" (`folderId: null`) |
| files query 403 | the denied state (the same component the page uses) |
| files query other error | `error.files` + outline `common.retry` (`refetch`) |
| folders query error | inline `text-status-danger-foreground` text in the tree + ghost `common.retry` |

**`components/upload-files-button.tsx`**, props verbatim:

```ts
export interface UploadFilesButtonProps {
  readonly onFiles: (files: readonly File[]) => void
  readonly variant?: "default" | "outline"
}
```

- A `Button` (`DocumentUpload`, `mediaLibrary.upload.button`) that clicks a hidden `<input type="file" multiple>`.
- The input is reset after each pick, so choosing the same file twice works.
- The page header uses `default`; empty states use `outline`. There is one filled primary per view.

### T8. Dialogs

All dialogs use `Dialog` + `Field` / `FieldLabel` / `FieldError`, shaped like
`features/content-gallery/gallery-components/folder-edit-dialog.tsx:L57-125`. Each
has an outline cancel (`common.action.cancel`) and one default submit that is disabled while pending. Errors that block
the form are shown in `FieldError`, not only in a toast.

**`media-folder-dialog.tsx`**
- Props: `mode: "create" | "rename"`, `parentId` for create, `folder` for rename, `open`, `onOpenChange`.
- Client check: `mediaFolderNameSchema.safeParse(name)`. Empty → `errors.nameRequired`; too long → `errors.nameTooLong`
  (`max`: 80); `/` or a control character → `errors.nameInvalid`.
- Server codes: `name_taken` → FieldError `errors.nameTaken`; `too_deep` → `errors.tooDeep` (`max`
  `MAX_MEDIA_FOLDER_DEPTH`); `limit_reached` → `errors.limitReached`; `folder_not_found` →
  `toast.error(errors.folderGone)`, close, invalidate; anything else → `toast.error(errors.failed)`.
- Success: close, `toast.success(toast.folderCreated)` or `toast.folderRenamed`.

**`media-rename-file-dialog.tsx`**
- Input prefilled with `file.name`. The description reads `dialogs.renameFile.original` with `file.filename`.
- Submit the trimmed value:
  - empty → `errors.nameRequired`;
  - more than `MEDIA_DISPLAY_NAME_MAX` → `errors.nameTooLong`;
  - equal to `file.filename` → send `null` (back to the original name);
  - unchanged → close without a request.
- 404 → `toast.error(errors.fileGone)`, close, invalidate.
- Success → `toast.success(toast.renamed)`.

**`media-move-dialog.tsx`**
- Props: `target: { kind: "files"; keys: readonly string[] } | { kind: "folder"; folder: MediaFolder }`, `open`,
  `onOpenChange`, `onMoved?: () => void`.
- The body is `MediaFolderTree` without `organize`, starting on the current folder.
- For a folder target, `disabledIds = mediaFolderDescendantIds(folders, folder.id)`.
- The submit is "Move here" (`dialogs.move.submit`).
- **Files** (`moveMediaFiles`):
  - Success → `toast.success(toast.moved, { count: moved })`, `onMoved()` (the browser clears the selection), close.
  - `media_folder_not_found` → FieldError `errors.folderGone`, plus a refetch of the folders.
  - `media_file_not_found` → `toast.error(errors.filesGone)`, close, invalidate.
- **Folder** (`updateMediaFolder(folder.id, { parentId })`): `cycle` → `errors.cycle`, `too_deep` → `errors.tooDeep`,
  `name_taken` → `errors.nameTaken` (a sibling has that name), all as FieldError; not found → as above.
- The tree's file drop runs the same files mutation and the same toasts, without the dialog.

**`media-delete-folder-dialog.tsx`**
- `ConfirmDialog` with `confirmVariant="destructive"`, title `dialogs.deleteFolder.title` (`name`), description
  `dialogs.deleteFolder.description`.
- Success → `toast.success(toast.folderDeleted)`. If the deleted folder is the current location, navigate to its
  parent.
- 409 `media_folder_not_empty` → `toast.error(errors.notEmpty)` + invalidate: a file landed meanwhile, and the file
  wins (ROADMAP Sprint 3 rule).
- 404 → `errors.folderGone` + invalidate.

### T9. Page, route, navigation, activity labels, locales

**`pages/media-library.tsx`** exports `MediaLibraryPage`. Copy the shape of `pages/schema.tsx:L11-27`.
- While `usePermissions().isLoading`, render `<PageShellLoading />` (`features/navigation/index.ts:L12`).
- **Without `media:read@*`:** `AppShell` → `PageBody` → `PageHeader` (title only) → the denied `Empty`
  (`page.denied.*`, no action).
  - It does not redirect (unlike `schema.tsx`): the brief lists "permission denied" as a designed state, and a viewer
    whose grant was revoked mid-session sees why.
- **Otherwise:**
  - `location = parseMediaLibraryLocation(searchParams)`.
  - `onLocationChange` → `setSearchParams(toMediaLibrarySearchParams(next), { replace: next.search !== location.search })`.
    Typing does not flood history; folder changes do push, so Back works.
  - `PageHeader` holds the title, `page.description`, and in `actions` an `UploadFilesButton variant="default"` when
    `canGlobally("media:upload")`. Files picked there go to `queue.add(files, location.folderId)`.
  - `MediaUploadPanel` sits between the header and the browser when `queue.items.length > 0`.
  - `<MediaLibraryBrowser location onLocationChange onUploadFiles={canUpload ? queue.add : undefined} />`.

**`components/media-upload-panel.tsx`**
- Props: `{ queue: MediaUploadQueue }`.
- A `bg-card rounded-lg border border-border` list with one row per item:
  - the file name;
  - the status text (`upload.status.*`);
  - while uploading, a `Progress` with `className="bg-muted-strong"` (the design system track). With `progress: null`
    it shows no value, only the status;
  - when failed, `upload.failure.<reason>` in `text-status-danger-foreground`;
  - a ghost icon "Dismiss" on finished rows.
- The header carries `upload.panelTitle` and a ghost "Clear finished".
- Status colour: a 7px dot `bg-status-live` for done and `bg-status-danger` for failed, always beside its text.

**Route and chunk:**
- `App.tsx`: add `{ path: "/media-library", loader: prefetchLoader, element: <ProtectedRoute><MediaLibraryPage /></ProtectedRoute> }`
  after `/analytics` (L203-211), with `MediaLibraryPage` imported from `@/pages/lazy-pages`.
- `page-chunks.ts`: importer `mediaLibrary: () => import("@/pages/media-library").then((m) => ({ default: m.MediaLibraryPage }))`
  and `if (pathname === "/media-library") return importers.mediaLibrary` in `chunkFor`.
- `lazy-pages.tsx`: `export const MediaLibraryPage = lazy(importers.mediaLibrary)`.
- The dashboard path is `/media-library`, not `/media`, matching the API prefix. The palette regression guard
  `navigation-provider.test.ts:L60-66` ("no row navigates to /media") stays valid unedited.

**Menu** (`config/dashboard-menu.ts`):
- `MenuGates` gains, verbatim (doc line added to the list at L33-38):
  ```ts
    readMedia: boolean
  ```
  The doc line: `readMedia → perm('media:read','global') (GET /api/media-library/*)`.
- `getContentCategoryMenu`:
  - the three content items are emitted only when `readContent`, unchanged;
  - then `{ title: t("sidebar.mediaLibrary"), url: "/media-library", icon: Gallery }` when `readMedia`;
  - it returns `[]` only when both are false. Media is its own surface, global-only (brief rule 1).
- `app-sidebar.tsx:L63-68` and `navigation-provider.ts:L25-30`: add `readMedia: canGlobally("media:read")`
  (`permissions.canGlobally` in the provider). The palette entry follows from the menu. There is no new provider.

**Activity labels** (`features/settings/lib/activity-presentation.ts`, `media` branch L129-135). These rules come before
today's fallback:
- `op === "move"` with `count` → title `settings.activity.mediaMoved` (`count`), detail `details.name` or
  `settings.activity.mediaRoot`.
- `op === "bulk_delete"` with `count` → title `settings.activity.mediaDeleted` (`count`), detail
  `settings.activity.detail.mediaForced` (`count: forced`) when `forced > 0`, else null.
- `op === "rename"` → title `details.name`, detail `settings.activity.detail.renamedFrom` (`name: previous`).
- `op` starting with `folder_` → title `details.name`, detail `join([entityLabel, opLabel])`.
- No `op` (upload, single delete): as today. When `details.forced === true` the detail also gets
  `settings.activity.detail.wasInUse`.
- `orphans` keeps its rule.

**Locales:** add to all five files (en values below; it/es/de/fr translated, same keys, `{{var}}` interpolation). Reuse
`common.action.cancel`, `common.action.delete`, `common.action.moreActions`, `common.retry` and `common.create`. Never
re-add a generic verb (`locales.test.ts:L166-174`).

```
sidebar.mediaLibrary                         Media library
mediaLibrary.page.title                      Media library
mediaLibrary.page.description                Every file you have uploaded, in folders.
mediaLibrary.page.denied.title               You can't open the media library
mediaLibrary.page.denied.description         Ask an administrator for the Read media permission.
mediaLibrary.upload.button                   Upload
mediaLibrary.upload.dropHint                 Drop files to upload them here
mediaLibrary.upload.panelTitle               Uploads
mediaLibrary.upload.clearFinished            Clear finished
mediaLibrary.upload.dismiss                  Dismiss
mediaLibrary.upload.status.queued|uploading|done            Waiting | Uploading | Uploaded
mediaLibrary.upload.failure.empty            The file is empty
mediaLibrary.upload.failure.typeNotAllowed   This file type is not allowed
mediaLibrary.upload.failure.tooLarge         The file is too large
mediaLibrary.upload.failure.contentRefused   The file content does not match its type
mediaLibrary.upload.failure.folderGone       The folder no longer exists
mediaLibrary.upload.failure.storage          The file could not be stored
mediaLibrary.upload.failure.unknown          The upload failed
mediaLibrary.tree.label | root               Folders | Library
mediaLibrary.tree.expand | collapse          Show subfolders of {{name}} | Hide subfolders of {{name}}
mediaLibrary.tree.loadFailed                 Folders could not be loaded
mediaLibrary.toolbar.search                  Search files
mediaLibrary.toolbar.folders | newFolder     Folders | New folder
mediaLibrary.toolbar.tooDeep                 Folders can be nested {{max}} levels deep
mediaLibrary.toolbar.type.label|all|image|video|audio|document|other   File type | All types | Images | Video | Audio | Documents | Other
mediaLibrary.toolbar.sort.label|dateDesc|dateAsc|nameAsc|nameDesc|sizeDesc|sizeAsc   Sort | Newest first | Oldest first | Name A–Z | Name Z–A | Largest first | Smallest first
mediaLibrary.toolbar.view.label|grid|list    View | Grid | List
mediaLibrary.search.scope                    Results from all folders
mediaLibrary.list.columns.name|type|size|uploaded|folder    Name | Type | Size | Uploaded | Folder
mediaLibrary.file.select                     Select {{name}}
mediaLibrary.actions.rename | moveTo         Rename… | Move to…
mediaLibrary.folder.fileCount_one|_other     {{count}} file | {{count}} files
mediaLibrary.folder.notEmpty                 Only empty folders can be deleted
mediaLibrary.selection.count_one|_other      {{count}} selected
mediaLibrary.selection.clear                 Clear selection
mediaLibrary.selection.tooMany               Move up to {{max}} files at a time
mediaLibrary.empty.library.title|description No files yet | Upload files, or drop them here.
mediaLibrary.empty.folder.title|description  This folder is empty | Upload files, or drop them here.
mediaLibrary.empty.results.title|description|clear   No files match | Try another name or type. | Clear search and filters
mediaLibrary.error.files                     Files could not be loaded
mediaLibrary.error.folderGone.title|action   This folder no longer exists | Open the library root
mediaLibrary.loadMore                        Load more
mediaLibrary.dialogs.newFolder.title         New folder
mediaLibrary.dialogs.renameFolder.title      Rename folder
mediaLibrary.dialogs.folderName              Name
mediaLibrary.dialogs.renameFile.title|name|original   Rename file | Display name | Original name: {{name}}
mediaLibrary.dialogs.move.filesTitle_one|_other       Move {{count}} file | Move {{count}} files
mediaLibrary.dialogs.move.folderTitle|submit          Move {{name}} | Move here
mediaLibrary.dialogs.deleteFolder.title|description   Delete {{name}}? | The folder is empty. No file is affected.
mediaLibrary.errors.nameRequired|nameTooLong|nameInvalid|nameTaken   Enter a name | Use at most {{max}} characters | Names cannot contain / or control characters | A folder with this name already exists here
mediaLibrary.errors.tooDeep|limitReached|cycle        Folders can be nested {{max}} levels deep | The library has reached its folder limit | A folder cannot move into itself or its subfolders
mediaLibrary.errors.folderGone|fileGone|filesGone|notEmpty|failed   That folder no longer exists | This file no longer exists | Some files no longer exist | The folder is not empty any more | Something went wrong. Try again.
mediaLibrary.toast.moved_one|_other          Moved {{count}} file | Moved {{count}} files
mediaLibrary.toast.renamed|folderCreated|folderRenamed|folderDeleted   Renamed | Folder created | Folder renamed | Folder deleted
settings.activity.mediaMoved_one|_other      {{count}} file moved | {{count}} files moved
settings.activity.mediaDeleted_one|_other    {{count}} file deleted | {{count}} files deleted
settings.activity.mediaRoot                  Library root
settings.activity.detail.renamedFrom         Renamed from {{name}}
settings.activity.detail.wasInUse            was in use
settings.activity.detail.mediaForced_one|_other   {{count}} was in use | {{count}} were in use
settings.activity.ops.rename|move|bulk_delete|folder_create|folder_update|folder_delete   Renamed | Moved | Files deleted | Folder created | Folder changed | Folder deleted
```

Plural keys follow i18next (`_one` / `_other`, plus whatever plural forms each locale's existing keys already use).

### T10. Tests (behaviour list; bodies follow `testing_conventions.md` §9.3)

All tests are the dashboard **unit** tier: jsdom unless noted, double quotes, mocks only at the boundary (`fetch`,
`XMLHttpRequest`, `@/lib/upload`, the slice's api module, `@/features/shared` permissions). Fixtures are
`MediaLibraryFile` / `MediaFolder` literals with the real key format (`1700000000-ab12cd34-photo.png`) and real UUID
folder ids.

**`lib/upload.test.ts`** (EDIT: add `describe("uploadMediaFile")`; the existing blocks stay byte-identical). `node`
environment. `fetch` stubbed as at L22-31; `XMLHttpRequest` stubbed with a local fake class that records `open`,
headers and `send`, and lets the test fire `upload.onprogress`, `onload` and `onerror`.
- It presigns, PUTs through XHR with the file's `Content-Type`, confirms with `{ key, folderId }`, and returns
  `{ key, url }`.
- It reports progress as `loaded / total` fractions.
- It confirms with `folderId: null` when no folder is given.
- A presign 400 rejects with `MediaUploadError` stage `presign`, status 400, and sends no PUT.
- A PUT that answers 500 rejects with stage `storage` and never confirms.
- A confirm 404 `media_folder_not_found` rejects with stage `confirm` and code `media_folder_not_found`.
- A presign 501 takes the multipart fallback and returns its `{ key, url }` without any progress call.
- Aborting the signal during the PUT aborts the XHR and rejects with an `AbortError`.

**`features/media-library/test/unit/media-library.api.test.ts`** (`node`; fetch stub as `entry-templates.api.test.ts:L19-33`):
- `fetchMediaFiles` requests `/api/media-library/files` with `folder=root&sort=date&order=desc&limit=50` for the default
  location.
- It adds `q`, `type` and `cursor` only when set.
- `renameMediaFile` sends `PATCH` with the key percent-encoded as one segment and `{ displayName }`.
- `moveMediaFiles`, `createMediaFolder`, `updateMediaFolder` and `deleteMediaFolder` send the documented method, path
  and body.
- `mediaErrorCode` returns the `media_*` code of an `ApiError` body, and null for a problem document or a non-API error.

**`features/media-library/test/unit/media-library-location.test.ts`** (`node`):
- `parseMediaLibraryLocation` of empty params is `DEFAULT_MEDIA_LIBRARY_LOCATION`.
- An unknown `type`, an unknown `sort` and a malformed `order` each fall back to the default.
- `order` defaults to `asc` for `sort=name` and to `desc` otherwise.
- `toMediaLibrarySearchParams` omits default values, so the default location serializes to an empty string.
- parse(serialize(location)) returns the same location for a folder, search, type and non-default sort.
- `isFilteredLocation` is true for a search or a type, and false for a folder alone.

**`features/media-library/test/unit/folder-tree.test.ts`** (`node`):
- `buildMediaFolderTree` nests children under parents and sorts siblings by name, ignoring case.
- A folder whose parent is missing becomes a root.
- A corrupt parent cycle terminates and lists each folder once.
- `mediaFolderDescendantIds` contains the folder and every descendant, and no sibling.
- `mediaFolderPath` returns root → folder, and `[]` for null.

**`features/media-library/test/unit/upload-failure.test.ts`** (`node`):
- `precheckUpload` refuses a 0-byte file as `empty` and an `application/x-msdownload` file as `type_not_allowed`, and
  passes a PNG.
- `classifyUploadFailure` maps the matrix: presign 400 → `too_large`; storage → `storage`; confirm 404
  `media_folder_not_found` → `folder_gone`; confirm 400 → `content_refused`; a plain `Error` → `unknown`.

**`features/media-library/test/unit/media-file-display.test.ts`** (`node`):
- `mediaThumbnailUrl` appends `?preset=thumbnail` for JPEG, PNG, GIF and WebP, and returns null for SVG, PDF and video.
- `formatMediaBytes` gives B, KB, MB and GB at the thresholds of the storage tab.

**`features/media-library/test/unit/view-mode-storage.test.ts`**:
- It reads `grid` when nothing is stored.
- It reads back a written `list`.
- It reads `grid` when `localStorage.getItem` throws, and a throwing `setItem` does not propagate.

**`features/media-library/test/unit/use-media-upload-queue.test.tsx`** (`renderHook` inside a `QueryClientProvider`;
`@/lib/upload` mocked with deferred promises):
- Five files start with exactly three `uploading` and two `queued`; settling one starts the next.
- A 0-byte file is `failed` with `empty` and never reaches `uploadMediaFile`.
- A rejected upload becomes `failed` with the classified reason, and the next queued file still starts.
- It passes the folder id given to `add` to every upload of that call.
- Progress callbacks update that item's `progress`.
- When the batch drains with at least one success, the library query key is invalidated exactly once.
- Unmounting aborts the in-flight uploads' signals.

**`features/media-library/test/unit/media-library-browser.test.tsx`**:
Setup: `../../api/media-library.api` mocked; `usePermissions` mocked from `@/features/shared` with per-test
`canGlobally`; `react-i18next` mocked to return keys; a real `QueryClient` with `retry: false`.
- The grid shows a thumbnail image for a PNG and the type icon (no `img`) for a PDF.
- Choosing the list view renders a table and writes `list` to the view-mode storage.
- Child folders appear before files, with their file count, when not filtered; they are absent while a search is active.
- While a search is active each file shows its folder path; activating it calls `onLocationChange` with that folder.
- An empty root shows the empty-library state, with an upload button only when `onUploadFiles` is given.
- A search with no results shows the no-results state; "Clear search and filters" resets `search` and `type`.
- A 404 `media_folder_not_found` shows the folder-gone state, whose action navigates to the root.
- A 500 shows the error state, and Retry requests the files again.
- Without `media:organize` there is no item menu, no "New folder", no "Move to…", and tiles are not draggable.
- Ctrl+A in the content area selects every loaded file, and Escape clears the selection.
- Shift-click selects the range between two files.
- "Move to…" is disabled when 51 files are selected.
- Dropping a selected, dragged file on a tree folder calls `moveMediaFiles` with every selected key and that folder.
- Dropping desktop files on the content area calls `onUploadFiles` with the files and the current folder.

**`features/media-library/test/unit/media-folder-dialog.test.tsx`**:
- A name with `/` shows the invalid-name error and sends nothing.
- A 409 `media_folder_name_taken` shows the name-taken field error and keeps the dialog open.
- A successful create sends `{ name, parentId }` and closes.

**`features/media-library/test/unit/media-move-dialog.test.tsx`**:
- For a folder target, the folder and its descendants are disabled and cannot be chosen.
- A 422 `media_folder_cycle` shows the cycle error in the dialog.
- A files move to the root sends `folderId: null` and calls `onMoved`.

**`features/media-library/test/unit/media-rename-file-dialog.test.tsx`**:
- Saving a name equal to the original filename sends `displayName: null`.
- Saving an unchanged name closes without a request.

**`pages/media-library.test.tsx`** (`MediaLibraryBrowser` mocked to a stub that records its props; `usePermissions`
mocked):
- Without `media:read` it renders the denied state and no Upload button.
- With `media:read` but without `media:upload` it renders no Upload button and passes no `onUploadFiles`.
- `?folder=<id>&q=logo` reaches the browser as the parsed location.

**`config/dashboard-menu.test.ts`** (EDIT): `gates()` defaults `readMedia: false`; existing assertions unchanged.
- `readMedia: true` with `readContent: false` returns only the Media library item, linking to `/media-library`.
- `readMedia: true` with `readContent: true` appends Media library after the three content items.

**`features/command-palette/test/unit/navigation-provider.test.ts`** (EDIT):
- `media:read` on `*` adds the `nav:/media-library` row.
- A payload holding `media:read` only under a seed scope adds no media row: the gate is global-only.

**`features/settings/lib/activity-presentation.test.ts`** (EDIT): one `it` per rule in T9: a move with a count and
folder name; a move to the root; a bulk delete with `forced: 2`; a rename with `previous`; a `folder_create`; a single
delete with `forced: true`.

**Unchanged and must stay green:** `locales/locales.test.ts`, `locales/locale-keys.test.ts`, `edit-media.test.tsx`,
`richtext-editor-cleanup.test.tsx`, `settings.api.test.ts`, `test/cross-slice/barrels.test.ts`,
`dashboard-views-catalogue.test.ts`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
cd apps/dashboard && npx tsc --noEmit
cd apps/dashboard && npx vitest run src/features/media-library src/lib/upload.test.ts src/pages/media-library.test.tsx src/config src/features/command-palette src/features/settings/lib src/locales src/test/cross-slice
node scripts/check-design-tokens.mjs --format agent $(git diff --name-only --diff-filter=AM -- 'apps/dashboard/src/*.tsx' 'apps/dashboard/src/**/*.tsx')
pnpm lint:design
pnpm lint
pnpm beech test --diff
graphify update . --force
```

The design-token command must print nothing. A `// design-ok:` exception is acceptable only for the scrim-like drop
overlay, and only if the lint flags `bg-muted/80`.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Every building block in T1–T7 and T9 matches verbatim: types, signatures, props, constants, query keys,
      `MenuGates.readMedia`, the drag type, the route path.
- [ ] `uploadFile`, `deleteUpload` and their tests are byte-identical.
- [ ] No file under `apps/dashboard/src/features/media-library` imports another feature slice except
      `@/features/shared` and `@/features/navigation`. No other slice imports `media-library`; only
      `src/pages/media-library.tsx` does.
- [ ] Bytes never pass through the Worker except on the dev-only multipart fallback (brief rule 9).
- [ ] The sidebar and the command palette show Media library iff `media:read@*`, from the one menu builder.
- [ ] Without `media:upload` no upload control or drop zone exists. Without `media:organize` no menu, "New folder",
      "Move to…", drag source or drop target exists.
- [ ] A move never sends more than `MEDIA_BULK_LIMIT` keys and is never split.
- [ ] Every visible string goes through `t()`, with the key present in all five locales. `locales.test.ts` and
      `locale-keys.test.ts` are green.
- [ ] Design contract: one default `Button` per view (the header Upload; a dialog's submit); no palette class, hex or
      arbitrary colour; sizes from the scale; selection `bg-muted`; progress `bg-signal-strong` on `bg-muted-strong`;
      every icon-only control has an accessible name and a tooltip; the design-token check prints nothing.
- [ ] Every new or changed test passes the §8 checklist of `testing_conventions.md`.
- [ ] No change under `packages/*`, `apps/api`, the media field, the rich text editor, the home widgets or the Settings
      storage section.
- [ ] Section 5 is green.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- The detail panel, preview, copy URL, download, "used by", usage counts in the UI, the `Unused` filter, the storage
  meter, single and bulk delete, the old storage surfaces converging on the library, and retiring the old routes:
  ROADMAP entry 6 (`MediaLibraryCleanupDashboard`).
- The picker in the media field, selection modes for embedding, and upload from the picker: ROADMAP entry 7
  (`MediaPickerDashboard`). This sprint only keeps the browser controlled and chrome-free so it can be embedded.
- Any API, core, migration, permission or catalog change. Every route used here already exists.
- Desktop files dropped on a tree folder (desktop drops upload into the current folder; tree drops only move library
  files); keeping uploads alive across navigation or a "leave page?" prompt (leaving aborts in-flight uploads); folder
  placement for the dev-only multipart fallback (stays root-only, ROADMAP Sprint 3).
- Merging the settings slice's private `formatBytes` copies; an ARIA `tree` keyboard model; virtualised grids; a total
  file count per folder (the API returns none).
