# Sprint Plan — MediaPermissions (ROADMAP entry 2)

Feature brief: `stages/00_ideation/output/feature_brief.md` (rule 1, rule 8; §4 "Constraints to verify at architecture
stage": closed vocabulary, backfill, everything that enumerates permissions, anti-escalation).
Roadmap: `stages/01_sprint_planning/output/backlog/ROADMAP.md`, entry 2. Entry 1 (`MediaUsageDetection`) is shipped
(`06b5e4e6`) and archived in `docs/Sprints/MediaUsageDetection/`.

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` (34 855 nodes, 51 223 edges, 3 305 communities) before any query.

**a) God nodes identified via the CLI**

| Node | Source | Degree / reach | Why it matters here |
|------|--------|----------------|---------------------|
| `hasPermission()` | `packages/core/src/rbac/evaluate.ts:L64` | 23 (`graphify explain`) | The one evaluator. Route gate, delete-ownership check, widget gate and import wizard all ask it about a `media:*` permission at `'*'`. No second evaluator is added. |
| `resolveRouteRule()` / `PROTECTED_ROUTES` | `apps/api/src/middleware/permission.middleware.ts:L222`, `L68` | every `/api/*` request; read by `factory.operations-parity.test.ts`, `permission.middleware.test.ts` | Seven media rows change gate. The parity test derives `SCOPE_GRANT_REQUIREMENTS` from them. |
| `resolveCoreWidgetRequirement()` | `packages/core/src/dashboard-layout/widget-requirements.ts:L90` | 11 dependents at depth 2, server layout filter and dashboard registry | `core/media-gallery` moves from `content:read@*` to `media:read@*`. |
| `PERMISSIONS` | `packages/core/src/rbac/permissions.ts:L25` | graph sees 3 test importers; grep finds the exhaustive consumers (see c) | Gains five entries. |

**b) Architectural boundaries affected**

- `@beechcms/core` (pure, zero I/O):
  - `rbac/permissions.ts`: five vocabulary entries + docblock;
  - `oauth/role-guard.ts`: `SCOPE_GRANT_REQUIREMENTS` rows for `media:read` / `media:write`;
  - `dashboard-layout/widget-requirements.ts`: one table row.
- `apps/api`:
  - migration `0052_media_permissions.sql`;
  - `middleware/permission.middleware.ts`: 7 route rows + 1 comment;
  - `features/upload/index.ts`: download-url owner check removed, delete override `manage_users` → `media:delete_any`;
  - `features/settings/settings.handler.ts`: orphan delete override `manage_users` → `media:delete_any`;
  - tests in `middleware/`, `features/upload/test/integration/`, `features/settings/test/integration/`,
    `shared/db/repositories/`, `test/flow/`.
- `apps/dashboard`:
  - `features/rbac/components/permission-metadata.ts`, `permission-groups.ts`, `role-form-dialog.tsx` (label only);
  - `features/content-transfer/components/import-wizard-dialog.tsx` (gate only);
  - `locales/{en,it,fr,es,de}.json`;
  - tests in `features/rbac/components/`, `features/content-transfer/test/unit/`.
- `docs/`: `manage/roles-permissions.md`, `reference/media-engine.md`, `features/analytics.md`, `start/first-project.md`.
  `packages/mcp/resources/` is bundled from `docs/` by `packages/mcp/scripts/bundle-resources.mjs`; never edit it.

**c) `graphify affected` impact analysis**

```
graphify affected "rbac_permissions_permissions" --depth 2
- dashboard-layout.test.ts, role-guard.test.ts, permissions.test.ts [imports]
  → graph misses the exhaustive consumers. grep finds them:
      apps/dashboard/src/features/rbac/components/permission-metadata.ts:L15  Record<Permission, …>  (type error until filled)
      apps/dashboard/src/features/rbac/components/permission-groups.ts         every permission must sit in a group
      apps/api/src/features/rbac/rbac.schema.ts:L6  z.enum(PERMISSIONS)       (accepts media:* automatically)
      apps/dashboard/src/test/me-payload.ts         FULL_AUTHORITY = [...PERMISSIONS]  (widens automatically)
      packages/core/src/rbac/permissions.test.ts:L8-21                         asserts 9 entries
      apps/api/src/shared/db/repositories/d1-role.repository.test.ts:L100-140  SuperAdmin has 9
      apps/api/test/flow/flow-rbac-upgrade.test.ts:L66-68                      SuperAdmin + LegacyEditor lists after migrations
      apps/api/test/flow/flow-rbac-projections.test.ts:L157                    SuperAdmin `/me` global list

graphify affected "SCOPE_GRANT_REQUIREMENTS" --depth 2
- No affected nodes found.
  → graph miss: `PermissionRoleGuard.arbitrate` reads it (role-guard.ts:L93), bound in production by
    repository.middleware.ts; factory.operations-parity.test.ts:L80 re-derives it from PROTECTED_ROUTES.
    The OAuth test whose expected grant changes: flow-oauth-resource-server.test.ts:L305-308
    (a seed-scoped `content:read` owner no longer receives `media:read`).

graphify affected "PermissionRoleGuard" --depth 2
- role-guard.test.ts [imports]   → L48-57 asserts a seed-scoped reader gets media:read; flips.

graphify affected "resolveRouteRule()" --depth 2
- factory.operations-parity.test.ts, permission.middleware.test.ts [imports]
  → permission.middleware.test.ts:L45-46 pins the two media stats rows to content:read.

graphify affected "resolveCoreWidgetRequirement()" --depth 2
- widgetRequirementOf() / isWidgetDefinitionUsable() (dashboard widget-registry.ts:L58/L64), dashboard-layout.ts,
  isWidgetLockedFor(), builder-pane.tsx, use-dashboard-layout.ts, widget-requirements.test.ts, widget-registry.test.ts,
  dashboard-layout-audience(.test).ts, dashboard-layout-editing.test.ts
  → only widget-requirements.test.ts:L136/L144 names the media-gallery requirement. The layout tests use either
    FULL_AUTHORITY (built from PERMISSIONS, gains media:read) or a posts-only reader (never saw the gallery), so they
    keep passing unchanged.

graphify affected "PERMISSION_GROUPS" --depth 2
- role-form-dialog.tsx, roles-section.tsx, role-form-dialog.test.tsx, dialogs.structure.test.tsx
  → role-form-dialog.test.tsx:L44,L81 and dialogs.structure.test.tsx:L57,L60 query `checkbox { name: "read" | "create" }`
    on the whole screen. With a Media group also labelled "read", those queries become ambiguous (T8).

graphify affected "ImportWizardDialog()" --depth 1
- ContentListModals.tsx [imports]; content-transfer/index.ts [re_exports]
  → props and export unchanged; only the internal gate moves.
```

`graphify path "uploadRoutes" "settingsApp"`: 2 hops through `factory.ts`, the composition root. The upload and
settings slices do not import each other, and the duplicated owner-or-override rule stays duplicated until Sprint 4
replaces both with one deletion path.

Tests that seed a custom role with `content:*` and then call a media route, so their arrangement must change
(grep `role_permissions` × media routes): `test/flow/flow-media-assets.test.ts:L45-52` and
`features/settings/test/integration/settings-storage.integration.test.ts:L394-404`. The canonical harness grants
SuperAdmin only to `admin` (`packages/testing/src/seeds/canonical.data.ts:L29`), and SuperAdmin gains the five
permissions from the migration, so every other admin-driven media test keeps passing.

### VETO Audit

- **Botanical invariant.**
  - The only SQL is the `role_permissions` rebuild and backfill in the migration: a system table with no engine
    representation.
  - No `content_*` table, Branch ID, `apiToDb` or `dbToApi` path is touched.
  - **PASS.**
- **VSA.**
  - Authorization stays in the shared `permissionMiddleware` (route gate) and in each slice's own handler check
    (ownership), exactly where it is today.
  - The dashboard gates go through the shared `usePermissions` → core `hasPermission` path.
  - No new import between `apps/api/src/features/*` or `apps/dashboard/src/features/*`.
  - **PASS.**
- **Cloudflare purity.** One numbered migration, a copy of `0040_manage_seeds_permission.sql` widened by five values,
  plus idempotent `INSERT OR IGNORE … SELECT` backfills. **PASS.**
- **YAGNI cuts applied before drafting:**
  1. **No new route-requirement kind.** `perm(…, 'global')` and `anyGlobal(…)` already express "global only".
  2. **No refusal of seed-scoped `media:*` assignments.** Every gate checks `'*'`, so a seed-scoped grant confers
     nothing. Same decision as `manage_layout` and `manage_seeds`.
  3. **No shared "may delete this file" helper.** The two handlers each change one token. Sprint 4 deletes both
     checks in favour of one deletion path; a helper now would be rewritten then.
  4. **No gating of the delete buttons inside the media gallery widget.** The server refuses; Sprint 6 rebuilds the
     widget on library data.
  5. **No change to `PermissionRoleGuard` logic.** It already counts a permission held at any scope. A seed-scoped
     `media:*` holder can be granted the OAuth scope but is refused at runtime, same as `manage_seeds` today.
- **Decisions this plan takes (recorded in the ROADMAP):**
  1. **`media:delete_any` stands alone.** The delete gates are `anyGlobal('media:delete', 'media:delete_any')`, so a
     cleanup role holding read plus delete any, without delete, works (brief rule 1: "each permission is
     independent").
  2. **Download needs `media:read` only.** The handler's owner-or-admin check on `GET /api/upload/download-url/:key`
     is removed. Brief rule 1 puts download under media read, and every tracked file is already served publicly by
     key (`serveMediaHandler`, `upload/index.ts:L353`), so the check protected nothing.
  3. **The import file stage needs `media:upload`.** `POST /api/upload/presign` serves both library uploads and
     `purpose: "import"` (`transfer.api.ts:L111-130`). One route, one gate: the import wizard gate moves from
     `content:create@*` to `media:upload@*`. The backfill gives `media:upload` to every role with `content:create`,
     so no importer loses access.
- **Single source of truth.** Each `media:*` permission is evaluated only by core `hasPermission` at `'*'`. Nothing
  reads `content:*` or `manage_users` for media any more, except the activity feed's unscoped rows
  (`stats.handler.ts:L82`), which are activity, not media (Out of Scope).

No violation remains. HANDOFF → executor.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Every library route of Sprints 3–7 needs a gate, and the brief forbids borrowing the content permissions for it
(rule 1). Today media borrows them:
- upload and presign need `content:create@*`;
- download URL and the two media stats need `content:read@*`;
- delete and orphan delete need `content:delete@*`, plus `manage_users@*` to delete someone else's file.

This sprint makes media its own global-only permission surface:
- five permissions in the closed vocabulary;
- a migration that widens the CHECK and backfills every role, so nobody loses access;
- the existing media routes re-gated;
- the OAuth scope mapping, the role editor, the home media widget gate and the import wizard gate follow.

Sprint 3 then adds routes that simply name `media:read` / `media:organize`.

VSA and Botanical Engine: the permissions are core vocabulary entries evaluated by core `hasPermission`. Enforcement
stays in the shared API middleware and in each slice's existing ownership check. No slice gains an import, and no
seed storage is touched.

Rollout: until Sprint 5 the only visible dashboard change is the Media group in the role editor and the reworded
import warning. Existing users keep the exact media access they had, because the backfill mirrors the old gates.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Middleware order on `apiProtected`** (`apps/api/src/factory.ts`): `authMiddleware({ acceptOAuth: true })` →
`oauthScopeMiddleware()` → `permissionMiddleware()` → `apiProtected.route('/', protectedRoutes)`. For an OAuth token
the permission gate evaluates the resource owner's effective permissions exactly as for a JWT.

**Route table** (`permission.middleware.ts`)
- Requirement kinds (`L36-40`): `permission` (global or `capture1`), `permission-any-scope`, `permission-any-global`,
  `authenticated`. A refusal is `403 { error: 'forbidden', error_description }`.
- Media rows today:

| Line | Method | Pattern | Requirement today |
|------|--------|---------|-------------------|
| L86 | GET | `/api/settings/storage` | `view_analytics@*` (stays) |
| L88 | POST | `/api/settings/storage/orphans/delete` | `content:delete@*` |
| L130 | GET | `/api/content/stats/media-library` | `content:read@*` |
| L131 | GET | `/api/content/stats/unused-media` | `content:read@*` |
| L137 | POST | `/api/content/stats/storage/sync` | `view_analytics@*` (stays) |
| L192 | POST | `/api/upload(/(presign\|confirm))?` | `content:create@*` |
| L193 | GET | `/api/upload/download-url/.+` | `content:read@*` |
| L194 | DELETE | `/api/upload/.+` | `content:delete@*` |

**Handler checks**
- `GET /upload/download-url/:key` (`upload/index.ts:L308-313`): owner or `manage_users@*`, else `403 { error: 'Forbidden' }`.
- `DELETE /upload/:key` (`upload/index.ts:L340-345`): same rule, same body.
- `POST /settings/storage/orphans/delete` (`settings.handler.ts:L467-473`): same rule over the whole selection,
  `403 { type: 'settings-storage-orphan-forbidden', keys }`.

**Vocabulary and storage**
- `PERMISSIONS` has 9 entries, `manage_seeds` last (`permissions.ts:L25-35`).
- `role_permissions(role_id, permission)` carries no scope. Scope lives on `user_role_assignments`. The CHECK was last
  rebuilt by `0040_manage_seeds_permission.sql` (9 values). The latest migration is `0051_entry_templates.sql`.
- Migrations are discovered by directory (wrangler, the workers pool, `D1TestDatabase`); there is no list to edit.
- Anti-escalation is vocabulary-agnostic: `canGrant` (`evaluate.ts`), `permissionsHeldAnywhere` bound on role
  create/update (`features/rbac/guards.ts`), disabled checkboxes in the role editor (`role-form-dialog.tsx:L62,L153`).

**OAuth.** `SCOPE_GRANT_REQUIREMENTS` (`role-guard.ts:L57-74`): `'media:read': ['content:read']`,
`'media:write': ['content:create', 'content:delete']`. `factory.operations-parity.test.ts:L80-107` folds the RBAC rule of
every agent operation per scope and requires the declared table to equal it. Media operations
(`packages/core/src/operations/catalog.ts`): `stats.mediaLibrary`, `stats.unusedMedia`, `media.downloadUrl` →
`media:read`; `media.upload`, `media.presign`, `media.confirm`, `media.delete`, `settings.storageOrphansDelete` →
`media:write`. Catalog entries do not change.

**Dashboard**
- Role editor: `PERMISSION_GROUPS` has Content and System (`permission-groups.ts`). The dialog renders each group as
  a `<fieldset>` with a legend, in a `grid grid-cols-2` (`role-form-dialog.tsx:L145-181`). Each checkbox's label is
  `permission.replace(/^content:/, "").replace(/_/g, " ")` (`L168`). `PERMISSION_METADATA` is a
  `Record<Permission, PermissionMeta>` of icon + translation key, used by `permission-badge.tsx`.
- Translations: `rbac.roles.groupContent` / `groupSystem` and `rbac.permissions.*` in the five locales
  (`en.json:L2772-2773`, `L2814-2824`).
- Home widgets: `core/media-gallery` requires `content:read@*` (`widget-requirements.ts:L64`); it calls
  `stats/media-library`, `stats/unused-media` and `DELETE /api/upload/:key`. `core/storage` requires `view_analytics@*`
  and stays.
- Import wizard: `canUpload = canGlobally("content:create")` (`import-wizard-dialog.tsx:L62`) disables the start
  button and shows `transfer.import.presignPermissionWarning` (`L156-158`), whose copy names "content-create" in all
  five locales.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Created:
- `apps/api/migrations/0052_media_permissions.sql`
- `apps/api/src/features/upload/test/integration/media-permissions.integration.test.ts`
- `apps/dashboard/src/features/content-transfer/test/unit/import-wizard-dialog.test.tsx`

Modified (production):
- `packages/core/src/rbac/permissions.ts`
- `packages/core/src/oauth/role-guard.ts`
- `packages/core/src/dashboard-layout/widget-requirements.ts`
- `apps/api/src/middleware/permission.middleware.ts`
- `apps/api/src/features/upload/index.ts`
- `apps/api/src/features/settings/settings.handler.ts`
- `apps/dashboard/src/features/rbac/components/permission-metadata.ts`
- `apps/dashboard/src/features/rbac/components/permission-groups.ts`
- `apps/dashboard/src/features/rbac/components/role-form-dialog.tsx`
- `apps/dashboard/src/features/content-transfer/components/import-wizard-dialog.tsx`
- `apps/dashboard/src/locales/{en,it,fr,es,de}.json`

Modified (tests):
- `packages/core/src/rbac/permissions.test.ts`
- `packages/core/src/oauth/role-guard.test.ts`
- `packages/core/src/dashboard-layout/widget-requirements.test.ts`
- `apps/api/src/middleware/permission.middleware.test.ts`
- `apps/api/src/shared/db/repositories/d1-role.repository.test.ts`
- `apps/api/src/features/settings/test/integration/settings-storage.integration.test.ts`
- `apps/api/test/flow/flow-media-assets.test.ts`
- `apps/api/test/flow/flow-rbac-upgrade.test.ts`
- `apps/api/test/flow/flow-rbac-projections.test.ts`
- `apps/api/test/flow/flow-oauth-resource-server.test.ts`
- `apps/dashboard/src/features/rbac/components/role-form-dialog.test.tsx`
- `apps/dashboard/src/features/rbac/components/dialogs.structure.test.tsx`

Modified (docs): `docs/manage/roles-permissions.md`, `docs/reference/media-engine.md`, `docs/features/analytics.md`,
`docs/start/first-project.md`.

No new route, no new catalog entry, no new error code, no new component.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1 — Vocabulary (core)

`packages/core/src/rbac/permissions.ts`: append five entries after `'manage_seeds'`, in this order:

```ts
  'media:read',
  'media:upload',
  'media:organize',
  'media:delete',
  'media:delete_any',
```

Add one docblock paragraph after the `manage_layout` one, stating:
- media is its own surface, evaluated at the global scope only, so a seed-scoped grant confers nothing;
- `media:read` covers browse, picker, "used by", copy URL and download;
- `media:upload` adds files; `media:organize` handles folders, moves and display names;
- `media:delete` deletes the actor's own uploads; `media:delete_any` deletes anyone's, on its own as well;
- each is independent of the others and of `content:*`.

### T2 — Migration `0052_media_permissions.sql`

Copy `apps/api/migrations/0040_manage_seeds_permission.sql` (table-copy rebuild). The header comment says it adds the
five media permissions, why the table is rebuilt (same two lines as 0040), and that the backfill mirrors the gates
the media routes had before (brief §4). The CHECK list, verbatim:

```sql
    permission TEXT NOT NULL CHECK (permission IN (
                   'content:read',
                   'content:create',
                   'content:update',
                   'content:delete',
                   'manage_users',
                   'manage_roles',
                   'view_analytics',
                   'manage_layout',
                   'manage_seeds',
                   'media:read',
                   'media:upload',
                   'media:organize',
                   'media:delete',
                   'media:delete_any'
               )),
```

After the rename, the backfill. One `INSERT OR IGNORE` per statement, no compound SELECT (`0032:L107-109` explains the
D1 limit):

```sql
INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:read' FROM role_permissions WHERE permission = 'content:read';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:upload' FROM role_permissions WHERE permission = 'content:create';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:organize' FROM role_permissions WHERE permission = 'content:update';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:delete' FROM role_permissions WHERE permission = 'content:delete';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:delete_any' FROM role_permissions WHERE permission = 'manage_users';
```

Then five `INSERT OR IGNORE … SELECT r.id, '<perm>' FROM roles r WHERE r.name = 'SuperAdmin'`, one per media
permission (copy `0040:L30-31`). They are redundant with the backfill on a stock database, and they make "SuperAdmin
holds everything" independent of what its row held before.

Rules:
- The backfill is per role, not per assignment, because permissions live on roles. A role assigned only at a seed
  scope gains `media:*` that confers nothing there, so nobody gains access. A role assigned at `'*'` keeps exactly the
  media access the old global gates gave it.
- `media:delete_any` comes from `manage_users`, the permission that lifted the owner check before.
- `media:organize` gates no route until Sprint 3. It is backfilled now so Sprint 3 ships with no second migration.
- Re-running the file is harmless: the rebuild copies rows and every insert ignores duplicates.

### T3 — Route gates (`apps/api/src/middleware/permission.middleware.ts`)

Replace these rows. Patterns and order are unchanged:

```ts
  // Owner, or a holder of media:delete_any at the global scope; the handler makes that decision.
  { method: 'POST',   pattern: /^\/api\/settings\/storage\/orphans\/delete$/, requirement: anyGlobal('media:delete', 'media:delete_any') },
  // Media belongs to no seed: media:read at the global scope only.
  { method: 'GET',    pattern: /^\/api\/content\/stats\/media-library$/,   requirement: perm('media:read', 'global') },
  { method: 'GET',    pattern: /^\/api\/content\/stats\/unused-media$/,    requirement: perm('media:read', 'global') },
  { method: 'POST',   pattern: /^\/api\/upload(\/(presign|confirm))?$/,    requirement: perm('media:upload', 'global') },
  { method: 'GET',    pattern: /^\/api\/upload\/download-url\/.+$/,        requirement: perm('media:read',   'global') },
  { method: 'DELETE', pattern: /^\/api\/upload\/.+$/,                      requirement: anyGlobal('media:delete', 'media:delete_any') },
```

- The comment above the orphan row (`L87`) and above the stats rows (`L129`) are rewritten as shown.
- Rename the section header at `L182` to `automations, search: global scope` and add `// --- media: global scope only`
  above the three upload rows.
- `GET /api/settings/storage` and `POST /api/content/stats/storage/sync` stay on `view_analytics`: they are the
  storage meter, not media management (Sprint 6 decides their future).

### T4 — Handler checks (`apps/api`)

- `features/upload/index.ts`, `GET /upload/download-url/:key`: delete the owner/override block (`L308-313`) and its
  comment. The handler still answers 404 for an untracked key (`L303-306`) and for a missing object (`L315-316`).
  Rewrite the doc line at `L290` to "Presigned read URL for a tracked file. `media:read@*` (route gate) is the whole
  decision."
- `features/upload/index.ts`, `DELETE /upload/:key` (`L340-345`): `'manage_users'` → `'media:delete_any'`; the comment
  becomes "owner (uploaded_by) or a holder of `media:delete_any@*`". The route gate guarantees the caller holds
  `media:delete` or `media:delete_any`, so "owner or delete_any" is the full rule.
- `features/settings/settings.handler.ts`, orphan delete (`L467-470`): same replacement. Rename the local
  `isGlobalAdministrator` → `canDeleteAnyMedia`. Comment: "Same owner-or-`media:delete_any@*` rule as
  DELETE /api/upload/:key." Response shapes, codes and order of checks are unchanged.
- If `GLOBAL_SCOPE` / `hasPermission` / `resolveEffectivePermissions` become unused in `upload/index.ts`, they are not:
  the delete handler still uses all three.

### T5 — OAuth scope mapping (`packages/core/src/oauth/role-guard.ts`)

```ts
  'media:read': ['media:read'],
  'media:write': ['media:delete', 'media:delete_any', 'media:upload'],
```

The values are what the parity test folds from T3: `media:write` covers upload/presign/confirm (`media:upload`) and
the two deletes (`anyGlobal` contributes both of its permissions). The OAuth scope names do not change.

### T6 — Home media widget gate (`packages/core/src/dashboard-layout/widget-requirements.ts`)

`['core/media-gallery', globalPermission('media:read')]` at `L64`. The server layout filter and the dashboard registry
both read this table, so no dashboard code changes for the widget.

### T7 — Import wizard gate (`apps/dashboard`)

- `import-wizard-dialog.tsx:L62`: `canGlobally("media:upload")`. Reason: the wizard stages the file through
  `POST /api/upload/presign`, now gated on `media:upload@*`.
- `transfer.import.presignPermissionWarning` in the five locales: say that uploading an import file needs the global
  "Upload media" permission. Name it with the same words as the role editor label (T8), translated.

### T8 — Role editor (`apps/dashboard/src/features/rbac/components/`)

- `permission-groups.ts`: insert a group between Content and System:

```ts
  {
    id: "media",
    titleKey: "rbac.roles.groupMedia",
    defaultTitle: "Media",
    permissions: [
      "media:read",
      "media:upload",
      "media:organize",
      "media:delete",
      "media:delete_any",
    ] as const,
  },
```

- `permission-metadata.ts`: five rows, icons from `@/components/icons` (all exported by `reicon-react`):

| Permission | icon | translationKey | defaultLabel |
|------------|------|----------------|--------------|
| `media:read` | `Images` | `rbac.permissions.media:read` | `Read media` |
| `media:upload` | `Upload` | `rbac.permissions.media:upload` | `Upload media` |
| `media:organize` | `FolderMove` | `rbac.permissions.media:organize` | `Organize media` |
| `media:delete` | `GalleryRemove` | `rbac.permissions.media:delete` | `Delete own media` |
| `media:delete_any` | `Trash` | `rbac.permissions.media:delete_any` | `Delete any media` |

- `role-form-dialog.tsx:L168`: strip both group prefixes, `permission.replace(/^(content|media):/, "")`, then the
  existing `_` → space. The Media group reads "read, upload, organize, delete, delete any" under its legend, the same
  way Content reads today. No other markup changes. The third group wraps to a second row of the existing 2-column
  grid. No new token, colour, size or button (design system #rules 1, 2, 10; rule 11 for icons).
- Locales, all five: `rbac.roles.groupMedia` and the five `rbac.permissions.media:*` labels, placed next to the
  existing keys. English as in the table. Italian: `Media`, `Leggi media`, `Carica media`, `Organizza media`,
  `Elimina i propri media`, `Elimina qualsiasi media`. French, Spanish, German: the same meaning in the register of
  the neighbouring keys.

### T9 — Docs

- `docs/manage/roles-permissions.md`:
  - vocabulary table (`L19-29`): five rows, each "Global scope only";
  - "Global-only permissions" (`L35`): list the five media permissions;
  - "One surface, one permission" (`L43`): media follows it;
  - Platform Gates table: rows `L69` and `L72` rewritten to the new gates, and a sentence that
    `media:delete_any` alone is enough to delete anyone's file;
  - role form paragraph (`L247`): three groups, Media listed;
  - a short "Upgrading" note: the migration gives each role the media permission matching the content permission it
    holds (read → read, create → upload, update → organize, delete → delete, `manage_users` → delete any).
- `docs/reference/media-engine.md` `L126`, `L204`, `L246`, `L257`: the new gates and the owner-or-`media:delete_any`
  rule; download needs only `media:read`.
- `docs/features/analytics.md` `L39-40`: `media:read` at `*`.
- `docs/start/first-project.md` `L137`: three groups, Media listed.
- Do not touch `docs/api/**` (generated) or `packages/mcp/resources/**` (bundled from `docs/`).

### T10 — Tests

Quote style: single quotes in `apps/api` and `packages/*`, double in `apps/dashboard`. Every new `it()` follows
`_config/testing_conventions.md` (four zones, status first, persisted state asserted on writes).

**New — integration tier (workerd, real D1 + R2):**
`apps/api/src/features/upload/test/integration/media-permissions.integration.test.ts`
- Harness built like `upload-proxy-gate.integration.test.ts:L19-28` with `ENV: 'development'` (the multipart fallback
  must be open). `beforeEach` clears `media_objects` and custom roles (`settings-storage.integration.test.ts:L130-131`).
- A local helper `grantGlobally(user, permissions, scope = '*')` inserts a role, its permissions and an assignment by
  SQL, the way `settings-storage.integration.test.ts:L396-402` does (Rule 3.8 allows SQL for `roles`). Users are
  `CANONICAL_USERS.editor` / `admin`; files are tracked by SQL with `uploaded_by` set, as `trackMedia` does in that
  file.
- `describe('upload slice — media permissions (real D1 + R2)')`:
  - `it` a holder of every content permission at the global scope but no media permission gets 403 forbidden from
    upload, download URL, delete, both media stats and orphan delete, and the tracked file stays. Matrix over the seven
    routes (Rule 1.6).
  - `it` a `media:read@*` holder reads the media library and the unused list (200) and is refused an upload (403,
    no row).
  - `it` a `media:upload@*` holder uploads through `POST /api/upload` (200, row tracked with `uploaded_by` = caller)
    and is refused the media library (403).
  - `it` a `media:delete@*` holder deletes their own upload (200, row and object gone).
  - `it` a `media:delete@*` holder is refused another user's file (403) and the row and object stay.
  - `it` a holder of only `media:delete_any@*` deletes a file another user uploaded (200, row gone).
  - `it` `media:read` granted on the seed `posts` only is refused the media library (403): media is global only.
    The comment explains that the scope must exist in the D1 `seeds` table (the canonical harness provisions it).
  - Comment at file top (Rule 6.2.3): the 200 path of the download URL needs S3 credentials and is covered in the
    forks tier by `test/flow/flow-media-assets.test.ts`.

**New — dashboard unit:** `apps/dashboard/src/features/content-transfer/test/unit/import-wizard-dialog.test.tsx`
- Mock `@/features/shared` `usePermissions` the way `rbac/components/dialogs.structure.test.tsx:L16-24` does, with a
  `canGlobally` stub.
- `it` shows the upload-permission warning to a caller without `media:upload` at the global scope.
- `it` shows no warning to a caller holding `media:upload` at the global scope.

**Modified — core unit:**
- `permissions.test.ts`: 14 entries, `media:delete_any` last; the test name says "fourteen".
- `role-guard.test.ts`:
  - `L48-57`: the seed-scoped `content:read` holder now gets `automations:read` only. `media:read` and
    `content:delete` are denied.
  - Add `it` a holder of `media:read` at the global scope is granted `media:read` and denied `media:write`.
  - Add `it` a holder of only `media:delete_any` at the global scope is granted `media:write`.
- `widget-requirements.test.ts:L136,L144`: `core/media-gallery` resolves to `global-permission` `media:read`
  (rename the local `readGlobally` → `mediaRead`).

**Modified — API unit / forks:**
- `permission.middleware.test.ts`:
  - `L45-46`: `media:read` at `global`;
  - add `describe('resolveRouteRule — media routes')`: one table `it` that the dev upload, presign and confirm resolve
    to `media:upload@global`, the download URL to `media:read@global`, and the delete and orphan delete to
    `permission-any-global` `['media:delete', 'media:delete_any']`. Copy the shape of the stats table at `L40-58`.
- `d1-role.repository.test.ts:L100-140`: SuperAdmin holds the 14 permissions. Add `it` the CHECK accepts
  `media:delete_any` for a custom role (copy `L132-138`).
- `test/flow/flow-rbac-upgrade.test.ts`:
  - `L66-68`: the SuperAdmin list gains the five media permissions; the LegacyEditor list gains `media:delete`,
    `media:organize`, `media:read`, `media:upload` (sorted).
  - Add `it` the media migration gives each role the media permission matching what it holds, and is idempotent.
    Arrange: a fresh database with every migration before `0052` applied, then three custom roles by SQL:
    `content:read` only, `content:create` + `content:delete`, `manage_users` only. Act: apply
    `0052_media_permissions.sql` twice. Assert each role's permission list exactly: `content:read` + `media:read`;
    the two content permissions + `media:upload` + `media:delete`; `manage_users` + `media:delete_any`.
- `test/flow/flow-rbac-projections.test.ts:L157`: SuperAdmin `/me` global list gains the five.
- `test/flow/flow-oauth-resource-server.test.ts:L305-308`: `media:read` leaves the expected scope list. Add a
  comment: a seed-scoped reader cannot use media, which is global only.
- `test/flow/flow-media-assets.test.ts`:
  - Replace `seedContentOnlyEditor` (`L43-52`) with `seedMediaEditor`, granting `media:read` + `media:delete` at `*`.
    Rewrite its comment.
  - `L284` becomes `it` a `media:read` holder gets a download URL for a file another user uploaded (200,
    `downloadUrl` is a string). Arrange the object as `L307-312` does.
  - `L299` keeps its behaviour on the new helper.
  - `L357` and `L375`: names say "lacks media:delete_any"; assertions unchanged (403, row stays).
  - `L395`: "a media:delete_any@* holder deletes a file it did not upload".
- `features/settings/test/integration/settings-storage.integration.test.ts`:
  - `L394-413`: the role grants `media:delete` (rename `CONTENT_DELETER_ROLE_ID` → `MEDIA_DELETER_ROLE_ID`); name
    "refuses another user's orphan to a holder of global media:delete without media:delete_any"; comment updated.
  - `L415`: name "a media:delete_any@* holder deletes another user's orphan".

**Modified — dashboard unit:**
- `role-form-dialog.test.tsx:L44,L81`: query the `read` checkbox inside the `Content` group
  (`within(screen.getByRole("group", { name: "Content" }))`). The mock's `effective` is unchanged.
- `dialogs.structure.test.tsx`:
  - `L57,L60`: scope the `create` / `read` queries to the `Content` group;
  - add `it` "lists the five media permissions in their own group": the `Media` group contains checkboxes named
    `read`, `upload`, `organize`, `delete`, `delete any`, in that order.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
pnpm --filter @beechcms/core run build
npx tsc --noEmit                                   # in packages/core, apps/api, apps/dashboard
pnpm beech db:reset                                # applies 0052 on a fresh local D1
pnpm beech test --diff
npx vitest run src/factory.operations-parity.test.ts src/middleware/permission.middleware.test.ts   # in apps/api
npx vitest run test/flow/flow-rbac-upgrade.test.ts test/flow/flow-rbac-projections.test.ts test/flow/flow-oauth-resource-server.test.ts   # in apps/api
node scripts/check-design-tokens.mjs --format agent apps/dashboard/src/features/rbac/components/role-form-dialog.tsx apps/dashboard/src/features/content-transfer/components/import-wizard-dialog.tsx
pnpm lint
```

`test/flow/flow-media-assets.test.ts` needs the Docker stack (MinIO). If the daemon is down, start Docker Desktop or
ask the user; do not skip the file.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `PERMISSIONS` lists 14 entries ending with the five media permissions in T1 order; `@beechcms/core` stays
      zero-I/O and builds.
- [ ] `0052_media_permissions.sql` applies on a fresh database and on one built from `0051`, twice without error; the
      CHECK rejects a name outside the 14.
- [ ] After the migration, every role holding `content:read` / `content:create` / `content:update` / `content:delete` /
      `manage_users` also holds `media:read` / `media:upload` / `media:organize` / `media:delete` /
      `media:delete_any` respectively, and SuperAdmin holds all five.
- [ ] The seven media rows resolve to the T3 requirements; no media route reads `content:*` any more.
- [ ] `DELETE /api/upload/:key` and the orphan delete admit the owner or a `media:delete_any@*` holder;
      `manage_users` no longer appears in either handler.
- [ ] `GET /api/upload/download-url/:key` has no owner check.
- [ ] `SCOPE_GRANT_REQUIREMENTS` matches T5 and `factory.operations-parity.test.ts` passes.
- [ ] `core/media-gallery` requires `media:read@*`.
- [ ] The role editor shows a Media group with five checkboxes; unheld ones are disabled, exactly like the other
      groups (anti-escalation unchanged).
- [ ] Every new string exists in en, it, fr, es and de; the design token check reports nothing on the two edited
      components.
- [ ] The import wizard gate reads `media:upload@*`.
- [ ] Docs in T9 updated; nothing under `docs/api/` or `packages/mcp/resources/` edited by hand.
- [ ] `pnpm beech test`, `tsc --noEmit` in the three packages and `pnpm lint` are green.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Any new route: folders, listing, rename and move are ROADMAP entry 3 (`MediaFoldersApi`). `media:organize` gates
  nothing until then.
- Usage-aware deletion, the single deletion path and the "used by" lookup: entry 4 (`MediaUsageAndDeleteApi`). Both
  delete handlers keep their current logic apart from the override permission.
- The library page, sidebar entry and command palette entry gated by `media:read`: entry 5 (`MediaLibraryDashboard`).
- Rebuilding the home media widgets, hiding their delete buttons, and the fate of `GET /api/settings/storage`,
  `POST /api/content/stats/storage/sync` and the stats/orphan routes: entry 6 (`MediaLibraryCleanupDashboard`).
- The picker and the media field's upload gate: entry 7 (`MediaPickerDashboard`).
- New OAuth scopes, or any change to the catalog entries, their scopes or their risk.
- Refusing seed-scoped `media:*` assignments, and changing `PermissionRoleGuard` to require the global scope.
- Media rows of the activity feed (`stats.handler.ts:L74-82`, still `manage_users@*`): they are activity, not media
  management.
- The avatar upload in Settings and the rich text image upload also go through `presign`/`confirm`. They now need
  `media:upload@*` instead of `content:create@*`, with the same people holding it after the backfill. Giving them
  their own gate is not part of this feature.
- The rich text editor's session cleanup that deletes images it uploaded (`RichtextEditor.tsx:L33-50`): it goes
  through `DELETE /api/upload/:key` and inherits entry 4's usage check.
