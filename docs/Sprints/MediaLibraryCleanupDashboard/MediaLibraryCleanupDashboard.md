# Sprint Plan: MediaLibraryCleanupDashboard (ROADMAP entry 6)

Feature brief: `stages/00_ideation/output/feature_brief.md` (rules 6, 8, 10, 11, 12; §3 stories 9, 11, 12, 13; §4
"Usage and used by", "Deletion", "Dashboard").
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 6. Entries 1–5 have shipped and are archived in
`docs/Sprints/` (`MediaLibraryDashboard` is `83329fd4`). Planning re-scoped entry 6: the storage meter and the
convergence of the old storage surfaces move to the new entry 7 (`MediaStorageConvergence`), and the picker becomes
entry 8. The reasons are in the ROADMAP decisions.

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` before any query.

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `usePermissions()` | `apps/dashboard/src/features/shared/hooks/use-permissions.ts:L60` | degree 72 | Answers `media:delete`, `media:delete_any`, `media:organize`. Not modified. |
| `useMe()` | `apps/dashboard/src/features/shared/hooks/use-me.ts:L21` | degree 9 (`usePermissions`, palette, settings) | Gives the viewer's `id`, compared with `MediaLibraryFile.uploadedBy` for ownership. Not modified. |
| `MediaLibraryBrowser()` | `apps/dashboard/src/features/media-library/components/media-library-browser.tsx:L63` | `affected --depth 2`: slice barrel, `pages/media-library.tsx`, the browser test, the page test | Gains the detail panel, delete, `Unused`. Its props do not change, so the page does not move. |
| `filterConditions()` | `apps/api/src/shared/db/repositories/media-library.repository.d1.ts:L140` | `affected --depth 2`: `listFiles()` (L175), `summarizeFiles()` (L216) | One condition changes (type spans folders). Listing and summary share it, so they cannot disagree. |
| `rpc` | `apps/dashboard/src/lib/rpc.ts:L16` | degree 46 | `rpc.api["media-library"].files[":key"].usage` and `.files.delete` are already typed (`apps/api/src/features/media-library/index.ts:L40-41`). No hand-written DTO. |

**b) Architectural boundaries affected**

- `@beechcms/core`: one doc comment (`MediaLibraryQuery.folderId`, `media/media-library.repository.ts:L28`). The dashboard
  consumes existing exports: `MediaUsageReport`, `MediaUsageSource`, `MediaFilesDeleteResponse`,
  `MediaFilesInUseResponse`, `MediaDeleteFailure`, `MEDIA_LIBRARY_ERRORS`, `MEDIA_BULK_LIMIT`.
- `apps/api`:
  - `listFilesHandler` (`media-library.handlers.ts:L131`) and `filterConditions` (`media-library.repository.d1.ts:L149`):
    a type filter spans every folder.
  - The `/admin/*` CSP string (`factory.ts:L295`) gains `media-src`.
  - No route, gate, catalog entry or response shape changes.
- `apps/dashboard`: the `features/media-library` slice (new components, hooks, lib; edits to browser, grid, list,
  item menu, selection bar, toolbar, states, location, api, keys) and the five locale files. No other slice is touched.

**c) `graphify affected` impact analysis**

- `affected "MediaLibraryBrowser()" --depth 2` → `index.ts` (re-export), `pages/media-library.tsx`,
  `media-library-browser.test.tsx`, `pages/media-library.test.tsx`. **Guard:** `MediaLibraryBrowserProps` is unchanged.
  The browser test's mocks of `../../api/media-library.api` and `@/features/shared` gain the new functions
  (`fetchMediaFileUsage`, `deleteMediaFiles`, `useMe`).
- `affected "isFilteredLocation()" --depth 2` / `affected "parseMediaLibraryLocation()" --depth 2` → the browser, the
  location test, the barrel, the page and its test. **Guard:** `MediaLibraryLocation` gains a required `unused`.
  `DEFAULT_MEDIA_LIBRARY_LOCATION` carries `unused: false`. Every literal of the type (tests, `openFolder`, the "clear
  filters" action) is updated in the same change. The bare URL still parses to the default.
- `affected "filterConditions()" --depth 2` → `listFiles()`, `summarizeFiles()`. `affected "listFilesHandler()"` →
  `media-library/index.ts`, `routes.ts` (`AppType`). **Guard:** only the folder condition moves. The existing test
  `type returns exactly the files of each type` (`media-library-files.integration.test.ts:L191`) keeps passing because
  its fixtures sit at the root.
- `affected "MediaFileList()" --depth 2` → browser, barrel, browser test. The grid and list get new props from the
  browser only.
- `path "MediaLibraryBrowser()" "ReferencedByPanel()"` → 3 hops through `usePermissions()` (shared). No slice-to-slice
  edge. The usage list copies the link shape of `features/backrefs/referenced-by-panel.tsx:L170` and does not import it.

### VETO Audit

- **YAGNI:**
  - No new route, permission, table or library.
    - "Used by" is `GET /api/media-library/files/:key/usage`.
    - Delete is `POST /api/media-library/files/delete`.
    - `Unused` is `unused=true`.
  - No inline PDF preview. `/api/media/*` answers `X-Frame-Options: DENY` (`factory.ts:L193-196`), and brief rule 12
    forbids changing public delivery. A PDF shows its type icon and opens in a new tab.
  - No uploader names. Sprint 4 decided that other users' names go only to `manage_users@*` holders, and no route
    gives them for a file. The panel says "You", "Another user" or "Unknown user". Ownership is what decides delete.
  - Download is an anchor with `download` on the file URL. `GET /api/upload/download-url/:key` needs S3 credentials
    (501 on a plain R2 binding) and sets no attachment header, so it adds a failure mode for no gain.
  - No usage column in the grid. The list view gets one column, because it is the cleanup view.
- **Botanical invariant:** the dashboard never touches D1. The API change is one WHERE condition inside the existing
  repository, behind the core contract. No branch or field name is involved.
- **VSA:**
  - Everything new lives in `features/media-library` and imports only `@/lib/*`, `@/components/*` and
    `@/features/shared`.
  - The entry, template and trash links are plain router paths (`/content/:slug/:id`, `/content/:slug/trash`,
    `/content/:slug/entry-templates/:templateId`, `App.tsx:L266-290`), not imports of the content slices.
- **Cloudflare purity:** no bytes pass through the Worker. Previews and downloads read the public URL.
- **Outcome:** no violation. Plan approved as below. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprint 4 built one deletion path with one set of checks, and Sprint 5 built the browser. No editor can delete a file
from the library, see where a file is used, or list what nothing uses. Cleanup still happens only in the Settings
orphan table and the home widget, which use the old routes.

This sprint makes the library the place to inspect and delete files:
- a detail panel with preview, facts, copy URL, download and "used by";
- single and bulk delete with the in-use warning, through the server's fresh check and usage token;
- the `Unused` filter with its exact count and size.

It must come before entry 7 (`MediaStorageConvergence`). That sprint points Settings and the home widget to
`/media-library?unused=true` and then retires `/api/settings/storage/orphans/delete`, `/api/content/stats/media-library`
and `/api/content/stats/unused-media`. Retiring them first would leave editors with no cleanup surface.

It also fixes one mismatch found at planning. Sprint 5's toolbar presents a type filter as "Results from all folders"
(`isFilteredLocation`, `media-library-location.ts:L68`), but the API applies the type inside the current folder
(`filterConditions`, `media-library.repository.d1.ts:L149`). `Unused` combines with type, so the two must agree first.

VSA: all dashboard work is inside the `media-library` slice. Botanical engine: untouched. The only API change is inside
the repository that implements the core contract.

**Before you design a screen (design system #patterns), answered:**
1. *Why open it?* To learn what a file is and where it is used before acting on it, or to reclaim space.
2. *What were they just doing?* Browsing or searching the library, or following a link from Settings (entry 7).
3. *What next?* Copy its URL, download it, open the entry that uses it, or delete it.
4. *Left out:* the storage meter and the old surfaces (entry 7), and choosing a file for a field (entry 8).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**API the dashboard will call** (all shipped; `apps/api/src/features/media-library/index.ts:L36-45`):

| Call | Gate | Success | Failures the UI handles |
|------|------|---------|-------------------------|
| `GET /api/media-library/files?…&unused=true` | `media:read@*` | 200 `MediaLibraryFilesResponse` with `unused: { files, bytes }` on every page | 503 `media_usage_unavailable` (`media-library.handlers.ts:L144`) |
| `GET /api/media-library/files/:key/usage` | `media:read@*` | 200 `MediaUsageReport` (`packages/core/src/media/media-usage.ts:L26`) | 404 `media_file_not_found`; 503 `media_usage_unavailable` |
| `POST /api/media-library/files/delete` `{ keys, confirmUsage }` | `media:delete@*` or `media:delete_any@*` | 200 `MediaFilesDeleteResponse` (`deleted`, `failed`, `totalBytes`, `fileCount`) | 404 `media_file_not_found` + `keys`; 403 `media_delete_forbidden` + `keys`; 409 `MediaFilesInUseResponse` (`files`, `usageToken`); 503; 400 |

- `keys` are 1..`MEDIA_BULK_LIMIT` (50) distinct strings. `confirmUsage` is the 64-hex `usageToken` of an earlier 409, or
  null (`deleteMediaFilesInputSchema`, `packages/core/src/media/media-library.ts:L202`).
- The server checks existence, then ownership, then **fresh** usage (`deleteMediaFiles`,
  `apps/api/src/shared/storage/media-deletion.ts:L25`). A token that no longer matches gives a new 409 with a new
  token. Every refusal deletes nothing.
- `failed[].reason`: `not_tracked` (row gone), `lookup`, `storage` (object delete failed, row kept), `tracking`
  (`media-usage.ts:L35-40`). Only `not_tracked` means the file is gone.
- The usage report (`buildMediaUsageReports`, `apps/api/src/shared/storage/media-usage-report.ts`) lists sources sorted
  entry → template → avatar.
  - `entry` sources carry `seedSlug`, `seedLabel`, `entryId`, `title | null`, `fields[{ alias, label }]` and
    `state: 'live' | 'draft' | 'trash'`.
  - Sources in seeds the actor cannot read count only in `hiddenCount`.
  - Avatar names are filled only for the viewer themself or a `manage_users@*` holder.
- `usageCount` on a listed file comes from the 60 s cached scan, and `null` means unknown. Delete always scans fresh.
- `rpc` throws `ApiError` on non-2xx, and the parsed body is `error.data` (`mediaErrorCode`,
  `features/media-library/lib/media-error.ts:L8`). `hc` puts a path parameter as given, so keys are
  `encodeURIComponent`-ed (`media-library.api.ts:L53-55`).

**Listing today:**
- `filterConditions` adds `folder_id IS ?` unless `search` or `excludeKeys` is set (L149-152).
- `listFilesHandler` validates the folder unless `q` or `unused` is set (L131).
- `unused=true` already spans folders and combines with `q` and `type`.

**Dashboard slice (Sprint 5):**
- `MediaLibraryBrowser` (`media-library-browser.tsx:L63`) owns `DialogState` (L47-52) and renders `MediaFileGrid` or
  `MediaFileList` through `MediaContentViewProps` (`media-file-grid.tsx:L17-34`).
  - A file name is an `<a href={file.url} target="_blank">` (`media-file-grid.tsx:L152`, `media-file-list.tsx:L141`).
  - The item menu renders only for `organize` (`media-file-grid.tsx:L142`, `media-file-list.tsx:L171`).
- `MediaItemMenu` (`media-item-menu.tsx:L12-20`) requires `onRename` and `onMove`. Its `onDelete` and
  `deleteDisabledReason` serve folders.
- `MediaSelectionBar` (`media-selection-bar.tsx:L11-17`) offers Move and Clear. The tooltip on a disabled button sits on
  a wrapping `span` (L28-39).
- `useFileSelection` (`hooks/use-file-selection.ts:L7-12`) exposes `selected`, `toggle`, `selectAll(keys)` and `clear`.
- `useLibraryMutation` (`hooks/use-media-library.ts:L43-49`) invalidates `MEDIA_LIBRARY_QUERY_KEYS.all` on settle.
- `MEDIA_LIBRARY_QUERY_KEYS` is in `consts/media-library.keys.ts:L7-11`. `fetchMediaFiles` is in
  `api/media-library.api.ts:L17-33`.
- The location helpers are in `lib/media-library-location.ts`. The states (`Empty*`, `Skeleton`) are in
  `components/media-library-states.tsx`.
- `MediaFileThumbnail` maps types to icons (`TYPE_ICONS`, `media-file-thumbnail.tsx:L28`). `useFolderPathLabel`
  (`media-file-grid.tsx:L42`) renders a folder path. `formatMediaBytes` is in `lib/media-file-display.ts:L21`.
- Media activity labels (`bulk_delete`, `forced`) already exist (`features/settings/lib/activity-presentation.ts`).

**UI parts and icons (verified):**
- UI parts: `Sheet*`, `AlertDialog*` (wrapped by `ConfirmDialog`, `components/ui/confirm-dialog.tsx`), `Button`,
  `Toggle` (`components/ui/toggle.tsx`), `StatusBadge` (`components/ui/status-badge.tsx`; statuses in `status.ts`),
  `Skeleton`, `Empty*`, `RelativeTime`, `Tooltip`, `toast`.
- Icons from `@/components/icons` (`reicon-react` 1.2.7): `Copy`, `DocumentDownload`, `Export`, `Trash2`, `Broom`,
  `Danger`, plus Sprint 5's set.

**CSP:** `/admin/*` answers `default-src 'self'; … img-src 'self' data: blob: http: https:; connect-src 'self' http:
https:; frame-ancestors 'none'` (`factory.ts:L295`). With no `media-src`, `<video>` and `<audio>` fall back to
`'self'`, so a CDN media origin is blocked. The test is `factory.csp.test.ts:L29`.

**Middleware order:** unchanged.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

API (`apps/api/src`):
- EDIT `features/media-library/media-library.handlers.ts` (folder validation skipped when `type` is set).
- EDIT `shared/db/repositories/media-library.repository.d1.ts` (`filterConditions`).
- EDIT `factory.ts` (`media-src` in the `/admin/*` CSP).
- Tests: EDIT `features/media-library/test/integration/media-library-files.integration.test.ts`, `factory.csp.test.ts`.

Core: EDIT `packages/core/src/media/media-library.repository.ts` (comments on `folderId` and `excludeKeys` only).

Dashboard (`apps/dashboard/src/features/media-library`):
- EDIT `api/media-library.api.ts`, `consts/media-library.keys.ts`, `hooks/use-media-library.ts`,
  `lib/media-library-location.ts`, `lib/media-error.ts`.
- NEW `lib/media-delete-access.ts`, `hooks/use-media-delete-access.ts`.
- NEW `components/media-file-details.tsx`, `components/media-file-preview.tsx`, `components/media-usage-list.tsx`,
  `components/media-delete-dialog.tsx`, `components/media-unused-summary.tsx`.
- EDIT `components/media-library-browser.tsx`, `media-file-grid.tsx`, `media-file-list.tsx`,
  `media-file-thumbnail.tsx` (export the icon map), `media-item-menu.tsx`, `media-selection-bar.tsx`,
  `media-library-toolbar.tsx`, `media-library-states.tsx`.
- EDIT `index.ts` only if the page needs a new export (it does not; leave it).
- EDIT `locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json` (`apps/dashboard/src/locales/`).
- Tests: see T9.

Docs: EDIT `docs/reference/media-engine.md` (the `folder` row of the listing parameters, L239).

Other: `stages/01_sprint_planning/output/backlog/ROADMAP.md` was updated by planning (entry 5 → SHIPPED, entry 6
re-scoped and **NEXT**, new entry 7, picker → entry 8, decisions). The executor does not touch it.

No change to routes, gates, the operation catalog, the script SDK, migrations, `pages/*`, the settings slice, the
dashboard (home) slice, `lib/upload.ts`, the media field or the rich text editor.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1. A type filter spans every folder (API)

Decision: `type` behaves like `q` and `unused=true`, so the dashboard's "Results from all folders" line is true.
Reason: a type filter in a file explorer finds "all PDFs". The dashboard already hides folder entries and shows each
file's folder path while a type is set.

- `filterConditions` (`media-library.repository.d1.ts:L149`): add `folder_id IS ?` only when `search`, `type` and
  `excludeKeys` are all null.
- `listFilesHandler` (`media-library.handlers.ts:L131`): validate `folder` only when `q`, `type` and `unused` are all
  unset. A `type` with an unknown folder answers 200.
- Core comments in `media-library.repository.ts`:
  - L28 (`folderId`): "null = root. Ignored when `search`, `type` or `excludeKeys` is set."
  - L36 (`excludeKeys`): keep the text and add "as a search or a type does".
- Docs `media-engine.md:L239`: "Ignored when `q`, `type` or `unused=true` is set: each spans every folder."
- The `media.list` catalog description needs no change.

### T2. `media-src` in the dashboard CSP (API)

In `factory.ts:L295`, add `media-src 'self' http: https:` after `img-src`. It mirrors `img-src` without `data:`/`blob:`,
because no preview needs them. Reason: `<video>`/`<audio>` previews must play from a CDN media origin. Nothing else in
the header changes. The public serve route keeps its own headers (brief rule 12).

### T3. Slice API, keys, location, error readers

**`api/media-library.api.ts`**:
- `fetchMediaFiles` adds `unused: "true"` to the query when `location.unused`, and nothing otherwise.
- New exports, verbatim:

```ts
export async function fetchMediaFileUsage(key: string): Promise<MediaUsageReport>
/** Throws ApiError on refusal; a 409 carries MediaFilesInUseResponse in `error.data`. */
export async function deleteMediaFiles(keys: readonly string[], confirmUsage: string | null): Promise<MediaFilesDeleteResponse>
```

- `fetchMediaFileUsage` calls `media().files[":key"].usage.$get({ param: { key: encodeURIComponent(key) } })`.
- `deleteMediaFiles` calls `media().files.delete.$post({ json: { keys: [...keys], confirmUsage } })`.
- Copy the cast-and-return shape of `renameMediaFile` (L53-55).

**`consts/media-library.keys.ts`**: add `usage: (key: string) => [...MEDIA_LIBRARY_QUERY_KEYS.all, "usage", key] as const`.
It sits under `all`, so every library write also refreshes usage.

**`lib/media-library-location.ts`**:
- `MediaLibraryLocation` gains, verbatim:

```ts
  /** Only files nothing references, across every folder. */
  readonly unused: boolean
```

- `DEFAULT_MEDIA_LIBRARY_LOCATION.unused = false`.
- `parseMediaLibraryLocation` reads `unused`: exactly `"true"` → true, anything else → false.
- `toMediaLibrarySearchParams` writes `unused=true` only when true.
- `isFilteredLocation` is true for a search, a type, or `unused`.

**`lib/media-error.ts`**: add, verbatim:

```ts
/** The in-use refusal of a delete (409 media_file_in_use), or null. */
export function readInUseRefusal(error: unknown): MediaFilesInUseResponse | null
/** The keys named by a 403 media_delete_forbidden or 404 media_file_not_found refusal, else []. */
export function readRefusedKeys(error: unknown): readonly string[]
```

- `readInUseRefusal` checks `mediaErrorCode(error) === MEDIA_LIBRARY_ERRORS.FILE_IN_USE`, a string `usageToken` and an
  array `files`. It never throws.
- `readRefusedKeys` returns `error.data.keys` when it is an array of strings.

### T4. Delete access (`lib/media-delete-access.ts`, `hooks/use-media-delete-access.ts`)

Verbatim:

```ts
export interface MediaDeleteAccess {
  /** users.id of the viewer; null while the profile loads. */
  readonly viewerId: string | null
  readonly deleteOwn: boolean   // media:delete@*
  readonly deleteAny: boolean   // media:delete_any@*
}

/** True when the viewer holds either delete permission. */
export function canDeleteAnyFile(access: MediaDeleteAccess): boolean
/** True when the viewer may delete this file: deleteAny, or deleteOwn and the viewer uploaded it. */
export function canDeleteFile(file: Pick<MediaLibraryFile, "uploadedBy">, access: MediaDeleteAccess): boolean
/** The files of a selection the viewer may not delete (the server would refuse the whole selection). */
export function filesNotDeletable<T extends Pick<MediaLibraryFile, "uploadedBy">>(files: readonly T[], access: MediaDeleteAccess): T[]
```

- Rules: `uploadedBy === ""` (tracked without a session) is never the viewer's. With `viewerId === null`, only
  `deleteAny` allows.
- `useMediaDeleteAccess(): MediaDeleteAccess` combines `usePermissions().canGlobally` and `useMe().data?.id`. It is
  cosmetic: the server decides.

### T5. Data hooks (`hooks/use-media-library.ts`)

- `useMediaFileUsage(key: string | null)`:
  - `useQuery` on `MEDIA_LIBRARY_QUERY_KEYS.usage(key)`, enabled only for a non-null key;
  - `staleTime: 30_000`;
  - no retry for 404, 403 or 503, otherwise `MAX_RETRIES`. Copy `useMediaFiles` (L31-40).
- `useDeleteMediaFiles()`: `useLibraryMutation(({ keys, confirmUsage }: { keys: readonly string[]; confirmUsage: string | null }) => deleteMediaFiles(keys, confirmUsage))`.
  The existing `onSettled` invalidation refreshes listing, folder counts, the `unused` summary and usage, after a
  refusal too. A 404 refusal therefore drops gone files from the view.

### T6. Usage list and delete dialog

**`components/media-usage-list.tsx`**, props verbatim:

```ts
export interface MediaUsageListProps {
  readonly report: MediaUsageReport
  /** Called when the viewer follows a link out of the library, so the panel or dialog can close. */
  readonly onNavigate?: () => void
}
```

- A `<ul>` of sources in the server's order. Each row is `text-sm` with a meta line in `text-xs text-muted-foreground`.
- **Entry:**
  - A router `Link` (`text-foreground font-medium hover:underline`) with the title, or `mediaLibrary.usage.untitled`
    when `title` is null.
  - The target is `/content/${seedSlug}/${entryId}` for `live` and `draft`, and `/content/${seedSlug}/trash` for `trash`
    (the trash page lists it; there is no per-entry trash route). Copy the link shape of
    `features/backrefs/referenced-by-panel.tsx:L170`.
  - Meta: `seedLabel · field labels joined with ", "`.
  - State: `<StatusBadge status="published" />` for `live` and `<StatusBadge status="draft" />` for `draft`. `trash` is
    a location, not a publication status, so it shows the muted text `mediaLibrary.usage.inTrash`.
- **Template:** `Link` to `/content/${seedSlug}/entry-templates/${templateId}` with the name, or
  `mediaLibrary.usage.untitledTemplate`. Meta: `mediaLibrary.usage.template` with `{{seed}}`.
- **Avatar:** plain text, since no page shows another user's profile. It reads `mediaLibrary.usage.avatarOf` with
  `{{name}}`, or `mediaLibrary.usage.avatar` when the name is null.
- `hiddenCount > 0` → a last line `mediaLibrary.usage.hidden` (`{{count}}`, plural): "Used in N more places you can't
  open".
- `total === 0` → only `mediaLibrary.usage.none`.
- Every link calls `onNavigate` on click.

**`components/media-delete-dialog.tsx`**, props verbatim:

```ts
export interface MediaDeleteDialogProps {
  /** 1..MEDIA_BULK_LIMIT files, all deletable by the viewer as far as the client knows. */
  readonly files: readonly MediaLibraryFile[]
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** After a request that deleted at least one file. `failedKeys` are still tracked and can be retried. */
  readonly onDeleted: (result: { readonly deleted: readonly string[]; readonly failedKeys: readonly string[] }) => void
}
```

Build it on the `AlertDialog` parts, as `confirm-dialog.tsx` does. The confirm control is a `Button
variant="destructive"`, not `AlertDialogAction`, because `AlertDialogAction` closes the dialog on click and this
dialog must stay open across steps. Steps are local state:

1. **Confirm.**
   - Title: `mediaLibrary.delete.title` (`{{name}}`) for one file, `mediaLibrary.delete.titleMany` (`{{count}}`) for
     several.
   - Description: `mediaLibrary.delete.permanent` ("Files are deleted for good. There is no trash for media.").
   - Cancel + Delete. Delete sends `confirmUsage: null`.
   - Reason for a server round trip: the cached `usageCount` may be 60 s old, and only the server's fresh check counts.
2. **In use** (after a 409; `readInUseRefusal`).
   - Title: `mediaLibrary.delete.inUseTitle` (`{{count}}` = `files.length` of the refusal, plural).
   - The consequence, in `text-status-danger-foreground`: `mediaLibrary.delete.consequence` ("Entries that use these
     files keep a link that will no longer open. This cannot be undone.").
   - Then, per refused file, its name (`text-sm font-medium`; the name comes from the dialog's `files`, else the key)
     and a `MediaUsageList` with `onNavigate={() => onOpenChange(false)}`.
   - The body scrolls inside the dialog (`max-h-[60vh] overflow-y-auto`).
   - Action `mediaLibrary.delete.anyway` sends `confirmUsage: refusal.usageToken`.
   - A second 409 after a token was sent replaces the report and token and shows `mediaLibrary.delete.usageChanged`
     above it. The server re-scanned and the usage moved.
3. **Refused** (stays in the dialog as text in `text-status-danger-foreground`; the only action is Close):
   - 403 → `mediaLibrary.delete.forbidden` + the names of `readRefusedKeys`;
   - 404 → `mediaLibrary.errors.filesGone` + those names.
4. **Unavailable / failed** (503 or anything else): `mediaLibrary.delete.unavailable` or `mediaLibrary.errors.failed`.
   A `common.retry` action re-sends the last request with the same `confirmUsage`.

- While a request runs, both buttons are disabled and the destructive one shows `Loader` (a spinner only inside a
  button).
- **200:** call `onDeleted({ deleted, failedKeys })` and close. `failedKeys` are the `failed` keys whose reason is not
  `not_tracked`. A 200 with `deleted: []` (everything failed) still calls `onDeleted`.
- The browser owns the toasts: `mediaLibrary.toast.deleted` (`{{count}}`) when `deleted.length > 0`, and
  `mediaLibrary.toast.deleteFailed` (`{{count}}`, "N files could not be deleted. They stay selected so you can try
  again.") when `failedKeys.length > 0`.

### T7. Detail panel

**`components/media-file-preview.tsx`**: `MediaFilePreview({ file }: { readonly file: MediaLibraryFile })`.
- image → `<img src={file.url} alt="" className="max-h-72 w-full rounded-lg bg-muted object-contain">`;
- video → `<video controls preload="metadata" src={file.url}>`;
- audio → `<audio controls preload="metadata" src={file.url}>`;
- anything else (PDF included), or `onError` on any element → the type icon in a `bg-muted rounded-lg` box with
  `size-12 text-muted-foreground`.
- In `media-file-thumbnail.tsx`, export the existing `TYPE_ICONS` map as `MEDIA_TYPE_ICONS` and use it here. Do not add
  a second map.

**`components/media-file-details.tsx`**, props verbatim:

```ts
export interface MediaFileDetailsProps {
  /** The file shown; null = closed. */
  readonly file: MediaLibraryFile | null
  readonly onClose: () => void
  readonly onOpenFolder: (folderId: string | null) => void
  /** Present for viewers holding media:organize. */
  readonly onRename?: (file: MediaLibraryFile) => void
  readonly onMove?: (file: MediaLibraryFile) => void
  /** Present when the viewer may delete this file. */
  readonly onDelete?: (file: MediaLibraryFile) => void
}
```

- `Sheet side="right"`, `SheetContent` `w-full sm:max-w-md`, open when `file !== null`. Copy the sheet usage of the
  browser's folder sheet (`media-library-browser.tsx:L235-242`).
- Title: `SheetTitle` with the file name (`font-heading text-xl font-bold`, truncated).
- Body, top to bottom:
  - **Preview.**
  - **Actions** (one row, all `outline` or `ghost`; the page's one primary button is Upload in its header):
    - "Copy link" (`Copy`): writes `new URL(file.url, window.location.origin).href`, since `file.url` may be relative,
      then `toast.success(mediaLibrary.details.copied)`, or `toast.error(mediaLibrary.details.copyFailed)` when the
      clipboard rejects.
    - "Download" (`DocumentDownload`): `Button asChild` around `<a href={file.url} download={file.name}
      target="_blank" rel="noreferrer">`. Same origin downloads under the display name. A CDN origin opens the file,
      which the browser can save.
    - "Rename…", "Move to…" (when given).
    - "Delete…" (`Trash2`, ghost, when `onDelete` is given). It opens the delete dialog; the destructive button lives
      only inside the dialog.
  - **Facts** (a `<dl>` grid; labels `text-xs text-muted-foreground`, values `text-sm`):
    - type (`mediaLibrary.toolbar.type.<type>` · `mimeType`);
    - size (`formatMediaBytes`);
    - uploaded (`RelativeTime` of `createdAt`);
    - uploaded by: `mediaLibrary.details.uploader.you` when `uploadedBy === viewerId`, `.unknown` when `uploadedBy`
      is `""`, else `.other`;
    - folder: a button with `useFolderPathLabel()` that calls `onOpenFolder(file.folderId)` and `onClose()` (a named
      entity is a way in);
    - original name, only when `displayName !== null` (`filename`).
  - **Used by**, with the heading `mediaLibrary.details.usedBy` (`text-sm font-medium`), from `useMediaFileUsage(file.key)`:
    - pending → three `Skeleton` rows;
    - 503 → `mediaLibrary.details.usageUnavailable` plus a ghost `common.retry`;
    - success → `MediaUsageList` with `onNavigate={onClose}`.
- **Gone file.** When the usage query fails with `media_file_not_found`, the body is replaced by
  `mediaLibrary.errors.fileGone` with a Close button, and `MEDIA_LIBRARY_QUERY_KEYS.all` is invalidated once (an
  effect keyed on the file key), so the listing drops it. A rename or move failing with 404 goes through the existing
  dialogs' error handling.

### T8. Browser, grid, list, menu, selection bar, toolbar, states

**Browser (`media-library-browser.tsx`):**
- `DialogState` gains `| { readonly kind: "deleteFiles"; readonly files: readonly MediaLibraryFile[] }`.
- New local state `detailKey: string | null`. The panel's file is `files.find(f => f.key === detailKey)`, else the
  last snapshot held when the panel opened. A fresh listing therefore shows renames, and a file missing from it still
  shows until the usage check names it gone.
- `access = useMediaDeleteAccess()`. A file's delete handler exists only when `canDeleteFile(file, access)`.
- **Selection delete:** `selectedFiles` = loaded files in the selection. `deleteDisabledReason` is:
  - `mediaLibrary.delete.tooMany` above `MEDIA_BULK_LIMIT` (`selection.tooMany` says "Move", so it cannot be reused);
  - else `mediaLibrary.delete.notYours` (`{{count}}` = `filesNotDeletable(selectedFiles, access).length`) when non-zero;
  - else none.
  The bar gets `onDelete` only when `canDeleteAnyFile(access)`.
- **Keyboard:** in `handleContentKeyDown`, `Delete` (and `Backspace` with Meta on macOS) opens the delete dialog for the
  selection when it is non-empty and has no `deleteDisabledReason`. It is ignored on typing targets, like `Ctrl+A`.
- **`onDeleted`:**
  - toasts (T6);
  - `selection.selectAll(failedKeys)` when any failed, else `selection.clear()`;
  - close the panel when `detailKey` is among `deleted`.
- **`openFolder`** resets `search`, `type` and `unused`. "Clear search and filters" resets all three.
- **While `location.unused`:**
  - `MediaUnusedSummary` replaces the breadcrumb. It gets the `unused` object of the first loaded page, or
    `undefined` while pending.
  - A 503 shows `MediaUsageUnavailable` (retry).
  - An empty result with no `search` and no `type` shows `MediaLibraryEmpty kind="unused"`.

**Grid and list (`MediaContentViewProps`, `media-file-grid.tsx:L17`)** gain, verbatim:

```ts
  readonly onOpenFile: (file: MediaLibraryFile) => void
  /** Present for the files the viewer may delete; the item menu then offers Delete. */
  readonly deleteHandlerFor: (file: MediaLibraryFile) => (() => void) | undefined
```

- The file name becomes a `<button type="button">` with the same classes that calls `onOpenFile` and stops propagation.
  It replaces the `<a href>` at `media-file-grid.tsx:L152` and `media-file-list.tsx:L141`.
- The item menu renders when `organize` or `deleteHandlerFor(file)` is defined.
- **List only:** a "Usage" column after Size (`mediaLibrary.list.columns.usage`):
  - `null` → `—` with `sr-only` `mediaLibrary.list.usageUnknown`;
  - `0` → `mediaLibrary.list.unused`;
  - `n` → `mediaLibrary.list.usageCount` (`{{count}}`, plural).
  All in `text-sm text-muted-foreground`. The loading skeleton's column count follows.

**`MediaItemMenu`** props become, verbatim:

```ts
export interface MediaItemMenuProps {
  readonly onRename?: () => void
  readonly onMove?: () => void
  readonly onDelete?: () => void
  /** Why delete is unavailable (a folder that is not empty); the item is disabled while this is set. */
  readonly deleteDisabledReason?: string
  readonly className?: string
}
```

- Each item renders only when its handler is given.
- For files, Delete reads `mediaLibrary.actions.delete` ("Delete…", it opens a dialog). Folders keep
  `common.action.delete`.

**`MediaSelectionBar`** gains, verbatim:

```ts
  /** Absent when the viewer holds neither media:delete nor media:delete_any. */
  readonly onDelete?: () => void
  /** Why the selection cannot be deleted; the button is disabled with this tooltip while set. */
  readonly deleteDisabledReason?: string
```

The Delete button is `outline` with `Trash2` and label `mediaLibrary.actions.delete`. Copy the disabled-with-tooltip span
of L28-39.

**Toolbar (`media-library-toolbar.tsx`):**
- After the type `Select` (L95-112), add a `Toggle variant="outline"` with `Broom` and the label
  `mediaLibrary.toolbar.unused`.
- `pressed={location.unused}`; `onPressedChange` → `onLocationChange({ ...location, unused })`.
- Tooltip: `mediaLibrary.toolbar.unusedHint` ("Files nothing uses: no entry, template or profile picture").

**`components/media-unused-summary.tsx`**: `MediaUnusedSummary({ summary }: { readonly summary: { files: number; bytes: number } | undefined })`.
- `text-sm text-muted-foreground`: `mediaLibrary.unused.summary` (`{{count}}` plural, `{{size}}` from
  `formatMediaBytes`). Example: "12 unused files across all folders · 4.2 MB".
- A one-line `Skeleton` while `undefined`.

**States (`media-library-states.tsx`):**
- `MediaLibraryEmpty` accepts `kind: "library" | "folder" | "unused"`. `unused` uses `empty.unused.title` ("Nothing to
  clean up") and `empty.unused.description` ("Every file is used somewhere."), with a ghost
  `mediaLibrary.empty.unused.showAll` that clears `unused`. It takes an `onShowAll` prop instead of the upload action.
- New `MediaUsageUnavailable({ onRetry })`: an `Empty` with `mediaLibrary.error.usageUnavailable` ("Usage can't be
  checked right now, so unused files can't be listed.") and a ghost `common.retry`.

**Locales** (all five files; same keys; `{{var}}` interpolation; plurals with `_one`/`_other` as the existing
`mediaLibrary.selection.count`). New keys under `mediaLibrary`, English values:

| Key | en |
|-----|----|
| `actions.delete` | Delete… |
| `toolbar.unused` / `toolbar.unusedHint` | Unused / Files nothing uses: no entry, template or profile picture |
| `unused.summary_one` / `_other` | {{count}} unused file across all folders · {{size}} / {{count}} unused files across all folders · {{size}} |
| `empty.unused.title` / `.description` / `.showAll` | Nothing to clean up / Every file is used somewhere. / Show all files |
| `error.usageUnavailable` | Usage can't be checked right now, so unused files can't be listed. |
| `list.columns.usage` / `list.unused` / `list.usageUnknown` | Usage / Unused / Unknown |
| `list.usageCount_one` / `_other` | {{count}} use / {{count}} uses |
| `details.copyLink` / `copied` / `copyFailed` / `download` | Copy link / Link copied / Couldn't copy the link / Download |
| `details.facts.type` / `size` / `uploaded` / `uploadedBy` / `folder` / `originalName` | Type / Size / Uploaded / Uploaded by / Folder / Original name |
| `details.uploader.you` / `other` / `unknown` | You / Another user / Unknown user |
| `details.usedBy` / `usageUnavailable` | Used by / Usage can't be checked right now. |
| `usage.untitled` / `untitledTemplate` / `inTrash` / `template` | Untitled entry / Untitled template / In trash / Template · {{seed}} |
| `usage.avatar` / `avatarOf` / `none` | A user's profile picture / Profile picture of {{name}} / Not used anywhere |
| `usage.hidden_one` / `_other` | Used in {{count}} more place you can't open / Used in {{count}} more places you can't open |
| `delete.title` / `titleMany_one` / `titleMany_other` | Delete "{{name}}"? / Delete {{count}} file? / Delete {{count}} files? |
| `delete.permanent` | Files are deleted for good. There is no trash for media. |
| `delete.inUseTitle_one` / `_other` | This file is in use / {{count}} of these files are in use |
| `delete.consequence` | Entries that use these files keep a link that will no longer open. This cannot be undone. |
| `delete.anyway` / `usageChanged` | Delete anyway / The usage changed since you looked. Check it again. |
| `delete.forbidden` | You can only delete files you uploaded: |
| `delete.unavailable` | Usage can't be checked right now, so nothing was deleted. |
| `delete.tooMany` | Delete up to {{max}} files at a time |
| `delete.notYours_one` / `_other` | {{count}} selected file was uploaded by someone else / {{count}} selected files were uploaded by someone else |
| `toast.deleted_one` / `_other` | File deleted / {{count}} files deleted |
| `toast.deleteFailed_one` / `_other` | {{count}} file could not be deleted. It stays selected so you can try again. / {{count}} files could not be deleted. They stay selected so you can try again. |

`locales.test.ts:L166-174` refuses any key whose value equals a `common.action` generic verb ("Delete", "Cancel",
"Close", …). The values above differ ("Delete…" has its ellipsis). Plain Cancel, Close and Retry reuse
`common.action.cancel`, `common.action.close` and `common.retry`. Do not add copies of them.

### T9. Tests (behaviour list; bodies follow `testing_conventions.md` §9.1 and §9.3)

**API, integration tier** (`apps/api/src/features/media-library/test/integration/media-library-files.integration.test.ts`,
real D1, fixtures via the file's existing `trackMediaFile` and folder helpers), under `GET /api/media-library/files`:
- `type=image` with no folder lists the images of the root and of a nested folder, each with its `folderPath`.
- `type=image&folder=<unknown id>` answers 200 with the same items (the folder is ignored).
- `folder=<id>` without `type` still lists only that folder's direct files (regression guard for the unfiltered path).

**API, unit tier** (`apps/api/src/factory.csp.test.ts`):
- the `/admin/*` CSP allows `media-src 'self' http: https:`. Extend the existing `it` at L29 only if it asserts the
  whole header string; otherwise add one `it`.

**Dashboard, unit tier** (all in `apps/dashboard/src/features/media-library/test/unit/`; mocks at the boundary only:
`../../api/media-library.api`, `@/features/shared`, `sonner`, `react-i18next`, as `media-library-browser.test.tsx:L12-27`.
`@/features/shared` mocks now also return `useMe: () => ({ data: { id: VIEWER_ID } })`. Wrap renders in
`MemoryRouter` where links render):

`media-library-location.test.ts` (extend):
- `unused=true` parses to `unused: true`; `unused=1` and absence parse to false.
- `toMediaLibrarySearchParams` writes `unused=true` only when set, and the default location still serializes to an
  empty string.
- `isFilteredLocation` is true for `unused` alone.

`media-library.api.test.ts` (extend; fetch-stub shape already in the file):
- `fetchMediaFiles` sends `unused=true` only for an unused location.
- `fetchMediaFileUsage` requests `/api/media-library/files/<encoded key>/usage` for a key containing `/`.
- `deleteMediaFiles` posts `{ keys, confirmUsage }` and returns the 200 body.
- a 409 response rejects with an `ApiError` whose `data.usageToken` is the server's.

`media-error.test.ts` (new):
- `readInUseRefusal` returns the refusal for a 409 `media_file_in_use` `ApiError`, and null for a 403, a plain
  `Error` and a 409 without `usageToken`.
- `readRefusedKeys` returns the `keys` of a 403 and a 404 refusal, and `[]` otherwise.

`media-delete-access.test.ts` (new; one array-driven matrix `it` is allowed, §1.6):
- the matrix of `canDeleteFile` over own / foreign / `""` uploader × deleteOwn / deleteAny / neither.
- `filesNotDeletable` returns only the foreign files for a deleteOwn viewer, and none for deleteAny.
- with `viewerId` null only deleteAny allows.

`media-usage-list.test.tsx` (new):
- a live entry links to `/content/posts/<id>` with its title, seed label, field labels and a "published" status badge.
- a draft entry shows the "draft" status badge.
- a trashed entry links to `/content/posts/trash` and shows "In trash".
- an untitled entry shows `usage.untitled`.
- a template links to `/content/posts/entry-templates/<id>`.
- an avatar without a name shows `usage.avatar` and no link.
- `hiddenCount: 2` shows `usage.hidden` with count 2.
- `total: 0` shows only `usage.none`.
- clicking a link calls `onNavigate`.

`media-delete-dialog.test.tsx` (new):
- confirming sends `deleteMediaFiles(keys, null)`; a 200 calls `onDeleted` with the deleted keys and closes.
- a 409 shows each refused file's sources and the consequence, and "Delete anyway" sends the refusal's token.
- a second 409 after a token shows `delete.usageChanged` and the next "Delete anyway" sends the new token.
- a 403 names the refused files and offers no destructive action.
- a 503 shows `delete.unavailable`, and Retry re-sends the same request.
- a 200 with a `storage` failure and a `not_tracked` failure passes only the `storage` key as `failedKeys`.
- the destructive button is disabled while the request is pending.

`media-file-details.test.tsx` (new):
- shows type, size, original name (only when `displayName` is set) and the folder path. Clicking the folder calls
  `onOpenFolder` with its id.
- uploader reads `you` for the viewer's id, `unknown` for `""` and `other` otherwise.
- "Copy link" writes the absolute URL (`window.location.origin` + `/api/media/<key>`) to a stubbed
  `navigator.clipboard`.
- an image renders an `img`, a video renders a `video`, and a PDF renders the document icon with no `iframe`.
- usage 404 replaces the body with `errors.fileGone` and invalidates the library queries once.
- usage 503 shows `details.usageUnavailable`, and Retry refetches.
- Rename, Move and Delete render only when their handlers are given.

`media-library-browser.test.tsx` (extend):
- clicking a file name opens the detail panel titled with that name and opens no link.
- with `media:delete` only, a selection holding a foreign file shows Delete disabled with `delete.notYours`.
- with `media:delete_any`, pressing `Delete` on the content area opens the delete dialog for the selection.
- without either delete permission the selection bar has no Delete and the file menu has no Delete.
- after a delete where one file failed, only that file stays selected.
- the Unused toggle calls `onLocationChange` with `unused: true`.
- at an unused location the summary shows the first page's count and size in place of the breadcrumb.
- an unused listing answering 503 shows `error.usageUnavailable`.
- an empty unused listing shows `empty.unused`, and "Show all files" clears `unused`.
- opening a folder from an unused location resets `unused`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm --filter @beechcms/core run build`
- `npx tsc --noEmit` in `apps/api/`
- `npx tsc -p tsconfig.app.json --noEmit` in `apps/dashboard/`. The root `tsconfig.json` has `files: []` and checks
  nothing. The 9 errors in 6 files that Sprint 5 did not touch are known; no new error may appear.
- `npx vitest run src/features/media-library/test/integration/media-library-files.integration.test.ts` in `apps/api/`
  (workers pool)
- `npx vitest run src/factory.csp.test.ts` in `apps/api/`
- `npx vitest run src/features/media-library src/pages/media-library.test.tsx src/locales` in `apps/dashboard/`
- `node scripts/check-design-tokens.mjs --format agent <every added or changed .tsx>` in `apps/dashboard/` (no output)
- `pnpm lint:design` and `pnpm lint`
- `pnpm docs:check`
- `pnpm beech test --diff`. `packages/cli/src/test/sdk-parity.test.ts` fails before this sprint on `entrytemplates.*`
  only. No `media.*` id may appear in its diff.
- `graphify update . --force`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Building blocks match verbatim: `fetchMediaFileUsage`, `deleteMediaFiles`, the `usage` query key,
      `MediaLibraryLocation.unused`, `readInUseRefusal`, `readRefusedKeys`, `MediaDeleteAccess` and its three
      functions, and the props of `MediaUsageList`, `MediaDeleteDialog`, `MediaFileDetails`, `MediaItemMenu`,
      `MediaSelectionBar` and the two new `MediaContentViewProps` members.
- [ ] A type filter lists files of every folder. Listing and `unused` summary share `filterConditions`. A plain folder
      listing is unchanged.
- [ ] No request sends a non-null `confirmUsage` that is not the `usageToken` of the latest 409 seen by that dialog.
- [ ] No delete request is sent without an explicit click in the dialog. The `Delete` key only opens it.
- [ ] No request carries more than `MEDIA_BULK_LIMIT` keys. Delete is never split.
- [ ] Delete controls exist only for viewers holding `media:delete` or `media:delete_any`, and per file only where
      `canDeleteFile` allows.
- [ ] A file name opens the panel. The panel never frames a PDF, and `/api/media/*` headers are unchanged.
- [ ] Sources in unreadable seeds appear only as the hidden count. The dashboard never shows another user's name
      that the API did not send.
- [ ] `MediaLibraryBrowserProps` and `pages/media-library.tsx` are unchanged.
- [ ] Every visible string goes through `t()` and exists in all five locales (`locales.test.ts`, `locale-keys.test.ts`
      green).
- [ ] Design contract: no default `Button` added (the page keeps Upload as its only primary); destructive only inside
      the dialog; status only with `StatusBadge`; token check and `pnpm lint:design` clean.
- [ ] `features/media-library` imports no other slice except `@/features/shared`.
- [ ] New or changed tests follow `testing_conventions.md` §8.
- [ ] No change to routes, gates, catalog, script SDK, migrations, the settings slice, the home widgets or
      `lib/upload.ts`.
- [ ] Section 5 green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- The storage meter in the library, the Settings storage section (meter + link to the library), the home media
  widgets on library data, slimming `GET /api/settings/storage`, and retiring `/api/settings/storage/orphans/delete`,
  `/api/content/stats/media-library` and `/api/content/stats/unused-media` from the API, permission table, catalog,
  script SDK and docs. → ROADMAP entry 7 (`MediaStorageConvergence`).
- `DELETE /api/upload/:key` and `deleteUpload`: kept (rich text cleanup and the script SDK's `media.delete` use it).
- "Choose from library" in the media field, selection mode for the picker. → ROADMAP entry 8 (`MediaPickerDashboard`).
- Uploader names, a user page, inline PDF preview, a usage column in the grid, a `GET /files/:key` route, deep links to
  the panel (`?file=`).
- Any change to `GET /api/media/:key`, the download-url route, the deletion path or its checks, activity labels, or
  `pages/media-library.tsx`.
