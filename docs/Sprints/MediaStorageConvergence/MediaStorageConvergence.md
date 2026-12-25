# Sprint Plan: MediaStorageConvergence (ROADMAP entry 8)

Feature brief: `stages/00_ideation/output/feature_brief.md` (§3 stories "storage meter visible in the library" and
"orphan review and home widgets use the same library data and delete rules"; §4 "Surfaces that must converge";
"Constraints to verify": retired routes leave the catalog and the permission table in the same change).
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 8. Entries 1–7 have shipped and are archived in
`docs/Sprints/`. `MediaLibraryAllFiles` is `92b76983`.

Decisions taken in this planning run (recorded in the ROADMAP decision list):
- The library's storage meter is a page element, rendered by `pages/media-library.tsx` between the header and the
  browser. The browser stays chrome-free, so the picker (entry 9) never shows it.
- The Settings storage section keeps its meter and replaces the orphan table with a link to `/media-library?unused=true`.
  It shows no unused count: a count needs a usage scan, and removing that scan is the point of this sprint.
- The home widget never forces a delete. Its list is "Unused", so a file found in use is not deleted: the widget says
  so and refreshes. A deliberate delete of a file in use belongs to the library's dialog.

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` before any query.

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `usePermissions()` | `apps/dashboard/src/features/shared/hooks/use-permissions.ts:L60` | degree 78. It is the only node shared by `MediaGalleryWidget()` and `MediaLibraryBrowser()` (`graphify path`, 4 hops through `SeedSelect()`) | Gates the meter (`view_analytics`), the Settings link (`media:read`) and the widget's delete. Not modified. |
| `rpc` | `apps/dashboard/src/lib/rpc.ts:L16` | community 0 hub | Types every dashboard call through `AppType`. The settings storage response type shrinks with the route. `StorageStats` is inferred (`settings.types.ts:L15`), so there is no DTO to edit. |
| `statsApp` | `apps/api/src/features/stats/stats.handler.ts:L88` | `affected --depth 2`: `factory.ts`, `routes.ts`, the stats barrel, and every flow and factory test through the factory | Loses two routes. Every app-building test re-checks the route table through `factory.operations-parity.test.ts`. |
| `PROTECTED_ROUTES` / `resolveRouteRule()` | `apps/api/src/middleware/permission.middleware.ts:L68`, `L234` | referenced by `permission.middleware.test.ts` and `factory.operations-parity.test.ts` | Three rows go. The fail-closed completeness test (`permission.middleware.test.ts:L14`) proves no mounted route is left without a rule. |
| `OPERATION_CATALOG` | `packages/core/src/operations/catalog.ts` | read by the parity tests, the MCP server and `packages/cli/src/sdk` | Three operations go. The SDK map must lose the same three ids, or `sdk-parity.test.ts:L48` fails. |

**b) Architectural boundaries affected**

- `@beechcms/core`:
  - `operations/catalog.ts`: three rows removed, one summary reworded.
  - `media/media-library.ts`: one doc comment, which still names the retired constant.
- `packages/cli` (script SDK): `sdk/operations.ts` and `sdk/types.ts` lose `settings.storageOrphansDelete`,
  `stats.mediaLibrary` and `stats.unusedMedia`.
- `apps/api`:
  - `features/settings`: `GET /storage` reduced; `POST /storage/orphans/delete`, its schema and its error codes
    removed.
  - `features/stats`: `GET /stats/media-library`, `GET /stats/unused-media`, their helpers and schema removed.
  - `middleware/permission.middleware.ts`: three rows removed.
  - Tests migrate into `features/media-library`. The upload slice's permission test changes its paths.
  - No new route, no migration, no repository change. `deleteMediaFiles` (`shared/storage/media-deletion.ts`) is
    untouched and loses one caller.
- `apps/dashboard`:
  - `features/settings`: api, hooks, the Storage tab and the registry bookmark.
  - `features/media-library`: storage meter, api function, query key, barrel.
  - `pages/media-library.tsx`: renders the meter.
  - `features/dashboard`: `media-gallery-widget.tsx` rebuilt on the library API. It stays in `DISABLED_WIDGET_TYPES`.
  - The five locale files.
- Docs: `reference/media-engine.md`, `manage/roles-permissions.md`, `features/analytics.md`, `features/media-engine.md`,
  `reference/internal-content.md`, and one label in `public/images/edge-analytics-pipeline.svg`.

**c) `graphify affected` impact analysis**

- `affected "statsApp" --depth 2` → `factory.ts`, `routes.ts`, `features/stats/index.ts`, and the flow and factory
  tests through the factory. **Guard:** after the routes go, `factory.operations-parity.test.ts` must still pass:
  catalogued ⇔ mounted (L42, L50); every agent operation behind a rule (L58); `SCOPE_GRANT_REQUIREMENTS` derived from
  the rules (L80). `media:read` stays derived from `media.list` and the other library reads. `media:write` stays
  derived from `media.deleteFiles`, `media.delete` and the others. No scope mapping changes.
- `affected "listAllTrackedMedia()" --depth 2` → no node. Its only callers are the two retired handlers. It goes with
  `resolveMediaBaseUrl`, `mediaUrl`, `getMimeType`, `MEDIA_SCAN_BATCH`, `DEFAULT_LIMIT` and `MAX_LIMIT`
  (`stats.handler.ts:L35-70`).
  - `R2_STORAGE_LIMIT` (L38), `R2_FREE_ALLOWANCE_BYTES` (L6) and `cleanStr` (L22) stay: `/stats/health` and
    `/stats/recent-activity` use them.
  - `parsePositiveInt` leaves this file's import only. It is still used by `content/handlers` and `public/query`.
- `affected "StorageTab()" --depth 2` → `settings-dialog.tsx`, `settings-dialog-host.tsx`, the settings barrel,
  `storage-tab.test.tsx`, `storage-tab.structure.test.tsx`, `settings-dialog.test.tsx` (it stubs the tab).
  **Guard:** `StorageTab` keeps its name and takes no props, so the dialog does not change.
- `affected "useStorageStats()" --depth 2` → `storage-tab.tsx` and its two tests. **Guard:** the hook loses its
  `offset` parameter. Its callers are only these files.
- `affected "settingsApi" --depth 2` → many settings files. Only `storage-tab.tsx` and `use-settings.ts` reach
  `getStorage` / `deleteOrphans`. **Guard:** `getStorage()` loses its parameter, and `deleteOrphans` goes.
- `affected "MediaGalleryWidget()" --depth 2` → the widgets barrel, `media-gallery-adapters.tsx`,
  `builtin-widgets.tsx`, `widget-lab.tsx`, `media-gallery-widget.test.tsx`, and the dashboard slice through its barrels.
  **Guard:** `MediaGalleryWidgetProps` does not change (`seedSlug`, `variant`, `onOpen`). The adapter, the
  registration, the config panel, the widget lab and core's default layout (`dashboard-layout.ts:L211`) do not
  change.
- `affected "MediaLibraryPage()" --depth 2` → `pages/media-library.test.tsx` only. The page gains one conditional
  element.
- `path "MediaGalleryWidget()" "MediaLibraryBrowser()"` → the only bridge is `usePermissions()` in
  `@/features/shared`. There is no slice-to-slice edge, and the rebuild must not add one (T6).
- `deleteMediaFiles` (`shared/storage/media-deletion.ts`): grep finds three callers today. The library route and
  `DELETE /api/upload/:key` remain; the orphan route goes. Its contract does not change.

### VETO Audit

- **YAGNI:**
  - Pure convergence: three routes, three catalog rows, three SDK methods, two sets of handler helpers and their
    tests are deleted. Two surfaces move onto routes that already exist.
  - The only new UI is the meter, which the brief requires ("storage meter visible in the library"), and one Settings
    link.
  - No new route, permission, table, migration, response field or core type.
  - No unused count in Settings, no force-delete in the widget, no widget re-enable, no widget polish beyond removing
    the retired routes, the native `confirm()` and the hard-coded strings.
- **Botanical invariant:** no D1 access is added anywhere. `GET /api/settings/storage` keeps reading through
  `systemStatsRepository` and `mediaRepository`, and stops calling `mediaUsageRepository`. No branch or field name is
  involved.
- **VSA:**
  - The widget (`features/dashboard`) calls `rpc.api["media-library"]` itself. It imports `@beechcms/core`, `@/lib/*`,
    `@/components/*` and `@/features/shared`, never `@/features/media-library`. Calling an API route is not a slice
    import.
  - The meter lives in `features/media-library` and calls `rpc.api.settings.storage` the same way. It does not import
    the settings slice.
  - Settings links to a URL. It does not import the library.
  - API tests move into the slice whose route they exercise (`testing_conventions.md` rule 1.1).
- **Cloudflare purity:** the settings route drops a full usage scan plus a paginated walk of `media_objects`. It
  becomes two indexed reads. The widget reads one library page through the existing keyset cursor.
- **Outcome:** no violation. Plan approved as below. HANDOFF -> caveman_coder.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

The library is now the place to find, inspect and clean up files (entries 5–7). Three older surfaces still answer the
same questions with their own code:
- The Settings storage tab runs a full usage scan on every open to list orphans, and deletes through
  `POST /api/settings/storage/orphans/delete`.
- The home media widget reads `/api/content/stats/media-library` and `/api/content/stats/unused-media`. The first
  even mixes untracked keys with guessed MIME types and zero sizes, which the brief excludes (rule 13). The widget
  deletes through `DELETE /api/upload/:key` after a native `confirm()` with Italian text hard-coded.
- The script SDK and the agent catalog expose all three routes.

Since entry 4 they share the deletion path, but they keep their own listing code, error codes, tests and docs. The
roadmap's rollout invariant retires them in the sprint that migrates their consumers, which is this one. After it:
- `GET /api/settings/storage` returns only the meter facts and never scans.
- The library shows the meter to `view_analytics@*` holders.
- Settings points to `/media-library?unused=true` for cleanup.
- The home widget reads `/api/media-library/files` and deletes through `POST /api/media-library/files/delete`.
- The three routes are gone from the API, the permission table, the catalog, the SDK, the tests and the docs, in one
  change.
- `DELETE /api/upload/:key` stays (decision 2026-12-11).

VSA: each dashboard slice calls the API itself, and each API test lives in the slice it exercises. Botanical engine:
untouched.

**Before you design a screen (design system #patterns), answered:**
1. *Why open it?* The meter answers "how much room is left?" while uploading or cleaning up. The Settings section
   answers "where do I clean up?".
2. *What were they just doing?* Uploading or browsing in the library, or reading their storage usage in Settings.
3. *What next?* From Settings, open the unused files in the library. From the library, keep working. The meter is a
   readout, not a control.
4. *Left out:* an unused count or size in Settings (it needs a scan), a per-folder size, a link from the meter to
   Settings, and any polish of the disabled home widget.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Settings slice** (`apps/api/src/features/settings`):
- `GET /storage` (`settings.handler.ts:L406-450`):
  - `zodQuery(storageQuerySchema)`, with offset and limit validated by hand → `400 settings-storage-invalid-pagination`;
  - reads `getStorageUsage()` and `mediaRepo.count()`, then runs `mediaUsageRepository.scan()`;
  - walks every `media_objects` row in batches of `STORAGE_MEDIA_SCAN_BATCH` (L36);
  - answers `{ totalBytes, limitBytes, fileCount, orphans, orphanTotal, orphanBytes, orphanOffset, orphanLimit }`.
- `POST /storage/orphans/delete` (L457-486):
  - `zodJson(deleteOrphansRequestSchema, rejectInvalidOrphanKeys)` (L82-84);
  - calls `deleteMediaFiles(context, keys, null)` and maps refusals to `settings-storage-orphan-{not-found,forbidden,referenced}`
    and `settings-storage-usage-unavailable`;
  - logs `purge`/`media`/`orphans`.
- `settings.schema.ts`: `STORAGE_ORPHAN_PAGE_LIMIT` (L12), `deleteOrphansRequestSchema` (L112-119),
  `storageQuerySchema` (L121-128). Their only users are this handler and `settings.schema.test.ts:L211-230`.
- Gates (`permission.middleware.ts`): L86 `GET /api/settings/storage` → `view_analytics@*`; L88 the orphan delete →
  `anyGlobal('media:delete', 'media:delete_any')`.
- Catalog: `settings.storage` (L142, `analytics:read`, read); `settings.storageOrphansDelete` (L143, `media:write`,
  destructive).

**Stats slice** (`apps/api/src/features/stats/stats.handler.ts`):
- L94-143 `GET /stats/media-library`: every tracked row plus every referenced untracked key, sorted and sliced in
  memory.
- L148-171 `GET /stats/unused-media`: tracked rows minus the scan's references, with `url` added.
- `stats.schema.ts:L7-14` `mediaLibraryQuerySchema`, used only there.
- Gates: L130-131 → `media:read@*`. Catalog: L199-200.

**Script SDK** (`packages/cli/src/sdk`):
- `operations.ts`: L113 `storageOrphansDelete`; L128-129 `mediaLibrary`, `unusedMedia`.
- `types.ts`: L258 and L275-276.
- `SDK_OMITTED_OPERATIONS` (L187-190) lists exactly two ids and does not change.

**Fail-closed table**: an `/api/*` path with no rule answers `403 route_not_registered`
(`PERMISSION_ERRORS.ROUTE_NOT_REGISTERED`, L15).
- After this sprint, `POST /api/settings/storage/orphans/delete` matches no row.
- `GET /api/content/stats/{media-library,unused-media}` fall through to `GET /api/content/:slug/:id`
  (`content:read@capture1`, L173). An administrator then gets `404 content-seed-not-found` from
  `features/content/seed.middleware.ts:L21`, because no seed is named `stats`.

**Dashboard**:
- Settings:
  - `api/settings.api.ts:L56-63`: `getStorage(offset)`, `deleteOrphans(keys)`.
  - `hooks/use-settings.ts`: L16 `storage(offset)` key; L111-117 `useStorageStats(offset)`; L119-126
    `useDeleteOrphans`.
  - `components/storage-tab.tsx`:
    - a `usage` section (readouts and bar, L126-151) with an orphan badge readout (L134-140);
    - an `orphans` section (table, delete dialog, pager, L153-226).
  - `lib/settings-registry.ts:L141-149`: the storage entry, gated by `view_analytics@*`, with bookmarks `usage` and
    `orphans`. `section()` takes an optional gate (L56).
  - The settings dialog opens through `?settings=<tab>` (`hooks/use-settings-dialog.ts:L10`). Navigating to another URL
    drops the parameter, which closes the dialog.
  - `lib/activity-presentation.ts:L130`: the label for historical `op: "orphans"` activity rows.
- Library:
  - `pages/media-library.tsx:L51-72`: `AppShell` → `PageBody` → `PageHeader` (Upload is the one primary button) →
    upload panel → `MediaLibraryBrowser`.
  - `consts/media-library.keys.ts`: every key is under `["media-library"]`. Uploads, deletes and organize writes
    invalidate that whole prefix (`use-media-library.ts:L61`, `use-media-upload-queue.ts:L106`), so a meter under the
    same prefix refreshes after each of them.
  - `lib/media-file-display.ts:L21` `formatMediaBytes(bytes, locale)`.
- Home widget (`features/dashboard/components/widgets/media-gallery-widget.tsx`):
  - L186-204: the two stats queries; the unused one is gated on a `seedSlug`, although media belongs to no seed;
  - L206-223: `deleteUpload`, plus a `deleteMutation` that nothing triggers;
  - L171: the hard-coded `Elimina`; L257: the hard-coded `confirm()`.
  - Registration: `builtin-widgets.tsx:L388-398`. `DISABLED_WIDGET_TYPES` holds `core/media-gallery`
    (`widget-registry.ts:L40-47`). Core gate: `media:read@*` (`widget-requirements.ts:L64`).
- Shared pieces: `ConfirmDialog` (`components/ui/confirm-dialog.tsx:L18-27`), `Progress`
  (`components/ui/progress.tsx`, which takes `className` for the track), `isApiError` (`@/lib/http/api-error`).
  Core exports `MEDIA_LIBRARY_ALL_FOLDERS`, `MEDIA_LIBRARY_ERRORS`, `MediaLibraryFile`, `MediaLibraryFilesResponse`
  and `MediaFilesDeleteResponse`.

**Middleware order:** unchanged.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Core (`packages/core/src`):
- EDIT `operations/catalog.ts` (remove three rows; reword `settings.storage`).
- EDIT `media/media-library.ts` (the `MEDIA_BULK_LIMIT` doc comment only).

Script SDK (`packages/cli/src/sdk`):
- EDIT `operations.ts`, `types.ts`.

API (`apps/api/src`):
- EDIT `features/settings/settings.handler.ts`, `settings.schema.ts`, `settings.schema.test.ts`,
  `settings.handler.test.ts`.
- EDIT `features/stats/stats.handler.ts`, `stats.schema.ts`.
- EDIT `middleware/permission.middleware.ts`, `middleware/permission.middleware.test.ts`.
- REWRITE `features/settings/test/integration/settings-storage.integration.test.ts`.
- DELETE `features/settings/test/integration/settings-storage-scan-cache.integration.test.ts`.
- DELETE `features/stats/test/integration/stats-media.integration.test.ts`.
- EDIT `features/stats/test/integration/stats-scope-isolation.integration.test.ts`.
- EDIT `features/upload/test/integration/media-permissions.integration.test.ts`.
- CREATE `features/media-library/test/integration/media-library-unused-sources.integration.test.ts`.
- CREATE `features/media-library/test/integration/media-library-scan-cache.integration.test.ts`.

Dashboard (`apps/dashboard/src`):
- EDIT `features/settings/api/settings.api.ts`, `hooks/use-settings.ts`, `components/storage-tab.tsx`,
  `lib/settings-registry.ts`.
- EDIT `features/settings/api/settings.api.test.ts`, `components/storage-tab.test.tsx`,
  `components/storage-tab.structure.test.tsx`, `lib/settings-registry.test.ts`.
- EDIT `features/media-library/api/media-library.api.ts`, `consts/media-library.keys.ts`,
  `lib/media-file-display.ts`, `index.ts`.
- CREATE `features/media-library/components/media-storage-meter.tsx`.
- CREATE `features/media-library/test/unit/media-storage-meter.test.tsx`.
- EDIT `pages/media-library.tsx`, `pages/media-library.test.tsx`.
- REWRITE `features/dashboard/components/widgets/media-gallery-widget.tsx`.
- REWRITE `features/dashboard/test/unit/media-gallery-widget.test.tsx`.
- EDIT `locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json`.

Docs:
- EDIT `docs/reference/media-engine.md`, `docs/manage/roles-permissions.md`, `docs/features/analytics.md`,
  `docs/features/media-engine.md`, `docs/reference/internal-content.md`.
- EDIT `docs/public/images/edge-analytics-pipeline.svg` (one text node).

Not touched:
- `DELETE /api/upload/:key`, `deleteMediaFiles`, the library routes, migrations, repositories.
- `SCOPE_GRANT_REQUIREMENTS`, `SDK_OMITTED_OPERATIONS`.
- `MediaLibraryBrowserProps`, `MediaGalleryWidgetProps`, the widget registration, adapter and config panel.
- `DISABLED_WIDGET_TYPES`, core's default layout, the `core/storage` widget, `activity-presentation.ts`.
- `packages/mcp/resources/` (generated from `docs/` at build time, not tracked).

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1 — API: the meter-only settings route and the orphan route's removal

Reason: the meter needs three numbers that come from indexed reads. The scan and the walk existed only for the orphan
list, which the library now owns.

`settings.handler.ts`:
- `GET /storage` takes no query validator. It answers exactly (verbatim response shape):

```ts
{ totalBytes: number; limitBytes: number; fileCount: number }
```

  - `totalBytes` comes from `systemStatsRepository.getStorageUsage()` and `fileCount` from `mediaRepository.count()`.
    `limitBytes` is `R2_FREE_ALLOWANCE_BYTES`, with the existing comment kept.
  - It never calls `mediaUsageRepository`, so it answers even when usage cannot be read.
  - Query parameters are ignored. A dashboard still sending `?offset=` gets the same 200.
  - JSDoc: "Storage used against the free allowance, and the number of tracked files. No usage scan."
- Delete the `POST /storage/orphans/delete` route, `rejectInvalidOrphanKeys` (L82-84) and `STORAGE_MEDIA_SCAN_BATCH`
  (L36).
- Drop the now-unused imports: `deleteMediaFiles`, `zodQuery`, `STORAGE_ORPHAN_PAGE_LIMIT`,
  `deleteOrphansRequestSchema`, `storageQuerySchema`. `logActivity` stays: other routes use it.

`settings.schema.ts`: delete `STORAGE_ORPHAN_PAGE_LIMIT`, `deleteOrphansRequestSchema` and `storageQuerySchema`.

`settings.schema.test.ts`: delete `describe('deleteOrphansRequestSchema')` (L211-230) and its import.

The error codes `settings-storage-invalid-pagination`, `settings-storage-invalid-orphan-keys`,
`settings-storage-orphan-not-found`, `-forbidden`, `-referenced` and `settings-storage-usage-unavailable` cease to exist.
Grep must find them nowhere outside `docs/Sprints/` and `stages/` afterwards.

### T2 — API: the stats routes' removal

Reason: the library listing replaces both. `unused=true` is exact and cached, and `folder=all&sort=date` gives the
newest files.

`stats.handler.ts`:
- Delete both routes (L90-171) and their helpers: `resolveMediaBaseUrl`, `mediaUrl`, `getMimeType`,
  `listAllTrackedMedia`, `MEDIA_SCAN_BATCH`, `DEFAULT_LIMIT`, `MAX_LIMIT`.
- Drop the imports `MediaObject`, `MediaRepository`, `parsePositiveInt` and `mediaLibraryQuerySchema`, and `Context`
  if nothing else uses it.
- `statsApp` then starts at `GET /stats/setup-checklist`.

`stats.schema.ts`: delete `mediaLibraryQuerySchema`. `recentActivityQuerySchema` stays.

### T3 — Permission table, catalog, SDK

`permission.middleware.ts`: delete exactly these rows:

| Method | Pattern | Line |
|--------|---------|------|
| POST | `^\/api\/settings\/storage\/orphans\/delete$` (and its comment, L87) | L88 |
| GET | `^\/api\/content\/stats\/media-library$` (and the comment "Media belongs to no seed…", L129) | L130 |
| GET | `^\/api\/content\/stats\/unused-media$` | L131 |

L86 `GET /api/settings/storage` → `perm('view_analytics', 'global')` stays.

`packages/core/src/operations/catalog.ts`:
- Delete `settings.storageOrphansDelete` (L143), `stats.mediaLibrary` (L199) and `stats.unusedMedia` (L200).
- Reword the `settings.storage` summary (L142) to `'Report the storage used against the free allowance and the file
  count'`. Agents choose an operation by this line, and "usage" alone suggests the old orphan list. The other fields
  of the row do not change.

`packages/core/src/media/media-library.ts:L14`: the `MEDIA_BULK_LIMIT` comment becomes
`/** Keys per bulk request (move, delete). */`. The constant it named no longer exists.

`packages/cli/src/sdk/operations.ts`: delete `storageOrphansDelete` (L113), `mediaLibrary` (L128) and `unusedMedia`
(L129). `types.ts`: delete `SettingsNamespace.storageOrphansDelete` (L258) and `StatsNamespace.mediaLibrary` /
`unusedMedia` (L275-276).
- Script authors use `media.list` (with `unused: 'true'` or `folder: 'all'`) and `media.deleteFiles` instead.
- The PR description says so, for the release draft (`_config/release.md`): it is a breaking removal for scripts.

### T4 — Dashboard: Settings storage

`api/settings.api.ts`: `getStorage: async (): Promise<StorageStats>` calls `rpc.api.settings.storage.$get()` with no
query. Delete `deleteOrphans`. `StorageStats` stays inferred (`settings.types.ts:L15`) and now has three fields.

`hooks/use-settings.ts`:
- `SETTINGS_QUERY_KEYS.storage` becomes `() => [...SETTINGS_QUERY_KEYS.all, 'storage'] as const`.
- `useStorageStats()` takes no parameter.
- Delete `useDeleteOrphans`.

`lib/settings-registry.ts:L141-149`, the storage entry:
- sections become `section("usage", "settings.sections.usage", "Usage")` and
  `section("unused", "settings.sections.unused", "Unused files", (g) => g.canGlobally("media:read"))`;
- keywords keep `"orfani", "orphans"` (old habits still find the tab) and add `"unused", "inutilizzati"`;
- `isVisible` is unchanged (`view_analytics@*`).

`components/storage-tab.tsx`:
- Data: `useStorageStats()`; `const { canGlobally } = usePermissions()` from `@/features/shared`.
- Loading and error states are unchanged (L105-117).
- `SettingsSection id="usage"` keeps the two readouts, Space used and Files stored, and the bar row. Remove the orphan
  readout (L134-140) and the `Badge` import.
- When `canGlobally("media:read")`: `SettingsSection id="unused"` with title `settings.storage.unused.title` and
  description `settings.storage.unusedDesc`. Its `action` is `<Button variant="outline" asChild>` wrapping a
  react-router `Link` to `/media-library?unused=true`, labelled `settings.storage.unused.open`.
  - Copy the `Button asChild` + `Link` shape of `pages/error-page.tsx:L37-38`, not the Link-wrapping-Button of
    `pending-drafts-widget.tsx:L95`, which nests two interactive elements.
  - The link replaces the URL, so `?settings=` is dropped and the dialog closes by itself (`use-settings-dialog.ts`).
    No `onClose` call.
- Without `media:read`, the section is absent. The library page would show that viewer its denied state, so the link
  would lead nowhere.
- Delete every orphan-only piece: `MIME_LABELS`, `mimeLabel`, the selection state, `handleDelete`, the table, the
  dialog, the pager and their imports (`useState`, `toast`, `Checkbox`, `Table*`, `SettingsScroll`,
  `SETTINGS_TABLE_*`, `AlertDialog*`).
- `formatBytes` and `formatAllowance` stay.
- Update the component's doc comment to "Storage: how much space the uploaded files take, against the plan's free
  allowance. Unused files are cleaned up in the media library."

Design contract: the action is `outline`, so the Settings page keeps no filled primary button. The bar keeps
`Progress` (`bg-signal-strong` fill). Strings go through `t()`. No new colour or size.

### T5 — Dashboard: the library meter

`api/media-library.api.ts` (verbatim signature and type):

```ts
export type StorageUsage = InferResponseType<typeof rpc.api.settings.storage.$get>

/** The meter facts of GET /api/settings/storage (view_analytics@*). */
export async function fetchStorageUsage(): Promise<StorageUsage>
```

`InferResponseType` comes from `hono/client`, as in `settings.types.ts:L5`.

`consts/media-library.keys.ts`: add `storage: () => [...MEDIA_LIBRARY_QUERY_KEYS.all, "storage"] as const`. It lives
under the library prefix on purpose: every library write already invalidates `all`, so the meter follows uploads and
deletes with no extra code.

`lib/media-file-display.ts` (verbatim):

```ts
/** The free allowance as a whole number of GB: a round figure of the plan, not a measurement. */
export function formatMediaAllowance(bytes: number, locale: string): string
```

It uses `Intl.NumberFormat(locale, { maximumFractionDigits: 0 })` on `bytes / GB`, plus `" GB"`.

`components/media-storage-meter.tsx` (verbatim):

```ts
/** Storage used against the free allowance. The page renders it for view_analytics@* holders only. */
export function MediaStorageMeter(): JSX.Element | null
```

- Data: `useQuery({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.storage(), queryFn: fetchStorageUsage, staleTime: 60_000 })`
  inside the component. It has one consumer, so it needs no hook file.
- Pending: `<Skeleton className="h-4 w-72" />`.
- Error: render `null`. The meter is a readout beside the page's job, so a failed read must not put an error on the
  library. Settings → Storage reports it.
- Success: one row, `flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground`:
  1. `Progress` with `className="h-1.5 w-40 bg-muted-strong"` (#patterns "Progress"), `value` = used ÷ limit × 100
     clamped to 0..100 (0 when `limitBytes` is 0), and `aria-label={t("mediaLibrary.storage.meter", { limit })}`;
  2. `t("mediaLibrary.storage.usage", { used, limit })`, with `used` = `formatMediaBytes(totalBytes, i18n.language)`
     and `limit` = `formatMediaAllowance(limitBytes, i18n.language)`;
  3. `t("mediaLibrary.storage.files", { count: fileCount })`.
- Above the allowance, the bar is full and the text shows the real figure. The bill is the user's business, and the
  bar must not lie.

`index.ts` (barrel): export `MediaStorageMeter`.

`pages/media-library.tsx`: after `PageHeader` and before the upload panel, render
`{canGlobally("view_analytics") && <div className="mb-6"><MediaStorageMeter /></div>}`.
- `view_analytics@*` is that route's gate. Anyone else would get a 403, so nothing is requested for them.
- `MediaLibraryBrowserProps` does not change.

### T6 — Dashboard: the home media widget on the library API

Reason: the roadmap requires the retired routes to have no consumer. The widget stays disabled (user decision
2026-12-11), so the rebuild stops at the data source, the delete path, the dialog and the strings.

`components/widgets/media-gallery-widget.tsx`:
- `MediaGalleryWidgetProps` is unchanged. Its `seedSlug` doc comment becomes "Ignored: media belongs to no seed. Kept
  because stored layouts and core's default layout carry it." The component no longer reads it.
- Delete the local `MediaObject` interface and use `MediaLibraryFile` from `@beechcms/core`. Tiles show `item.name`
  (alt text and caption) and keep `item.url` as the image source for `image/*`.
- Queries:
  - **All** (`variant === "grid"`): key `["widget", "media-gallery", "all"]`.
    `rpc.api["media-library"].files.$get({ query: { folder: MEDIA_LIBRARY_ALL_FOLDERS, sort: "date", order: "desc",
    limit: "12" } })` → `items`. `staleTime` 3 min, as today.
  - **Unused**: key `["widget", "media-gallery", "unused"]`, query
    `{ unused: "true", sort: "date", order: "desc", limit: "12" }` → `items`. `staleTime` 0, as today. It is no
    longer gated on `seedSlug`.
- Delete:
  - Delete `deleteMutation` (L206-213), which nothing triggers.
  - One mutation calls `rpc.api["media-library"].files.delete.$post({ json: { keys: [key], confirmUsage: null } })`.
  - On settle it invalidates `["widget", "media-gallery"]`.
- The Unused tile's delete button:
  - It is shown only when `canGlobally("media:delete") || canGlobally("media:delete_any")` (`usePermissions` from
    `@/features/shared`). Ownership is decided by the server: a foreign file answers `403 media_delete_forbidden`.
  - Label `t("dashboard.widgets.mediaGallery.delete")`. The `Trash2` icon stays.
  - It opens a `ConfirmDialog` with `confirmVariant="destructive"`:
    - title `t("dashboard.widgets.mediaGallery.deleteConfirm.title", { name })`;
    - description `t("dashboard.widgets.mediaGallery.deleteConfirmDesc")`.
  - One dialog serves the widget: the state holds the file being confirmed, or `null`.
  - The native `confirm()` and the literal `Elimina` are gone.
- Outcomes (toasts from `sonner`, as the design system's #components prescribes):
  - 200 with the key in `deleted` → `toast.success(t("…mediaGallery.deleted", { name }))`;
  - 200 with the key in `failed` → `toast.error(t("…mediaGallery.deleteFailed"))`;
  - `isApiError(error) && error.data?.error === MEDIA_LIBRARY_ERRORS.FILE_IN_USE` →
    `toast.error(t("…mediaGallery.inUse", { name }))`. The file was referenced after the list was read. The widget
    never resends with the usage token: forcing is the library dialog's job (decision above);
  - any other error → `toast.error(t("…mediaGallery.deleteFailed"))`;
  - every outcome refetches the widget's lists (the invalidation on settle).
- Error reading uses `isApiError` from `@/lib/http/api-error` and `MEDIA_LIBRARY_ERRORS` from core. Never import
  `features/media-library/lib/media-error.ts`: that would cross slices.
- Everything else stays as it is: layout, skeleton, `WidgetEmpty` / `WidgetError`, the variant switch, the existing
  `design-ok` gradient comments.

### T7 — Strings (all five locales)

Remove from every locale: `settings.sections.orphans`, and under `settings.storage` the keys `orphans.label`,
`orphans.title`, `file.column`, `type.column`, `size.column`, `select.column`, `pages.label`, `orphansList.label`,
`orphansDesc`, `noOrphans`, `orphanCount`, `pageRange`, `selectOrphan`, `deleteSelected`, `delete.title`, `deleteDesc`,
`deleted` and `deleteFailed`. Keep `settings.activity.orphans`: old activity rows still carry `op: "orphans"`.

Add. Translate es, de and fr in the register of their existing `settings.storage.*`, `mediaLibrary.*` and
`dashboard.widgets.mediaGallery.*` strings. Plural keys follow the existing `_one` / `_other` pattern
(`mediaLibrary.unused.summary_one`).

| Key | en | it |
|-----|----|----|
| `settings.sections.unused` | Unused files | File inutilizzati |
| `settings.storage.unused.title` | Unused files | File inutilizzati |
| `settings.storage.unusedDesc` | Files nothing uses are reviewed and deleted in the media library, with the same checks as every other delete. | I file che niente usa si controllano ed eliminano nella libreria media, con gli stessi controlli di ogni altra eliminazione. |
| `settings.storage.unused.open` | Review unused files | Rivedi i file inutilizzati |
| `mediaLibrary.storage.usage` | {{used}} of {{limit}} free allowance | {{used}} di {{limit}} gratuiti |
| `mediaLibrary.storage.files_one` / `_other` | {{count}} file / {{count}} files | {{count}} file / {{count}} file |
| `mediaLibrary.storage.meter` | Share of the free allowance ({{limit}}) | Quota della soglia gratuita ({{limit}}) |
| `dashboard.widgets.mediaGallery.delete` | Delete | Elimina |
| `dashboard.widgets.mediaGallery.deleteConfirm.title` | Delete {{name}} permanently? | Eliminare {{name}} definitivamente? |
| `dashboard.widgets.mediaGallery.deleteConfirmDesc` | The file is removed from storage and cannot be recovered. | Il file viene rimosso dallo storage e non si può recuperare. |
| `dashboard.widgets.mediaGallery.deleted` | {{name}} deleted | {{name}} eliminato |
| `dashboard.widgets.mediaGallery.inUse` | {{name}} is in use now and was not deleted. | {{name}} ora è in uso e non è stato eliminato. |
| `dashboard.widgets.mediaGallery.deleteFailed` | Could not delete the file. Try again. | Impossibile eliminare il file. Riprova. |

### T8 — Docs

`docs/reference/media-engine.md`:
- L215: replace "The route is superseded … will be retired in a later release." with "It stays for the rich text
  editor's session cleanup and the script SDK's `media.delete`. Use `POST /api/media-library/files/delete` to delete
  a file in use deliberately."
- Move the reference rules (L395-404: the "A file counts as referenced" list, the URL-form paragraph and the purge
  paragraph) into a new `### What counts as a reference` just before `### Where a file is used` (L272). Reword "The
  report is therefore a list of candidates…" to "`unused=true` is therefore a list of candidates to review, and nothing
  is deleted automatically."
- Rewrite `## Storage diagnostics — GET /api/settings/storage`:
  - Requires `view_analytics` at `*`. It returns `{ totalBytes, limitBytes, fileCount }` (JSON example with those
    three keys only) and reads no usage.
  - Keep the `limitBytes` paragraph (L393). Name the library meter and the Storage settings as its readers, drop the
    orphan sentences, and point to `GET /api/media-library/files?unused=true` for unused files.
  - Keep the storage sync sentence (L431).
- Delete `## Reviewed orphan cleanup` (L406-429).

`docs/manage/roles-permissions.md`, the Platform Gates table (L74-87):
- delete the "Media library, unused media" row (L78);
- the "Media delete" row lists `DELETE /api/upload/:key` and `POST /api/media-library/files/delete`;
- the "Media library browse" row adds `GET /files/:key/usage`;
- the "Health, Cloudflare usage, storage resync" row adds `GET /api/settings/storage` (storage meter).

`docs/features/analytics.md`:
- Replace the "Unused Media Detection" bullet (L25) with one sentence: unused files are listed by the media library's
  `Unused` filter (`GET /api/media-library/files?unused=true`, see `reference/media-engine.md`).
- Delete the two endpoint rows (L39-40) and the "Unused Media Scan Example" subsection (L49 to the end of its response
  block).

`docs/features/media-engine.md:L165-167`: the widget reads `GET /api/media-library/files` (`folder=all&sort=date` for
All, `unused=true` for Unused), deletes through `POST /api/media-library/files/delete`, and is currently disabled in
the widget picker.

`docs/reference/internal-content.md:L799-802`:
- L799: "The library's `Unused` filter and every delete path treat it as in use (`409 media_file_in_use`)."
- L801 is outdated since entry 1. It becomes "Sealed (confidential) values are decrypted for the check; a value that
  cannot be decrypted fails the check instead of reporting its file unused."
- L802: "…stays in storage and is listed by the library's `Unused` filter."

`docs/public/images/edge-analytics-pipeline.svg:L98`: the text becomes `• Unused files in the media library`.

### T9 — Tests

Every test follows `_config/testing_conventions.md`: SPDX header, four zones, one act, typed bodies, no `any`, no
timers. Single quotes in `apps/api` and `packages/*`, double quotes in the dashboard. Deleted tests are listed with
the reason the PR states.

**API integration — CREATE `features/media-library/test/integration/media-library-unused-sources.integration.test.ts`.**
- Fixtures move from `settings-storage.integration.test.ts`:
  - the three seeds (L34-69) with their comment, renamed `unused_gallery`, `unused_vault` and `unused_archive`;
  - the `reference*` / `createEntryIn` helpers (L82-114);
  - the harness env with `MEDIA_CDN_URL` and `PRIVACY_MASTER_KEY` (L132-137).
- Use `trackMediaFile` from `@beechcms/testing` instead of the local `trackMedia`.
- `describe('media-library slice — unused sources (real D1)')`. Each test tracks a referenced file plus one
  unreferenced control file, then reads `GET /api/media-library/files?unused=true`. It asserts that only the control
  is listed and that `unused.files` is 1:
  - `it('leaves out a file referenced only by a post draft')`;
  - `it('leaves out an image embedded in a published post rich text body')`;
  - `it("leaves out a user's active avatar")`;
  - `it('leaves out a file referenced only by an entry template')`;
  - `it('leaves out a file referenced only inside a repeater field')`;
  - `it('leaves out a file referenced only by an entry of a soft-deleted seed')`;
  - `it('leaves out a file referenced only in CDN form')`;
  - `it('leaves out a file held only by a confidential file field')`.
- Comment at the top of the file (§6.2 regression guard): these were the storage report's guards (#736). The library's
  unused filter is now the only place that answers "unused", so they live here.

**API integration — CREATE `features/media-library/test/integration/media-library-scan-cache.integration.test.ts`.**
- Copy `countingDatabase` and `CONTENT_SCAN_SQL` with their comment from the deleted
  `settings-storage-scan-cache.integration.test.ts` (L11-32).
- `describe('media-library slice — usage scan cache (real D1)')`:
  - `it('repeated unused listings run one content scan')`: four `GET …/files?unused=true` reads, then `contentScans`
    is 1;
  - `it('refuses to delete a file referenced after the unused listing was cached')`: the cached unused listing names
    the file; an avatar then references it; `POST …/files/delete` with `confirmUsage: null` answers 409
    `media_file_in_use`, and the row and the R2 object remain. Regression-guard comment: deletion scans fresh while
    reads use the 60 s cache.

**API integration — REWRITE `features/settings/test/integration/settings-storage.integration.test.ts`.**
- `describe('settings slice — storage meter (real D1)')`. Harness with `MEDIA_BUCKET`. Baseline: three tracked rows
  and the counter set to 1000.
- `it('answers exactly totalBytes, limitBytes and fileCount from the counter and the tracking table')`: `toEqual`
  `{ totalBytes: 1000, limitBytes: 10 * GB, fileCount: 3 }`, which proves no orphan field remains. Magic-value comment
  on the 10 GB: `R2_FREE_ALLOWANCE_BYTES`.
- `it('answers 200 with the meter even when a confidential value cannot be decrypted')`: copy the arrangement of
  `media-library-usage.integration.test.ts:L303-310` (the other privacy key per client). It proves the route reads no
  usage. Regression-guard comment: the route used to scan, so an unreadable value broke the Settings page.
- `it('ignores a legacy offset query and answers the same meter')`: `?offset=50` gives 200 and the same body.
- `it('the retired orphan delete answers 403 route_not_registered and deletes nothing')`: tracked count and R2 object
  unchanged.
- Delete every other test of the file. Their coverage moved: detection to the unused-sources file, delete checks to
  `media-library-delete.integration.test.ts` (404 untracked, 403 foreign, `delete_any`, 409 in use, invalid body).
  "Finds an older orphan after more than one repository scan batch" guarded a loop that no longer exists.

**API integration — DELETE `settings-storage-scan-cache.integration.test.ts`** (moved, above) **and
`stats-media.integration.test.ts`** (its routes are gone. The library listing's paging and filters are covered by
`media-library-files` and `media-library-usage`).

**API integration — EDIT `features/stats/test/integration/stats-scope-isolation.integration.test.ts`:**
- Delete the two tests at L224 and L235. The global-only gate of the library is covered by
  `media-library-permissions.integration.test.ts:L103`.
- Add `it('the retired media-library and unused-media paths answer 404 to an administrator')`. They now fall through
  to the content routes, and no seed is named `stats`. Assert status 404 and `type: 'content-seed-not-found'` for both
  paths.

**API integration — EDIT `features/upload/test/integration/media-permissions.integration.test.ts`:**
- L71-73: the attempts become `GET /api/media-library/files`, `GET /api/media-library/files?unused=true` and
  `POST /api/media-library/files/delete` with `{ keys: [FILE_KEY], confirmUsage: null }`.
- L87-99: rename to `'lets a media:read@* holder read the library and its unused list but not upload'`, with the same
  two library paths.
- L105 and L152: `GET /api/media-library/files`. The `it()` names say "the media library" already. Behaviour and
  assertions are unchanged.

**API unit — EDIT `middleware/permission.middleware.test.ts`:**
- Delete the two stats rows (L45-46) and the orphan row (L69).
- Add to `describe('resolveRouteRule — media routes')`:
  `it('resolves no rule for the retired orphan delete, so it is refused fail-closed')`, asserting
  `resolveRouteRule('POST', '/api/settings/storage/orphans/delete')` is `null`.

**API unit — EDIT `features/settings/settings.handler.test.ts:L773-785`:**
- Rename to `it('returns the meter facts and never scans usage')`.
- Assert `toEqual({ totalBytes: 3072, limitBytes: 10 * 1024 * 1024 * 1024, fileCount: 5 })`, and that a
  `mediaUsageRepository.scan` mock passed to `buildApp` was not called.
- Type the body instead of `as any` (rule 5.2).

**Dashboard unit — EDIT `features/settings/api/settings.api.test.ts`:**
- `describe("getStorage")` → `it("requests the storage meter with no query")`: URL `/api/settings/storage`, body
  returned unchanged.
- Delete `describe("deleteOrphans")`.

**Dashboard unit — REWRITE `features/settings/components/storage-tab.test.tsx`.** Mock `../hooks/use-settings`
(`useStorageStats`) and `@/features/shared` (`usePermissions`), and render inside `MemoryRouter`:
- `it("links Review unused files to /media-library?unused=true for a media:read holder")`;
- `it("shows no unused files section without media:read")`;
- `it("shows the load error and no sections when the meter cannot be read")`.

**Dashboard unit — EDIT `features/settings/components/storage-tab.structure.test.tsx`.** Same mocks, `stats` reduced
to the three fields, `media:read` granted:
- keep the first two tests (sections follow the bookmarks; no repeated id). The headings become
  `["Storage usage", "Unused files"]`;
- the description-list test expects terms `["Space used", "Files stored"]`;
- keep the allowance and progressbar tests;
- delete the three orphan table and pager tests.

**Dashboard unit — EDIT `features/settings/lib/settings-registry.test.ts`:**
- `it("lists the unused bookmark of Storage only to a global media:read holder")` through `getVisibleSections`.

**Dashboard unit — CREATE `features/media-library/test/unit/media-storage-meter.test.tsx`.** Mock
`../../api/media-library.api` (`fetchStorageUsage`) and wrap in a `QueryClientProvider` with `retry: false`:
- `it("shows the used bytes against the whole-GB allowance and the file count")`: 5 GB of 10 GB with 8 files gives the
  text `5.00 GB of 10 GB free allowance` and `8 files`;
- `it("gives the bar its name and a value clamped to 100 above the allowance")`: 12 GB of 10 GB gives
  `aria-valuenow` 100 and the text `12.00 GB`;
- `it("renders a skeleton while loading and nothing after a failed read")`.

**Dashboard unit — EDIT `features/media-library/test/unit/media-file-display.test.ts`:** add
`it("formats the allowance as whole GB in the viewer's locale")`.

**Dashboard unit — EDIT `pages/media-library.test.tsx`:** stub `MediaStorageMeter` in the existing
`@/features/media-library` mock (L30-36):
- `it("renders the storage meter for a view_analytics holder")`;
- `it("renders no storage meter without view_analytics")`.

**Dashboard unit — REWRITE `features/dashboard/test/unit/media-gallery-widget.test.tsx`.**
- Mock `@/lib/rpc` with `"media-library": { files: { $get, delete: { $post } } }`, plus `@/features/shared`
  (`usePermissions`) and `sonner`.
- Fixtures: `MediaLibraryFile` objects (one image) and an `ApiError` built the way `@/lib/http/api-error` constructs
  it for the 409. No `confirm` stub: the global must not be used.
- Tests:
  - `it("All requests folder=all newest first, twelve at a time, and shows each file by name")`;
  - `it("Unused requests unused=true and needs no seedSlug")`;
  - `it("offers no delete without media:delete or media:delete_any")`;
  - `it("deletes only after confirmation, posting the key with confirmUsage null")`: nothing is posted before the
    confirm click;
  - `it("reports a file that became used without deleting it and refreshes the list")`: a 409 `media_file_in_use`
    gives the `inUse` toast and a second `$get` call;
  - `it("reports a storage failure listed in failed")`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm --filter @beechcms/core run build`
- `npx vitest run src/operations` in `packages/core/`
- `npx vitest run src/test/sdk-parity.test.ts` in `packages/cli/`: green, or failing only on the known
  `entrytemplates.*` ids, with no `settings.*`, `stats.*` or `media.*` id in the failure
- `npx tsc --noEmit` in `apps/api/`
- `npx vitest run src/middleware/permission.middleware.test.ts src/features/settings src/factory.operations-parity.test.ts`
  in `apps/api/` (unit tier)
- `npx vitest run --config vitest.workers.config.ts src/features/settings/test/integration src/features/stats/test/integration src/features/media-library/test/integration src/features/upload/test/integration`
  in `apps/api/`
- `npx tsc -p tsconfig.app.json --noEmit` in `apps/dashboard/`: only the 9 known errors in 6 files
  (`calendar.test.tsx`, `content.api.ts`, `quick-draft-widget.tsx`, `template-values.ts`, `entry-templates.api.ts`,
  `use-entry-templates.test.tsx`). None in `features/settings`, `features/media-library`, `features/dashboard`,
  `pages/media-library*` or `locales`
- `npx vitest run src/features/settings src/features/media-library src/features/dashboard src/pages/media-library.test.tsx src/locales`
  in `apps/dashboard/`
- `node scripts/check-design-tokens.mjs --format agent <each changed .tsx>` from the repo root
- `pnpm lint:design`
- `pnpm lint`
- `pnpm docs:check`
- Grep from the repo root, excluding `docs/Sprints/`, `stages/` and `graphify-out/`, for `storage/orphans`,
  `stats/media-library`, `stats/unused-media`, `storageOrphansDelete`, `unusedMedia`, `orphanTotal` and
  `settings-storage-`: no match. `settings.activity.orphans` and the activity label for `op === "orphans"` are the
  expected survivors.
- `pnpm beech test --diff`: green apart from the known `sdk-parity` gap on `entrytemplates.*`
- `graphify update . --force`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `GET /api/settings/storage` answers exactly `{ totalBytes, limitBytes, fileCount }` under `view_analytics@*`. It
      never calls the usage repository and answers 200 when usage cannot be read.
- [ ] `POST /api/settings/storage/orphans/delete` answers `403 route_not_registered`.
      `GET /api/content/stats/media-library` and `/unused-media` are mounted nowhere: an administrator gets
      `404 content-seed-not-found`.
- [ ] The three permission rows, the three catalog operations and the three SDK methods are gone in the same change.
      `settings.storage` keeps its row with the new summary.
- [ ] `factory.operations-parity.test.ts` and the fail-closed completeness test pass. `SCOPE_GRANT_REQUIREMENTS` and
      `SDK_OMITTED_OPERATIONS` are unchanged.
- [ ] `deleteMediaFiles`, `DELETE /api/upload/:key`, the library routes, migrations and repositories are not in the
      diff.
- [ ] The library page shows the meter to `view_analytics@*` holders only, with used bytes, a whole-GB allowance, the
      file count and a named bar clamped at 100. It refreshes after a library upload or delete, and renders nothing
      when the read fails.
- [ ] Settings → Storage shows Space used, Files stored and the bar. For `media:read@*` holders it adds an "Unused
      files" section whose outline link opens `/media-library?unused=true` and closes the dialog. The orphan table,
      the pager and the delete dialog are gone.
- [ ] The home widget reads `GET /api/media-library/files` (`folder=all&sort=date&order=desc&limit=12` for All,
      `unused=true&sort=date&order=desc&limit=12` for Unused). It deletes only after a `ConfirmDialog`, through
      `POST /api/media-library/files/delete` with `confirmUsage: null`, and reports `media_file_in_use` without
      retrying. No `confirm()` and no hard-coded string remain. It is still in `DISABLED_WIDGET_TYPES`, and
      `MediaGalleryWidgetProps` is unchanged.
- [ ] `MediaStorageMeter`, `fetchStorageUsage`, `StorageUsage` and `formatMediaAllowance` match the plan text verbatim.
- [ ] No slice imports another: the widget does not import `@/features/media-library`, the meter does not import
      `@/features/settings`, and Settings does not import the library.
- [ ] Every new string goes through `t()` and exists in all five locales. The removed keys are gone from all five.
      `locales.test.ts` and `locale-keys.test.ts` are green.
- [ ] Design contract: no new colour or size; the meter uses `bg-signal-strong` on `bg-muted-strong`; the Settings
      action is `outline`, and the library keeps Upload as its only primary button. The token check and
      `pnpm lint:design` are clean.
- [ ] The docs listed in T8 no longer mention the retired routes or their error codes. `docs:check` passes.
- [ ] Moved tests carry their regression-guard comments. Deleted tests are justified in the PR. Every test follows
      `testing_conventions.md` §8.
- [ ] The PR description states the script SDK removals and their replacements, for the release draft.
- [ ] SECTION 5 is green, apart from the known `entrytemplates.*` SDK parity gap and the 9 known dashboard type errors.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Re-enabling `core/media-gallery` or `core/storage`, or polishing the widget beyond T6 (thumbnails through the
  transform preset, a "show all" link, an empty-state redesign). The user stated these widgets are under separate
  review (2026-12-11), and no roadmap entry covers them.
- Changing the widget's config schema or dropping its `seedSlug`: stored layouts and core's default layout carry it.
- An unused count or size in Settings, a link from the library meter to Settings, per-folder sizes.
- Retiring `DELETE /api/upload/:key` or changing `deleteMediaFiles` (decision 2026-12-11).
- The storage counter and its resync route (`POST /api/content/stats/storage/sync`): unchanged, as the brief requires.
- The picker (`MediaPickerDashboard`, ROADMAP entry 9).
- Renaming `settings.activity.orphans` or the activity label of historical `op: "orphans"` rows.
- `packages/mcp/resources/` (regenerated from `docs/` by `bundle-resources.mjs` at build time).
- The stale "Sprint 7" picker mentions in `media-library-browser.tsx` comments.
