# 1. Feature Definition and Core Value

Files in BeechCMS are invisible. An editor can upload a file only from inside a `file` field of an entry, and once uploaded the file exists only as a URL stored in that entry. There is no place to see what has been uploaded, find an old file, reuse it in another entry, rename it, organize it, or know whether it is still used. The `file` field offers exactly two ways in: paste an external URL or upload a new file. Reusing an existing file means copying its URL by hand from another entry.

This hides three real problems that already exist today:

1. **No reuse.** Every use of a logo, a cover or a PDF is a new upload, a new row and new bytes in storage.
2. **No visibility of usage.** The only usage knowledge is a storage report in the Settings dialog that lists files no content references, and the home widgets. Nobody can ask "where is this file used?" before touching it.
3. **Deletion is unsafe in three different ways.** The generic file delete endpoint removes a file without checking whether any entry still points to it. The reviewed orphan cleanup does check, but it lives in a different place with different rules. And when an entry is purged, every file that entry references is deleted from storage, with the only protection being entry templates: a file that the purged entry shares with another entry is destroyed under it. Today sharing is rare because reuse is hard; the moment reuse becomes easy, this becomes data loss.

The **Media Library** is the file explorer that was missing: a first-class page of the dashboard, in the main sidebar, showing every file that BeechCMS stores, organized in folders, searchable, with a reliable "where is this used" answer, and safe bulk management. The same component becomes a **picker** inside the media field of the entry editor, so choosing an existing file is as easy as uploading a new one.

The value is editorial speed (find and reuse instead of re-upload), safety (nothing in use is deleted by accident, anywhere) and storage hygiene (unused files are visible and removable in one place). It also gives AI agents working through MCP the same abilities as a human: find a file, see where it is used, clean up what is unused.

This feature is built almost entirely from parts BeechCMS already has: the presigned upload flow, the media tracking table and storage counters, the content scan that detects references, the image transform used for thumbnails, the deletion ledger, the activity feed, the global-only permission model used by other non-seed surfaces, the OAuth media scopes, the agent operation catalog, the orphan review and its tests, and the design system. The brief assumes these are reused, not rebuilt.

# 2. Domain Boundaries and Business Rules

**Entities involved**
- **Media file:** an object in storage with a tracking row (key, original file name, type, size, uploader, creation time). The key is immutable and is what every URL and every reference contains. Files are served publicly by key; that never changes.
- **Folder:** a virtual container stored in the database only. It has a name and an optional parent folder. Storage keys do not contain folder names. A folder is never a storage prefix.
- **Display name:** an editable label of a file, independent from the original file name and the key. When absent, the original file name is shown.
- **Reference (usage):** the fact that something points to a file. Sources: an entry (live, unpublished draft, or in the trash), an entry template, a user's active profile picture. A reference is always attributable to its source so that "used by" can name it.
- **Actor:** a dashboard user or an MCP agent acting under the OAuth grant of a user. Both are subject to the same permissions.
- **Picker:** the library embedded in a dialog, opened from the media field of the entry editor.
- **Storage meter:** the existing total bytes versus the free allowance of the storage plan.

**Ironclad rules**
1. **Media is its own permission surface, global only.** Media belongs to no seed, and the permission vocabulary already gives every non-seed dashboard surface its own dedicated permissions, evaluated at the global scope only (as analytics, layout and schema management are). The Media Library follows that precedent with a small set of granular permissions, replacing the current borrowing of the content permissions by the media endpoints:
   - **Media read:** see the library and the picker, browse, search, see "used by", copy the URL, download.
   - **Media upload:** add files to the library, from the page and from the picker.
   - **Media organize:** create, rename, move and delete folders; move files; rename a file's display name.
   - **Media delete:** delete files the actor uploaded.
   - **Media delete any:** delete files uploaded by others; it replaces the current coupling of this right to the user-management permission.
   Each permission is independent: the picker needs only read, an uploader-only role is possible, and a cleanup role can hold read plus delete any without upload. Absence of read hides the sidebar entry and the picker; there is no default-visible exception. A user with only seed-scoped grants gets none of these, since they are global only. The existing media read and media write OAuth scopes keep covering the agent side and are mapped to these permissions by the architecture stage; no new scope unless the mapping proves impossible.
2. **Keys never change.** Folders, moving and renaming never alter a key, a stored object or a public URL. Every reference already saved in any entry, template or avatar keeps working after any library operation.
3. **Folders are virtual.** A file is in exactly one folder or at the root. Folder names are 1 to 80 characters, unique among siblings (case-insensitive), nesting is limited to a fixed depth, and the number of folders per instance has a fixed upper bound. A folder cannot be moved into itself or into its own descendants. A folder can be deleted only when it is empty; a non-empty folder is refused with the reason, never emptied implicitly. Files that existed before the feature live at the root.
4. **Rename is a display name only.** 1 to 255 characters. It never touches the key, the original file name or the download name decided by existing behaviour.
5. **One source of truth for "is this file used".** The library, the unused filter, the "used by" lookup, every delete path and every purge path must obtain usage from the same detection, so they can never disagree. Today they do not: the report scans file, richtext and JSON fields plus avatars and templates, while entry purge extracts keys from file, JSON and repeater fields only, and the CDN-URL form is understood by one and not by the other. The architecture stage must unify them.
6. **Deleting a used file is a deliberate act.** A delete of a file that has references is refused by default and reported with the list of its users. The actor may confirm explicitly, with the consequences stated (the entries keep a link that no longer resolves), and only then it proceeds. Template-only usage counts. An unused file deletes after a normal confirmation. The rule is identical for the single delete, the bulk delete, the orphan cleanup in Settings and the agent operations: there is one deletion path with one set of checks.
7. **Entry purges must not destroy shared files.** Single purge, purge from the trash, the retention sweep and the seed purge may delete from storage only the files that no remaining reference uses after the purge. This replaces today's protection that covers templates only. This is part of the feature, not a follow-up: the picker makes shared files normal.
8. **Ownership rule for deletion is kept, expressed in the new permissions.** Media delete lets the actor delete only their own uploads; media delete any lifts that. In a bulk operation any file the actor may not delete refuses the whole selection and names the offending files. Organizing files (move, rename, folders) needs media organize and is not restricted to the uploader.
9. **The Worker never receives file bytes.** Uploads from the library and from the picker use the presigned flow. The direct-upload fallback keeps its current development-only role.
10. **"Used by" respects what the actor may read.** Media read is global but entry read can be seed-scoped, so the two can differ: sources in seeds the actor cannot read are reported as a count, never named. Names of entries are the entry's title as shown elsewhere in the dashboard.
11. **Detection must never under-report.** A false "unused" is data loss; a false "used" is only clutter. Where usage cannot be determined from stored values (for example encrypted fields), the design must capture it at write time or the library must say that the answer may be incomplete for that case. This is a constraint for the architecture stage to resolve.
12. **Public delivery is unchanged.** Serving by key, caching headers, content-type allowlist and image transform are not modified. The library is an administration surface and is never exposed through the public API or the client SDK.
13. **Library lists tracked files only.** Values that point outside BeechCMS (external URLs) or to objects with no tracking row are not library files and are not shown. The operator runbook for untracked bucket objects stays as it is.

# 3. Primary Requirements (User Stories)

* AS A content editor I WANT a Media Library entry in the main sidebar that opens a file explorer over all uploaded files SO THAT I can find any file without opening an entry
* AS A content editor I WANT to browse by folders, with a folder tree and a breadcrumb, and to switch between a grid of thumbnails and a detailed list SO THAT I can work with the view that suits the task
* AS A content editor I WANT to search by name across all folders and filter by type (images, video, audio, documents, other) SO THAT I can find an old upload in seconds
* AS A content editor I WANT to sort by date, name or size SO THAT I can spot the newest or the heaviest files
* AS A content editor I WANT to drag and drop one or many files into the current folder and see the progress of each SO THAT uploading is as direct as in any file manager
* AS A content editor I WANT to create, rename, move and delete empty folders SO THAT I can keep a large library tidy
* AS A content editor I WANT to select several files and move them to a folder in one action SO THAT reorganizing does not take one file at a time
* AS A content editor I WANT to rename a file's display name SO THAT its label is meaningful without breaking any link
* AS A content editor I WANT a detail panel with a preview, type, size, uploader, date, folder, a copy-URL action, a download action and the list of entries and templates that use the file SO THAT I know everything about a file before acting on it
* AS A content editor I WANT to choose an existing file from the library inside a media field of the entry editor, singly or multiply for list fields, and to upload into the library from that same dialog SO THAT I reuse files instead of re-uploading them
* AS A content editor I WANT a warning that lists the using entries and templates when I try to delete a file that is in use SO THAT I never break content by accident
* AS A content editor I WANT to delete several files at once, with one summary of everything that would break SO THAT cleaning up is fast and safe
* AS A site administrator I WANT an "Unused" filter that lists every file nothing references, with their total size, and a bulk delete SO THAT I reclaim storage with confidence
* AS A site administrator I WANT the storage meter (used bytes against the free allowance) visible in the library SO THAT I see how much room is left while I work
* AS A site administrator I WANT purging an entry, emptying the trash, the retention sweep and purging a seed to never delete a file that another entry, a template or an avatar still uses SO THAT sharing files between entries is safe
* AS A site administrator I WANT the orphan review of the Storage settings and the media widgets of the home to use the same library data and the same delete rules SO THAT there is one place and one behaviour for files
* AS AN MCP agent I WANT to list and search files, browse folders, see where a file is used, move and rename files, and delete unused files within my granted scope SO THAT I can do the same file housekeeping a person can
* AS A role administrator I WANT separate media permissions (read, upload, organize, delete, delete any) that I can combine in any role SO THAT I can let an intern browse and pick files, an editor upload and organize, and only a trusted role delete other people's files
* AS A developer integrating BeechCMS I WANT every file URL that exists today to keep working after any library operation SO THAT adopting the library breaks no site

# 4. Secondary Requirements and Logical Constraints

**Listing, search and scale**
- Listing uses cursor pagination with stable ordering for every sort option; ties are broken by key so that no file is skipped or repeated while others are uploaded or deleted.
- Page size is bounded. Usage is computed only for the files on the page being shown, except for the unused filter, which needs the usage of the whole library; that computation reuses the existing short-lived cache of the content scan and its forced-fresh option.
- Search matches display name and original file name, case-insensitive, substring. While a search is active the results span all folders and each result shows its folder path.
- Folder rows show the number of files they directly contain. Per-folder size is not required.
- Files with no display name show the original file name. Existing files appear at the root, unchanged.
- The unused filter and the usage counts must be exact, not sampled. Total counts shown for a filter are exact as for the existing storage report.

**Usage and "used by"**
- Each reference names its source and, for entries, the seed, the entry title, the field and whether the reference is live, in an unpublished draft or in the trash. Entries in the trash count as references because they can be restored.
- A file used only by an entry template is used. A file used only by a user's profile picture is used and is shown as such.
- The same file referenced several times by the same entry is one usage line.
- References inside rich text and inside JSON and repeater fields count, because the existing scan already counts them. The reference detection must also understand the CDN-hosted URL form wherever the media base is configured.
- Encrypted values: today a file stored in a confidential field cannot be seen by the scan. The architecture stage must resolve this (see rule 11) before the library claims a file is unused.

**Deletion**
- Delete of used files: refused by default with the usage list; explicit confirmation proceeds. Between the check and the deletion the usage is re-read fresh; if it changed, the delete reports the new situation instead of proceeding silently.
- Bulk delete is limited to a fixed number of files per request, in line with the existing orphan cleanup. The request is validated as a whole (existence, ownership, usage). Storage deletion is not transactional, so the response reports per file what was deleted and what failed; the storage counter and the tracking rows must stay consistent with what was actually deleted, as the existing delete helper already guarantees.
- Deleting is permanent. There is no trash for media (see out of scope). The confirmation must say so.
- A file deleted while another user is looking at it: the detail panel and any picker selection fail gracefully with "file no longer exists" and refresh the list.
- A file whose deletion from storage fails stays tracked and visible, with the error surfaced, so it can be retried.
- Deleting the uploader's account does not delete their files; the uploader shows as an unknown user.

**Folders and moving**
- Moving a file or a folder is atomic: all of the selection moves or none. Moving to the folder where the file already is is a no-op, not an error.
- Deleting a non-empty folder is refused with the number of files and subfolders it contains. Concurrent creation of a file inside a folder being deleted must not leave a file pointing to a missing folder; the file wins and the delete is refused.
- Two users creating the same folder name at the same time: the second receives the normal uniqueness error.
- Renaming or moving a folder never affects any file key.

**Upload**
- Uploads go to the current folder. Files are rejected by the same rules that exist today (allowlisted content types, size limits, presign then confirm), with the reason shown per file; one rejected file does not block the others.
- A presigned upload that is never confirmed leaves no library entry, as today.
- Upload from the picker adds the file to the library in the current folder of the picker and selects it for the field once confirmed.

**Picker in the entry editor**
- The existing media field keeps its URL and upload paths. "Choose from library" is added next to them; the library component is reused, not duplicated, and is built to be embedded (no page chrome, selection mode single or multiple).
- The picker filters by what the field accepts. A `file` field already declares an accepted kind (image, document or any); the picker shows only compatible files, reusing the same acceptance check the field uses today, and the actor may widen the filter manually only within what the field accepts. The same check applies when a value is saved, so a file that does not fit cannot be forced in through the picker.
- A list field (several files, ordered) keeps its ordering behaviour; the picker only adds items.
- The stored value remains the same URL form the field stores today, so nothing downstream changes.
- Each capability of the picker follows its own permission: without media read there is no "Choose from library"; without media upload the upload zone inside the picker is hidden. The URL path of the field keeps its current rules. Users without the new permissions keep today's behaviour for everything that does not need the library.

**Surfaces that must converge**
- The orphan review in the Storage settings and its cleanup, and the unused-media and media-library statistics behind the home widgets, are replaced by or rebuilt on the library data and the single delete path. Settings keeps the storage meter and points to the library for management. The storage counter and its resynchronization keep working unchanged.
- The statistics that today also list referenced-but-untracked keys with unknown size are not part of the library (rule 13).

**Dashboard**
- New lazily loaded page and route, sidebar entry gated by the permission above, command palette entry through the same navigation source. It follows the design system contract in full (colour roles, tokens, typography, shape, component usage, patterns) and is responsive, keyboard operable and accessible: selection, shortcuts for select all and delete, focus management in dialogs.
- Thumbnails come from the existing image transform; non-image files show a type icon. The detail panel may preview images, video, audio and PDF with native browser capabilities; nothing else is required.
- Grid versus list is a per-viewer preference kept in the browser; it is a convenience, not state.
- All strings in the five existing languages. All empty, loading and error states are designed: empty library, empty folder, no results, upload failure, permission denied, expired session.
- Drag and drop works for files from the desktop; dragging files onto a folder in the tree moves them.

**Observability and agents**
- Every mutation (upload, move, rename, folder create/rename/move/delete, delete, bulk delete) is recorded in the activity log under the media entity, following the existing convention, with bulk actions logged once with a count and not once per file.
- Every new route is registered as an agent operation in the operation catalog with a classification (read, write or destructive) and satisfies the existing parity test between routes and operations. MCP tool definitions and the integration prompt describe the new capabilities. Destructive operations require the same confirmation mechanism the catalog already uses for them.
- The media engine documentation is updated, including its current statement that references outside file fields are not detected, which is outdated.

**Quality**
- Integration tests on the workerd tier against real D1 and R2 cover: listing with every sort, filter and search; pagination stability under concurrent change; the permission matrix (read-only, create-only, update, delete, uploader versus other, seed-scoped user); folder rules (depth, uniqueness, cycles, non-empty delete); move atomicity; delete of a used file refused, then confirmed; usage across live, draft, trashed entries, templates and avatars; every purge path keeping shared files; bulk partial failure consistency of tracking rows and counters.
- Dashboard tests for selection, bulk actions, the in-use warning, the picker and the empty and error states.
- Existing flow tests for presign, confirm, serve and orphan cleanup keep passing or are migrated with an explicit reason.

**Constraints to verify at architecture stage**
- Where the usage source of truth lives (a richer content scan returning the source of each key, or references recorded at write time). It must satisfy rules 5 and 11, serve per-page lookups cheaply and the unused filter exactly, and cover every write path of entries, imports, restores and purges. The choice is the single largest design decision of the feature.
- Core owns the repository contracts for folders, listing and usage; the API owns the database implementation, following the pattern already used for saved views. A feature slice never imports another slice: the purge guard shared by the content, trash, retention and seed slices must live in shared infrastructure, not in one of them.
- Handlers stay thin; no direct database access in handlers; time and identifiers come from the injected clock and id generator.
- The migration adds folders and the display name and folder reference on the tracking table without touching existing rows' keys.
- The permission vocabulary is closed by design: the new permissions need a code change plus a migration that widens the stored-permission constraint. The same migration must backfill existing roles so nobody loses access they have today: a role holding global content read, create, update or delete gets, respectively, media read, upload, organize and delete; the current "owner or user-management administrator" delete rule maps to media delete versus media delete any. The system administrator role receives all of them.
- Everything that enumerates permissions must learn the new ones: the permission matrix of the role editor with its translations, the OAuth scope to permission mapping and role guard, the dashboard gates for the sidebar entry and for the home media widgets, the permission table of the API (the upload, download, delete and statistics routes change their gate), the agent operation catalog and the RBAC documentation. The existing tests of the permission matrix are extended, not bypassed.
- The anti-escalation rule on roles applies unchanged to the new permissions.
- Whether any process that rewrites or rotates stored values (privacy key rotation) interacts with references.
- Existing statistics routes and settings routes that are retired or rebuilt must be removed from the agent operation catalog and the permission table in the same change, so no dead route remains.

# 5. Out of Scope (Discarded during sparring)

- A trash or versioning for deleted media. Deletion is permanent and guarded by usage checks and explicit confirmation.
- Replacing the bytes of a file while keeping its URL. Keys are immutable; replacing means uploading a new file and re-pointing.
- Duplicate detection by content hash.
- Tags, categories, descriptions, alt text and any metadata beyond the display name. Alt text belongs to the field that uses the file, not to the file.
- Image editing (crop, resize, focal point) and any media processing beyond the existing on-the-fly transform.
- Folder level permissions or per-folder sharing; folders are organization, not access control. Media permissions are global and granular by action, never by folder or by file.
- Seed-scoped media permissions: media belongs to no seed, so an editor limited to one seed receives media permissions only through a global grant.
- The same file appearing in several folders (shortcuts).
- Time-limited or signed public share links, and bulk download as an archive.
- Importing from, or reconciling with, untracked objects in the bucket. The orphan sweep and cache purge of existing objects stays an operator runbook.
- Asset versioning, approval workflows and any other digital-asset-management features.
- A per-seed library or per-seed media permissions.
- Exposure through the public API or the client SDK.
- Reading usage from outside BeechCMS (websites that embed a file by URL cannot be known).
- Automatic deletion of anything, including unused files; cleanup is always a reviewed human or agent action.
- Per-folder storage totals and quotas.
- Moving the stored objects when a folder changes (keys never encode folders).
