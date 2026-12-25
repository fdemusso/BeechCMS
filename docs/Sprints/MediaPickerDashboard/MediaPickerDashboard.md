# Sprint Plan: MediaPickerDashboard (ROADMAP entry 9)

Feature brief: `stages/00_ideation/output/feature_brief.md` (§3 story 10, §4 "Picker in the entry editor", "Deletion"
on a file deleted while someone looks at it, §2 rules 1, 2 and 9).
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 9, the last entry. Entries 1–8 have shipped and
are archived in `docs/Sprints/`. `MediaStorageConvergence` is `2a8b52cf`.

This planning run found two API gaps behind the picker. They are added to this sprint rather than split out, because
the picker is their only consumer and they are small (one listing condition each and one read route). This follows
the entry 7 precedent.
- The picker must list only what the field accepts while the editor still browses folders. Today `type` is the only
  type filter, and it spans every folder (decided in Sprint 6). A picker that used it would hide every folder.
- Nothing can tell the picker that a chosen file was deleted meanwhile. The usage route can, but it scans usage and
  answers 503 when the scan fails, so it would block picking.

### Pre-Computation Analysis

The graph was refreshed with `graphify update . --force` before any query (35 360 nodes, 52 550 edges, 3 288
communities).

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `usePermissions()` | `apps/dashboard/src/features/shared/hooks/use-permissions.ts:L60` | degree 82 | Gates the field's "Choose from library" (`media:read@*`, through the fields context) and the picker's upload (`media:upload@*`). It is not modified. |
| `rpc` | `apps/dashboard/src/lib/rpc.ts:L16` | degree 47, community 28 hub | `rpc.api["media-library"].files.lookup.$post` becomes typed through `AppType`, so no DTO is written by hand. |
| `MediaLibraryBrowser()` | `features/media-library/components/media-library-browser.tsx:L70` | parent of the tree, toolbar, grid, list and dialogs | Gains the pick mode. The page passes nothing new, so its behaviour is unchanged. |
| `filterConditions()` | `apps/api/src/shared/db/repositories/media-library.repository.d1.ts:L140` | `affected --depth 2`: `listFiles()` L175, `summarizeFiles()` L217 | Gains two conditions that narrow without widening. Listing and summary share them, so they cannot disagree. |
| `FieldsContextType` | `apps/dashboard/src/components/fields/context.tsx:L26` | 6 test files build it, `App.tsx:L45` provides it | The injection point. `components/` never imports a feature (grep: no `@/features/` import under `components/`), so the picker reaches `MediaEdit` through a slot. |

**b) Architectural boundaries affected**

- `@beechcms/core`:
  - `media/media-library.ts`: the list query gains `accept` and `maxBytes`; `mediaLibraryTypeForAccept`;
    `lookupMediaFilesInputSchema`; `MediaFilesLookupResponse`.
  - `media/media-library.repository.ts`: `MediaLibraryQuery.acceptType` / `maxSizeBytes`, and `MediaLibraryFilter`.
  - `engine/validation/file-branch.ts`: `MAX_ASSET_LIST_ITEMS` exported.
  - `operations/catalog.ts`: `media.lookup`, and the `media.list` summary.
- `apps/api`:
  - `D1MediaLibraryRepository.filterConditions`;
  - `listFilesHandler`, a new `lookupFilesHandler` and its route;
  - one permission row.
  - No migration, no middleware order change, no change to `/api/upload/*` or to the deletion path.
- `packages/cli`: the SDK method `media.lookup`.
- `apps/dashboard`:
  - `components/fields` (context slot, `MediaPickerProps`, `MediaEdit`) and `lib/file-accept.ts` (new);
  - `App.tsx` (wiring);
  - the `features/media-library` slice (pick mode, picker dialog, queue options, API client);
  - the five locale files.
- Docs: `reference/media-engine.md`, `features/media-engine.md`, `manage/roles-permissions.md`.

**c) `graphify affected` impact analysis**

- `affected "MediaEdit()" --depth 2` → `registry.ts`, `FieldEdit.tsx`, `FieldDisplay.tsx`, `repeater-generic-item.tsx`,
  `field-registry.test.ts`, `components/fields/index.ts`, `edit-media.test.tsx`.
  - **Guard:** `MediaEdit` starts calling `useFieldsConfig()`, which throws outside a `FieldsProvider`. The app always
    provides one (`App.tsx:L345`). `edit-media.test.tsx` renders the field bare, so it gets a provider wrapper.
  - Repeaters refuse `file` sub-branches (`schema-builders.ts:L420`), so `repeater-generic-item` never renders it.
- `affected "FieldsContextType" --depth 2` → `content-list-relation.test.tsx`, `relation.test.tsx`,
  `relation-dialog-events.test.tsx`, `use-relation-identity.test.tsx`, `edit-richtext.test.tsx`,
  `referenced-by-panel.test.tsx`.
  - **Guard:** the two new members are required. Each literal gains `MediaPicker: () => null` and
    `useCanBrowseMedia: () => false`, or `tsc` fails.
- `affected "MediaLibraryBrowser()" --depth 2` → the barrel, `pages/media-library.tsx`, the browser test and the page
  test. **Guard:** `pick` is optional. Without it every current behaviour is unchanged, and the existing browser tests
  are the guard.
- `affected "MediaLibraryToolbar()" --depth 2` → browser, barrel, browser test. **Guard:** both new props are optional
  with today's behaviour as the default.
- `affected "useMediaUploadQueue()" --depth 2` → `pages/media-library.tsx`, the barrel, the queue test and the page
  test. **Guard:** `options` is optional. The page calls it unchanged.
- `affected "precheckUpload()" --depth 2` → the queue, `media-upload-panel.tsx`, the barrel and two tests.
  **Guard:** `constraint` is optional. The panel maps a new failure value, so its label map gains a key.
- `affected "fetchMediaFiles()" --depth 2` → `use-media-library.ts`, its consumers and two tests. **Guard:** the new
  `constraint` parameter is optional. `MEDIA_LIBRARY_QUERY_KEYS.files` keeps the `["media-library", "files", …]`
  prefix, so every invalidation of `MEDIA_LIBRARY_QUERY_KEYS.all` still refreshes picker listings.
- `affected "filterConditions()" --depth 2` → `listFiles()`, `summarizeFiles()`. **Guard:** the folder condition
  (L149) keeps its trigger list. `acceptType` and `maxSizeBytes` are not in it, so they never widen the scope.
- `affected "mediaLibraryListQuerySchema" --depth 2` → `media-library.test.ts` only. The schema reaches the handler
  through `zodQuery` (`features/media-library/index.ts:L37`), which is not an AST edge. **Guard:** the output gains
  `acceptType` and `maxBytes`. The handler is its only reader.
- `path "MediaEdit()" "MediaLibraryBrowser()"` → 4 hops, only through `cn()`, `tooltip.tsx` and a test. There is no
  code edge today. The slot keeps it that way: `components/` imports the props type it owns and never the slice.

### VETO Audit

- **YAGNI:**
  - Every addition serves a line of the brief:
    - the slot and the dialog: "Choose from library" (§4 Picker);
    - `accept` / `maxBytes`: "shows only compatible files", while folders stay browsable;
    - the lookup: "any picker selection fail gracefully with 'file no longer exists'".
  - `MediaEdit` honouring `fileOptions.accept` is needed, not polish. The picker lists documents for a document field,
    and today the field previews any value with `<img>` and its upload refuses everything but images
    (`media.tsx:L185`). One field cannot carry two acceptance rules.
  - Left out: double-click to choose, per-item size or alt text, reordering inside the picker (the field already
    orders), a picker-side folder or file management, a picker for rich text images.
- **Botanical invariant:**
  - The dashboard never touches D1. The listing change is two conditions inside the repository that implements the
    core contract. The lookup reuses `IMediaLibraryRepository.getFiles` (L78).
  - No branch or field name is hardcoded. The field reads its options through `resolveFileOptions(branch)`.
- **VSA:**
  - `components/fields` gets the picker only through `FieldsContextType.components.MediaPicker`, wired in `App.tsx`,
    the composition root that already injects `EntryEditorDialog` and `RichtextEditor` (L55).
  - The slice imports `@/components/*`, `@/lib/*`, `@/features/shared` and `@beechcms/core` only.
  - API work stays in the `media-library` slice and its repository.
- **Cloudflare purity:** two indexed-table conditions read through the existing keyset cursor. The lookup is one
  `json_each` read (the same statement as `getFiles`). Nothing is stateful.
- **Outcome:** no violation. Plan approved as below. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

The library exists, but an editor filling a `file` field still has only two ways in: paste a URL or upload again.
Reuse, the first problem of the brief, is still copy-and-paste. This sprint adds the third way in: **Choose from
library**, next to the field's link input and upload button.

What the sprint delivers:
- The picker is the library browser embedded in a dialog, with no page chrome:
  - single selection for a single field, multiple selection for a list field;
  - it opens on All files, newest first, with the folder tree to browse;
  - it lists only files the field accepts (kind and size), in any folder;
  - it uploads into the library when the viewer holds `media:upload`, and selects what was uploaded;
  - before handing the URLs to the field, it checks that every chosen file still exists.
- The field stores the URL form it stores today. A list field only appends, de-duplicated, and keeps its ordering.
- The field honours its declared kind everywhere:
  - previews show an image only for images;
  - its own upload and link input apply `fileOptions.accept`, like the server;
  - its upload refuses a file above `fileOptions.maxSize`.
- API:
  - `accept` and `maxBytes` on `GET /api/media-library/files` narrow a listing without widening its scope;
  - `POST /api/media-library/files/lookup` reports which keys still exist (`media.lookup` for agents and scripts).

VSA: the field gets the picker through the fields context slot. The picker lives in the `media-library` slice. API
work stays in its slice. Botanical engine: untouched.

**Before you design a screen (design system #patterns), answered:**
1. *Why open it?* To put a file that is already in the library into this field without uploading it again.
2. *What were they just doing?* Editing an entry or a template, at a media field.
3. *What next?* Pick one file (or several for a list field) and go back to the entry. Or upload a new file and pick it.
4. *Left out:* renaming, moving, deleting, folder actions, details panel, `Unused` filter, the storage meter. They are
   management, which stays in the library page.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**The field** (`apps/dashboard/src/components/fields/edit/media.tsx`):
- It is registered for `file` in `components/fields/registry.ts:L59` and receives `FieldEditProps`
  (`components/fields/types.ts:L26-32`).
- It is image-only, whatever `fileOptions.accept` says:
  - `IMAGE_ACCEPT = "image/*"` (L21) on the hidden input (L325-332);
  - the upload refuses non-`image/` types (L185-188), then calls `uploadFile` (L192);
  - the link input requires http(s) and then an image probe, `canRenderImageUrl` (L211-253);
  - both previews are `<img>` (L335-352 single, L396-439 list).
- The upload button is `variant="secondary" size` default with an icon and `aria-label` (L381-390).
- List mode (`multiple` or `format: "asset-list"`, L25-30) keeps de-duplicated URLs (`appendUniqueUrl`, L130),
  reorders with arrows and removes items.
- It does not call `useFieldsConfig`.

**Fields context** (`components/fields/context.tsx`):
- `FieldsContextType` (L26) holds hooks (`useSchema`, `useLocaleConfig`), fetchers, `queryKeys`, and
  `components: { EntryEditorDialog; RichtextEditor }` (L88-96).
- `useFieldsConfig()` throws outside the provider (L136).
- `App.tsx:L45-56` builds `fieldsConfig`, and `App.tsx:L345` wraps the router in `FieldsProvider`. The router sits
  inside it, so a slot rendered by a field has the router and query client.

**Save-time check** (`packages/core/src/engine/validation/schema-builders.ts:L366-414`, `fileSchema`):
- `resolveFileOptions(branch)` (`file-branch.ts:L50`) gives `accept` (default `any`) and `maxSize` (default 5 MiB).
- For `image` / `document` the URL's extension must pass `isExtensionAccepted` (`file-types.ts:L432`). A URL with no
  extension passes.
- The size is checked only when the value carries one. This is the documented "declared size"
  (`docs/features/media-engine.md:L170`).
- Lists hold at most `MAX_ASSET_LIST_ITEMS = 100` (`file-branch.ts:L115`, not exported).
- Library keys are `<seconds>-<8 hex>-<sanitized name>` (`apps/api/src/features/upload/index.ts:L40-44`), so the
  original extension survives in the key and in `MediaLibraryFile.url`.

**Library listing:**
- `mediaLibraryListQuerySchema` (`packages/core/src/media/media-library.ts:L168-193`).
- `MediaLibraryQuery` / `MediaLibraryFilter` (`media-library.repository.ts:L27-42`).
- `filterConditions` (`media-library.repository.d1.ts:L140-173`):
  - adds `folder_id IS ?` only when `allFolders`, `search`, `type` and `excludeKeys` are all unset (L149);
  - builds the type condition inline (L158-171).
- `listFilesHandler` (`media-library.handlers.ts:L124-173`):
  - validates the folder for an unfiltered listing (L131);
  - passes the filter to `listFiles` (L147) and `summarizeFiles` (L159).
- `projectFiles` (L83-105) turns records into `MediaLibraryFile`, with `usageCount` from the cached scan, or null.
  `readUsage` (L74-81) never throws.
- Routes are at `features/media-library/index.ts:L37-45`. `files/move` and `files/delete` are POST with
  `{ keys: mediaKeysSchema }` (≤ `MEDIA_BULK_LIMIT` = 50, distinct; `media-library.ts:L199-203`).
- Gates are at `middleware/permission.middleware.ts:L191-201`. Catalog rows are at `operations/catalog.ts:L263-271`.
  MCP reads the catalog, so no MCP text changes. The SDK map is `packages/cli/src/sdk/operations.ts:L154-166`, and
  `MediaNamespace` is in `sdk/types.ts:L153-169`. A POST read operation already exists (`seeds.plan`,
  `catalog.ts:L163`).

**Library slice** (`apps/dashboard/src/features/media-library`):
- `MediaLibraryBrowser` (L46-51 props, L70) is "the library without page chrome". Inside it:
  - `useFileSelection` (L92) resets on every location change and keeps only displayed keys;
  - `organize` comes from `media:organize@*` (L73) and drives tree menus, item menus, drag moves, the selection bar
    and the panel actions;
  - the file name opens the details panel (`onOpenFile`, L273), and a tile click toggles the selection (grid L132,
    list L128);
  - the keyboard handler is at L171-184 (Ctrl+A, Delete, Escape);
  - unfiltered empties are at L246-254.
- `MediaLibraryToolbar` (props L21-33) always renders the type select (L96-113) and the `Unused` toggle (L115-127).
- `fetchMediaFiles(location, cursor)` (`api/media-library.api.ts:L25-42`), `useMediaFiles(location)`
  (`hooks/use-media-library.ts:L33`) and `MEDIA_LIBRARY_QUERY_KEYS.files(location)` (`consts/media-library.keys.ts:L10`).
- `useMediaUploadQueue()` (`hooks/use-media-upload-queue.ts:L40`):
  - `uploadMediaFile` resolves `{ key, url }` (L70), but the queue drops it;
  - `add(files, folderId)` prechecks each file (L110-124);
  - unmounting aborts uploads in flight (L49-56).
- `precheckUpload(file)` (`lib/upload-failure.ts:L12-16`): `empty` or `type_not_allowed`.
- `UploadFilesButton` (props `onFiles`, `variant`) has no `accept` on its input (L28).
- `MediaLibraryEmpty` kinds are `library`, `folder` and `unused` (`media-library-states.tsx:L57-87`).
- The barrel is `index.ts`. The page `pages/media-library.tsx` is lazy (`pages/page-chunks.ts:L18`).
  `features/media-library` is not imported by the main bundle.
- `formatMediaBytes(bytes, locale)` is in `lib/media-file-display.ts:L21` (binary units).

**Icons and strings:**
- The sidebar shows the library as `Gallery` (`config/dashboard-menu.ts:L72`).
- `media.*` holds `imageLink`, `removeImage`, `errorNotImage`, `errorHttps`, `errorNotRenderable` and `upload`.
- `locales.test.ts:L25` keeps `save`, `cancel`, `close`, `back`, `confirm` and `delete` in `common.action` only.

**Middleware order:** unchanged.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Core (`packages/core/src`):
- EDIT `media/media-library.ts`: list query schema, `mediaLibraryTypeForAccept`, `lookupMediaFilesInputSchema`,
  `MediaFilesLookupResponse`.
- EDIT `media/media-library.repository.ts`: `MediaLibraryQuery`, `MediaLibraryFilter`.
- EDIT `engine/validation/file-branch.ts` and `engine/validation/index.ts`: export `MAX_ASSET_LIST_ITEMS`.
- EDIT `operations/catalog.ts`: `media.lookup`, the `media.list` summary.
- EDIT `media/media-library.test.ts`.

API (`apps/api/src`):
- EDIT `shared/db/repositories/media-library.repository.d1.ts` (`filterConditions`).
- EDIT `features/media-library/media-library.handlers.ts` (`listFilesHandler`, new `lookupFilesHandler`).
- EDIT `features/media-library/index.ts` (route).
- EDIT `middleware/permission.middleware.ts` (one row) and `middleware/permission.middleware.test.ts`.
- EDIT `features/media-library/test/integration/media-library-files.integration.test.ts`.
- NEW `features/media-library/test/integration/media-library-lookup.integration.test.ts`.

CLI: EDIT `packages/cli/src/sdk/operations.ts`, `sdk/types.ts`.

Dashboard (`apps/dashboard/src`):
- NEW `lib/file-accept.ts`, `lib/file-accept.test.ts`.
- EDIT `components/fields/types.ts` (`MediaPickerProps`), `components/fields/context.tsx` (two members).
- EDIT `components/fields/edit/media.tsx`, `components/fields/edit-media.test.tsx`.
- EDIT `App.tsx`.
- EDIT the six test files named in c) (fields-config literals).
- Slice `features/media-library`:
  - NEW `lib/media-picker.ts`, `hooks/use-pick-selection.ts`, `components/media-picker-dialog.tsx`;
  - EDIT `api/media-library.api.ts`, `consts/media-library.keys.ts`, `hooks/use-media-library.ts`,
    `hooks/use-media-upload-queue.ts`, `lib/upload-failure.ts`, `components/media-upload-panel.tsx` (label map only),
    `components/upload-files-button.tsx`, `components/media-library-toolbar.tsx`, `components/media-library-states.tsx`,
    `components/media-library-browser.tsx`, `index.ts`;
  - tests: listed in T10.
- EDIT `locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json`.

Docs: EDIT `docs/reference/media-engine.md`, `docs/features/media-engine.md`, `docs/manage/roles-permissions.md`.

Not touched:
- migrations, `/api/upload/*`, `deleteMediaFiles`, `uploadFile`;
- the rich text editor, the display renderer `components/fields/display/media.tsx`;
- `pages/media-library.tsx`, `MediaLibraryBrowserProps` other than the new optional `pick`;
- the home widgets.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1 — Core: listing constraints, lookup contract, list limit

Reason: the field's accepted kind is a `FileAccept`, so the HTTP parameter speaks that vocabulary. The repository
keeps its own `MediaLibraryType` vocabulary. One pure helper maps the first onto the second.

`packages/core/src/media/media-library.ts` (verbatim, next to `mediaLibraryTypeOf`):

```ts
/** Library type that satisfies a field's accepted kind; null for `any` (every type). */
export function mediaLibraryTypeForAccept(accept: FileAccept): MediaLibraryType | null
```

- `image` → `'image'`, `document` → `'document'`, `any` → `null`.
- `FileAccept` is imported from `./file-types.js`. Library images are `image/*` and uploads refuse the blocked image
  types (`isMimeAccepted`), so a library image is a field image.

`mediaLibraryListQuerySchema` (L168-193):
- New inputs:
  - `accept: z.enum(['image', 'document', 'any']).optional()`;
  - `maxBytes`: a digit string piped to an integer from 1 to `Number.MAX_SAFE_INTEGER`, optional.
- The final transform outputs `acceptType: mediaLibraryTypeForAccept(accept ?? 'any')` and `maxBytes: number | null`.
  It drops the raw `accept`.
- The output shape is `{ folder; allFolders; q; type; acceptType; maxBytes; unused; sort; order; cursor; limit }`.

Verbatim, next to `deleteMediaFilesInputSchema` and the wire shapes:

```ts
export const lookupMediaFilesInputSchema = z.object({ keys: mediaKeysSchema })

export interface MediaFilesLookupResponse {
  /** Tracked files among the requested keys, in request order. */
  files: MediaLibraryFile[]
  /** Requested keys with no tracked file: deleted, or never library files. */
  missingKeys: string[]
}
```

`packages/core/src/media/media-library.repository.ts` (verbatim):

```ts
export interface MediaLibraryQuery {
  /** null = root. Ignored when `allFolders`, `search`, `type` or `excludeKeys` is set. */
  folderId: string | null
  /** Every folder at once; `folderId` is ignored. */
  allFolders: boolean
  search: string | null
  type: MediaLibraryType | null
  /** Narrows the type inside the listing's scope; unlike `type`, it never spans every folder. */
  acceptType: MediaLibraryType | null
  /** Files larger than this are not listed; null = no limit. Never spans every folder. */
  maxSizeBytes: number | null
  sort: MediaLibrarySort
  order: MediaLibraryOrder
  cursor: MediaLibraryCursor | null
  limit: number
  /** Keys never listed. When set, `folderId` is ignored: the result spans every folder (as a search or a type does). */
  excludeKeys: readonly string[] | null
}

export type MediaLibraryFilter = Pick<
  MediaLibraryQuery,
  'folderId' | 'allFolders' | 'search' | 'type' | 'acceptType' | 'maxSizeBytes' | 'excludeKeys'
>
```

`engine/validation/file-branch.ts:L115`: export the constant, unchanged value:
`export const MAX_ASSET_LIST_ITEMS = 100`. Re-export it next to `resolveFileOptions` in
`engine/validation/index.ts:L14`. The core barrel already re-exports that index (`src/index.ts:L19`).

`operations/catalog.ts`:
- Add after `media.usage` (L270):
  `agent('media.lookup', 'POST', '/api/media-library/files/lookup', 'media:read', 'read', 'Look up media files by key; keys with no file come back as missing', DOCS_MEDIA)`.
- The `media.list` summary (L263) becomes
  `'List, search and filter the files of one folder or of every folder (folder=all); accept and maxBytes narrow a listing without widening it'`.

### T2 — API: the two conditions and the handler

Reason: the conditions live where listing and summary already share theirs. A picker listing can then never disagree
with what a later summary or cursor page returns.

`D1MediaLibraryRepository.filterConditions` (L140-173):
- Move the inline type branch (L158-171) into a private method `typeConditions(type: MediaLibraryType)` that returns
  `{ conditions, params }`. Call it for `filter.type` and again for `filter.acceptType`. When both are set, both apply,
  so the result is their intersection (`type=document&accept=image` is empty, not an error).
- `maxSizeBytes` adds `size_bytes <= ?`. A file exactly at the limit is listed, matching `verifySize`
  (`schema-builders.ts:L376`: `size <= maxSize`).
- The folder condition's trigger (L149) is unchanged. Neither new field is in it, so a constrained folder listing still
  lists only that folder.

`listFilesHandler` (L124-173):
- Pass `acceptType: query.acceptType` and `maxSizeBytes: query.maxBytes` to `listFiles` (L147) and to
  `summarizeFiles` (L159).
- The folder validation (L131) is unchanged. An unknown folder with `accept` still answers 404 `media_folder_not_found`.
- A cursor stays bound to `sort` and `order` only. Changing `accept` or `maxBytes` mid-pagination is the client's
  concern, as changing `q` is today.
- The response shape is unchanged.

### T3 — API: `POST /api/media-library/files/lookup`

Reason: the picker confirms up to `MEDIA_BULK_LIMIT` files at once, so a bulk read beats N single reads. POST with
`{ keys }` matches `files/move` and `files/delete`.

`features/media-library/index.ts`: add
`.post('/files/lookup', zodJson(lookupMediaFilesInputSchema, rejectInvalidBody), lookupFilesHandler)` after
`/files/move`.

`lookupFilesHandler` in `media-library.handlers.ts` (signature, verbatim):

```ts
export async function lookupFilesHandler(
  context: JsonContext<typeof lookupMediaFilesInputSchema, '/files/lookup'>,
): Promise<Response>
```

- `getFiles(keys)` (repository L78). Return the found records in request order, and every other requested key in
  `missingKeys`, also in request order.
- `usageCount` comes from `readUsage` (the cached scan), exactly like the listing. An unavailable scan gives
  `usageCount: null`, never 503: a lookup decides nothing destructive.
- Always 200 with `MediaFilesLookupResponse`, even when every key is missing. A body error is 400
  `media_invalid_request` (empty, duplicates, more than 50) through `rejectInvalidBody`.
- No activity entry: it is a read.

`middleware/permission.middleware.ts`, after the `files/move` row (verbatim):

```ts
  { method: 'POST',   pattern: /^\/api\/media-library\/files\/lookup$/,      requirement: perm('media:read',     'global') },
```

Change the comment above the library rows to "`files/move`, `files/lookup` and `files/delete` are POST-only, so they
never meet PATCH `files/:key`."

SDK:
- `packages/cli/src/sdk/operations.ts`: `lookup: 'media.lookup'` in the media map (L154-166).
- `sdk/types.ts` `MediaNamespace`, after `usage` (verbatim): `lookup(body: { keys: string[] }): Promise<SdkJson>`.
- `SCOPE_GRANT_REQUIREMENTS` is untouched: the OAuth scope `media:read` already maps to `media:read`.

### T4 — Docs

- `docs/reference/media-engine.md`, listing table (L237-246). Add two rows after `type`:
  - `accept`: none. `image`, `document` or `any`, the accepted kinds of a `file` field. Narrows the listing inside its
    scope and, unlike `type`, never spans every folder.
  - `maxBytes`: none. Lists only files of at most this many bytes. Never spans every folder.
- Add a section `### Looking up files — POST /api/media-library/files/lookup` before "What counts as a reference"
  (L272). Cover the body, the response, the 400 cases, the gate and the fact that it never answers 503. The
  dashboard's picker uses it to check a selection before saving it.
- `docs/features/media-engine.md:L168` (`MediaEdit`):
  - state the three ways in (link, upload, Choose from library);
  - state that the field honours `fileOptions.accept` in previews, uploads and links, and refuses uploads above
    `maxSize`;
  - state that the picker lists only accepted files.
- `docs/manage/roles-permissions.md:L30`: the `media:read` row adds "choose library files in a file field". Under
  `media:upload` add "upload from the picker of a file field".

### T5 — Dashboard: shared helpers and the fields slot

`lib/file-accept.ts` (new; shared by `components/fields` and the slice). Verbatim:

```ts
/** The `accept` attribute of a file input for a field's accepted kind: the MIME types an upload may carry. */
export function fileInputAccept(accept: FileAccept): string

/** True when the URL's extension is an image extension. Relative URLs resolve against the page; no extension = false. */
export function isImageFileUrl(url: string): boolean
```

- `fileInputAccept`: `image` → `IMAGE_MIME_TYPES` joined by `,`; `document` → `DOCUMENT_MIME_TYPES`; `any` → the
  three lists (`IMAGE`, `DOCUMENT`, `ARCHIVE`). These are what `isMimeAccepted(…, 'any')` admits (`file-types.ts:L448`).
- `isImageFileUrl`: resolve with `new URL(url, window.location.origin)`, then `extensionFromUrl` on its `href`, then
  `IMAGE_EXTENSIONS.has`. It never throws: an unparsable value is false.

`components/fields/types.ts` (verbatim):

```ts
/** What a file field asks of the library picker. The picker returns URLs in the form the field stores. */
export interface MediaPickerProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** `single` replaces the field's value; `multiple` appends to a list field. */
  readonly selection: "single" | "multiple"
  /** The field's accepted kind and size limit (`resolveFileOptions`): only files that satisfy both are listed or uploaded. */
  readonly accept: FileAccept
  readonly maxSize: number
  /** Most files `onPick` may return: the room left in a list field, 1 for a single field. */
  readonly maxFiles: number
  /** Called once with the chosen URLs, in the order they were chosen, after every file was found to exist. */
  readonly onPick: (urls: readonly string[]) => void
}
```

`components/fields/context.tsx`, inside `FieldsContextType` (verbatim, as two members):

```ts
  /** True when the viewer holds media:read at the global scope: file fields then offer "Choose from library". */
  useCanBrowseMedia: () => boolean
```

and, inside `components`:

```ts
    /** The media library picker; rendered by file fields only while it is open. */
    MediaPicker: React.ComponentType<MediaPickerProps>
```

`App.tsx`:
- `useCanBrowseMedia` is a named function: `usePermissions().canGlobally("media:read")`. `usePermissions` is already
  importable from `@/features/shared` (L33).
- `MediaPicker` is a small wrapper rendering `<Suspense fallback={null}>` around
  `lazy(() => import("@/features/media-library").then((m) => ({ default: m.MediaPickerDialog })))`.
  - The dynamic import keeps the library out of the main bundle. The chunk is shared with the lazy library page.
  - `fallback={null}`: the dialog appears when its chunk has loaded.
- Add both to `fieldsConfig` (L45-56).

### T6 — Dashboard: the field

`components/fields/edit/media.tsx`. Behaviour rules, keeping every current behaviour that is not named here:
- Read `const { accept, maxSize } = resolveFileOptions(branch)`. Read `useCanBrowseMedia` and `components.MediaPicker`
  from `useFieldsConfig()`.
- **Hidden input:** `accept={fileInputAccept(accept)}` replaces `IMAGE_ACCEPT`. Delete the constant.
- **Upload** (`handleFileUpload`, L183-209), in this order:
  1. `!isMimeAccepted(file.type, accept)` refuses with `media.errorNotImage` when `accept === "image"`, else with
     `media.errorNotAccepted`;
  2. `file.size > maxSize` refuses with `media.errorTooLarge`;
  3. nothing is uploaded on a refusal;
  4. the rest is unchanged (`uploadFile`, append or replace).
- **Link input** (`handleApplyUrl`, L211-253):
  - unchanged for `accept === "image"`: https check, then the image probe;
  - for `document` and `any`, after the https check, `isExtensionAccepted(extensionFromUrl(absolute), accept)` decides,
    and there is no image probe. A refusal shows `media.errorNotAccepted`. This is the server's own rule
    (`schema-builders.ts:L368-374`).
  - The placeholder is `media.imageLink` for `image` and `media.fileLink` otherwise.
- **Previews:**
  - A value renders as `<img>` when `accept === "image"` or `isImageFileUrl(url)`.
  - Otherwise it renders a file chip: `rounded-lg border border-border bg-muted`, the `File` icon (as
    `display/media.tsx:L87`), and the last path segment of the URL in `text-sm` truncated, linked to the URL in a new
    tab (`target="_blank" rel="noreferrer"`).
  - The single remove button's label is `media.removeImage` for an image preview and `media.removeFile` for a chip.
    The list tiles keep their arrows and remove button over either kind.
- **Choose from library:**
  - A second icon button sits after the upload button: `variant="secondary"`, the `Gallery` icon,
    `aria-label={t("media.chooseFromLibrary")}`. It is rendered only when `useCanBrowseMedia()` is true. It is
    disabled while busy, and in list mode when the list already holds `MAX_ASSET_LIST_ITEMS` items.
  - Both icon buttons get a `Tooltip` with their label. The design rules require an accessible name, and a visible
    hint tells the two apart.
  - Clicking opens `MediaPicker` with: `selection` `"multiple"` in list mode, else `"single"`; `accept`; `maxSize`;
    `maxFiles` = `MAX_ASSET_LIST_ITEMS - assets.length` in list mode, else 1.
  - The slot is mounted only while open (`{pickerOpen && <MediaPicker open … />}`), so the chunk loads on first use.
  - `onPick(urls)`:
    - single mode → `onChange(urls[0])`;
    - list mode → fold `appendUniqueUrl` over the current `parseAssetListValue(value)` and call `onChange` once;
    - clear `error` either way. The picker closes itself.
- Users without `media:read@*` see exactly today's field, apart from the accepted-kind rules above, which apply to
  everyone.
- The module comment (L5-10) states the three ways in and the accepted-kind rule.

### T7 — Dashboard slice: constraint, API client, queue

`lib/media-picker.ts` (new, verbatim):

```ts
/** What a picker's field allows. The listing and the upload queue both apply it. */
export interface MediaLibraryConstraint {
  readonly accept: FileAccept
  /** The field's maxSize in bytes. */
  readonly maxBytes: number
}

/** A chosen file: the key identifies it, the URL is what the field stores. */
export interface MediaPickedFile {
  readonly key: string
  readonly url: string
  readonly name: string
}

/** The types the toolbar may offer under a constraint: one type for image or document fields, all for `any`. */
export function constraintTypes(constraint: MediaLibraryConstraint): readonly MediaLibraryType[]
```

`constraintTypes` uses `mediaLibraryTypeForAccept`. A null result means `MEDIA_LIBRARY_TYPES`.

`api/media-library.api.ts`:
- `fetchMediaFiles(location, cursor, constraint?: MediaLibraryConstraint)`. With a constraint, add
  `maxBytes: String(constraint.maxBytes)`, and `accept: constraint.accept` unless it is `any`.
- New (verbatim): `export async function lookupMediaFiles(keys: readonly string[]): Promise<MediaFilesLookupResponse>`.
  It throws `ApiError` like the other calls.

`consts/media-library.keys.ts`: `files: (location, constraint?: MediaLibraryConstraint) =>
[...MEDIA_LIBRARY_QUERY_KEYS.all, "files", location, constraint ?? null] as const`.

`hooks/use-media-library.ts:L33`: `useMediaFiles(location, constraint?)` passes the constraint to both the key and
the fetcher.

`lib/upload-failure.ts`:
- `MediaUploadFailure` gains `"not_accepted"`.
- `precheckUpload(file, constraint?: MediaLibraryConstraint)` keeps `empty` and `type_not_allowed` first. Then, with a
  constraint:
  - `!isMimeAccepted(file.type, constraint.accept)` → `"not_accepted"`;
  - `file.size > constraint.maxBytes` → `"too_large"`.
- `media-upload-panel.tsx` maps `not_accepted` to `mediaLibrary.upload.failure.notAccepted`.

`hooks/use-media-upload-queue.ts` (verbatim additions):

```ts
export interface MediaUploadQueueOptions {
  /** The picker's field: files outside it fail before any request. */
  readonly constraint?: MediaLibraryConstraint
  /** Called once per confirmed upload, after the file is stored and tracked. */
  readonly onUploaded?: (file: MediaPickedFile) => void
}

export function useMediaUploadQueue(options?: MediaUploadQueueOptions): MediaUploadQueue
```

- `add` passes `options.constraint` to `precheckUpload`.
- After `uploadMediaFile` resolves (L70), call the latest `onUploaded` with `{ key, url, name: file.name }`. Keep it
  in a ref, so a new callback identity neither restarts uploads nor goes stale. It is never called for a failure or
  after unmount.
- The page calls it with no options: unchanged.

`components/upload-files-button.tsx`: an optional `accept?: string` prop, set on the hidden input.

### T8 — Dashboard slice: the browser's pick mode

Reason: the brief demands the library component be reused, not duplicated. Pick mode is one optional prop that
switches off management and swaps the selection source.

`components/media-library-browser.tsx`. Add to `MediaLibraryBrowserProps` (verbatim):

```ts
  /** Present in the picker: files are chosen, not managed. */
  readonly pick?: MediaLibraryPickMode
```

and export (verbatim):

```ts
export interface MediaLibraryPickMode {
  readonly selection: "single" | "multiple"
  readonly constraint: MediaLibraryConstraint
  /** Chosen files in the order they were chosen; kept across folders, searches and pages. */
  readonly picked: readonly MediaPickedFile[]
  readonly onPickedChange: (next: readonly MediaPickedFile[]) => void
}
```

`hooks/use-pick-selection.ts` (new, verbatim signature):

```ts
/** A FileSelection over the picker's chosen files. `files` are the files on screen, in display order. */
export function usePickSelection(
  pick: MediaLibraryPickMode | undefined,
  files: readonly MediaLibraryFile[],
): FileSelection
```

- `selected` is the set of picked keys, including files not on screen.
- `toggle(key, { range })` acts only on files on screen.
  - Single: picking the picked file empties the pick, any other replaces it, and `range` is ignored.
  - Multiple: a plain toggle removes the file or appends it.
  - With `range`, it appends every file between the last toggled key and this one, in display order, skipping those
    already picked.
- `selectAll(keys)`: multiple appends the listed files not yet picked; single does nothing.
- `clear()` empties the pick.
- With `pick` undefined it returns an inert selection (empty, no-ops). The browser calls it unconditionally, next to
  `useFileSelection`, and uses `pick ? pickSelection : selection`.

Browser rules with `pick` set:
- Listing: `useMediaFiles(location, pick.constraint)`.
- `organize` is false: no tree menus, no item menus, no drag sources or drop targets, no "New folder", and no rename or
  move dialogs.
- No delete anywhere. `deleteHandlerFor` returns undefined, and `MediaSelectionBar` is not rendered (the dialog footer
  shows the count).
- `onOpenFile` toggles the pick instead of opening `MediaFileDetails`. The panel is not rendered.
- Toolbar:
  - `types={constraintTypes(pick.constraint)}`;
  - `showUnused={false}`.
- Keyboard: Ctrl/Cmd+A selects all only in multiple mode. Delete does nothing. Escape is not handled, so the dialog
  closes on it as any dialog does.
- Empty states: an unfiltered empty listing (root, folder or All files) renders
  `MediaLibraryEmpty kind="noMatch"`, with the upload button when `onUploadFiles` is given. A folder's file count
  includes files the field does not accept, so "This folder is empty" would be false. Filtered empties stay
  `MediaNoResults`.
- Folder entries, the tree with its All files entry, breadcrumb, search, sort, view mode, load-more and desktop drop
  work as on the page.
- Without `pick`, nothing changes.

`components/media-library-toolbar.tsx`. Add to the props (verbatim):

```ts
  /** Types the type filter offers; one type or fewer hides the filter. Defaults to every library type. */
  readonly types?: readonly MediaLibraryType[]
  /** The Unused toggle; the picker leaves it out. Defaults to true. */
  readonly showUnused?: boolean
```

The type select lists "All types" plus `types`. A `location.type` outside `types` is shown as "All types".

`components/media-library-states.tsx`: `MediaLibraryEmpty.kind` gains `"noMatch"`. Its strings are
`mediaLibrary.empty.noMatch.title` and `.description`. It offers the upload button like `library` and `folder`.

### T9 — Dashboard slice: the picker dialog

`components/media-picker-dialog.tsx` (new): `export function MediaPickerDialog(props: MediaPickerProps): ReactElement`.
`MediaPickerProps` comes from `@/components/fields/types`. Export it from the slice barrel (`index.ts`).

State and data flow:
- `location`: local state, starting at `{ ...DEFAULT_MEDIA_LIBRARY_LOCATION, allFolders: true }`, which is All files,
  newest first.
- `picked: MediaPickedFile[]`, starting empty.
- `constraint = { accept, maxBytes: maxSize }`, memoized.
- `queue = useMediaUploadQueue({ constraint, onUploaded })`. `onUploaded` replaces the pick in single mode and appends
  without duplicates in multiple mode. Uploads land in `location.folderId`, which is the root in All files.
- `canUpload = canGlobally("media:upload")`. `media:read` is checked by the field. If it is revoked mid-session, the
  listing's 403 renders the browser's denied state.

Layout (design system #rules, #lookup):
- `Dialog` with `DialogContent className="flex max-h-[85vh] flex-col sm:max-w-5xl"`. This follows the
  `max-w-2xl max-h-[80vh] flex flex-col` precedent.
- `DialogHeader`:
  - `DialogTitle`: `media.chooseFromLibrary` in single mode, `mediaLibrary.picker.titleMultiple` in multiple mode;
  - `DialogDescription`: `mediaLibrary.picker.constraint.<accept>` with `{ size: formatMediaBytes(maxSize, locale) }`;
  - `UploadFilesButton variant="outline" accept={fileInputAccept(accept)}` when `canUpload`.
- The body is a `min-h-0 flex-1 overflow-y-auto` region holding `MediaUploadPanel` (only when the queue has items)
  and `MediaLibraryBrowser`:
  - `location` and `onLocationChange` are bound to the local state;
  - `onUploadFiles={canUpload ? queue.add : undefined}`;
  - `pick={{ selection, constraint, picked, onPickedChange: setPicked }}`.
- `DialogFooter`:
  - the count `mediaLibrary.picker.selected` (`text-sm text-muted-foreground`);
  - `common.action.cancel` (outline);
  - the one primary button: `mediaLibrary.picker.choose` in single mode, `mediaLibrary.picker.add` with the count in
    multiple mode.
- The primary is disabled, with the reason shown next to the count:
  - nothing is picked;
  - more than `maxFiles` are picked (`mediaLibrary.picker.tooMany`, `{ count: maxFiles }`);
  - an upload is queued or uploading (`mediaLibrary.picker.waitUploads`);
  - a lookup is in flight (a `Loader` spins in the button).

Confirming:
1. `lookupMediaFiles(picked keys)`.
2. Every key found → `onPick(urls of the response, in picked order)`, then `onOpenChange(false)`.
3. Some missing:
   - remove them from `picked`;
   - `toast.error(t("mediaLibrary.picker.gone", { count }))`;
   - invalidate `MEDIA_LIBRARY_QUERY_KEYS.all`, so the listing drops them;
   - stay open;
   - `onPick` is not called.
4. A failed request → `toast.error(t("mediaLibrary.errors.failed"))`. Stay open with the pick kept.

Closing (Cancel, Escape, overlay, close icon) discards the pick. Unmounting aborts uploads in flight. A confirmed upload
stays in the library either way.

Strings, all five locales. Translate es, de and fr in the register of their existing `media.*` and
`mediaLibrary.*` keys. Plural keys use the `_one` / `_other` suffixes.

| Key | en | it |
|-----|----|----|
| `media.chooseFromLibrary` | Choose from library | Scegli dalla libreria |
| `media.fileLink` | File link | Link al file |
| `media.removeFile` | Remove file | Rimuovi file |
| `media.errorNotAccepted` | This field does not accept this type of file | Questo campo non accetta questo tipo di file |
| `media.errorTooLarge` | The file is larger than this field allows | Il file supera la dimensione consentita da questo campo |
| `mediaLibrary.picker.titleMultiple` | Add from library | Aggiungi dalla libreria |
| `mediaLibrary.picker.constraint.image` | Images up to {{size}} | Immagini fino a {{size}} |
| `mediaLibrary.picker.constraint.document` | Documents up to {{size}} | Documenti fino a {{size}} |
| `mediaLibrary.picker.constraint.any` | Files up to {{size}} | File fino a {{size}} |
| `mediaLibrary.picker.selected_one` / `_other` | {{count}} file selected / {{count}} files selected | {{count}} file selezionato / {{count}} file selezionati |
| `mediaLibrary.picker.choose` | Choose | Scegli |
| `mediaLibrary.picker.add_one` / `_other` | Add {{count}} file / Add {{count}} files | Aggiungi {{count}} file / Aggiungi {{count}} file |
| `mediaLibrary.picker.tooMany_one` / `_other` | This field can take {{count}} more file / This field can take {{count}} more files | Questo campo accetta ancora {{count}} file / Questo campo accetta ancora {{count}} file |
| `mediaLibrary.picker.waitUploads` | Wait for the uploads to finish | Attendi la fine dei caricamenti |
| `mediaLibrary.picker.gone_one` / `_other` | {{count}} file no longer exists and was removed from the selection / {{count}} files no longer exist and were removed from the selection | {{count}} file non esiste più ed è stato tolto dalla selezione / {{count}} file non esistono più e sono stati tolti dalla selezione |
| `mediaLibrary.empty.noMatch.title` | Nothing this field accepts here | Qui non c'è nulla che questo campo accetti |
| `mediaLibrary.empty.noMatch.description` | Open another folder, search, or upload a file. | Apri un'altra cartella, cerca o carica un file. |
| `mediaLibrary.upload.failure.notAccepted` | Not accepted by this field | Non accettato da questo campo |

Design contract:
- One filled primary per view: in the dialog it is Choose/Add, and Upload is `outline`. The field's buttons are
  `secondary`, as today.
- Selection stays neutral (`bg-muted`, existing tiles). Errors use `text-status-danger-foreground`.
- The chip uses `rounded-lg`, `bg-muted`, `border-border` and `text-sm`. There is no new colour, size or radius. Icons
  come from `@/components/icons`. Every string goes through `t()`.

### T10 — Tests

Every test follows `_config/testing_conventions.md`: SPDX header, four zones, one act, no timers, no `any`, double
quotes in the dashboard and single quotes in `packages/*` and `apps/api`.

**Core unit**, `packages/core/src/media/media-library.test.ts`. Fixtures are inline schema inputs.
- `it('maps accept=image and accept=document to acceptType, and any or an absent accept to null')`.
- `it('parses maxBytes to a number and refuses 0 or a non-digit value')`.
- `it('mediaLibraryTypeForAccept maps image, document and any')`.
- `it('lookupMediaFilesInputSchema refuses an empty, duplicated or over-limit key list')`.

**API integration**, `media-library-files.integration.test.ts`, in `describe('GET /api/media-library/files')`. Use
the file's harness, `createFolder`, `readAllPages` and `trackMediaFile`.
- `it('accept=image in a folder lists only that folder\'s images')`. Regression-guard comment (§6.2): `acceptType` must
  stay out of the folder condition's trigger, or a picker listing spans every folder like `type` does.
- `it('accept=document with folder=all lists the documents of every folder')`.
- `it('maxBytes lists files up to and including the limit and none above')`.
- `it('maxBytes read two at a time by size yields every eligible file once')` (`readAllPages`).
- `it('type=document with accept=image returns no file')`.
- `it('an unknown folder with accept still answers 404 media_folder_not_found')`.
- `it('an invalid accept or maxBytes=0 answers 400 media_invalid_request naming the field')`.

**API integration**, NEW `media-library-lookup.integration.test.ts`. Same harness and fixtures as the files test. Use
the media-permissions test's role helpers for the 403.
- `it('returns the tracked files in request order with url and folderPath, and the untracked keys in missingKeys')`.
- `it('reports a file deleted through the library as missing')`.
- `it('answers 200 with usageCount null when the usage scan fails')`. Fake the failing scan the way
  `media-library-usage.integration.test.ts` does for its `usageCount: null` case.
- `it('answers 400 media_invalid_request for an empty or over-limit key list')`.
- `it('answers 403 to a role without media:read and 200 to a media:read-only role')`.

**API unit**, `middleware/permission.middleware.test.ts`: the matrix gains `POST /api/media-library/files/lookup` →
`media:read` at `global`. `factory.operations-parity.test.ts` and `packages/cli/src/test/sdk-parity.test.ts` cover the
catalog and SDK rows without new tests.

**Dashboard unit**, NEW `lib/file-accept.test.ts`:
- `it('lists image MIME types for image, document MIME types for document, and all three lists for any')`.
- `it('treats a relative /api/media URL ending in .png as an image and a .pdf or extensionless one as not')`.

**Dashboard unit**, `components/fields/edit-media.test.tsx`:
- Wrap every render in `FieldsProvider` through a local `renderField` helper. Its `MediaPicker` is a stub that records
  its props, and `useCanBrowseMedia` is configurable.
- The existing cases keep their assertions.
- `it("shows Choose from library only when useCanBrowseMedia is true")`.
- `it("opens the picker with single selection, the field's accept and maxSize, and maxFiles 1")`.
- `it("opens the picker in list mode with maxFiles equal to the room left")`.
- `it("replaces a single value with the picked URL")`.
- `it("appends picked URLs to a list after the existing ones, dropping duplicates")`.
- `it("disables Choose from library when a list holds MAX_ASSET_LIST_ITEMS items")`.
- `it("previews a PDF value of a document field as a file chip with its name and no img")`.
- `it("refuses an image upload on a document field with errorNotAccepted and never calls uploadFile")`.
- `it("refuses an upload larger than maxSize with errorTooLarge")`.
- `it("accepts a .pdf link on a document field without an image probe and refuses a .png link")`.

**Dashboard unit**, slice tests (`features/media-library/test/unit/`):
- `upload-failure.test.ts`:
  - `it("returns not_accepted for a type the constraint refuses and too_large above maxBytes")`;
  - `it("returns null within the constraint")`.
- `use-media-upload-queue.test.tsx`:
  - `it("calls onUploaded once per confirmed upload with key, url and name")`;
  - `it("never calls onUploaded for a failed upload")`;
  - `it("fails a file outside the constraint before any request")`.
- `media-library.api.test.ts`:
  - `it("sends accept and maxBytes for a constraint and omits accept for any")`;
  - `it("posts the keys to files/lookup")`.
- NEW `use-pick-selection.test.ts` (fixtures: inline `MediaLibraryFile` literals as in the browser test):
  - `it("single: picking replaces the pick, and picking the picked file empties it")`;
  - `it("multiple: toggling appends or removes and keeps the pick order")`;
  - `it("multiple: a range appends the displayed files between anchor and target in display order")`;
  - `it("keeps files picked in another folder when the displayed files change")`;
  - `it("selectAll appends only files not yet picked, and does nothing in single mode")`.
- `media-library-browser.test.tsx` (existing mocks, `listing`, `file`, `renderBrowser` with a `pick` option):
  - `it("in pick mode clicking a file name picks it instead of opening the details panel")`;
  - `it("in pick mode shows no item menu, New folder, Unused toggle or selection bar to an organize and delete_any holder")`;
  - `it("in pick mode hides the type filter for an image constraint and offers every type for any")`;
  - `it("in pick mode lists folder entries and sends accept and maxBytes with the listing")`;
  - `it("in pick mode Ctrl+A picks every displayed file in multiple mode and nothing in single mode")`;
  - `it("in pick mode an empty folder shows the noMatch state with the upload button")`.
- `media-library-toolbar` behaviour is covered through the browser tests above. No separate file is needed.
- NEW `media-picker-dialog.test.tsx`. Mock `../api/media-library.api` and `@/lib/upload` as the browser and queue
  tests do. `usePermissions` is mocked per test.
  - `it("keeps Choose disabled until a file is picked")`;
  - `it("single: Choose looks the file up, calls onPick with its URL and closes")`;
  - `it("multiple: returns files picked in two folders in the order they were picked")`;
  - `it("removes a file reported missing, shows the gone toast, keeps the dialog open and does not call onPick")`;
  - `it("disables Add with the tooMany reason when more than maxFiles are picked")`;
  - `it("offers no upload button and no drop zone without media:upload")`;
  - `it("picks a file once its upload is confirmed, replacing the pick in single mode")`;
  - `it("disables Choose while an upload is in flight")`;
  - `it("describes the constraint as Images up to 5 MB for an image field")`.

**Dashboard**, the six fields-config literals named in c): add `MediaPicker: () => null` and
`useCanBrowseMedia: () => false`. No assertion changes.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm --filter @beechcms/core run build`
- `npx vitest run src/media/media-library.test.ts src/operations` in `packages/core/`
- `npx vitest run src/test/sdk-parity.test.ts` in `packages/cli/`. Only the known `entrytemplates.*` ids may fail;
  no `media.*` id.
- `npx tsc --noEmit` in `apps/api/`
- `npx vitest run src/middleware/permission.middleware.test.ts src/factory.operations-parity.test.ts` in `apps/api/`
- `npx vitest run --config vitest.workers.config.ts src/features/media-library/test/integration src/features/upload`
  in `apps/api/`
- `npx tsc -p tsconfig.app.json --noEmit` in `apps/dashboard/`. Only the 9 known errors in 6 files may remain
  (`calendar.test.tsx`, `content.api.ts`, `quick-draft-widget.tsx`, `template-values.ts`, `entry-templates.api.ts`,
  `use-entry-templates.test.tsx`), and none in `components/fields`, `lib`, `features/media-library`, `App.tsx` or
  `locales`.
- `npx vitest run src/components/fields src/lib/file-accept.test.ts src/features/media-library src/features/richtext-editor src/features/backrefs src/test/cross-slice src/pages/media-library.test.tsx src/locales`
  in `apps/dashboard/`
- `node scripts/check-design-tokens.mjs --format agent <each changed .tsx>`, run from the repo root
- `pnpm lint:design`
- `pnpm lint`
- `pnpm docs:check`
- `pnpm beech test --diff`: green apart from the known `sdk-parity` gap on `entrytemplates.*`
- `pnpm --filter @beechcms/dashboard build`: `features/media-library` stays out of the entry chunk. The build log lists the
  library code in the lazy chunk shared with `pages/media-library`.
- `graphify update . --force`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] These match the plan text verbatim: `mediaLibraryTypeForAccept`, `lookupMediaFilesInputSchema`,
      `MediaFilesLookupResponse`, `MediaLibraryQuery`, `MediaLibraryFilter`, `MAX_ASSET_LIST_ITEMS`, the catalog
      rows, the permission row, the SDK signature, `fileInputAccept`, `isImageFileUrl`, `MediaPickerProps`, the two
      `FieldsContextType` members, `MediaLibraryConstraint`, `MediaPickedFile`, `constraintTypes`,
      `MediaUploadQueueOptions`, `MediaLibraryPickMode`, `usePickSelection` and the toolbar props.
- [ ] `accept` and `maxBytes` narrow a folder listing to that folder. Neither makes a listing span every folder. Paging
      by cursor neither repeats nor skips a file.
- [ ] `POST /api/media-library/files/lookup`:
      - answers 200 with the found files in request order and the rest in `missingKeys`;
      - is gated by `media:read@*`;
      - never answers 503.
- [ ] No migration. No change to `/api/upload/*`, `deleteMediaFiles` or any response shape other than the new route.
- [ ] A user with `media:read@*` sees "Choose from library" on every file field. A user without it sees no picker.
- [ ] The picker opens on All files and lists only files of the field's kind and at most its `maxSize`. The tree
      browses folders.
- [ ] It offers no management: no menus, no New folder, no delete, no Unused, no details panel.
- [ ] Single mode replaces the value with the library URL. List mode appends, de-duplicated, after the existing items,
      and never past 100 items.
- [ ] A picked file deleted meanwhile is removed from the pick with the gone toast. It is never written into the field.
- [ ] Upload in the picker:
      - appears only for `media:upload@*` holders;
      - refuses files outside the field per file;
      - lands in the current folder (the root from All files);
      - picks the uploaded file;
      - Choose waits for uploads in flight.
- [ ] The field honours `fileOptions.accept` in previews, uploads and links, and refuses uploads above `maxSize`.
      Image fields behave as today.
- [ ] The library page behaves exactly as before: the existing browser, toolbar, queue and page tests pass unchanged
      except for the literals named in c).
- [ ] `components/` imports no feature. `features/media-library` imports no other slice except `@/features/shared`.
      The picker reaches the field only through `FieldsContextType`.
- [ ] The media library code is not in the entry chunk.
- [ ] Every new string goes through `t()` and exists in all five locales (`locales.test.ts`, `locale-keys.test.ts`
      green).
- [ ] Design contract: one primary per view, no new colour, size or radius. The token check and `pnpm lint:design`
      are clean.
- [ ] New or changed tests follow `testing_conventions.md` §8. The regression guard carries its comment.
- [ ] SECTION 5 is green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Moving the field's own upload onto `uploadMediaFile`, with progress and a folder. The field keeps `uploadFile`
  (root, no progress). The picker is the folder-aware way in.
- Sending `{ url, size }` from the field so that the server checks `maxSize` on save. The stored value and the payload
  stay plain URLs. Size is enforced by the listing filter and by the upload prechecks, which matches the documented
  "declared size" semantics.
- A picker for rich text images, avatars or entry templates' own UI. Templates already render `MediaEdit`, so they get
  the picker with no extra work.
- Double-click to choose, reordering inside the picker, per-item metadata or alt text (brief §5).
- Any management from the picker: rename, move, folders, delete, details, `Unused`, the storage meter.
- Re-enabling `core/media-gallery` or `core/storage` (`DISABLED_WIDGET_TYPES`), and the stale "automated cross-seed
  orphan cleanup" wording at `docs/features/media-engine.md:L30`. Both belong to the separate widget review.
- The display renderer `components/fields/display/media.tsx`. It already shows an icon for non-image fields.
- Any change to the meaning of search, `type` or `unused`, to the cursor format, or to `DELETE /api/upload/:key`.
- The roadmap ends with this entry. No follow-up sprint is planned.
