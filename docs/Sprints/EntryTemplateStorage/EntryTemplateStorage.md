# Sprint 1 — EntryTemplateStorage

Feature: Entry Templates (roadmap: `backlog/ROADMAP.md` §1). Planned 2026-12-07.
Graph at planning time: 34 536 nodes, 50 532 edges, 3 260 communities (`graphify update . --force` run first).

### Pre-Computation Analysis

**a) God nodes identified via the CLI**

| Node | Source | Degree | Why it matters here |
|---|---|---|---|
| `createBeechApp()` | `apps/api/src/factory.ts:L108` | 189 | Mounts `protectedRoutes`; the parity test builds it to enumerate every route. |
| `validateAndSanitizeSeedPayload()` | `packages/core/src/engine/validation/index.ts:L415` | 27 | The one value validator; templates reuse it with required checks off. |
| `D1ContentViewRepository` | `apps/api/src/shared/db/repositories/content-view.repository.d1.ts:L58` | 11 | The storage pattern this sprint copies (per-seed system table, IIdGenerator + IClock). |
| `OPERATION_CATALOG` | `packages/core/src/operations/catalog.ts:L93` | 4 | Every new route needs exactly one entry (parity test). |
| `IPrivacyService` | `packages/core/src/engine/privacy/privacy.service.ts:L10` | 3 | Core interface used to seal confidential values; no new crypto. |
| `D1SeedMediaPurgeRepository` | `apps/api/src/shared/db/repositories/seed-media-purge.repository.d1.ts:L35` | — | Only path that hard-removes a seed row (`dropAndStartPurge` L130). `D1SeedRepository.hardDelete` has no caller. |

Path checks:
- `graphify path "contentViewsApp" "D1ContentViewRepository"` → `contentViewsApp ← routes.ts → types.ts ← repository.middleware.ts → D1ContentViewRepository`. Handlers reach storage only via the context variable typed in `types.ts`. The new router follows the same chain.
- `graphify path "contentViewsApp" "automationsApp"` → only through `routes.ts` (composition root). There is no slice-to-slice edge, and none is added.

**b) Architectural boundaries affected**

- `@beechcms/core`: new module `src/entry-templates/` (constants, zod bodies, alias ↔ `br_XX` binding, seal/open of values, stored-blob parser, repository interface). `observability/activity-logger.ts` `EntityType` gains `'entry_template'`. `operations/catalog.ts` gains 5 agent entries. `src/index.ts` re-exports the module.
- `apps/api`:
  - migration `0051_entry_templates.sql`
  - `shared/db/repositories/entry-template.repository.d1.ts`
  - wiring in `middleware/repository.middleware.ts` and `types.ts`
  - content slice: `entry-templates.router.ts`, `handlers/entry-templates.ts`
  - shared `CONTENT_ERRORS` keys, 5 RBAC rows in `permission.middleware.ts`, mount in `routes.ts`
  - one statement added to the seed purge drop batch
- `packages/testing`: `resetEntryTemplates` next to `resetSeedViews`, called by the harness (module-internal, not exported).
- `apps/dashboard`: **untouched**. The `hc<AppType>()` types pick up the new router automatically, and nothing consumes it.
- `docs/reference/internal-content.md`: new section (catalog `docs` target).

**c) `graphify affected` impact analysis**

- `affected "OPERATION_CATALOG" --depth 2` → `catalog.test.ts`, `match.ts`, `match.test.ts`, `core/src/index.ts`. Entries are appended, so the matcher logic is unchanged. Re-run `catalog.test.ts` + `factory.operations-parity.test.ts`.
- `affected "D1SeedMediaPurgeRepository" --depth 2` → `seed-atomicity`, `seed-media-purge`, `seed-repeater-media-purge` integration tests, `index.ts`, `repository.middleware.ts`, `factory.ts`/`createBeechApp()`, `repository-privacy-middleware.test.ts`. One extra statement in an existing batch. The three purge suites must stay green.
- `affected "resetSeedViews" --depth 2` → `harness.ts`/`createTestHarness()`, `testing/src/index.ts`, plus every integration suite built on the harness (backrefs, content-*, mfa-login, …). The new reset runs in the same place with the same try/catch idiom, so every harness suite runs it. A failure there would show up suite-wide.
- `affected "contentViewsApp" --depth 2` → `routes.ts`, `factory.ts`. The new router is mounted next to it. Mount order is load-bearing (see Task 7).
- `affected "PROTECTED_ROUTES"` → none (module-private const). Order inside the array is load-bearing (first match wins).

### VETO Audit

- **YAGNI:** in scope are only storage plus the management API that every later sprint depends on. Prefill, create-from-template, expressions, media references and every UI are deferred (Section 7). There is no position column, description, icon, trash or versioning (brief §5), and no `If-Match` (brief: last write wins).
- **Botanical invariant:** templates add no D1 query against `content_*` tables. The only new SQL touches the system table `entry_templates` (structural, no engine representation, same status as `seed_views`). The blob is keyed by Branch ID (`br_XX`). Aliases exist only on the wire and are mapped in core (`bindEntryTemplateValues` / `openEntryTemplateValues`), the same alias↔id role the engine plays for entries. Values are validated by the engine's own `validateAndSanitizeSeedPayload`, never by a parallel validator.
- **VSA:** all API code lives in the `content` slice (it already owns saved views, and Sprint 2 must reuse the entry creation path in the same slice). It imports only `@beechcms/core`, `shared/*`, `public/errors` and its own files. The seed purge change is inside `shared/db/repositories`, not the `seeds` slice. The core module imports only core. Zero cross-slice imports, as confirmed by the path check above.
- **Cloudflare purity:** one D1 table and atomic single statements (count-guarded INSERT, `RETURNING`). There is no background job, no R2 and no ORM.
- **Rejected during audit:** (1) a dedicated `features/entry-templates` slice. Sprint 2 would need `content`'s creation helpers, which would mean a cross-slice import or a premature move to shared. (2) Storing values alias-keyed. That breaks rule 5 (renames) and the Botanical invariant. (3) Encrypting confidential values inside the D1 repository like `content.repository.d1.ts:L156`. The repository would need the Seed. Sealing in core with the injected `IPrivacyService` keeps the repository a dumb blob store. (4) A `status`/`slug` pre-fill. The brief binds values to fields only.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Every later sprint reads or writes the same record: prefill and create-from-template (S2), expression validation at
save (S3), media reference counting (S4), the dashboard menu and the authoring mode (S5–S6). The record's shape is
fixed here, and so are the alias↔`br_XX` boundary, the confidential envelope, and the name and limit rules. Later
sprints therefore add behaviour, not migrations.

- **VSA:** the API code is one router plus one handler file in the `content` slice, next to `views.router.ts`. The
  storage implementation lives in `shared/db/repositories` behind a core interface, which is the saved-views pattern
  the brief mandates (§4 "follow the pattern already used for saved views").
- **Botanical Engine:** the persisted blob never contains an alias. Field identity is the Branch ID, so renaming a
  field never touches a template (brief rule 5). A deleted branch's value disappears on read without error.
  Validation goes through `validateAndSanitizeSeedPayload`, so a template value is a value the engine would accept
  for an entry, with required checks off (brief rule 6).

The API ships with no UI consumer. That is invisible to editors (roadmap rollout invariant) but complete for MCP agents,
which see the five operations through `beech_search` as soon as the catalog entries land.

Values are literal in this sprint. A `{{…}}` inside a text value is stored as text. Sprint 3 gives that syntax a
meaning and adds its escape. No data exists before then, so no migration is needed.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Saved views — the pattern to copy**
- Interface: `packages/core/src/dashboard-layout/content-view.repository.ts:L29` (`IContentViewRepository`). Its doc comment says implementations own id minting and timestamps.
- D1: `content-view.repository.d1.ts:L58`. It has a constructor `(db, ids: IIdGenerator, clock: IClock)`, `nowSeconds()` L65, a corrupt-blob-tolerant parse L35, a `RETURNING` insert L99, and a field-level `CASE/COALESCE` update L113.
- Migration: `apps/api/migrations/0033_seed_views.sql`, a system table named outside the `content_{slug}` namespace.
- Wiring: `repository.middleware.ts:L74` (override option) and `:L190` (`context.set`), `types.ts:L259` (`Variables.contentViewRepository`).
- Handlers: `features/content/handlers/views.ts`
  - body refusal `rejectInvalidViewBody` L47 (malformed → 400, schema → 422)
  - pre-body 404 middleware `requireAuthorizedView` L58
  - `createViewHandler` L89 (activity log L116)
  - `deleteViewHandler` L151 (204)
- Router: `features/content/views.router.ts:L27`, one method chain (so types reach `AppType`), `requireSeed` (`seed.middleware.ts:L15`) ahead of `zodJson`.

**Route mounting** (`apps/api/src/routes.ts:L64-84`)
- `protectedRoutes` mounts the `/content` routers in this order: notifications, stats, rotateField, draft, backrefs, transfer, **views (L77)**, trash, crud, contentFeature.
- First match wins. `contentCrudApp`'s `/:slug/:id` would swallow `/:slug/entry-templates`.

**Middleware order** (factory → `apiProtected`)
- auth → OAuth scope (`oauth-scope.middleware.ts` `resolveRequiredScope`, from the catalog) → RBAC (`permission.middleware.ts`, `PROTECTED_ROUTES` L68, fail-closed: `route_not_registered` for any unlisted path) → `repositoryMiddleware` (sets repositories, `privacyService`, `idGenerator`, `clock`) → seed registry (`getSeed`) → slice routers.

**RBAC rows**
- Per-seed rows use `perm(permission, 'capture1')` (`permission.middleware.ts:L144-170`).
- The views rows L144-148 sit before the generic `/api/content/([^/]+)/[^/]+$` rows L166-168. A route can name one permission. Handlers make any second check with `hasPermission(await resolveEffectivePermissions(context), perm, slug)` (`shared/rbac/effective-permissions.ts:L27`, `core/src/rbac/evaluate.ts:L64`).

**Catalog / parity**
- `agent(id, method, path, scope, risk, summary, docs)` builder (`catalog.ts:L45`); views entries L220-224 use `content:read`/`read` and `content:write`/`write`, docs `DOCS_CONTENT`.
- `factory.operations-parity.test.ts` enforces that:
  - every mounted route is catalogued and vice versa
  - every agent op has an RBAC row
  - `SCOPE_GRANT_REQUIREMENTS` (`core/src/oauth/role-guard.ts:L57`) still folds (`content:read` and `content:write` are already `'authenticated'`, so new rows change nothing)
  - ghost collisions agree with Hono or share scope + exposure + risk

**Privacy**
- `resolveClassification(branch)` (`core/src/engine/privacy/policies.ts:L62`) maps classification to storage: `confidential → 'encrypt'`, `restricted → 'hash'`, `internal`/`public → 'plain'`.
- Entries encrypt `serializeForDb` output in the repository (`content.repository.d1.ts:L156-182`).
- `context.get('privacyService')` is available to handlers (used at `rotate-field.handler.ts:L120`).
- No key rotation exists: `packages/cli/src/lib/key-model.ts:L24` says keys "are never rotated or migrated". This resolves brief §4's open constraint, so templates need no rotation path.

**Validation and locales**
- Entry create validates with `validateAndSanitizeSeedPayload(seed, body, { operation, allowNull, requireAtLeastOneValidField, enforceRequiredFields, idGenerator, localeConfig })` (`handlers/create.ts:L61-69`). Dangerous markup gives 422 `content-dangerous-content` (L71-78). Type issues go through `contentValidationProblem` (`handlers/helpers.ts:L19`, 400 `content-validation-failed`).
- `loadLocaleConfig(siteSettingsRepository, seed)` (`shared/localization/locale-config.ts:L14`) returns `undefined` when the seed has no localized branch.
- `LocaleConfig` and `isLocalizedBranch`: `core/src/engine/localization/localization.ts:L30`, `L53`.

**Activity log**
- `logActivity(context, { action, entityType, entityId, entitySlug, details })` (`shared/services/activity-log/log-activity.ts`). It is fire-and-forget and never fails a request.
- `EntityType` union: `core/src/observability/activity-logger.ts:L28-32`. `activity_logs.entity_type` is free `TEXT` (`0000_v040_base.sql:L145`, no CHECK).
- The dashboard's activity presenter falls back to `defaultValue: entityType` (`activity-presentation.ts:L99`), so a new type renders without a code change.

**Seed lifecycle**
- Soft delete (`seed.repository.d1.ts:L79`) keeps slug-keyed rows (views, layouts).
- The purge job's `dropAndStartPurge` (`seed-media-purge.repository.d1.ts:L130-149`) deletes `seed_layouts` and `seed_views` in its atomic batch L142-148.

**Test harness**
- `createTestHarness` calls `resetSeedViews` (`packages/testing/src/harness.ts:L71`, `seeds/provision.ts:L45`), because D1 is isolated per file, not per test.
- File-local seeds with privacy classes plus `PRIVACY_MASTER_KEY` follow the precedent at `rotate-field.integration.test.ts:L20-48`.
- Custom roles are inserted by direct SQL into `roles` / `role_permissions` / `user_role_assignments` (`settings-storage.integration.test.ts:L254-260`).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Create:
1. `packages/core/src/entry-templates/entry-template.ts`: constants, zod bodies, types, pure binding / seal / open / parse.
2. `packages/core/src/entry-templates/entry-template.repository.ts`: `IEntryTemplateRepository` and input types.
3. `packages/core/src/entry-templates/entry-template.test.ts`: unit.
4. `apps/api/migrations/0051_entry_templates.sql`
5. `apps/api/src/shared/db/repositories/entry-template.repository.d1.ts`: `D1EntryTemplateRepository`.
6. `apps/api/src/features/content/entry-templates.router.ts`: `contentEntryTemplatesApp`.
7. `apps/api/src/features/content/handlers/entry-templates.ts`: handlers + `requireEntryTemplate` + body refusal.
8. `apps/api/src/features/content/test/integration/content-entry-templates.integration.test.ts`

Edit:
9. `packages/core/src/index.ts`: two re-exports after L123.
10. `packages/core/src/observability/activity-logger.ts`: `EntityType` += `'entry_template'`.
11. `packages/core/src/operations/catalog.ts`: 5 entries after `views.delete` (L224).
12. `apps/api/src/types.ts`: `Variables.entryTemplateRepository`.
13. `apps/api/src/middleware/repository.middleware.ts`: override option + `context.set`.
14. `apps/api/src/shared/content/constants.ts`: `CONTENT_ERRORS` keys.
15. `apps/api/src/middleware/permission.middleware.ts`: 5 rows after the views rows (L148).
16. `apps/api/src/routes.ts`: import + `.route('/content', contentEntryTemplatesApp)` right after L77.
17. `apps/api/src/shared/db/repositories/seed-media-purge.repository.d1.ts`: delete templates in `dropAndStartPurge`.
18. `apps/api/src/features/seeds/test/integration/seed-media-purge.integration.test.ts`: one `it()`.
19. `packages/testing/src/seeds/provision.ts` + `packages/testing/src/harness.ts`: `resetEntryTemplates`.
20. `docs/reference/internal-content.md`: "Entry templates" section.

Excluded: any dashboard file, any MCP package file (agents reach the operations through the catalog), prefill,
create-from-template, expressions, media usage (Section 7).

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Core contract (`packages/core/src/entry-templates/entry-template.ts`)

Decision: one module beside `dashboard-layout/`, shaped like `content-view.ts`. It is pure: no I/O except the injected
`IPrivacyService`, and no import of anything outside core.

Constants and bodies (verbatim building blocks):

```ts
export const ENTRY_TEMPLATE_NAME_MAX_LENGTH = 80
export const MAX_ENTRY_TEMPLATES_PER_SEED = 20

/** Trimmed; 1..80 characters after trim. */
export const entryTemplateNameSchema: z.ZodType<string>
/** Alias-keyed values, exactly the shape of an entry write body without slug/status. */
export const entryTemplateValuesSchema: z.ZodType<Record<string, unknown>>
export const createEntryTemplateInputSchema   // { name: entryTemplateNameSchema, values: entryTemplateValuesSchema (default {}) }
export const updateEntryTemplateInputSchema   // { name?: …, values?: … } refined: at least one present
export type CreateEntryTemplateInput = z.output<typeof createEntryTemplateInputSchema>
export type UpdateEntryTemplateInput = z.output<typeof updateEntryTemplateInputSchema>
```

Refine message: `'Provide at least one of name, values'` (copy `updateContentViewInputSchema`, `content-view.ts:L187-195`).

Types (verbatim):

```ts
/** One persisted value: plain, or sealed with IPrivacyService.encrypt(JSON.stringify(value)). */
export type StoredEntryTemplateValue = { readonly v: unknown } | { readonly enc: string }
/** Keyed by Branch ID (br_XX), never by alias. */
export type StoredEntryTemplateValues = Readonly<Record<string, StoredEntryTemplateValue>>

export interface EntryTemplateRecord {
  id: string
  seedSlug: string
  name: string
  values: StoredEntryTemplateValues
  createdAt: number   // unix seconds
  updatedAt: number
  updatedBy: string   // users.id of the last writer
}

/** The list shape: no values. */
export interface EntryTemplateSummary {
  id: string
  seedSlug: string
  name: string
  createdAt: number
  updatedAt: number
  updatedBy: string
}

/** The authoring shape: alias-keyed values for the caller, plus aliases withheld from them. */
export interface EntryTemplate extends EntryTemplateSummary {
  values: Record<string, unknown>
  concealed: string[]
}

export type EntryTemplateFieldIssueCode = 'unknown-field' | 'restricted-field'
export interface EntryTemplateFieldIssue {
  alias: string
  code: EntryTemplateFieldIssueCode
}

export interface OpenEntryTemplateOptions {
  /** content:read AND content:create on the seed (brief rule 7). */
  canReadConfidential: boolean
  /** From loadLocaleConfig; undefined when the seed has no localized branch. */
  localeConfig: LocaleConfig | undefined
}

export interface OpenedEntryTemplateValues {
  values: Record<string, unknown>
  concealed: string[]
}
```

Functions (signatures verbatim, behaviour in prose):

```ts
export function checkEntryTemplateFields(seed: Seed, values: Record<string, unknown>): EntryTemplateFieldIssue[]
export function isConfidentialBranch(branch: Branch): boolean
export function sealEntryTemplateValues(seed: Seed, sanitized: Record<string, unknown>, privacy: IPrivacyService): Promise<StoredEntryTemplateValues>
export function openEntryTemplateValues(seed: Seed, stored: StoredEntryTemplateValues, privacy: IPrivacyService, options: OpenEntryTemplateOptions): Promise<OpenedEntryTemplateValues>
export function parseStoredEntryTemplateValues(raw: unknown): StoredEntryTemplateValues
export function toEntryTemplateSummary(record: EntryTemplateRecord): EntryTemplateSummary
```

- `checkEntryTemplateFields`
  - Returns one issue per offending key, in key order.
  - `unknown-field`: the key matches no branch alias, and that includes `slug`, `status`, `id` and any other envelope column.
  - `restricted-field`: `resolveClassification(branch).storage === 'hash'`.
  - Empty array means OK. It never throws.
- `isConfidentialBranch`: `resolveClassification(branch).storage === 'encrypt'`.
- `sealEntryTemplateValues`
  - Input is the `data` of `validateAndSanitizeSeedPayload`, so it is alias-keyed, sanitized and contains only known, non-restricted aliases.
  - Maps each alias to `branch.id`. A confidential branch becomes `{ enc: await privacy.encrypt(JSON.stringify(value)) }`. Every other branch becomes `{ v: value }`.
  - A localized confidential field seals its whole dictionary as one value.
  - `undefined` values are skipped. Reaching a restricted or unknown alias is a programming error and throws.
- `openEntryTemplateValues`
  - Iterates the seed's branches in definition order and emits alias-keyed values. It never throws, and the same input gives the same output.
  - A stored key with no matching branch id is dropped (field deleted, brief rule 5).
  - A branch that is now restricted is dropped.
  - `{ enc }`:
    - If `!canReadConfidential`, the alias goes into `concealed` and no value is emitted.
    - Otherwise the value is decrypted and `JSON.parse`d. A decrypt or parse failure drops the value silently.
  - `{ v }` on a branch that is now confidential: concealed when `!canReadConfidential`, else emitted. It is resealed on the next write.
  - Localized branch with a dictionary value (`isLocaleDictionary`):
    - Keys outside `localeConfig.locales` are dropped (brief §4).
    - A dictionary left empty drops the value.
    - When `localeConfig` is `undefined` the dictionary is returned untouched.
  - Values are NOT type-checked against the current field type here. That is Sprint 2's prefill (brief rule 5: "reported like any other invalid pre-filled value" at use).
- `parseStoredEntryTemplateValues`
  - Accepts the `JSON.parse` result of the column. A non-object gives `{}`.
  - Keeps only entries whose key matches `^br_[A-Za-z0-9]+$` and whose value is `{ v: <any> }` (own key `v`) or `{ enc: <string> }`. Everything else is dropped.
  - Mirrors the tolerance of `parseConfig` (`content-view.repository.d1.ts:L35`).
- `toEntryTemplateSummary`: a projection, no values.

### Task 2 — Repository interface (`packages/core/src/entry-templates/entry-template.repository.ts`)

```ts
export interface NewEntryTemplate {
  seedSlug: string
  name: string
  /** Already sealed and keyed by br_XX. */
  values: StoredEntryTemplateValues
}

export interface EntryTemplatePatch {
  /** undefined → keep. */
  name?: string
  /** undefined → keep; otherwise replaces the whole blob. */
  values?: StoredEntryTemplateValues
}

export type EntryTemplateWriteResult =
  | { ok: true; record: EntryTemplateRecord }
  | { ok: false; reason: 'name-taken' | 'limit-reached' | 'not-found' }

/**
 * Persistence for shared, per-seed entry templates (`entry_templates`). Every write is one statement, so each
 * method is atomic. Implementations own id minting and timestamps (IIdGenerator / IClock injected).
 */
export interface IEntryTemplateRepository {
  /** Creation order (created_at, then insertion order). */
  listBySeed(seedSlug: string): Promise<EntryTemplateRecord[]>
  get(seedSlug: string, id: string): Promise<EntryTemplateRecord | null>
  /** 'limit-reached' at MAX_ENTRY_TEMPLATES_PER_SEED; 'name-taken' on a case-insensitive name clash in the seed. */
  create(input: NewEntryTemplate, updatedBy: string): Promise<EntryTemplateWriteResult>
  /** 'not-found' when (seedSlug, id) does not exist; 'name-taken' on a rename clash. */
  update(seedSlug: string, id: string, patch: EntryTemplatePatch, updatedBy: string): Promise<EntryTemplateWriteResult>
  /** true when a row was deleted. Hard delete (brief rule 13). */
  remove(seedSlug: string, id: string): Promise<boolean>
}
```

Re-export both files from `packages/core/src/index.ts` right after L123 (`content-view.repository.js`), with the `.js`
suffix like the neighbours.

### Task 3 — Migration (`apps/api/migrations/0051_entry_templates.sql`)

Header comment in the style of `0033_seed_views.sql`, covering:
- what the table holds
- that `field_values` is keyed by `br_XX`, never by alias
- the name avoids the `content_{slug}` namespace
- these are not Seed Builder "seed templates"
- rows are deleted by the seed purge drop, not by soft delete

```sql
CREATE TABLE IF NOT EXISTS entry_templates (
    id            TEXT    NOT NULL PRIMARY KEY,               -- IIdGenerator.uuid()
    seed_slug     TEXT    NOT NULL,                           -- seeds.slug
    name          TEXT    NOT NULL COLLATE NOCASE,            -- trimmed, 1..80; unique per seed, case-insensitive (ASCII)
    field_values  TEXT    NOT NULL DEFAULT '{}',              -- JSON StoredEntryTemplateValues keyed by br_XX
    created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_by    TEXT    NOT NULL                            -- users.id of the last writer
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_entry_templates_seed_name ON entry_templates(seed_slug, name);
```

The unique index inherits the column's `NOCASE` collation, so "Weekly" and "weekly" clash. It also serves every
`WHERE seed_slug = ?` lookup (prefix), so no second index. The column is `field_values` because `VALUES` is an SQL
keyword.

### Task 4 — D1 repository (`apps/api/src/shared/db/repositories/entry-template.repository.d1.ts`)

`D1EntryTemplateRepository implements IEntryTemplateRepository`, constructor `(db: D1Database, ids: IIdGenerator,
clock: IClock)`. Copy the shape of `D1ContentViewRepository` (`content-view.repository.d1.ts:L20-75`): a row interface,
a `COLUMNS` constant, `toRecord`, and `nowSeconds()`. The row's `field_values` goes through
`parseStoredEntryTemplateValues(JSON.parse(raw))` inside a try/catch that falls back to `{}`.

- `listBySeed`: `ORDER BY created_at ASC, rowid ASC` (the table has a TEXT primary key, so it keeps an implicit rowid that breaks same-second ties in insertion order).
- `create`: one statement. `INSERT … SELECT ?, …, ? WHERE (SELECT COUNT(*) FROM entry_templates WHERE seed_slug = ?) < ? RETURNING <COLUMNS>`, bound with `MAX_ENTRY_TEMPLATES_PER_SEED`.
  - No row returned → `limit-reached`.
  - A thrown error whose message contains `UNIQUE constraint failed` → `name-taken`. Any other error is rethrown.
  - The count guard sits inside the write, so two concurrent 20th inserts cannot both pass (same reasoning as `remove` in `content-view.repository.d1.ts:L144`).
- `update`: one `UPDATE … SET name = COALESCE(?, name), field_values = COALESCE(?, field_values), updated_at = ?, updated_by = ? WHERE seed_slug = ? AND id = ? RETURNING …` (field-level COALESCE, as at `content-view.repository.d1.ts:L119`).
  - No row → `not-found`.
  - UNIQUE error → `name-taken`.
- `get` and `remove`: `WHERE seed_slug = ? AND id = ?`. A template is never addressable under another seed.

Wiring:
- `types.ts`: add `entryTemplateRepository: IEntryTemplateRepository` next to L259.
- `repository.middleware.ts`: optional override `entryTemplateRepository?: IEntryTemplateRepository` next to L74. Add `context.set('entryTemplateRepository', overrides?.entryTemplateRepository ?? new D1EntryTemplateRepository(database, resolvedIdGenerator, resolvedClock))` right after L190.

### Task 5 — Error codes (`apps/api/src/shared/content/constants.ts`)

Append to `CONTENT_ERRORS` (verbatim):

```ts
  INVALID_ENTRY_TEMPLATE: 'Invalid entry template payload',
  ENTRY_TEMPLATE_NOT_FOUND: 'Entry template not found',
  ENTRY_TEMPLATE_NAME_TAKEN: 'An entry template with this name already exists for this content type',
  ENTRY_TEMPLATE_LIMIT_REACHED: 'A content type can have at most 20 entry templates',
  ENTRY_TEMPLATE_UNKNOWN_FIELD: 'This content type has no field with this name',
  ENTRY_TEMPLATE_RESTRICTED_FIELD: 'Restricted fields cannot be pre-filled by an entry template',
  ENTRY_TEMPLATE_CONFIDENTIAL_FORBIDDEN: 'Writing confidential values requires read and create access on this content type',
```

Problem types (status, type):

| Status | `type` | When |
|---|---|---|
| 400 | `content-invalid-body` | body is not JSON (reuse) |
| 422 | `content-invalid-entry-template` | body fails the zod schema (detail = first issue message) |
| 404 | `content-seed-not-found` | unknown seed (reuse, via `requireSeed`) |
| 404 | `content-entry-template-not-found` | unknown template for this seed |
| 422 | `content-entry-template-unknown-field` | `checkEntryTemplateFields` → `unknown-field` (detail names the alias) |
| 422 | `content-entry-template-restricted-field` | `checkEntryTemplateFields` → `restricted-field` |
| 403 | `content-entry-template-confidential-forbidden` | caller without read+create sends a value for a confidential field |
| 422 | `content-dangerous-content` | sanitizer flagged markup (reuse) |
| 400 | `content-validation-failed` | value does not fit its field type (reuse `contentValidationProblem`) |
| 409 | `content-entry-template-name-taken` | repository `name-taken` |
| 409 | `content-entry-template-limit-reached` | repository `limit-reached` |

### Task 6 — Handlers (`apps/api/src/features/content/handlers/entry-templates.ts`)

Copy the structure of `handlers/views.ts`: local problem helpers, an exported body-refusal function, an exported
pre-body middleware, and one exported handler per route.

- `rejectInvalidEntryTemplateBody(context, error, cause)`: copy `rejectInvalidViewBody` (L47). Malformed gives 400 `content-invalid-body`. Otherwise 422 `content-invalid-entry-template` with the first issue's message.
- `requireEntryTemplate`: a middleware on `/:slug/entry-templates/:templateId`. It returns 404 `content-entry-template-not-found` when `repository.get(slug, templateId)` is null, before `zodJson`. Copy `requireAuthorizedView` (L58).
- Shared private step `canReadConfidential(context, slug)`:
  - `hasPermission(perms, 'content:read', slug) && hasPermission(perms, 'content:create', slug)`
  - `perms = await resolveEffectivePermissions(context)`, computed once per request.
- Shared private step "prepare values" (POST and PATCH), in this order. The first failing step answers and nothing is written:
  1. `checkEntryTemplateFields`: the first issue gives a 422 with its code.
  2. If `!canReadConfidential` and any provided alias is confidential (`isConfidentialBranch`): 403 confidential-forbidden.
  3. `validateAndSanitizeSeedPayload(seed, values, { operation: 'update', allowNull: false, requireAtLeastOneValidField: false, enforceRequiredFields: false, idGenerator, localeConfig })` with `localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)`.
     - `operation: 'update'` + `enforceRequiredFields: false` because a template may be partial (brief rule 6).
     - `requireAtLeastOneValidField: false` because an empty template is valid.
     - `dangerousFields` gives 422 `content-dangerous-content`. `details` gives `contentValidationProblem` (`helpers.ts:L19`).
  4. `sealEntryTemplateValues(seed, validation.data, context.get('privacyService'))`.
- `listEntryTemplatesHandler`: `GET /:slug/entry-templates` → `listBySeed` mapped with `toEntryTemplateSummary`, 200.
- `getEntryTemplateHandler`:
  - `GET /:slug/entry-templates/:templateId` → `EntryTemplate`, 200.
  - Values come from `openEntryTemplateValues(seed, record.values, privacy, { canReadConfidential, localeConfig })`.
  - This is the authoring read: values are unresolved and nothing is type-checked.
- `createEntryTemplateHandler`:
  - `POST /:slug/entry-templates` → prepare values → `create({ seedSlug, name, values }, jwtPayload.sub)`.
  - Map `name-taken` / `limit-reached` to 409.
  - On success: activity `{ action: 'create', entityType: 'entry_template', entityId: record.id, entitySlug: slug, details: { name } }`, then 201 with the opened `EntryTemplate`.
- `updateEntryTemplateHandler`:
  - `PATCH /:slug/entry-templates/:templateId`. When `values` is present → prepare values. Then, when `!canReadConfidential`, carry over from the stored record every entry that is `{ enc }` or whose branch is currently confidential. The caller cannot see those values, so a whole-blob replacement must not erase them.
  - `update(slug, id, { name, values }, sub)`: `not-found` → 404, `name-taken` → 409.
  - On success: activity `update` with `{ name }`, then 200 `EntryTemplate`.
- `deleteEntryTemplateHandler`:
  - `DELETE /:slug/entry-templates/:templateId` → `remove`. false → 404.
  - On success: activity `delete` with `{ name }` (read before delete, as `deleteViewHandler` L157-166), then 204.

`updatedBy` is always `context.get('jwtPayload').sub` (last write wins, writer recorded).

### Task 7 — Router, mount, RBAC rows, catalog

**Router** `apps/api/src/features/content/entry-templates.router.ts`: one method chain (types must reach `AppType`). Copy `views.router.ts:L27-33`:

```
export const contentEntryTemplatesApp = new Hono<AppEnv>()
  .get('/:slug/entry-templates', requireSeed, listEntryTemplatesHandler)
  .post('/:slug/entry-templates', requireSeed, zodJson(createEntryTemplateInputSchema, rejectInvalidEntryTemplateBody), createEntryTemplateHandler)
  .get('/:slug/entry-templates/:templateId', requireSeed, requireEntryTemplate, getEntryTemplateHandler)
  .patch('/:slug/entry-templates/:templateId', requireSeed, requireEntryTemplate, zodJson(updateEntryTemplateInputSchema, rejectInvalidEntryTemplateBody), updateEntryTemplateHandler)
  .delete('/:slug/entry-templates/:templateId', requireSeed, deleteEntryTemplateHandler)
```

**Mount** in `routes.ts`: `.route('/content', contentEntryTemplatesApp)` immediately after `contentViewsApp` (L77) and
before `contentTrashApp` / `contentCrudApp`, whose `/:slug/:id` would otherwise answer `GET /:slug/entry-templates`.

**RBAC rows** (verbatim), inserted in `PROTECTED_ROUTES` directly after the views rows (L148), before every generic
`/api/content/([^/]+)/[^/]+…` row:

```ts
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/entry-templates$/,        requirement: perm('content:read',   'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/entry-templates$/,        requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+$/, requirement: perm('content:update', 'capture1') },
  { method: 'PATCH',  pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+$/, requirement: perm('content:update', 'capture1') },
  { method: 'DELETE', pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+$/, requirement: perm('content:update', 'capture1') },
```

The list is readable by any `content:read` holder: names are not sensitive, and a caller with create but without read
is refused by the gate (brief §4). The single read carries values for authoring, so it needs `content:update` (brief
rule 3).

**Catalog** (verbatim), after `views.delete` (`catalog.ts:L224`):

```ts
  agent('entrytemplates.list', 'GET', '/api/content/:slug/entry-templates', 'content:read', 'read', 'List the entry templates of a seed', DOCS_CONTENT),
  agent('entrytemplates.create', 'POST', '/api/content/:slug/entry-templates', 'content:write', 'write', 'Create an entry template', DOCS_CONTENT),
  agent('entrytemplates.get', 'GET', '/api/content/:slug/entry-templates/:templateId', 'content:read', 'read', 'Read an entry template with its values', DOCS_CONTENT),
  agent('entrytemplates.update', 'PATCH', '/api/content/:slug/entry-templates/:templateId', 'content:write', 'write', 'Rename an entry template or replace its values', DOCS_CONTENT),
  agent('entrytemplates.delete', 'DELETE', '/api/content/:slug/entry-templates/:templateId', 'content:write', 'write', 'Permanently delete an entry template', DOCS_CONTENT),
```

The scopes and risks match the views entries, and Sprint 2's routes will match too. That keeps the parity test's
ghost-collision check green. Example: a 4-segment probe `GET /api/content/x/entry-templates/draft` resolves to
`draft.get` in Hono (draftApp is mounted earlier) and to `entrytemplates.get` in the catalog matcher. Both are
`content:read` / `read`, so they agree. Do not raise any of these to `destructive`. `views.delete` is the precedent for
a permanent delete classified as `write`. No new OAuth scope (brief rule 10).

### Task 8 — Activity entity type

`core/src/observability/activity-logger.ts:L32`: add `'entry_template'` to `EntityType`. No migration (free TEXT
column). No dashboard change (presenter fallback). The locale label is Sprint 5.

### Task 9 — Seed purge removes templates

In `dropAndStartPurge` (`seed-media-purge.repository.d1.ts:L130-149`), add `deleteEntryTemplates` =
`DELETE FROM entry_templates WHERE seed_slug = (SELECT slug FROM seed_media_purge_jobs WHERE id = ?)`, bound to `id`.
Place it in the batch right after `deleteViews`. Extend the comment on L139 to name templates. It goes in the same
atomic batch: a re-created seed with the same slug must never inherit templates bound to stale `br_*` ids.
`abortDrop` needs no change: the guard aborts the whole batch before anything is deleted. Soft delete is unchanged
(templates survive a restorable delete, same as views).

### Task 10 — Test harness reset

`packages/testing/src/seeds/provision.ts`: add `export async function resetEntryTemplates(db: D1Database): Promise<void>`
next to `resetSeedViews` (L45). Same try/catch idiom, with the comment "Database migrated before 0051 (no
entry_templates table): nothing to clear." Call it in `harness.ts` right after `resetSeedViews` (L71). Do not export it
from `packages/testing/src/index.ts`; `resetSeedViews` is not exported either.

### Task 11 — Reference docs

`docs/reference/internal-content.md`: a section "Entry templates", placed next to the saved-views section. It covers:
- the 5 routes with their RBAC permission
- the body shapes (alias-keyed `values`, `name` rules, the limit of 20)
- the `EntryTemplate` / `EntryTemplateSummary` response shapes including `concealed`
- every error type from Task 5
- the rules: partial templates allowed, restricted refused, confidential encrypted at rest and visible only with read+create, values bound to the field id (renames are safe), values of deleted fields dropped on read, purge removes them
- a one-line note that values are literal and expressions arrive later. Do not document future routes.
- a sentence that distinguishes entry templates from Seed Builder seed templates

### Task 12 — Tests

**Unit: `packages/core/src/entry-templates/entry-template.test.ts`**

- Fixture source: a file-local `defineSeed` (core cannot import `@beechcms/testing`; precedent `content-view.test.ts:L5`). Branches:
  - `title`: text, required
  - `email`: text, `classification: 'confidential'`
  - `pin`: text, `privacy: 'hash'`
  - `count`: number
  - `summary`: text, localized
- Real `new PrivacyService(<fixed 32+ char key>)` (pure WebCrypto, no I/O; precedent `privacy.service.test.ts:L9`). Locale config literal `{ locales: ['en', 'it'], defaultLocale: 'en' }`.
- `describe('createEntryTemplateInputSchema')`:
  - trims the name and refuses an empty or 81-character name (matrix)
  - defaults missing values to an empty object
- `describe('updateEntryTemplateInputSchema')`:
  - refuses a body with neither name nor values
- `describe('checkEntryTemplateFields')`:
  - reports `unknown-field` for an alias the seed lacks and for `slug` and `status`
  - reports `restricted-field` for a hash-classified branch
  - returns no issue for public, confidential and localized aliases
- `describe('sealEntryTemplateValues')`:
  - keys the blob by branch id, not alias
  - stores a confidential value as `{ enc }` whose ciphertext does not contain the plaintext
  - stores a public value as `{ v }` unchanged
- `describe('openEntryTemplateValues')`:
  - round-trips sealed values back to alias-keyed values in seed branch order
  - drops a stored key whose branch id no longer exists without throwing
  - conceals a confidential value for a caller who cannot read confidential values and lists its alias in `concealed`
  - conceals a plain `{ v }` value on a branch that is now confidential
  - drops a value on a branch that is now restricted
  - drops an `{ enc }` value that fails to decrypt instead of throwing
  - drops locale keys outside the locale config and drops a dictionary left empty
  - keeps the alias after a field rename because the binding is the branch id (seed variant with `title` renamed `headline`, same `br_`)
- `describe('parseStoredEntryTemplateValues')`:
  - returns an empty object for non-object input
  - drops entries with a non-`br_` key or a malformed envelope (matrix)

**Integration: `apps/api/src/features/content/test/integration/content-entry-templates.integration.test.ts`**

- Tier: integration (real D1, full middleware chain). `describe('content slice — entry templates (real D1)')`, with a nested `describe` per route.
- Harness per `testing_conventions.md` §9.1. Fixtures:
  - canonical `posts` seed (aliases `title`, `view_count`, `body`) for non-privacy cases
  - a file-local seed `et_contacts` (`name` text required, `email` confidential, `pin` `privacy: 'hash'`) passed through `seeds: [...]` with `PRIVACY_MASTER_KEY`, as `rotate-field.integration.test.ts:L20-48` does
- A custom role holding only `content:read` + `content:update` on `et_contacts`, assigned to `CANONICAL_USERS.editor` by direct SQL, arranged only in the tests that use it. Pattern: `settings-storage.integration.test.ts:L254-260`. The scoped assignment needs the seed's `seeds` row, which the harness provisions.
- State assertions read `entry_templates` directly (`SELECT … FROM entry_templates WHERE seed_slug = ?`).
- `describe('POST /api/content/:slug/entry-templates')`:
  - creates a template from alias-keyed values and answers 201 with a UUIDv4 id and the same alias-keyed values. The stored blob is keyed by `br_` ids.
  - accepts a partial template that omits the required title and persists it
  - stores a confidential value encrypted at rest. The stored `{ enc }` does not contain the plaintext, and the 201 body returns the plaintext to an admin.
  - refuses a restricted field with 422 `content-entry-template-restricted-field` and persists nothing
  - refuses an alias the seed lacks, including `slug`, with 422 `content-entry-template-unknown-field` and persists nothing
  - refuses a value that does not fit its field type with 400 `content-validation-failed` and persists nothing
  - refuses an empty or over-long name with 422 `content-invalid-entry-template` (matrix) and persists nothing
  - refuses a name already used in the seed, compared case-insensitively after trim, with 409 `content-entry-template-name-taken`. The count stays 1.
  - refuses the 21st template of a seed with 409 `content-entry-template-limit-reached`. The count stays 20. Arrange the 20 through the route, with a comment explaining the magic value.
  - answers 404 `content-seed-not-found` for an unknown seed even when the body is not JSON
  - refuses a confidential value from a holder of read + update without create with 403 `content-entry-template-confidential-forbidden` and persists nothing
- `describe('GET /api/content/:slug/entry-templates')`:
  - lists summaries without values in creation order
  - lets a holder of `content:read` alone list templates
- `describe('GET /api/content/:slug/entry-templates/:templateId')`:
  - conceals a confidential value from a holder of read + update without create: the alias is in `concealed` and absent from `values`
  - drops a stored value whose branch id is not in the seed. Arrange by appending a `br_99` entry to `field_values` through SQL, which is deliberately stale input.
  - answers 404 `content-entry-template-not-found` for a template id of another seed
  - refuses a holder of `content:read` alone with 403 (route gate)
- `describe('PATCH /api/content/:slug/entry-templates/:templateId')`:
  - renames a template, keeps its values, and records the caller in `updated_by`
  - replaces the whole value set, so an alias absent from the body is no longer stored
  - keeps the stored confidential ciphertext byte-identical when a caller who cannot read confidential values replaces the other values
  - refuses a rename to another template's name with 409 and leaves the row unchanged
  - refuses an empty body with 422 `content-invalid-entry-template`
  - answers 404 for an unknown template before reading a non-JSON body
- `describe('DELETE /api/content/:slug/entry-templates/:templateId')`:
  - deletes the template with 204 and leaves the seed's other templates in place
  - answers 404 for an unknown template and deletes nothing
- `describe('activity log')`:
  - create, update and delete each record an `entry_template` activity entry carrying the template name. Read `activity_logs` as `draft-bundle.integration.test.ts:L54-60` does.

**Integration (extend): `apps/api/src/features/seeds/test/integration/seed-media-purge.integration.test.ts`**

- one `it()`: "dropping a seed deletes its entry templates and keeps another seed's templates". Arrange templates through `POST /api/content/:slug/entry-templates` on the purged seed and on a second seed, run the purge to the drop phase as the existing tests in that file do, then assert the counts per `seed_slug`.

**Parity (existing, must stay green):** `apps/api/src/factory.operations-parity.test.ts`, `packages/core/src/operations/catalog.test.ts`,
`match.test.ts`. No new test file, and no count literal to update (`catalog.test.ts` pins none for content operations).

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm run build` in `packages/core/`
- `npx tsc --noEmit` in `packages/core/`, `packages/testing/`, `apps/api/`
- `npx tsc --noEmit` in `apps/dashboard/` (the `AppType` change must not break the typed client)
- `pnpm beech db:migrate` (applies `0051_entry_templates.sql`; re-running is a no-op)
- `pnpm beech test --diff`
- Targeted, from `apps/api/`:
  - `npx vitest run src/features/content/test/integration/content-entry-templates.integration.test.ts`
  - `npx vitest run src/features/seeds/test/integration/seed-media-purge.integration.test.ts`
  - `npx vitest run src/features/seeds/test/integration/seed-repeater-media-purge.integration.test.ts src/features/seeds/test/integration/seed-atomicity.integration.test.ts`
  - `npx vitest run src/factory.operations-parity.test.ts`
- From `packages/core/`: `npx vitest run src/entry-templates src/operations`
- `pnpm lint`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `entry_templates` exists after `pnpm beech db:migrate`; the DDL matches Task 3 byte for byte (comments aside).
- [ ] `field_values` never contains an alias as a key; every key matches `^br_[A-Za-z0-9]+$`.
- [ ] Confidential values are stored as `{ enc }` via `IPrivacyService.encrypt`; no plaintext of a confidential value in D1.
- [ ] Confidential values are returned only to callers holding `content:read` AND `content:create` on the seed; others see the alias in `concealed`, cannot write such values (403) and cannot erase them through PATCH.
- [ ] Restricted fields and unknown aliases (including `slug`, `status`) are refused with their 422 codes; nothing is written.
- [ ] Name trimmed, 1–80 characters, unique per seed case-insensitively (409); at most 20 per seed (409), enforced inside the SQL write.
- [ ] Partial and empty templates are accepted; required fields are not enforced.
- [ ] Every route is in `OPERATION_CATALOG`, in `PROTECTED_ROUTES` with the permission of Task 7, and mounted before `contentCrudApp`; `factory.operations-parity.test.ts` passes unchanged.
- [ ] No new OAuth scope, no new RBAC permission, `SCOPE_GRANT_REQUIREMENTS` unchanged.
- [ ] Create, update and delete log an `entry_template` activity entry.
- [ ] The seed purge drop deletes the seed's templates in the same batch; soft delete keeps them.
- [ ] `packages/core/src/entry-templates/*` imports nothing outside `packages/core` and does no I/O beyond the injected `IPrivacyService`.
- [ ] No import between `apps/api/src/features/*` slices; no dashboard or MCP package file changed.
- [ ] Every test file follows `testing_conventions.md` (tier, SPDX header, four zones, status first, persisted-state and nothing-changed assertions, no `any`).
- [ ] The name "entry template" is used everywhere; nothing introduced is named plain "template" in a way that collides with Seed Builder seed templates.
- [ ] All Section 5 commands pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

The executor MUST NOT build or modify:

- Prefill (`/prefill`), the per-value type check at use, the "all values discarded" notice, and create-entry-from-template with overrides. These are roadmap §2 `EntryTemplateApply`.
- Dynamic expressions: the grammar extension, the `{{` escape, date/datetime precision, coercion, save-time expression checks, and moving the automations parser. Also the MCP integration-prompt text. These are roadmap §3 `EntryTemplateExpressions`. In this sprint `{{…}}` is literal text.
- Media usage view and orphan/purge accounting for template file references. Roadmap §4 `EntryTemplateMediaReferences`.
- Any `apps/dashboard` change: the "New" dropdown, the template list, prefill in the entry dialog, the activity label and locale keys. Roadmap §5 `EntryTemplatesMenuDashboard`.
- Template mode in the entry dialog, rename/delete UI, and expression input in date fields. Roadmap §6 `EntryTemplateAuthoringDashboard`. The legacy `src/pages/entry-editor.tsx` is never extended.
- `packages/mcp` tool definitions (agents reach the five operations through the catalog and `beech_search`).
- Anything excluded by the brief (§5), now or later:
  - personal templates, default or auto-applied templates, scheduled templates, nested templates
  - a dedicated RBAC permission or OAuth scope
  - "save entry as template", a "current user" value
  - description, icon, ordering or tags; trash or versioning
  - schema export/plan/apply inclusion, public API, client SDK, R2 storage
- Pre-filling `slug` or `status`.
- Seed Builder "seed templates" (`packages/cli`, Seed Builder UI): not touched.
- An `If-Match` / OCC precondition on templates.
