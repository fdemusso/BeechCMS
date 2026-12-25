# Sprint 2 — EntryTemplateApply

Feature: Entry Templates (roadmap: `backlog/ROADMAP.md` §2). Planned 2026-12-07, a follow-up to Sprint 1
`EntryTemplateStorage` (archived in `docs/Sprints/EntryTemplateStorage/`, commit `2a6934bb`).
Graph at planning time: 34 631 nodes, 50 761 edges, 3 266 communities (`graphify update . --force` run first).

### Pre-Computation Analysis

**a) God nodes identified via the CLI**

| Node | Source | Degree | Why it matters here |
|---|---|---|---|
| `createBeechApp()` | `apps/api/src/factory.ts:L108` | 190 | Mounts `protectedRoutes`. The parity test builds it to enumerate every route. |
| `validateAndSanitizeSeedPayload()` | `packages/core/src/engine/validation/index.ts:L415` | 28 | The one value validator. Prefill reuses it, per value, as the "fits the current type" check. |
| `createHandler()` | `apps/api/src/features/content/handlers/create.ts:L31` | 18 | The entry creation path. Its body becomes the shared `createEntry` helper that both creation routes call. |
| `openEntryTemplateValues()` | `packages/core/src/entry-templates/entry-template.ts:L143` | 7 | Turns the stored blob into alias-keyed values. It is the first step of the single resolution point. |
| `contentCrudApp` | `apps/api/src/features/content/crud.router.ts:L33` | 5 | Mounted after `contentEntryTemplatesApp`. Its `/:slug/:id` wildcards must never see the new paths. |
| `OPERATION_CATALOG` | `packages/core/src/operations/catalog.ts:L93` | 4 | Every new route needs exactly one entry (parity test). |
| `permissionMiddleware()` | `apps/api/src/middleware/permission.middleware.ts:L298` | 3 | The RBAC gate. A row names one permission, so the second permission (`content:read`) needs a router middleware that answers with the same 403. |

Path checks:
- `graphify path "contentEntryTemplatesApp" "contentCrudApp"` → `contentEntryTemplatesApp ← routes.ts → contentCrudApp`. The only link between the two routers is the composition root. `createEntry` is imported file-to-file inside the `content` slice (`handlers/entry-templates.ts` → `handlers/create.ts`), so no slice boundary is crossed.
- `graphify explain "createHandler()"` → callers are `crud.router.ts` and `index.ts`. Inside the slice, its callees are `normalizeBody`, `contentValidationProblem`, `logContentActivity`, `dispatchContentAutomation` and `handleContentDatabaseError` (`helpers.ts`). The others are `applyPrivacy` (`shared/policies`), `loadLocaleConfig` (`shared/localization`) and core. Every callee is reachable from `handlers/entry-templates.ts` without a new import edge outside the slice.

**b) Architectural boundaries affected**

- `@beechcms/core`: `entry-templates/entry-template.ts` gains one pure function (`checkEntryTemplateValuesForUse`) and two types (`EntryTemplateUseCheck`, `EntryTemplatePrefill`). `operations/catalog.ts` gains 2 agent entries. No new module, and no change to `index.ts` (already `export *`).
- `apps/api`:
  - `middleware/permission.middleware.ts`: one new export, `requireSeedPermission(permission)`.
  - 2 RBAC rows in `PROTECTED_ROUTES`.
  - content slice:
    - `handlers/create.ts`: `createHandler` body extracted to the exported `createEntry`.
    - `handlers/entry-templates.ts`: the resolution point plus 2 handlers.
    - `entry-templates.router.ts`: 2 routes.
  - No migration and no repository change: Sprint 1's storage is read as-is.
- `apps/dashboard`: **untouched**. `hc<AppType>()` picks up the 2 routes. Nothing consumes them until Sprint 5.
- `packages/mcp`: untouched. Agents reach the 2 operations through the catalog and `beech_search`.
- `docs/reference/internal-content.md`: the Entry Templates section gains the two routes.

**c) `graphify affected` impact analysis**

- `affected "createHandler()" --depth 2` → `crud.router.ts`, `index.ts`, `kanban-move.test.ts`, `list.test.ts`, `update.test.ts`, `routes.ts`, `factory.ts`. `createHandler` keeps its name, signature and route. Only its body moves into `createEntry`, so every entry-create suite (`content-crud-contract`, `content-localization`, `content-repeater`, `content-slug`, the flow tests) must stay green unchanged. They are the regression net for the extraction.
- `affected "openEntryTemplateValues()" --depth 2` → `openTemplate`, `getEntryTemplateHandler`, `createEntryTemplateHandler`, `updateEntryTemplateHandler`, `entry-template.test.ts`. The function is called, not changed, so Sprint 1's authoring routes are unaffected.
- `affected "permissionMiddleware()" --depth 2` → `factory.ts`/`createBeechApp()` and every flow and integration suite built on it. The gate function is not modified: one sibling export and two rows are added. `requireActiveAccount()` (same file, `affected` → `consent.router.ts`, `permission.middleware.test.ts`, `factory.ts`) is the precedent for a feature importing a middleware from this module.
- `affected "contentEntryTemplatesApp" --depth 2` → `routes.ts`, `factory.ts`. The mount position stays where Sprint 1 put it, ahead of `contentTrashApp` / `contentCrudApp`.
- `affected "validateAndSanitizeSeedPayload()" --depth 1` → 7 API callers (create, update, bulk, kanban-move, prepareValues, two automation executors, public sanitize) plus core tests. The function is called, not changed.
- `affected "OPERATION_CATALOG" --depth 2` (Sprint 1 result, unchanged edges) → `catalog.test.ts`, `match.ts`, `match.test.ts`, `core/src/index.ts`. Entries are appended. Re-run `catalog.test.ts` and `factory.operations-parity.test.ts`.

### VETO Audit

- **YAGNI:** two routes, one core function, one extracted helper and one middleware export. Nothing else. There is no new table, no new error code (the 403 reuses the gate's `forbidden`, the 400s reuse the entry-create codes), no new permission and no new scope. The prefill answers only what a client needs to fill a dialog: values, issues and the all-discarded flag. It does not repeat the template id or name, because the caller already has them from the list. Expressions, media usage and every UI are deferred (Section 7).
- **Botanical invariant:** no new SQL. Template values leave storage only through `openEntryTemplateValues` (Branch ID → alias in core). Entries are created only through the extracted `createEntry`, which is the existing `createHandler` path: `validateAndSanitizeSeedPayload` → `applyPrivacy` → `mergeLocalizedFields` → `repository.create`. No query touches `content_*` outside the repository.
- **VSA:** all API code stays in the `content` slice. `handlers/entry-templates.ts` imports `createEntry` from `./create`, a sibling file in the same slice. `requireSeedPermission` lives in `apps/api/src/middleware/`, shared infrastructure that features already import (`consent.router.ts:L9` imports `requireActiveAccount` from the same file). Zero cross-slice imports.
- **Cloudflare purity:** request-scoped work only, no background job, no R2.
- **Rejected during audit:**
  1. A new `PROTECTED_ROUTES` requirement kind ("all of these permissions"). It would change the gate, its unit tests and the parity test's row checks to serve two routes. A router middleware gives the same 403 with zero gate change.
  2. Pre-filtering invalid template values in create-from-template. An agent would get an entry silently missing a template value. The merged body goes through the normal validation instead, and the agent fixes the value by overriding that alias (brief rule 11, "fully validated").
  3. Returning the sanitized `validation.data` from prefill. For localized fields it is a `LocalizedPatch`, not the dictionary the authoring `GET` returns. Prefill returns the opened value unchanged, so Sprints 5–6 see one value shape.
  4. A dedicated prefill-issue type. Issues are the engine's `ValidationDetail`, the same shape as `content-validation-failed.errors`, so Sprint 5 maps both through one field-error path.
  5. Logging an activity entry for prefill. It is a read.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprint 1 made templates storable. This sprint makes them usable, and it fixes the one place where a stored template
becomes values for an actor: `openEntryTemplateForUse`, a private function in `handlers/entry-templates.ts`. Both
new routes go through it. Sprint 3 plugs expression resolution into that function and nowhere else (brief rule 12:
"one place resolves dynamic values and applies permission filtering: the server"). The dashboard menu (Sprint 5)
needs the prefill contract fixed first. So the order is apply (here), then expressions (into this point), then UI.

- **VSA:** create-from-template must be the same code path as `POST /:slug` (roadmap §2). Extracting `createEntry`
  inside the `content` slice gives both routes one body and needs no cross-slice import. This is why Sprint 1 put
  templates in this slice.
- **Botanical Engine:** values cross the boundary in core (`openEntryTemplateValues`: `br_XX` → alias) and are checked
  by the engine's own validator. An entry is written only by the existing create path. Templates never reach
  `content_*` by any other route.

MCP agents get "create an entry from a template, with overrides" (brief user story) as soon as the catalog entry
lands. Editors see nothing until Sprint 5 (roadmap rollout invariant).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Sprint 1 output (the base this sprint builds on)**
- Core: `packages/core/src/entry-templates/entry-template.ts`
  - `openEntryTemplateValues(seed, stored, privacy, { canReadConfidential, localeConfig })` L143. It never throws. It drops deleted and restricted branches and unregistered locales, and conceals sealed values from callers without read+create. It does not type-check.
  - `EntryTemplateRecord` L42, `StoredEntryTemplateValues` L40.
- Handlers: `apps/api/src/features/content/handlers/entry-templates.ts`
  - `requireEntryTemplate` L74: 404 before `zodJson`.
  - `canReadConfidential` L82: `content:read` AND `content:create`.
  - `openTemplate` L131: the authoring projection.
  - `seedNotFound` L36 and `templateNotFound` L40: local problem helpers.
- Router: `entry-templates.router.ts:L27-32`, one method chain: `requireSeed` → `requireEntryTemplate` → `zodJson` → handler.
- Mount: `routes.ts`. `contentEntryTemplatesApp` sits right after `contentViewsApp` and before `contentTrashApp` / `contentCrudApp`.
- RBAC rows: `permission.middleware.ts:L149-153`, ahead of the generic `/api/content/([^/]+)/[^/]+…` rows (L162-175).
- Catalog: `catalog.ts:L225-229`, ids `entrytemplates.*` (lowercase domain: `catalog.test.ts` regex `/^[a-z]+\.[a-z][a-zA-Z]*$/`).

**Entry creation path** (`handlers/create.ts:L31-125`, mounted `crud.router.ts:L38` as
`.post('/:slug', requireSeed, zodJson(contentEntryBodySchema, rejectInvalidContentBody), createHandler)`), in order:
1. seed lookup (404 `content-seed-not-found`)
2. `normalizeBody`
3. `slug` → `slugify`; `status` via `cleanStr`, default `'draft'`, 400 `content-invalid-status`
4. strip `slug` and `status` from the data
5. `loadLocaleConfig`
6. `validateAndSanitizeSeedPayload(seed, data, { operation: 'create', allowNull: false, requireAtLeastOneValidField: true, enforceRequiredFields: true, idGenerator, localeConfig })`
7. dangerous markup → 422; details → `contentValidationProblem` (400 `content-validation-failed`, `errors: ValidationDetail[]`)
8. `applyPrivacy` → 501 on `PrivacyPolicyError`
9. `mergeLocalizedFields`, then `resolveLocalizedFields`
10. id mint and slug fallback
11. `repository.create`
12. `logContentActivity('create')` and `dispatchContentAutomation('create')`
13. 201 `{ id }`. Database errors go through `handleContentDatabaseError`.

- `contentEntryBodySchema` (`crud.schema.ts`) is `z.custom<Record<string, unknown>>()`. It refuses nothing. A non-JSON body is refused by `zodJson` through `rejectInvalidContentBody` (`handlers/update.ts:L35`, 400 `content-invalid-json`). An empty body is also non-JSON.

**Validation result** (`core/src/engine/validation/index.ts`)
- `ValidationDetail { field, expected, received, message }` L27. `field` is a path (`title`, `summary.en`, `items[0].x`).
- When zod parsing fails, `data` is `{}` for the whole payload (L440-451). One bad value empties every other value, so a per-value check must validate one alias at a time.
- A dangerous-markup issue also yields a `details` entry (L376-397).
- Exported from core through `index.ts:L19`.

**RBAC**
- `PROTECTED_ROUTES` names one permission per row. First match wins.
- The gate refuses with `forbidden(code, detail)` (`permission.middleware.ts:L237`): body `{ error, error_description }`, status 403. It is module-private.
- `requireActiveAccount()` (same file) is the precedent for an exported router-level middleware that reuses that shape.
- Scopes come from `:slug` through `perm(permission, 'capture1')`. An in-request check uses `hasPermission(await resolveEffectivePermissions(context), permission, slug)` (`shared/rbac/effective-permissions.ts:L27`).

**Catalog risk**
- `content.create` uses `publishWhenStatusPublished` (`catalog.ts`): `publish` iff the body's trimmed `status` is `'published'`, otherwise `write`. The agent intent gate reads that risk.
- Ghost-collision check for the new 5-segment paths:
  - The only existing 5-segment content route is `POST /api/content/:slug/:id/draft/publish`.
  - A probe `POST /api/content/x/entry-templates/draft/publish` resolves to `drafts.publish` in Hono and in the catalog. The last segment differs from `/entries`, so the routes never overlap.
  - No GET route has 5 segments.

**Test material**
- `content-entry-templates.integration.test.ts` has a file-local seed `et_contacts` (L21-31) and these file-local helpers:
  - `assignEditor(slug, permissions)` L69
  - `createTemplate` L81
  - `problemSlug` L88
  - `countTemplates` L93
- Canonical `posts`: `br_01` `title` (text, required), `br_05` `view_count` (number) (`packages/testing/src/seeds/canonical.seeds.ts:L38-42`).
- Entry counts in integration tests use `SELECT COUNT(*) AS n FROM content_posts` (`content-crud-contract.integration.test.ts:L50`).
- The core unit suite `entry-template.test.ts` has the file-local `CONTACTS` seed (L20-31): `count` number, `summary` localized, `LOCALES`.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Edit:
1. `packages/core/src/entry-templates/entry-template.ts`: `EntryTemplateUseCheck`, `EntryTemplatePrefill`, `checkEntryTemplateValuesForUse`.
2. `packages/core/src/entry-templates/entry-template.test.ts`: one new `describe`.
3. `packages/core/src/operations/catalog.ts`: 2 entries after `entrytemplates.delete` (L229).
4. `apps/api/src/middleware/permission.middleware.ts`: export `requireSeedPermission`, plus 2 rows after L153.
5. `apps/api/src/features/content/handlers/create.ts`: extract `createEntry`. `createHandler` delegates to it.
6. `apps/api/src/features/content/handlers/entry-templates.ts`: `openEntryTemplateForUse`, `prefillEntryTemplateHandler`, `createEntryFromTemplateHandler`.
7. `apps/api/src/features/content/entry-templates.router.ts`: 2 routes.
8. `apps/api/src/features/content/test/integration/content-entry-templates.integration.test.ts`: 2 new `describe` blocks and an updated docblock.
9. `docs/reference/internal-content.md`: Entry Templates section.
10. `stages/01_sprint_planning/output/backlog/ROADMAP.md`: mark Sprint 1 done and Sprint 2 next (done at planning time, see Task 9).

Create: nothing.

Excluded: any dashboard or MCP package file, any migration, expressions, media usage (Section 7).

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Core: per-value use check (`packages/core/src/entry-templates/entry-template.ts`)

Decision: one pure function beside `openEntryTemplateValues`. It reuses `validateAndSanitizeSeedPayload` one alias at
a time, because a failed zod parse empties `data` for the whole payload (validation `index.ts:L440-451`), and brief
rule 5 says an invalid value must not block the rest.

Types and signature (verbatim):

```ts
import type { IIdGenerator } from '../common/id-generator.js'
import { validateAndSanitizeSeedPayload, type ValidationDetail } from '../engine/validation/index.js'

/** Values of a template checked against the seed's current field types. */
export interface EntryTemplateUseCheck {
  /** Alias-keyed values that still fit their field, unchanged (the opened shape, not the sanitized output). */
  values: Record<string, unknown>
  /** The engine's validation details for every value left out; `field` is the engine's path (`count`, `summary.en`). */
  issues: ValidationDetail[]
}

/** The answer of `GET /api/content/:slug/entry-templates/:templateId/prefill`. */
export interface EntryTemplatePrefill {
  values: Record<string, unknown>
  issues: ValidationDetail[]
  /** The template stored at least one value and none survived (deleted fields, incompatible values). */
  allValuesDiscarded: boolean
}

export interface CheckEntryTemplateValuesForUseOptions {
  idGenerator: IIdGenerator | undefined
  localeConfig: LocaleConfig | undefined
}

export function checkEntryTemplateValuesForUse(
  seed: Seed,
  values: Record<string, unknown>,
  options: CheckEntryTemplateValuesForUseOptions,
): EntryTemplateUseCheck
```

Behaviour:
- For each `[alias, value]` of `values`, in input order: call `validateAndSanitizeSeedPayload(seed, { [alias]: value }, { operation: 'update', allowNull: false, requireAtLeastOneValidField: false, enforceRequiredFields: false, idGenerator, localeConfig })`. These are exactly the options Sprint 1 uses at save (`handlers/entry-templates.ts:L114-121`), so "fits" means the same at use as at save.
- If `details` is empty, keep `values[alias]` **unchanged** (the input value, not `validation.data`).
- Otherwise drop the alias and append every detail to `issues`. Dangerous markup also produces a detail, so it is covered.
- It never throws. The same input always gives the same output. It does not decrypt, resolve or filter permissions; the caller passes opened values.
- `IIdGenerator` comes from `common/id-generator.js`, the module core's validator already imports it from (`engine/validation/index.ts:L6`). `LocaleConfig` is already imported in this file.

### Task 2 — RBAC: second per-seed permission (`apps/api/src/middleware/permission.middleware.ts`)

Decision: the routes are gated on `content:create` by their row. `content:read` is added by an exported middleware
that reuses the module-private `forbidden()` (L237). Brief §4 asks for a refusal "consistent with the RBAC denial used
elsewhere", and this way the second refusal is byte-identical to the gate's.

Signature (verbatim), placed after `requireActiveAccount`:

```ts
/**
 * A second per-seed permission for a route whose PROTECTED_ROUTES row can name only one. The scope is the
 * `:slug` route param; the refusal is this gate's own 403 `forbidden`, so a caller cannot tell which check failed.
 * Registered in a slice router after `requireSeed`.
 */
export function requireSeedPermission(permission: Permission): MiddlewareHandler<AppEnv>
```

Behaviour:
- `hasPermission(await resolveEffectivePermissions(context), permission, context.req.param('slug'))`.
- If false: `forbidden(PERMISSION_ERRORS.FORBIDDEN, "This endpoint requires '<permission>' on scope '<slug>'.")`, the same detail format as the gate's L349.
- If true: `next()`.
- `resolveEffectivePermissions` is memoised per request (the gate already resolved it), so this adds no D1 read.
- Import `MiddlewareHandler` and `AppEnv` as types. `AppEnv` is `{ Bindings: Env; Variables: Variables }` (`types.ts:L305`), the shape the module already uses.

**RBAC rows** (verbatim), inserted directly after L153 (the last entry-template row), before every generic row:

```ts
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+\/prefill$/, requirement: perm('content:create', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+\/entries$/, requirement: perm('content:create', 'capture1') },
```

The Sprint 1 rows end in `[^/]+$`, so they never match these 5-segment paths. No ordering hazard exists.

### Task 3 — Extract the creation path (`apps/api/src/features/content/handlers/create.ts`)

Decision: move the body of `createHandler` after the seed lookup into an exported function in the same file. Reason:
one code path for both creation routes (roadmap §2) without a new file.

```ts
/**
 * Creates one entry of `seed` from an entry write body (alias-keyed fields plus the envelope keys `slug`
 * and `status`): validation, privacy, localization, persistence, activity and automation. The one path
 * behind `POST /:slug` and `POST /:slug/entry-templates/:templateId/entries`.
 */
export async function createEntry(context: Context<AppEnv>, seed: Seed, body: Record<string, unknown>): Promise<Response>
```

- `createHandler` keeps its signature. It does the seed lookup (404), then `return createEntry(context, seed, normalizeBody(context.req.valid('json')))`.
- `createEntry` holds steps 3–13 of Section 2, moved verbatim. `slug` in `logContentActivity` / `dispatchContentAutomation` becomes `seed.slug`. Behaviour, status codes and error types are unchanged.
- `Seed` is imported as a type from `@beechcms/core`.
- No test of the direct create path changes. If one has to change, the extraction is wrong.

### Task 4 — The resolution point and the two handlers (`apps/api/src/features/content/handlers/entry-templates.ts`)

**`openEntryTemplateForUse`** (module-private, the single resolution point, brief rule 12):

```ts
/**
 * The one place a stored template becomes values for an actor who may use it (content:read AND content:create,
 * already enforced by the route). Sprint 3 resolves dynamic expressions here, and nowhere else.
 */
async function openEntryTemplateForUse(context: AppContext, seed: Seed, record: EntryTemplateRecord): Promise<{
  values: Record<string, unknown>
  localeConfig: LocaleConfig | undefined
}>
```

- `localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)`, loaded once and returned so callers do not reload it.
- `openEntryTemplateValues(seed, record.values, context.get('privacyService'), { canReadConfidential: true, localeConfig })`.
  - `canReadConfidential: true` is a constant. Both routes reach this function only after `content:create` (gate) and `content:read` (`requireSeedPermission`). Do not call `canReadConfidential()` again.
  - `concealed` is therefore always empty and is ignored.
- It returns the opened values, with no type check and no filtering. Each caller decides what to do with invalid values.

**`prefillEntryTemplateHandler`**: `GET /:slug/entry-templates/:templateId/prefill`, typed
`Context<AppEnv, '/:slug/entry-templates/:templateId/prefill'>`.
- Seed lookup (`seedNotFound`), then `repository.get(slug, templateId)` (`templateNotFound`). The middleware already checked both. The repeat narrows the types, as `getEntryTemplateHandler` L161-167 does.
- `openEntryTemplateForUse`, then `checkEntryTemplateValuesForUse(seed, opened.values, { idGenerator: context.get('idGenerator'), localeConfig })`.
- `allValuesDiscarded = Object.keys(record.values).length > 0 && Object.keys(check.values).length === 0`.
- Answers 200 `EntryTemplatePrefill` (`{ values, issues, allValuesDiscarded }`).
- No activity log, no write.
- Deleted-field values disappear without an issue (brief rule 5, "discarded on read without error"). Only values whose field still exists and no longer fits become `issues`.

**`createEntryFromTemplateHandler`**: `POST /:slug/entry-templates/:templateId/entries`, typed
`Context<AppEnv, '/:slug/entry-templates/:templateId/entries', ZodJsonInput<typeof contentEntryBodySchema>>`.
- Seed and template lookup as above.
- `openEntryTemplateForUse`, then `createEntry(context, seed, { ...opened.values, ...normalizeBody(context.req.valid('json')) })`.
- Merge rules:
  - A body key replaces the template value for that alias whole, locale dictionary included. Reason: one predictable rule; a partial-locale merge would be a second localization semantics.
  - `slug` and `status` come only from the body. Templates never hold them (Sprint 1 refuses them).
  - Unknown aliases in the body are refused by `createEntry`'s normal validation (400 `content-validation-failed`).
- Template values are **not** pre-filtered. A stored value that no longer fits its field, and that the body does not override, fails the request with 400 `content-validation-failed` naming that field (brief rule 11, "fully validated"). Required fields covered by neither source fail the same way.
- Answers whatever `createEntry` answers: 201 `{ id }` on success.
- Activity and automation are those of a direct create (`entityType: 'content'`, action `create`). There is no template-specific activity entry.
- Imports: `createEntry` from `./create`, `normalizeBody` from `./helpers`, `contentEntryBodySchema` (type) from `../crud.schema`, and `checkEntryTemplateValuesForUse` and `LocaleConfig` (type) from `@beechcms/core`. All are inside the slice or from core.

### Task 5 — Router (`apps/api/src/features/content/entry-templates.router.ts`)

Append to the existing chain, after the `.delete(...)` line. Copy the middleware order of L30-31:

```
  .get('/:slug/entry-templates/:templateId/prefill', requireSeed, requireSeedPermission('content:read'), requireEntryTemplate, prefillEntryTemplateHandler)
  .post('/:slug/entry-templates/:templateId/entries', requireSeed, requireSeedPermission('content:read'), requireEntryTemplate, zodJson(contentEntryBodySchema, rejectInvalidContentBody), createEntryFromTemplateHandler)
```

- Refusal order (part of the contract):
  1. the gate's 403 for a caller without `content:create`
  2. 404 unknown seed
  3. 403 for a caller without `content:read`
  4. 404 unknown template
  5. 400 non-JSON body
  6. creation errors
- The permission check precedes the template lookup, so a caller who cannot use templates cannot probe which template ids exist.
- `rejectInvalidContentBody` comes from `./handlers/update`, as `crud.router.ts` imports it. `contentEntryBodySchema` comes from `./crud.schema`.
- Update the router docblock: the two use routes need `content:create` (row) plus `content:read` (middleware).
- `requireEntryTemplate` is typed for `'/:slug/entry-templates/:templateId'`. If TypeScript refuses it on the longer paths, widen its path type parameter to `string`. Its body reads only `slug` and `templateId`, which both paths carry.

### Task 6 — Catalog (`packages/core/src/operations/catalog.ts`)

Verbatim, after `entrytemplates.delete` (L229):

```ts
  agent('entrytemplates.prefill', 'GET', '/api/content/:slug/entry-templates/:templateId/prefill', 'content:read', 'read', 'Read the values an entry template pre-fills, checked against the current fields', DOCS_CONTENT),
  agent('entrytemplates.createEntry', 'POST', '/api/content/:slug/entry-templates/:templateId/entries', 'content:write', publishWhenStatusPublished, 'Create an entry from an entry template, with optional overriding values', DOCS_CONTENT),
```

- `createEntry` uses `publishWhenStatusPublished` because it is an entry creation. A body with `status: 'published'` is a publish, exactly as for `content.create`, so the agent intent gate treats both alike.
- `prefill` is `content:read` / `read`: it writes nothing. RBAC still demands `content:create`.
- No new OAuth scope (brief rule 10). `SCOPE_GRANT_REQUIREMENTS` is unchanged (`content:read` and `content:write` already fold to `'authenticated'`).

### Task 7 — Reference docs (`docs/reference/internal-content.md`, section `## Entry Templates`, L656)

- First paragraph: replace "prefill and create-from-template arrive later" with a sentence saying templates are used through the two routes below. Keep "Values are literal".
- Route table: add the two routes with the permission text `content:create` and `content:read`.
- New sub-block **Using a template**:
  - `GET …/prefill` answers `200` `{ values, issues, allValuesDiscarded }`, with a JSON example. `issues` items have the shape of `content-validation-failed.errors`. Values of deleted fields are dropped silently. Values that no longer fit their field are left out and listed in `issues`. `allValuesDiscarded` is true when the template stored values and none survived. Nothing is created.
  - `POST …/entries`: the body is an entry write body (alias-keyed fields plus optional `slug`, `status`); send `{}` for no overrides. A body key replaces the template value for that field, all locales included. The result is validated and created exactly like `POST /api/content/:seed` and answers `201 { id }`. Required fields and stale template values not overridden fail with `400 content-validation-failed`.
  - Confidential values are applied decrypted. The caller holds `content:read` and `content:create` by construction.
- Error table: add rows for `403` with body `{ "error": "forbidden" }` (a caller without `content:create` or without `content:read` on the seed), and `400 content-invalid-json` (non-JSON body on `POST …/entries`). Note that every create error of `POST /api/content/:seed` applies to `POST …/entries`.
- Do not document expressions or any dashboard behaviour.

### Task 8 — Tests

**Unit (extend): `packages/core/src/entry-templates/entry-template.test.ts`**
- Fixture source: the existing file-local `CONTACTS` seed (L20-31) and `LOCALES` (L38). `idGenerator: undefined` (the fixture has no relation branch).
- `describe('checkEntryTemplateValuesForUse')`:
  - keeps every value that fits its field and reports no issue
  - leaves out a value that no longer fits its field type (`count: 'many'`), reports an issue whose `field` is `count`, and keeps the other values
  - returns a kept localized dictionary unchanged rather than the engine's sanitized patch

**Integration (extend): `apps/api/src/features/content/test/integration/content-entry-templates.integration.test.ts`**
- Tier: integration (real D1, full middleware chain). Extend this file instead of creating one: it already owns the fixtures and helpers (`et_contacts`, `assignEditor`, `createTemplate`, `problemSlug`), and Rule 3.12 forbids importing them into another test file.
- Docblock: replace "Prefill and create-from-template are out of this suite's scope" with the coverage of the two use routes.
- Stale values are arranged by an SQL `UPDATE entry_templates SET field_values = ?` with a hand-written `br_` blob. This is deliberately malformed input (Rule 3.5 exception), and a comment must name it: a field whose type changed after the template was saved cannot be reached through the API.
- Entry counts use `SELECT COUNT(*) AS n FROM content_posts`, the idiom of `content-crud-contract.integration.test.ts:L50`.
- `describe('GET /api/content/:slug/entry-templates/:templateId/prefill')`:
  - answers 200 with the template's alias-keyed values, no issues and `allValuesDiscarded: false` for an admin (`posts`)
  - returns a confidential value decrypted to a holder of exactly `content:read` + `content:create` (`et_contacts`, template created by admin, editor via `assignEditor`)
  - leaves out a stored value that no longer fits its field (`br_05` holding a string), lists an issue with `field: 'view_count'`, and still returns `title`
  - answers `allValuesDiscarded: true` with empty values when every stored value belongs to a branch id the seed no longer has
  - answers `allValuesDiscarded: false` with empty values for a template saved empty
  - refuses a holder of `content:create` without `content:read` with 403 `error: 'forbidden'` (the router middleware)
  - refuses a holder of `content:read` + `content:update` without `content:create` with 403 `error: 'forbidden'` (the route gate)
  - answers 404 `content-entry-template-not-found` for a template id of another seed
- `describe('POST /api/content/:slug/entry-templates/:templateId/entries')`:
  - creates an entry from the template values and answers 201 with a UUIDv4 id. `GET /api/content/posts/:id` returns the template's `title` and `view_count`.
  - lets a body value replace the template value for the same alias and keeps the template's other values
  - applies `slug` and `status` from the body
  - refuses with 400 `content-validation-failed` (an `errors` item with `field: 'title'`) when the required title is in neither the template nor the body. The `content_posts` count is unchanged.
  - refuses with 400 `content-validation-failed` naming `view_count` when a stale template value is not overridden. The `content_posts` count is unchanged.
  - creates the entry when the body overrides that stale value
  - applies a confidential template value for a holder of exactly `content:read` + `content:create` (`et_contacts`). The entry read back by admin carries the plaintext.
  - refuses a holder of `content:create` without `content:read` with 403 `error: 'forbidden'` and creates no entry
  - answers 404 `content-entry-template-not-found` for an unknown template before reading a non-JSON body, and creates no entry
  - records one `content` `create` activity entry for the new entry id, as a direct create does. Read `activity_logs` as the file's `activity log` describe does.

**Regression net (existing, must stay green unchanged):**
- the direct-create suites: `content-crud-contract`, `content-localization`, `content-repeater`, `content-slug`, `content-envelope-visibility` integration
- `apps/api/test/flow/*`
- `factory.operations-parity.test.ts`, `catalog.test.ts`, `match.test.ts`, `permission.middleware.test.ts`

### Task 9 — Roadmap bookkeeping (done at planning time)

`output/backlog/ROADMAP.md`:
- Sprint 1 is marked done, with its archive path.
- Sprint 2 is marked **NEXT** and points to this plan.
- §3 names `openEntryTemplateForUse` as the resolution point.
- One decision is recorded: create-from-template validates without pre-filtering.

The executor does not edit it.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm run build` in `packages/core/`
- `npx tsc --noEmit` in `packages/core/`, `packages/testing/`, `apps/api/`
- `npx tsc --noEmit` in `apps/dashboard/` (the `AppType` change must not break the typed client)
- From `packages/core/`: `npx vitest run src/entry-templates src/operations`
- From `apps/api/`:
  - `npx vitest run --config vitest.workers.config.ts src/features/content/test/integration/content-entry-templates.integration.test.ts`
  - `npx vitest run --config vitest.workers.config.ts src/features/content/test/integration/content-crud-contract.integration.test.ts src/features/content/test/integration/content-localization.integration.test.ts src/features/content/test/integration/content-repeater.integration.test.ts src/features/content/test/integration/content-slug.integration.test.ts`
  - `npx vitest run src/factory.operations-parity.test.ts src/middleware/permission.middleware.test.ts`
- `pnpm beech test --diff`
- `pnpm lint`
- `graphify update .`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `GET …/prefill` answers `{ values, issues, allValuesDiscarded }`. Values are alias-keyed, decrypted and unchanged in shape. Stale-typed values are left out and reported as `ValidationDetail`. Deleted-field values are dropped without an issue.
- [ ] `allValuesDiscarded` is true only when the stored blob had at least one entry and no value survived.
- [ ] `POST …/entries` creates the entry through `createEntry`, the same function `createHandler` calls. There is no second validation, privacy or persistence path.
- [ ] Body keys replace template values per alias. `slug` and `status` come only from the body. Missing required fields and stale template values that are not overridden fail with 400 `content-validation-failed`, and nothing is created.
- [ ] Both routes require `content:create` (gate row) and `content:read` (`requireSeedPermission`). Both refusals are 403 `{ error: 'forbidden' }`, and the read check runs before the template lookup.
- [ ] `openEntryTemplateForUse` is the only caller of `openEntryTemplateValues` for use (as opposed to authoring), and both new handlers go through it.
- [ ] `createHandler`'s observable behaviour is unchanged: every existing direct-create test passes without edits.
- [ ] Both routes are in `OPERATION_CATALOG` (Task 6 verbatim) and in `PROTECTED_ROUTES` (Task 2 verbatim), mounted through `contentEntryTemplatesApp`. `factory.operations-parity.test.ts` passes unchanged.
- [ ] No new OAuth scope, RBAC permission, error code, migration or table.
- [ ] `checkEntryTemplateValuesForUse` is pure, imports only core modules, never throws, and validates one alias per call.
- [ ] No import between `apps/api/src/features/*` slices. No dashboard or MCP package file changed.
- [ ] Every new or changed test follows `testing_conventions.md` (tier, four zones, status first, nothing-changed assertions on refusals, required comments on the SQL-arranged stale blobs, no `any`).
- [ ] The name "entry template" is used everywhere. Nothing collides with Seed Builder seed templates.
- [ ] All Section 5 commands pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

The executor MUST NOT build or modify:

- Dynamic expressions: the grammar extension, the `{{` escape, date/datetime precision, coercion, save-time expression checks, moving the automations parser, and the MCP integration-prompt text. These are roadmap §3 `EntryTemplateExpressions`, which plugs into `openEntryTemplateForUse`. In this sprint `{{…}}` stays literal text, in prefill and in created entries.
- Media usage view and orphan/purge accounting for template file references: roadmap §4 `EntryTemplateMediaReferences`.
- Any `apps/dashboard` change: the dropdown, the template list, React Query hooks, the dialog pre-fill and the mapping of `issues` to field errors. These are roadmap §5 `EntryTemplatesMenuDashboard`.
- Template mode of the entry dialog and authoring UI: roadmap §6 `EntryTemplateAuthoringDashboard`.
- `packages/mcp` tool definitions. Agents reach the operations through the catalog.
- Changes to Sprint 1's management routes, storage, repository or migration.
- A template-specific activity entry for create-from-template or prefill.
- A new requirement kind in `PROTECTED_ROUTES`, or any change to `permissionMiddleware()` itself.
- Pre-filtering stale values in create-from-template, or merging locale dictionaries between template and body.
- Anything excluded by the brief (§5): personal, default, auto-applied, scheduled or nested templates; a dedicated permission or scope; "save entry as template"; a "current user" value; a public API, client SDK or public create-from-template.
- Seed Builder "seed templates": not touched.
