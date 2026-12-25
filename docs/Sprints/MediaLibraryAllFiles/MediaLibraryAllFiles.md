# Sprint Plan: MediaLibraryAllFiles (ROADMAP entry 7)

Feature brief: `stages/00_ideation/output/feature_brief.md` (§3 stories 1–4 and 13, §4 "Listing, search and scale",
"Surfaces that must converge").
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 7. Entries 1–6 have shipped and are archived in
`docs/Sprints/`. `MediaLibraryCleanupDashboard` is `e6de84e8`.

This planning run re-scoped the roadmap on 2026-12-11:
- The convergence entry was open on one question: the home widget's "All" view needs recent files from every folder,
  and a plain listing covers one folder. The user chose the complete solution, a real cross-folder listing mode. This
  sprint builds it, together with the library view that uses it. The convergence becomes entry 8 and the picker entry 9.
- The home widgets `core/media-gallery` and `core/storage` stay disabled. The user stated that they are not functional
  and will be reviewed separately. Neither this sprint nor entry 8 re-enables them.

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` before any query (35 337 nodes, 52 490 edges, 3 312 communities).

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `usePermissions()` | `apps/dashboard/src/features/shared/hooks/use-permissions.ts:L60` | degree 78 | Gates `media:organize` (New folder, tree drop targets). Not modified. |
| `rpc` | `apps/dashboard/src/lib/rpc.ts:L16` | community 0 hub | `rpc.api["media-library"].files.$get` is already typed (the query is a string map). No hand-written DTO. |
| `MediaLibraryBrowser()` | `apps/dashboard/src/features/media-library/components/media-library-browser.tsx:L70` | callee of `isFilteredLocation()`; parent of tree, breadcrumb, toolbar | Wires the new view. `MediaLibraryBrowserProps` does not change, so `pages/media-library.tsx` does not change either. |
| `filterConditions()` | `apps/api/src/shared/db/repositories/media-library.repository.d1.ts:L140` | `affected --depth 2`: `listFiles()` L175, `summarizeFiles()` L216 | One condition gains `allFolders`. Listing and summary share it, so they cannot disagree. |

**b) Architectural boundaries affected**

- `@beechcms/core` (`packages/core/src/media/`):
  - `media-library.ts`: the constant `MEDIA_LIBRARY_ALL_FOLDERS`; `mediaLibraryListQuerySchema` outputs `allFolders`.
  - `media-library.repository.ts`: `MediaLibraryQuery.allFolders`, and `MediaLibraryFilter` picks it.
  - `operations/catalog.ts`: the `media.list` summary.
- `apps/api`:
  - `D1MediaLibraryRepository.filterConditions` and `listFiles` (the empty-WHERE fallback).
  - `listFilesHandler` passes `allFolders` through.
  - No route, gate, middleware or response shape changes.
- `apps/dashboard`:
  - The `features/media-library` slice: location, api, tree, breadcrumb, browser.
  - The five locale files.
  - No other slice and no page changes.
- `docs/reference/media-engine.md`: the `folder` row of the listing table.

**c) `graphify affected` impact analysis**

- `affected "mediaLibraryListQuerySchema"` → `packages/core/src/media/media-library.test.ts` only. The schema is consumed
  through `zodQuery` in `apps/api/src/features/media-library/index.ts` (not an AST edge). **Guard:** the output type
  gains a required `allFolders`. The handler is its only reader.
- `affected "MediaLibraryQuery"` → no node. Its implementers are found by grep: `D1MediaLibraryRepository` (`implements`
  at `media-library.repository.d1.ts:L128`) and the two calls in `media-library.handlers.ts:L147` and L158. There is no
  in-memory fake in `@beechcms/testing`. **Guard:** both call sites pass the new field, or `tsc` fails.
- `affected "filterConditions()" --depth 2` → `listFiles()`, `summarizeFiles()`. **Guard:** `listFiles` builds
  `WHERE ${conditions.join(' AND ')}` (L186). With `folder=all` and no other filter, `conditions` can be empty.
  `listFiles` must then fall back to `1 = 1` the way `summarizeFiles` already does (L218).
- `affected "listFilesHandler()" --depth 2` → `media-library/index.ts`, `routes.ts` (`AppType`),
  `pages/media-library.tsx` (type edge through `AppType`). The response shape is unchanged, so no dashboard type moves.
- `affected "MediaFolderTree()" --depth 2` → browser, `media-move-dialog.tsx`, the slice barrel and both tests.
  **Guard:** the new prop is optional. The move dialog does not pass it, so its tree has no "All files" entry.
- `affected "MediaLibraryBreadcrumb()" --depth 2` → browser, barrel, browser test. **Guard:** the new prop is required.
  The browser is its only caller.
- `affected "isFilteredLocation()" --depth 2` / `affected "parseMediaLibraryLocation()" --depth 2` → browser,
  `pages/media-library.tsx`, the barrel, the location test, the page test. **Guard:** `MediaLibraryLocation` gains a
  required `allFolders`. `DEFAULT_MEDIA_LIBRARY_LOCATION` carries `false`. The literals of the type are updated in the
  same change: `openFolder`, the clear-filters action, and the 38 test occurrences in 6 files. The bare URL still
  parses to the root.
- `affected "fetchMediaFiles()" --depth 2` → `use-media-library.ts` and the slice's dialogs (through the hook module).
  The signature does not change, only the `folder` value sent.
- `path "MediaLibraryBrowser()" "MediaFolderTree()"` → 2 hops inside the slice. No slice-to-slice edge.

### VETO Audit

- **YAGNI:**
  - The user explicitly asked for the cross-folder mode (2026-12-11). It has three consumers:
    - the library's "All files" view (this sprint): sort the whole library by size or date;
    - the home widget's recent-files view (entry 8);
    - the picker's tree (entry 9), through the same optional tree prop.
  - No new route, permission, table, index or response field. `folder=all` is one reserved value of an existing
    parameter, like `folder=root`.
  - No per-folder size, no recursive "this folder and its subfolders" mode: the brief excludes per-folder totals.
  - No "New folder" in the All files view: it is a view across folders, not a place.
- **Botanical invariant:** the dashboard never touches D1. The API change is one WHERE condition and one fallback
  inside the repository that implements the core contract. No branch or field name is involved.
- **VSA:**
  - Dashboard work stays inside `features/media-library`. It imports only `@/lib/*`, `@/components/*`,
    `@/features/shared` and `@beechcms/core`.
  - API work stays in the `media-library` slice and its repository in `shared/db`.
- **Cloudflare purity:** one indexed table, read through the existing keyset cursor. No new query shape: a search
  already lists every folder the same way.
- **Outcome:** no violation. Plan approved as below. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Today the library can list every folder at once only through a filter: a search, a type or `Unused`. The unfiltered
view is always one folder. So nobody can answer "what was uploaded last, anywhere?" or "which files are the
heaviest?". A storage cleanup starts from the second question.

Entry 8 (`MediaStorageConvergence`) rebuilds the home media widget on the library API. Its "All" view shows the newest
files of the whole library, which needs this mode.

The sprint delivers:
- `GET /api/media-library/files?folder=all`: every folder, with every sort, the keyset cursor, `q`, `type` and `unused`
  combined as today.
- The library page's **All files** view: a tree entry above "Library", bound to `/media-library?folder=all`. Folder
  entries are hidden, each file shows its folder path, uploads go to the library root, and "New folder" is not offered.
- The `Unused` empty state's "Show all files" now opens All files. Before, it returned to the current folder, so the
  label was not true.

VSA: dashboard work is inside the `media-library` slice; API work is inside its slice and repository. Botanical engine:
untouched.

**Before you design a screen (design system #patterns), answered:**
1. *Why open it?* To see the newest or the largest files of the whole library without knowing their folder.
2. *What were they just doing?* Browsing a folder, or finishing an `Unused` review ("Show all files").
3. *What next?* Open a file's panel, open the folder it lives in, move or delete it, or narrow the view with search,
   type or `Unused`.
4. *Left out:* per-folder sizes, a recursive subtree view, creating folders from this view, and the storage meter
   (entry 8).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Listing query** (`packages/core/src/media/media-library.ts:L166-185`):
- `folder` is optional. Absent or `root` becomes `null` (L168). Any other string is a folder id.
- The final `.transform` fills the default `order` (L182-185).
- Folder ids are minted by `this.ids.uuid()` (`media-library.repository.d1.ts:L271`), so a UUID can never equal `all`.

**Repository contract** (`packages/core/src/media/media-library.repository.ts:L27-40`):
- `MediaLibraryQuery.folderId` is "null = root. Ignored when `search`, `type` or `excludeKeys` is set".
- `MediaLibraryFilter` is `Pick<…, 'folderId' | 'search' | 'type' | 'excludeKeys'>`.

**D1** (`apps/api/src/shared/db/repositories/media-library.repository.d1.ts`):
- `filterConditions` (L140-173) adds `folder_id IS ?` only when `search`, `type` and `excludeKeys` are all null
  (L149-152).
- `listFiles` (L175-197) joins the conditions into `WHERE …` (L186) with no fallback. Today that is safe only because an
  unfiltered listing always has the folder condition.
- `summarizeFiles` (L216-224) falls back to `1 = 1` (L218).

**Handler** (`apps/api/src/features/media-library/media-library.handlers.ts:L124-166`):
- `listFilesHandler` validates the folder only for an unfiltered listing with a non-null folder (L130-134).
- It passes the filter to `listFiles` (L147-156) and, for `unused`, to `summarizeFiles` (L158).
- Gate: `GET /api/media-library/files` → `media:read@*` (`middleware/permission.middleware.ts:L197`).
- Catalog: `media.list` (`packages/core/src/operations/catalog.ts:L266`), summary 'List, search and filter the files of
  the media library'.

**Dashboard slice** (`apps/dashboard/src/features/media-library`):
- `lib/media-library-location.ts`:
  - `MediaLibraryLocation` (L15-24) and its default (L26-28);
  - `parseMediaLibraryLocation` maps `folder=root` and an empty folder to `null` (L50);
  - `toMediaLibrarySearchParams` writes `folder` only for a non-null id (L62);
  - `isFilteredLocation` is search ∨ type ∨ unused (L71-74).
- `api/media-library.api.ts:L29` sends `folder: location.folderId ?? "root"`.
- `components/media-folder-tree.tsx`:
  - props at L14-27;
  - `TreeRow` (L56-99) always draws `Folder` / `FolderOpen` (L93);
  - the root row "Library" (`mediaLibrary.tree.root`) is selected when `selectedFolderId === null` (L173-183);
  - the move dialog reuses the component without `organize`.
- `components/media-library-breadcrumb.tsx`: props at L18-24. When `filtered`, it renders the scope line
  `mediaLibrary.search.scope` ("Results from all folders") (L29).
- `components/media-library-browser.tsx`:
  - `filtered` at L75; `childFolders` is empty when filtered (L83-86);
  - `openFolder` clears search, type and `unused` (L118-121);
  - empty states at L237-248: the unused "Show all files" sets only `unused: false` (L241), a filtered view gives no
    results (L243-245), and an unfiltered one gives `library` or `folder` (L246-247);
  - desktop drop sends `location.folderId` (L192);
  - the toolbar gets `organize` (L302); the breadcrumb, or the unused summary, at L307-311; the drop hint at L333-337.
- `components/media-library-toolbar.tsx:L26-27`: `organize` only decides "New folder".
- `components/media-library-states.tsx:L57-87`: `MediaLibraryEmpty` (`library`, `folder`, `unused`).
- Grid and list show each file's folder path when `filtered` (`useFolderPathLabel`, `media-file-grid.tsx:L42`).
- `useFileSelection(orderedKeys, JSON.stringify(location))` resets on any location change (`media-library-browser.tsx:L92`).
- `MEDIA_LIBRARY_QUERY_KEYS.files(location)` keys on the whole location (`consts/media-library.keys.ts:L10`).
- The page (`pages/media-library.tsx:L58`) uploads to `location.folderId`. In the All files view that is `null`, the
  root.
- Locale strings: `mediaLibrary.tree.root` is "Library" / "Libreria" / "Biblioteca" / "Bibliothek" / "Médiathèque".
  `mediaLibrary.upload.dropHint` is "Drop files to upload them here".
- Icons (`@/components/icons`, `reicon-react` 1.2.7): `FolderFiles` exists (checked against the package exports).

**Middleware order:** unchanged.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Core (`packages/core/src`):
- EDIT `media/media-library.ts` (`MEDIA_LIBRARY_ALL_FOLDERS`, the list query schema).
- EDIT `media/media-library.repository.ts` (`MediaLibraryQuery.allFolders`, `MediaLibraryFilter`).
- EDIT `operations/catalog.ts` (the `media.list` summary only).
- EDIT `media/media-library.test.ts`.

API (`apps/api/src`):
- EDIT `shared/db/repositories/media-library.repository.d1.ts` (`filterConditions`, `listFiles`).
- EDIT `features/media-library/media-library.handlers.ts` (`listFilesHandler`).
- EDIT `features/media-library/test/integration/media-library-files.integration.test.ts`.
- EDIT `features/media-library/test/integration/media-library-usage.integration.test.ts`.

Dashboard (`apps/dashboard/src`):
- EDIT `features/media-library/lib/media-library-location.ts`, `api/media-library.api.ts`.
- EDIT `features/media-library/components/media-folder-tree.tsx`, `media-library-breadcrumb.tsx`,
  `media-library-browser.tsx`.
- EDIT `locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json`.
- EDIT the tests listed in T7, plus the `MediaLibraryLocation` literals in `pages/media-library.test.tsx`.

Docs: EDIT `docs/reference/media-engine.md` (listing table).

Not touched: routes, gates, migrations, `pages/media-library.tsx`, `MediaLibraryBrowserProps`, the toolbar, grid, list
and states components, the script SDK, any other slice.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1 — Core: the reserved value and the contract

Reason: `folder=all` mirrors the existing `folder=root`. A boolean in the contract keeps `folderId` a real id or null
instead of overloading it with a sentinel string.

`packages/core/src/media/media-library.ts`, next to the constants at L14-18 (verbatim):

```ts
/** Reserved `folder` value of the listing: every folder at once. Folder ids are UUIDs, so it never names a folder. */
export const MEDIA_LIBRARY_ALL_FOLDERS = 'all'
```

`mediaLibraryListQuerySchema` (L166-185):
- `folder` keeps its input type, and `root` or absent still means the root.
- The final `.transform` adds `allFolders: boolean`: true exactly when the raw value is `MEDIA_LIBRARY_ALL_FOLDERS`.
- With `allFolders`, the output `folder` is `null`.
- The output shape is therefore `{ folder: string | null; allFolders: boolean; q; type; unused; sort; order; cursor;
  limit }`.
- `all` is never passed on as a folder id. `ALL` or `All` are ordinary (unknown) folder ids: the value is
  case-sensitive, like `root`.

`packages/core/src/media/media-library.repository.ts` (verbatim):

```ts
export interface MediaLibraryQuery {
  /** null = root. Ignored when `allFolders`, `search`, `type` or `excludeKeys` is set. */
  folderId: string | null
  /** Every folder at once; `folderId` is ignored. */
  allFolders: boolean
  search: string | null
  type: MediaLibraryType | null
  sort: MediaLibrarySort
  order: MediaLibraryOrder
  cursor: MediaLibraryCursor | null
  limit: number
  /** Keys never listed. When set, `folderId` is ignored: the result spans every folder (as a search or a type does). */
  excludeKeys: readonly string[] | null
}

export type MediaLibraryFilter = Pick<MediaLibraryQuery, 'folderId' | 'allFolders' | 'search' | 'type' | 'excludeKeys'>
```

`packages/core/src/operations/catalog.ts:L266`: the `media.list` summary becomes
`'List, search and filter the files of one folder or of every folder (folder=all)'`. Agents read this line to choose
the operation. Nothing else in the row changes.

No barrel edit: `packages/core/src/index.ts:L74` already re-exports `media/media-library.js` whole, as it does for
`MEDIA_BULK_LIMIT`.

### T2 — API: the condition, the fallback, the handler

Reason: the folder condition lives in one place shared by listing and summary, so one edit covers both.

`D1MediaLibraryRepository.filterConditions` (`media-library.repository.d1.ts:L149`):
- The `folder_id IS ?` condition is added only when `allFolders` is false and `search`, `type` and `excludeKeys` are
  all null.
- Every other condition is unchanged.

`listFiles` (L186): when `conditions` is empty, the WHERE clause is `1 = 1`, as in `summarizeFiles` (L218).
- Only `folder=all` with no other filter and no cursor reaches this.
- Without the fallback, D1 rejects `WHERE  ORDER BY` as a syntax error.

`listFilesHandler` (`media-library.handlers.ts:L124-166`):
- Pass `allFolders: query.allFolders` to `listFiles` (L147) and to `summarizeFiles` (L158).
- The folder validation (L131) needs no new condition, because `query.folder` is null with `folder=all`. Update its
  comment to "A search, a type, the unused view and `folder=all` span every folder, so the folder is neither read nor
  validated."
- Behaviour that must hold:
  - every sort, both orders and the keyset cursor work across folders exactly as with a search (ties broken by key);
  - `folder=all&unused=true` returns the same items and the same `unused` summary as `unused=true`;
  - `folder=all&q=…` equals `q=…`;
  - each item carries its `folderPath` (`projectFiles`, L95-105, unchanged).
- The response shape is unchanged. A cursor stays bound only to `sort` and `order`, as today.

### T3 — Docs

`docs/reference/media-engine.md:L239`: the `folder` row becomes
`Folder id, \`root\`, or \`all\` for every folder at once. Ignored when \`q\`, \`type\` or \`unused=true\` is set: each spans every folder.`
Add one sentence under the table: "With `folder=all` the items of every folder come in one sequence, so `sort=size`
lists the largest files of the whole library first." No other doc changes in this sprint (see SECTION 7).

### T4 — Dashboard: location and API client

`lib/media-library-location.ts`:

```ts
export interface MediaLibraryLocation {
  /** null = root. Ignored while `allFolders` is set. */
  readonly folderId: string | null
  /** The All files view: every folder at once. */
  readonly allFolders: boolean
  /** Trimmed search term; "" = no search. A search spans every folder. */
  readonly search: string
  readonly type: MediaLibraryType | null
  readonly sort: MediaLibrarySort
  readonly order: MediaLibraryOrder
  /** Only files nothing references, across every folder. */
  readonly unused: boolean
}

/** True when the listing spans folders (All files, a search, a type or `unused`): folder entries are hidden. */
export function isFilteredLocation(location: MediaLibraryLocation): boolean

/** The All files view with no search, type or `unused` on top of it. */
export function isAllFilesLocation(location: MediaLibraryLocation): boolean
```

- `DEFAULT_MEDIA_LIBRARY_LOCATION` gains `allFolders: false`.
- Parse: `folder=all` (`MEDIA_LIBRARY_ALL_FOLDERS` from `@beechcms/core`) gives `allFolders: true`, `folderId: null`.
  Everything else parses as today. Never throws.
- Serialize: `allFolders` writes `folder=all` and never a folder id. Otherwise unchanged. The bare URL is still the root.
- Fix the stale "picker (Sprint 7)" in the interface's doc comment: it is entry 9.

`api/media-library.api.ts:L29`: `folder` is `MEDIA_LIBRARY_ALL_FOLDERS` when `location.allFolders`, else
`location.folderId ?? "root"`. Nothing else changes.

### T5 — Dashboard: tree and breadcrumb

`components/media-folder-tree.tsx`. Add this to `MediaFolderTreeProps` (verbatim):

```ts
  /** The page tree only: the All files entry above the library root. */
  readonly allFiles?: { readonly selected: boolean; readonly onSelect: () => void }
```

- When `allFiles` is given, the first `<li>` is an "All files" row: label `mediaLibrary.tree.allFiles`, icon
  `FolderFiles`, depth 0, the same empty leading spacer as the root row, no drop target, no menu.
- It is `aria-current="page"` and `bg-muted` (the existing `TreeRow` selected styling) when `allFiles.selected`.
- The root row is selected only when `selectedFolderId === null` **and** `allFiles?.selected` is not true. Otherwise
  both rows would look current in the All files view.
- `TreeRow` gains one internal optional prop, `icon`. It is a component taking `className`, and it replaces the
  `Folder` / `FolderOpen` pair (L93) when set. `RowProps` is not exported, so this is not a building block.
- The move dialog does not pass `allFiles` and is unchanged.

`components/media-library-breadcrumb.tsx`. Add this to `MediaLibraryBreadcrumbProps` (verbatim):

```ts
  /** The All files view with nothing else on top: one current crumb, "All files", instead of a path. */
  readonly allFiles: boolean
```

- When `allFiles`, render one `BreadcrumbPage` (`font-medium`) labelled `mediaLibrary.tree.allFiles`.
- Else, the existing `filtered` scope line or the folder path, unchanged.
- Update the `filtered` doc comment to "A search, type or unused filter spans every folder, so the path gives way to
  the scope line".

### T6 — Dashboard: browser wiring and strings

`components/media-library-browser.tsx`:
- `openFolder` (L118-121) also sets `allFolders: false`. So the tree, a folder entry, a breadcrumb crumb, a folder path
  and the panel's folder link all leave All files.
- New `openAllFiles`. It closes the folders sheet, like `openFolder`, and calls `onLocationChange` with
  `{ ...location, folderId: null, allFolders: true, search: "", type: null, unused: false }`.
  `renderTree` passes `allFiles={{ selected: isAllFilesLocation(location), onSelect: openAllFiles }}`.
  - The row is selected only in the pure All files view. With a search on top, neither row is current, as with any
    search today.
- `MediaLibraryBreadcrumb` gets `allFiles={isAllFilesLocation(location)}`.
- The toolbar gets `organize={organize && !location.allFolders}`: All files is not a place, so it has no "New folder".
  Tree menus, item menus, drag-and-drop moves and the selection bar keep `organize` unchanged.
- Empty states (L237-248), in this order:
  1. the unused empty state's `onShowAll` opens All files with `unused: false` (it currently keeps the folder);
  2. the pure All files view with no file gives `MediaLibraryEmpty kind="library"`, with the upload button at the
     root when `onUploadFiles` is given. It is not "no results": the library is genuinely empty;
  3. the other filtered empties and the folder empties are unchanged.
- Uploads keep `location.folderId`: desktop drop (L192) and the empty-state button. In the All files view that is
  `null`, the root.
- The drop hint (L333-337) reads `mediaLibrary.upload.dropHintTo` with
  `{ folder: t("mediaLibrary.tree.root") }` while `location.allFolders`. Otherwise it stays `mediaLibrary.upload.dropHint`.
  "Here" names no place in All files.
- `MediaLibraryBrowserProps` and the page are unchanged. Selection, the query key and the file list already react to
  the location.

Strings, all five locales. Translate es, de and fr in the same register as their existing `mediaLibrary.tree.*`:

| Key | en | it |
|-----|----|----|
| `mediaLibrary.tree.allFiles` | All files | Tutti i file |
| `mediaLibrary.upload.dropHintTo` | Drop files to upload them to {{folder}} | Rilascia i file per caricarli in {{folder}} |

Design contract (`_config/design_system.html` #rules, #lookup):
- No new colour or size. The new row reuses `TreeRow`: `text-sm`, selected `bg-muted`, hover `hover:bg-muted/50`,
  `rounded-control`.
- The crumb is the existing `BreadcrumbPage font-medium`. The icon comes from `@/components/icons`. No new button, so
  Upload stays the view's only primary button.

### T7 — Tests

Core unit, `packages/core/src/media/media-library.test.ts`, in `describe('mediaLibraryListQuerySchema')`. Fixtures are
inline query objects (schema input).
- `it('maps folder=all to allFolders true with folder null, and root or an absent folder to allFolders false')`.
- `it('keeps ALL as a folder id because the reserved value is case-sensitive')`.

API integration, `apps/api/src/features/media-library/test/integration/media-library-files.integration.test.ts`, in
`describe('GET /api/media-library/files')`. Use the file's harness, `createFolder`, `readAllPages` and `trackMediaFile`
from `@beechcms/testing`.
- `it('folder=all lists the files of the root and of a nested folder in one sequence, each with its folderPath')`.
  Sort by name; assert keys and `folderPath`. Regression-guard comment (§6.2): with `folder=all` and no other filter,
  `filterConditions` returns no condition, and `listFiles` must still build a valid WHERE.
- `it('folder=all read two at a time by size yields every file of every folder once, largest first')`. Use
  `readAllPages('folder=all&sort=size', 2)` over files in three folders, compared with the sorted fixture sizes.
- `it('folder=all with q equals q alone')`.
- The existing `folder without type still lists only the direct files of that folder` stays. It is the guard for the
  unfiltered path. Extend its comment to name `allFolders` too.

API integration, `media-library-usage.integration.test.ts`, next to the `unused=true` tests (L236). Same harness and
fixtures as that file.
- `it('folder=all&unused=true returns the same items and summary as unused=true')`.

Dashboard unit, `features/media-library/test/unit/media-library-location.test.ts`:
- `it('reads folder=all as allFolders with a null folderId')`.
- `it('writes folder=all for an All files location and parse(serialize) returns it unchanged')`.
- `it('is true for allFolders alone')` (in `describe("isFilteredLocation")`).
- `describe("isAllFilesLocation")` → `it('is true for allFolders alone and false once a search, a type or unused is added')`.
- Update the existing literals for the required `allFolders`.

Dashboard unit, `media-library.api.test.ts`:
- `it('sends folder=all for an All files location')`.

Dashboard unit, `media-library-browser.test.tsx`. Use the file's existing mocks, `listing`, `file` and `renderBrowser`.
- `it('selecting All files in the tree sets allFolders and clears folder, search, type and unused')`.
- `it('at an All files location marks All files as the current tree row and not Library, and shows All files as the breadcrumb')`.
- `it('at an All files location hides folder entries and shows each file's folder path')`.
- `it('offers no New folder at an All files location to a media:organize holder')`.
- `it('shows the empty-library state, not no-results, for an empty All files listing')`.
- `it('passes dropped desktop files with a null folder to onUploadFiles at an All files location')`.
- `it('clears allFolders when a folder path is opened from the All files view')`.
- Change the existing `shows empty.unused for an empty unused listing and Show all files clears unused`. Rename it to
  `… and Show all files opens All files` and assert `{ unused: false, allFolders: true, folderId: null }`. Reason, for
  the PR: the behaviour changes on purpose (SECTION 1).

Dashboard unit, `media-move-dialog.test.tsx`:
- `it('offers no All files entry in the destination tree')`.

Every test follows `_config/testing_conventions.md`: SPDX header, four zones, one act, no timers, no `any`, double
quotes in the dashboard and single quotes in `packages/*` and `apps/api`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm --filter @beechcms/core run build`
- `npx vitest run src/media/media-library.test.ts` in `packages/core/`
- `npx tsc --noEmit` in `apps/api/`
- `npx vitest run --config vitest.workers.config.ts src/features/media-library/test/integration` in `apps/api/`
- `npx tsc -p tsconfig.app.json --noEmit` in `apps/dashboard/`: only the 9 known errors in 6 files (`calendar.test.tsx`,
  `content.api.ts`, `quick-draft-widget.tsx`, `template-values.ts`, `entry-templates.api.ts`,
  `use-entry-templates.test.tsx`), none in `features/media-library`, `locales` or `pages/media-library*`
- `npx vitest run src/features/media-library src/pages/media-library.test.tsx src/locales` in `apps/dashboard/`
- `node scripts/check-design-tokens.mjs --format agent <each changed .tsx>` from the repo root (the script lives in
  `scripts/`, not `apps/dashboard/scripts/`)
- `pnpm lint:design`
- `pnpm lint`
- `pnpm docs:check`
- `pnpm beech test --diff`: green apart from the known `sdk-parity` gap on `entrytemplates.*`, with no `media.*` id in
  its failure
- `graphify update . --force`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `MEDIA_LIBRARY_ALL_FOLDERS`, `MediaLibraryQuery.allFolders`, `MediaLibraryFilter`, `MediaLibraryLocation`,
      `isAllFilesLocation`, `MediaFolderTreeProps.allFiles` and `MediaLibraryBreadcrumbProps.allFiles` match the plan
      text verbatim.
- [ ] `GET /api/media-library/files?folder=all` answers 200 with the files of every folder, for every sort and order.
      Paging by cursor neither repeats nor skips a file.
- [ ] `folder=all` combined with `q`, `type` or `unused=true` returns what that filter returns alone, summary included.
- [ ] A plain folder listing and the root listing are unchanged. The existing guard test passes.
- [ ] No folder can be addressed as `all`. `ALL` is treated as an unknown folder id (404 on a plain listing).
- [ ] No route, gate, catalog field other than the `media.list` summary, migration or response shape changed.
- [ ] `/media-library?folder=all` opens All files.
      - The tree marks only All files as current, and the breadcrumb reads "All files".
      - Folder entries are hidden and each file shows its folder path.
      - "New folder" is absent.
      - Uploads go to the root, and the drop hint names the root.
- [ ] Opening any folder leaves All files. The unused empty state's "Show all files" opens All files.
- [ ] The move dialog's tree has no All files entry.
- [ ] `MediaLibraryBrowserProps` and `pages/media-library.tsx` are unchanged.
- [ ] Every new string goes through `t()` and exists in all five locales (`locales.test.ts`, `locale-keys.test.ts`
      green).
- [ ] Design contract: no new colour, size or primary button; the token check and `pnpm lint:design` are clean.
- [ ] `features/media-library` imports no other slice except `@/features/shared`.
- [ ] New or changed tests follow `testing_conventions.md` §8. The regression guards carry their comments.
- [ ] SECTION 5 is green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- The storage meter in the library, the reduced `GET /api/settings/storage`, the Settings storage section and its link
  to `/media-library?unused=true`: ROADMAP entry 8 (`MediaStorageConvergence`).
- The home media widget's rebuild on `folder=all`, the removal of `/api/settings/storage/orphans/delete`,
  `/api/content/stats/media-library` and `/api/content/stats/unused-media` (API, permission table, catalog, script
  SDK), their tests, and the user-facing docs (`docs/features/media-engine.md`, `features/analytics.md`,
  `manage/roles-permissions.md`, `reference/internal-content.md`): entry 8.
- Re-enabling `core/media-gallery` or `core/storage` in `DISABLED_WIDGET_TYPES`: not in any roadmap entry. The user
  stated the disabled widgets are non-functional and under separate review (2026-12-11).
- The All files entry in the picker's tree: entry 9 (`MediaPickerDashboard`) passes `allFiles` when it embeds the tree.
- A recursive "folder and its subfolders" view, per-folder sizes, and "New folder" or folder actions from All files.
- Any change to search, type or `unused` semantics, to the cursor format, or to `DELETE /api/upload/:key`.
- The stale "Sprint 7" mentions of the picker in `media-library-browser.tsx` comments, beyond the location doc comment
  fixed in T4.
