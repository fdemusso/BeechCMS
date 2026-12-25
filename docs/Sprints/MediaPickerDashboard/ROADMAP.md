# ROADMAP — Media Library

Source brief: `stages/00_ideation/output/feature_brief.md` (a file explorer over every tracked file: folders,
search, "used by", safe single and bulk deletion, a picker in the media field, granular global media permissions,
agent parity). Planned: 2026-12-08. Graph state at planning time: 34 803 nodes, 51 214 edges, 3 296 communities.

The feature crosses boundaries that must merge in order. First, one usage detection that every read, delete and
purge path shares. Then the media permissions that every new route is gated by. Then the folders and listing API,
then the "used by" and single deletion path. Then the library page, its detail and cleanup surfaces, and the
picker. Only the sprint marked **NEXT** has a detailed plan. The others stay roadmap entries until their turn, and
their Task Details will be written against the codebase that exists then.

Rollout invariant across the whole series: until Sprint 5 ships, no dashboard surface changes except the role editor
(Sprint 2). The API sprints add routes with no dashboard consumer, so a half-shipped state is invisible to editors.
The routes the dashboard uses today (`/api/upload/*`, `/api/settings/storage*`, `/api/content/stats/media-library`,
`/api/content/stats/unused-media`) keep their URLs and response shapes until the sprint that migrates their consumers
retires them (Sprint 8 since the second 2026-12-11 re-scope).

---

## 1. `MediaUsageDetection` — **SHIPPED** (`06b5e4e6`; plan archived in `docs/Sprints/MediaUsageDetection/`)

- **Goal:** one usage detection, with the source of every reference, shared by the storage report, the media stats
  and every purge path; purges never delete a file that anything else still uses.
- **Deliverables summary:** core `IMediaUsageRepository` + `MediaReference` / `MediaUsageIndex` (replace
  `IContentScanRepository`); `D1MediaUsageRepository` scanning live and draft tables of active and soft-deleted seeds,
  with confidential values and sealed template values decrypted, repeater columns included, CDN and transform URLs
  understood, and references attributed (entry + fields + live/draft/trash, template, avatar); cached wrapper keyed
  on the seed registry version; shared purge guard `withoutReferencedMedia` replacing `withoutEntryTemplateMedia` in
  the single purge, bulk purge, retention sweep and seed purge; one extractor and one media-bearing branch-type set;
  settings storage report, orphan delete and media stats moved onto the new contract with unchanged responses;
  `listAllStoredValues` removed; media engine reference doc corrected.
- **Depends on:** nothing.

## 2. `MediaPermissions` — **SHIPPED** (`3e35e45b`; plan archived in `docs/Sprints/MediaPermissions/`)

- **Goal:** media is its own global-only permission surface; nobody loses access they have today.
- **Deliverables summary:** five permissions in the closed vocabulary (`media:read`, `media:upload`,
  `media:organize`, `media:delete`, `media:delete_any`), evaluated at the global scope only; migration widening the
  `role_permissions` CHECK and backfilling every role (global `content:read/create/update/delete` →
  `media:read/upload/organize/delete`; roles holding global `manage_users` also get `media:delete_any`; SuperAdmin
  gets all five); the existing media routes re-gated (`/api/upload` presign/confirm/dev upload → `media:upload`,
  download URL → `media:read`, delete → `media:delete` with the handler's owner check lifted by `media:delete_any`
  instead of `manage_users`, orphan delete idem, media stats → `media:read`); `SCOPE_GRANT_REQUIREMENTS` for
  `media:read` / `media:write` remapped (the OAuth scopes stay); anti-escalation unchanged; role editor permission
  matrix + translations in the five locales; dashboard gates of the home media widgets; RBAC docs and catalog
  summaries. The existing permission matrix tests are extended.
- **Depends on:** Sprint 1 (ordered first because it fixes live data loss; no code dependency).

## 3. `MediaFoldersApi` — **SHIPPED** (`ca33c9ba`; plan archived in `docs/Sprints/MediaFoldersApi/`)

- **Goal:** files can be listed, searched, filtered, sorted, renamed and organized in virtual folders through the
  API and MCP, without any key, object or URL changing.
- **Deliverables summary:** migration adding `media_folders` (name 1..80, unique among siblings case-insensitive,
  parent, bounded depth and count) and `media_objects.display_name` / `folder_id` (existing rows at the root,
  keys untouched); core contracts for folders and the library listing (cursor pagination, ties broken by key, every
  sort; search on display name and original file name across folders with folder path; type filter; per-folder
  direct file count); routes for list, folder create/rename/move/delete (empty only, cycle refusal, the file wins a
  concurrent delete), file rename and atomic bulk move; RBAC rows (`media:read`, `media:organize`), catalog entries,
  activity under `media` (bulk logged once with a count), docs.
- **Depends on:** Sprint 2 (route gates).

## 4. `MediaUsageAndDeleteApi` — **SHIPPED** (`0c9b99da`; plan archived in `docs/Sprints/MediaUsageAndDeleteApi/`)

- **Goal:** the API answers "where is this file used" and owns one deletion path with one set of checks.
- **Deliverables summary:** "used by" for one file and usage counts for a listing page from Sprint 1's index,
  with entry titles, field, live/draft/trash, templates and avatars, and sources in seeds the actor cannot read
  reported as a count only; the `unused` listing filter with exact total count and size; one deletion path for
  single and bulk (bounded count, validated as a whole: existence, ownership by `media:delete` / `media:delete_any`,
  usage; refused with the usage list unless confirmed; usage re-read fresh before deleting and reported if it
  changed; per-file outcome with tracking rows and the storage counter consistent); `DELETE /api/upload/:key` and
  the orphan delete delegate to it (their URLs stay until Sprint 8); catalog entries (destructive operations use the
  catalog's confirmation), activity, docs.
- **Depends on:** Sprints 1, 2 and 3.

## 5. `MediaLibraryDashboard` — **SHIPPED** (`83329fd4`; plan archived in `docs/Sprints/MediaLibraryDashboard/`)

- **Goal:** an editor browses, searches, uploads to and organizes the library from a sidebar page.
- **Deliverables summary:** lazily loaded page and route, sidebar entry and command palette entry gated by
  `media:read`; folder tree + breadcrumb; grid (image transform thumbnails, type icons) and list views with the
  per-viewer choice in browser storage; search, type filter and sort; drag-and-drop presigned upload to the current
  folder with per-file progress and per-file refusal; folder create/rename/move/delete; multi-select and move,
  including dragging files onto a tree folder; display-name rename; every empty, loading and error state; i18n in
  the five locales; design system contract in full.
- **Depends on:** Sprint 3.

## 6. `MediaLibraryCleanupDashboard` — **SHIPPED** (`e6de84e8`; plan archived in `docs/Sprints/MediaLibraryCleanupDashboard/`)

- **Goal:** the library is the place to inspect, delete and clean up files.
- **Deliverables summary:**
  - detail panel: preview of image, video and audio, the type icon otherwise; facts; copy link; download; "used by";
  - single and bulk delete with the permanent-deletion confirmation, then the in-use warning and its usage token;
  - the `Unused` filter with exact count and size, and a usage column in the list view;
  - a type filter spans every folder (API fix);
  - `media-src` in the dashboard CSP.
- **Depends on:** Sprints 4 and 5.
- **Re-scoped 2026-12-11.** The storage meter and the convergence of the old surfaces moved to entry 8 (numbered 7
  until the All files entry was inserted the same day). Together with
  them, the plan would have exceeded the 1000-line budget. They also cross other boundaries (API retirements, catalog,
  script SDK, settings and home slices), which are best validated apart from the library UI.

## 7. `MediaLibraryAllFiles` — **SHIPPED** (`92b76983`; plan archived in `docs/Sprints/MediaLibraryAllFiles/`)

- **Goal:** a listing can span every folder, and the library has an "All files" view built on it.
- **Deliverables summary:**
  - `GET /api/media-library/files?folder=all`: core `MEDIA_LIBRARY_ALL_FOLDERS`, `MediaLibraryQuery.allFolders`, one
    D1 condition and the empty-WHERE fallback in `listFiles`; every sort, the cursor, `q`, `type` and `unused` combine
    as today;
  - the `media.list` catalog summary and the reference listing table;
  - the library page's All files view: tree entry above "Library", `/media-library?folder=all`, breadcrumb crumb,
    folder entries hidden, folder paths shown, uploads to the root, no "New folder";
  - the `Unused` empty state's "Show all files" opens All files.
- **Depends on:** Sprint 6.
- **Added 2026-12-11.** Entry 8's open question (the home widget's "All" view needs every folder) was resolved by the
  user in favour of a real cross-folder mode. With the convergence in the same sprint, the plan would have exceeded the
  1000-line budget, and the listing change is best validated apart from the route retirements.

## 8. `MediaStorageConvergence` — **SHIPPED** (`2a8b52cf`; plan archived in `docs/Sprints/MediaStorageConvergence/`)

- **Goal:** Settings and the home use the library's data and delete path. The old storage routes are gone.
- **Deliverables summary:**
  - `GET /api/settings/storage` reduced to the meter facts (`totalBytes`, `limitBytes`, `fileCount`), with no orphan
    scan;
  - the storage meter in the library page, for `view_analytics@*` holders (that route's gate);
  - the Settings storage section keeps the meter and links to `/media-library?unused=true`;
  - the home media widget rebuilt on `/api/media-library/files` (its "All" view on `folder=all&sort=date`, its
    "Unused" view on `unused=true`), deleting through `POST /api/media-library/files/delete` with the in-use refusal
    handled. Its native `confirm()` and hard-coded strings go. It stays in `DISABLED_WIDGET_TYPES`: the rebuild only
    removes its dependency on the retired routes (see the decision of 2026-12-11).
  - `/api/settings/storage/orphans/delete`, `/api/content/stats/media-library` and `/api/content/stats/unused-media`
    removed in one change from the API, the permission table, the operation catalog and the script SDK
    (`settings.storageOrphansDelete`, `stats.mediaLibrary`, `stats.unusedMedia`).
  - Their tests migrated: settings-storage, the scan-cache test, stats-media, stats-scope-isolation,
    media-permissions and the permission matrix.
  - Docs updated: `reference/media-engine.md`, `manage/roles-permissions.md`, `features/analytics.md`,
    `features/media-engine.md` and `reference/internal-content.md`.
  - `DELETE /api/upload/:key` stays.
- **Resolved 2026-12-11:** the widget's "All" view reads `folder=all` (entry 7). The question that was open here
  (cross-folder mode or a different view) went to the user, who chose the complete solution.
- **Depends on:** Sprint 6 (the `unused=true` library URL that Settings and the widget point to) and Sprint 7
  (`folder=all`).

## 9. `MediaPickerDashboard` — **NEXT** (detailed plan: `stages/01_sprint_planning/output/MediaPickerDashboard.md`, 2026-12-12)

- **Goal:** an editor chooses existing files from the library inside the media field of the entry editor.
- **Deliverables summary:** "Choose from library" next to the field's URL and upload paths, gated by `media:read`;
  the library component embedded without page chrome in single or multiple selection; filter by what the field
  accepts (same acceptance check as the field, widenable only within it); upload inside the picker gated by
  `media:upload`, selecting the confirmed file; list fields only append; the stored value keeps today's URL form;
  a file deleted meanwhile fails gracefully; the picker's tree offers All files (`MediaFolderTreeProps.allFiles`,
  Sprint 7).
- **Re-scoped 2026-12-12 (planning):**
  - Two small API additions joined this entry, since the picker is their only consumer:
    - `accept` / `maxBytes` on the listing, which narrow without widening the scope;
    - `POST /api/media-library/files/lookup` (`media.lookup`), which checks that a selection still exists.
  - `MediaEdit` now honours `fileOptions.accept` in previews, uploads and links. Without that, a document picked for a
    document field would render as a broken `<img>`.
- **Depends on:** Sprint 5 (Sprint 7 for the All files entry). This is the last entry of the series.

---

## Decisions recorded at planning time (apply to every sprint)

- **Usage is detected by reading stored values, not recorded at write time** (decided 2026-12-08, Sprint 1).
  - Entries are written by create, update, drafts, publish, import, restore, bulk update, automations, field rotation,
    schema mutations and `runBatch`. A reference table would need every one of those paths plus a backfill, and one
    missed path would under-report, which is data loss.
  - A scan reads the values where they land, so it is correct by construction.
  - Cost: one scan of the media-bearing columns per fresh decision. Reads use a 60 s per-isolate cache.
  - If scale ever demands it, a prefiltered query can replace the full read behind the same contract.
- **The detection covers, and only covers** (Sprint 1):
  - live, draft and trashed entries of active and soft-deleted seeds (soft-deleted seeds are restorable);
  - entry templates, sealed values included;
  - users' profile pictures.
  - It reads `file`, `richtext`, `json` and `repeater` branches (`MEDIA_BEARING_BRANCH_TYPES`).
  - Content revisions are history, not references, the same as the deletion ledger. Counting them would keep every
    replaced file "used" forever.
- **Encrypted values are decrypted for the check; undecryptable means "unknown", never "unused"** (Sprint 1).
  Confidential columns and sealed template values go through `IPrivacyService.decrypt`. Any failure, a missing key
  included, rejects the scan, so no destructive decision proceeds. Restricted (hashed) branches are not read: a hash
  cannot be turned back into a URL, so nothing can reach the file through it.
- **One extractor, one branch-type set** (Sprint 1): `extractMediaKeysFromValue` understands `/api/media/<key>`,
  the CDN form, and stops at `?`, so a transform URL maps to its file. The scan, the purge candidates and the seed
  purge staging all use it with `MEDIA_BEARING_BRANCH_TYPES`. Purges therefore also delete unshared files embedded in
  the purged entry's rich text, which leaked before.
- **A reference names its source** (Sprint 1): one line per entry, with its fields and a state (`trash` if the row
  is trashed, else `live` if the row holds the file, else `draft`); one per template; one per avatar. Sprint 4 adds
  titles and the read-permission filter on top. The index itself is never sent to a client.
- **Purges check usage after the purge and always fresh** (Sprint 1). The purged rows no longer exist, so a file
  shared only among the rows of the same purge is deleted. The retention sweep checks once per run.
- **Field rotation and key rotation do not interact with detection** (Sprint 1): the scan reads values when it runs.
  Entry keys are never rotated (`packages/cli/src/lib/key-model.ts:24`).
- **Media permissions are named `media:read`, `media:upload`, `media:organize`, `media:delete`, `media:delete_any`**
  (proposed 2026-12-08 for Sprint 2; the OAuth scopes `media:read` / `media:write` keep their names).
- **`media:delete_any` stands alone** (decided 2026-12-09, Sprint 2). Delete gates admit `media:delete` or
  `media:delete_any` at `*`; the handler then allows the owner or a `media:delete_any` holder. A cleanup role with
  read plus delete any, without delete, works. Sprint 4's single deletion path keeps this rule.
- **Download needs `media:read` only** (decided 2026-12-09, Sprint 2). The owner check on the download URL is gone:
  every tracked file is already public by key.
- **The import file stage needs `media:upload`** (decided 2026-12-09, Sprint 2). Import files go through the same
  presign route as library uploads, so the import wizard gate follows it. So do the avatar and rich text uploads.
- **`SCOPE_GRANT_REQUIREMENTS` after Sprint 2**: `media:read` → `['media:read']`, `media:write` →
  `['media:delete', 'media:delete_any', 'media:upload']`. Sprint 3 adds `media:organize` to `media:write` when its
  write routes land; the parity test will demand it.
- **Old routes are retired by the sprint that migrates their consumers** (Sprint 8). Sprint 4 routes them through
  the single deletion path first, so there is never a second set of delete checks.
- **The library lives at `/api/media-library/*`** (decided 2026-12-09, Sprint 3). `GET /api/media/:key{.+}` is the
  public serve route, mounted before the protected API (`factory.ts:L259`), so any `GET /api/media/...` would be
  served as a file. Sprints 4 and 6 add their routes under the same prefix, in the slice
  `apps/api/src/features/media-library/`.
- **A file enters a folder at confirm** (Sprint 3). `POST /api/upload/confirm` takes an optional `folderId`. The
  presign is unchanged, and the dev-only multipart `POST /api/upload` stays root-only. Re-confirming a registered
  key never moves it.
- **Folder rules** (Sprint 3): name trimmed 1..80, no `/`, no control characters; unique among siblings,
  case-insensitive for ASCII letters (`COLLATE NOCASE`, as `entry_templates`); depth at most 8 (a root folder has
  depth 1); at most 1000 folders. Rename and move are one `PATCH`. Search is case-insensitive for ASCII letters
  (SQLite `LIKE`).
- **Bulk operations take at most 50 keys** (`MEDIA_BULK_LIMIT`, same as the orphan cleanup). Sprint 4's bulk delete
  reuses the constant.
- **Library errors are `{ error: '<code>' }`** with `media_*` codes (Sprint 3 T4). Sprint 4 adds its codes to the
  same table.
- **Activity:** a file rename is `update`/`media` with `op: 'rename'`; a move is one `bulk_update`/`media` row with
  `op: 'move'` and a count; folders are `create` / `update` / `delete` on `media` with `op: 'folder_*'`. The activity
  feed labels for these ops are dashboard work (Sprint 5).
- **`SCOPE_GRANT_REQUIREMENTS['media:write']` gains `media:organize`** in Sprint 3, as planned above.
- **One deletion path, in shared infrastructure** (decided 2026-12-09, Sprint 4). `deleteMediaFiles` in
  `apps/api/src/shared/storage/media-deletion.ts` checks existence, then ownership, then usage with a fresh scan, and
  only then deletes. Every refusal deletes nothing. The library route `POST /api/media-library/files/delete`,
  `DELETE /api/upload/:key` and the orphan cleanup all call it. Storage deletion reports the outcome of each file
  (`deleteMediaObjects`). `deleteR2Objects` keeps throwing for the purge paths.
- **Deleting a file in use needs a usage token** (Sprint 4). The 409 `media_file_in_use` refusal returns
  `usageToken`, a SHA-256 of the selection's references (kind, ids, state; fields excluded).
  - The confirmation sends it back as `confirmUsage`, and the server re-scans fresh and compares.
  - A different usage means a new 409. A selection that became unused proceeds.
  - There is no server state. Sprint 6's dialog shows the refusal's report and confirms with its token.
- **The old delete route never deletes a file in use** (Sprint 4). `DELETE /api/upload/:key` has no confirmation path.
  The home widget ignores its response until Sprint 8 moves it to the library delete. Rich text cleanup keeps using it.
- **"Used by" visibility** (Sprint 4).
  - Entry and template sources are named only in seeds where the actor holds `content:read`. Other sources count in
    `hiddenCount`.
  - Avatar sources are always listed. The user's name is filled only for that user or a `manage_users@*` holder.
  - Titles follow the backrefs rules (decrypt, localize, mask by visibility).
- **Usage reads are cached, decisions are fresh** (Sprint 4).
  - `usageCount` on every library file, the `unused` filter and `GET /files/:key/usage` use the 60 s cached scan.
  - Deletion always scans fresh.
  - An unavailable scan gives `usageCount: null`, never 0, and a 503 for `unused=true`, usage and delete.
- **`unused=true` spans every folder** (Sprint 4), like search. It combines with `q` and `type`, and returns the exact
  `{ files, bytes }` of the whole filtered set.
- **Media deletion activity** (Sprint 4). One file → `delete`/`media` with `forced`. Several → one `purge`/`media`,
  `entityId: 'bulk'`, `op: 'bulk_delete'`, with a count. Nothing is logged when nothing was deleted.
- **The browser is controlled and chrome-free** (decided 2026-12-09, Sprint 5).
  - `MediaLibraryBrowser` takes `location` (folder, search, type, sort, order) and `onLocationChange` as props, plus
    an optional `onUploadFiles`.
  - The page binds the location to the URL (`/media-library?folder&q&type&sort&order`) and owns the header and the
    upload queue. Sprint 9's picker binds it to local state and adds its selection mode.
  - Sprint 6 adds the detail panel and delete to this same component. Until then, a file's name opens its URL in a
    new tab.
- **Dashboard route `/media-library`** (Sprint 5), matching the API prefix. The sidebar item sits in the Content group,
  gated by `media:read@*` independently of `content:read`. The command palette entry comes from the same menu builder.
- **Library uploads use `uploadMediaFile`** in `lib/upload.ts` (Sprint 5).
  - The PUT goes through XHR for per-file progress, the confirm sends `folderId`, and the result is `{ key, url }`.
  - `uploadFile` stays as it is for the media field, rich text and avatar. Sprint 9 may move the field onto
    `uploadMediaFile`.
  - Failures are classified by stage and status, never by the API's English message.
- **Drag and drop is native HTML5** (Sprint 5). Desktop files dropped on the file area upload into the current folder.
  Library files dragged onto a folder (tree or entry) move there, as the whole selection when the dragged file is
  selected. Moves above `MEDIA_BULK_LIMIT` are refused client-side, never split.
- **Permission denied is a page state, not a redirect** (Sprint 5): the brief lists it as a designed state.
- **Media activity labels** are in `features/settings/lib/activity-presentation.ts` (Sprint 5), for `move`, `rename`,
  `folder_*`, `bulk_delete` and `forced`.
- **A type filter spans every folder** (decided 2026-12-11, Sprint 6), like `q` and `unused=true`.
  - Sprint 5's dashboard already showed type results as "Results from all folders", but the API filtered inside the
    current folder.
  - Sprint 6 fixes the API (`filterConditions`, `listFilesHandler`). An unfiltered listing is still one folder.
- **Delete is confirmed first, then decided by the server** (Sprint 6).
  - The dialog confirms "deleted for good" and sends `confirmUsage: null`.
  - A 409 turns it into the in-use step: the report, the consequence, and "Delete anyway" with the token.
  - The cached `usageCount` never decides anything.
  - Files that failed in storage stay selected for a retry.
  - The `Delete` key only opens the dialog.
- **The location gains `unused`** (Sprint 6). It is bound to `unused=true` in the page URL, which is the link target
  for Settings and the home widget in Sprint 8. Opening a folder clears search, type and `unused`.
- **No uploader names** (Sprint 6). The panel says "You", "Another user" or "Unknown user". Sprint 4 limits other
  users' names to `manage_users@*` holders, and no route sends them for a file.
- **Previews** (Sprint 6): image, video and audio use native elements, and any failure falls back to the type icon.
  - There is no PDF frame: `/api/media/*` answers `X-Frame-Options: DENY`, and public delivery does not change.
  - The `/admin/*` CSP gains `media-src 'self' http: https:` so previews play from a CDN origin.
- **Download is an anchor with `download` on the file URL** (Sprint 6). The download-url route stays for agents. It
  needs S3 credentials and sets no attachment header.
- **"Used by" links** (Sprint 6): a live or draft entry goes to `/content/:slug/:id`, a trashed entry to
  `/content/:slug/trash`, and a template to `/content/:slug/entry-templates/:id`. Avatars are text.
- **`DELETE /api/upload/:key` is kept** (decided 2026-12-11). The rich text session cleanup (`deleteUpload`) and the
  script SDK's `media.delete` use it, and it already runs the single deletion path.
- **The library storage meter reads `GET /api/settings/storage`** (proposed for Sprint 8). It is shown to
  `view_analytics@*` holders (that route's gate) once the route stops scanning orphans.
- **A listing can span every folder** (decided by the user 2026-12-11, Sprint 7).
  - `folder=all` is a reserved value of the listing, like `folder=root`. Folder ids are UUIDs, so it never names a
    folder. The value is case-sensitive.
  - Core exports `MEDIA_LIBRARY_ALL_FOLDERS`. The repository contract carries `allFolders: boolean` and keeps
    `folderId` a real id or null.
  - It combines with every sort, the cursor, `q`, `type` and `unused` exactly as a search does. No response field is
    added.
  - The dashboard binds it to `/media-library?folder=all`, the "All files" tree entry above "Library".
    - That view is not a place: it has no "New folder", and uploads made there go to the root.
    - The `Unused` empty state's "Show all files" opens it.
  - The home widget (Sprint 8) and the picker's tree (Sprint 9) reuse it.
- **The disabled home widgets stay disabled** (stated by the user 2026-12-11).
  - `core/media-gallery` and `core/storage` are in `DISABLED_WIDGET_TYPES` because they are not functional. They
    will be reviewed separately, outside this series.
  - Sprint 8 migrates the media widget off the retired routes so no code depends on them. It does not re-enable the
    widget or polish it beyond that.
- **The library storage meter is a page element** (decided 2026-12-12, Sprint 8).
  - `pages/media-library.tsx` renders `MediaStorageMeter` between the header and the browser, for `view_analytics@*`
    holders only.
  - The browser stays chrome-free, so the picker (Sprint 9) never shows it.
  - Its query key sits under the library prefix, so every library write refreshes it.
  - A failed read renders nothing: the meter is a readout, and Settings reports the error.
- **Settings links, it does not count** (decided 2026-12-12, Sprint 8).
  - The Storage tab keeps Space used, Files stored and the bar.
  - For `media:read@*` holders, an "Unused files" section links to `/media-library?unused=true`.
  - There is no unused count: it would bring back the scan that this sprint removes from `GET /api/settings/storage`.
- **The home widget never forces a delete** (decided 2026-12-12, Sprint 8). It confirms with `ConfirmDialog` and sends
  `confirmUsage: null`. A `409 media_file_in_use` is reported and the list refreshes. Deleting a file in use on
  purpose is done in the library dialog.
- **Retired paths fail as unknown paths** (Sprint 8).
  - `POST /api/settings/storage/orphans/delete` answers `403 route_not_registered`.
  - The two stats paths fall through to `GET /api/content/:slug/:id` and answer `404 content-seed-not-found`.
  - The script SDK loses `settings.storageOrphansDelete`, `stats.mediaLibrary` and `stats.unusedMedia`. Their
    replacements are `media.list` and `media.deleteFiles`, and the release notes must say so.
- **The picker reaches the field through the fields context** (decided 2026-12-12, Sprint 9).
  - `components/` never imports a feature. So `FieldsContextType` gains `components.MediaPicker` and
    `useCanBrowseMedia`.
  - `App.tsx` wires them. The picker is a lazy import of the slice barrel, so the library stays out of the main bundle.
- **A field constraint narrows, it never widens** (Sprint 9).
  - The listing's `accept` (`image` / `document` / `any`, the `FileAccept` vocabulary) and `maxBytes` keep the folder
    scope. `type` still spans every folder.
  - Under the hood, they are `MediaLibraryQuery.acceptType` / `maxSizeBytes`.
- **The picker is the browser in pick mode** (Sprint 9).
  - `MediaLibraryBrowserProps.pick` switches off management (menus, drag, New folder, delete, details, `Unused`).
  - It swaps the selection for one the dialog owns: kept across folders, ordered by pick.
  - The dialog opens on All files, newest first.
- **A selection is looked up before it is written** (Sprint 9). `POST /api/media-library/files/lookup` returns found
  files and `missingKeys`. It never answers 503. Missing files leave the pick with a toast, and the field is not
  changed.
- **The field honours its accepted kind** (Sprint 9).
  - Previews show `<img>` only for image fields or image extensions.
  - Uploads apply `isMimeAccepted(type, accept)` and `maxSize`.
  - Links on non-image fields apply the server's extension rule, with no image probe.
- **Size stays a declared size on save** (Sprint 9). The field keeps storing plain URLs. `maxSize` is enforced by the
  picker's listing and by the upload prechecks.
