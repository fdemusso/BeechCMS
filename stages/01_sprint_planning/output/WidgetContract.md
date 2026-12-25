# WidgetContract — one contract for the built-in dashboard widgets

Sprint 1 of 2 of `backlog/ROADMAP.md`. Issue #973.

### Pre-Computation Analysis

- **Domain boundary:** `packages/core/src/dashboard-layout/` (contract, checks, catalog), `apps/api/src/features/dashboard-layout/` (save + new read route), `apps/dashboard/src/features/dashboard/` (registry, host, builder). Agent surface: `packages/core/src/operations`, `packages/cli/src/sdk`, `packages/mcp`.
- **God nodes touched:** `packages/core/src/index.ts` (exports only) and `apps/dashboard/.../registry/builtin-widgets.tsx` (21 registrations; imported by 10 test files through `graphify affected`).
- **Impact (`graphify affected`, grep):** `validateDashboardLayout` has three callers (handler l.53 and l.124, builder dialog l.219) and stays unchanged. `configSchema` is read only by the host. `isWidgetDisabled` has four callers and keeps its name.
- **Existing tests that assert behaviour this sprint changes:**
  - `apps/dashboard/src/features/dashboard/test/unit/builtin-widget-config-fallback.test.tsx`: asserts the fallback to defaults. Delete; replaced by `widget-config-error.test.tsx`.
  - `apps/dashboard/src/features/dashboard/test/unit/dashboard-layout-renderer.test.tsx:192`: same assertion. Rewrite to expect the error in place.
  - `apps/api/src/features/dashboard-layout/test/integration/dashboard-layout.integration.test.ts:73` and `:394`: built-in widgets with invented options (`limit`, `blob`). Change the fixtures to valid options or to a custom type, keep what each test proves.
  - `widget-block.test.tsx`, `widget-ghost.test.tsx`, `config-fields.test.tsx`, `builtin-widgets.test.tsx`, `dashboard-builder-dialog.test.tsx`: read before editing; change only cases that feed invalid options.

### VETO Audit

- Data access: none added. The new route reads a constant. PASS
- Cross-slice imports: none. The API and the dashboard both import from core. PASS
- `br_XX` identity: widgets already store aliases; the brief (rule 9) keeps that. No new storage of aliases outside `config`. PASS
- Migrations: none. PASS

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Today the rules of a widget live in 18 Zod schemas inside the dashboard. The server cannot read them, so it stores anything, and the home hides the damage: `statConfigSchema` ends in `.catch({ statKey: "total" })`, most others use `.catch("")`, and the host replaces an invalid config with `defaultConfig`. The contract moves to core because it is a pure rule that both the Worker and the browser need. Save, home, builder and catalog then read one definition. Filters (sprint 2) become one more option of that contract.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

- `packages/core/src/dashboard-layout/dashboard-layout.ts:103` `config` is `z.record(string, unknown)`. `validateDashboardLayout` (l.257) checks structure and strips widgets of deleted seeds.
- `packages/core/src/dashboard-layout/widget-requirements.ts`: `LOCKED_WIDGET_TYPE = 'core/locked'`, the opaque stand-in an editor sends back for a widget they cannot use.
- `apps/api/src/features/dashboard-layout/dashboard-layout.handler.ts:106-166` `putLayout`: gate, precondition, validation, version, structure, locked widgets, write.
- `apps/api/src/features/widget/widget-access.ts:15` `isExposed`: a column is readable when `filterEntryForActor` returns it untouched. `/timeseries` accepts only `count`, `sum`, `avg` (`widget.ts:316-320`).
- `packages/widget-sdk/src/hooks/use-widget-data.ts:58-66`: for any other formula the hook silently asks for `count`. A chart set to "minimum" shows a count today.
- `apps/dashboard/src/features/dashboard/registry/widget-registry.ts:40`: `DISABLED_WIDGET_TYPES`. `renderer/dashboard-widget-host.tsx:48-55`: fallback to defaults. `builder/ghosts/ghost-utils.ts:41` `widgetNeedsSetup`: `seedSlug === ''`.
- `apps/api/src/public/errors/problem-details.ts:73-93`: `publicProblem` already carries `errors: { field, expected, received, message }[]`.
- `apps/api/src/middleware/permission.middleware.ts:101-109`: layout route rows. Middleware order is unchanged.
- `packages/core/src/operations/catalog.ts:152-155`, `packages/cli/src/sdk/operations.ts:85-91` and `:191` (`PRECONDITION_OPERATIONS`, hand-written), `packages/mcp/src/catalog-search.ts:89` (`toHit`).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

New
- `packages/core/src/dashboard-layout/widget-config-schemas.ts`
- `packages/core/src/dashboard-layout/widget-columns.ts` + `.test.ts`
- `packages/core/src/dashboard-layout/widget-contract.ts` + `.test.ts`
- `packages/core/src/dashboard-layout/widget-config-check.ts` + `.test.ts`
- `apps/api/src/features/setup/demo-dashboard-layout.ts` + `.test.ts`
- `apps/dashboard/src/features/dashboard/components/widget-config-error.tsx`
- `apps/dashboard/src/features/dashboard/lib/widget-config-messages.ts`
- `apps/dashboard/src/features/dashboard/test/unit/widget-config-error.test.tsx`

Edited
- core: `index.ts`, `engine/seeds/dashboard-icons.ts`, `widget/widget.repository.ts`, `operations/types.ts`, `operations/catalog.ts`
- api: `dashboard-layout.handler.ts`, its integration test, `permission.middleware.ts` + test, `widget-access.ts`, `setup/index.ts`
- widget-sdk: `hooks/use-widget-data.ts`, `index.ts`
- dashboard: every `registry/builtin/*-adapter(s).tsx` holding a schema, `builtin-widgets.tsx`, `widget-registry.ts`, `dashboard-widget-host.tsx`, `config-fields.tsx`, `widget-config-sheet.tsx`, `widget-block.tsx`, `widget-ghost.tsx`, `ghost-utils.ts`, `dashboard-builder-dialog.tsx`, five locale files, the tests named above
- agents: `packages/cli/src/sdk/{operations,types}.ts`, `packages/cli/src/lib/agent-templates.ts`, `packages/mcp/src/catalog-search.ts` + test, `packages/mcp/SKILL.md`
- docs: `docs/reference/dashboard-layout.md`, `docs/features/dashboard-builder.md`, `docs/build/custom-widgets.md`, `docs/build/cli-workflows.md`, `CHANGELOG.md`

Deleted: `builtin-widget-config-fallback.test.tsx`.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1 — Schemas (`widget-config-schemas.ts`)

Move the 13 schemas out of the adapters. All are `z.strictObject`, with no `.catch()`: an unknown or wrong option must be reported, not dropped. Each option has a `.describe()` in English, one sentence, because the catalog prints it. State there what kind of field a column option takes.

```ts
export const WIDGET_TIME_WINDOWS = ['week', 'month', 'year', 'all'] as const
export const MAX_TABLE_WIDGET_PAGE_SIZE = 25
export const MAX_PIE_WIDGET_SLICES = 24
export const MAX_TABLE_WIDGET_COLUMNS = 20
```

| Export | Options |
|---|---|
| `widgetFormulaSchema` | discriminated union on `op`: `count`; `sum`/`avg`/`min`/`max` + `column`; `countWhere` + `column`, `value` (non-empty string, number, boolean or null; null counts empty entries); `percentageOf` + `numeratorColumn`, `denominatorColumn` |
| `chartFormulaSchema` | `count`, `sum`, `avg` only: the route supports no other |
| `statWidgetConfigSchema` | `statKey?` (total, visitors, traffic, storage), `seedSlug?`, `formula?`, `window?`, `label?` (max 80), `icon?` (`z.enum(DASHBOARD_ICON_NAMES)`), `showTrend?` |
| `chartWidgetConfigSchema` | `seedSlug`, `formula?` (chart), `window?`, `groupColumn?`, `color?` (hex, 3 or 6 digits) |
| `pieChartWidgetConfigSchema` | `seedSlug`, `column`, `window?`, `donut?`, `limit?` (int 1–24) |
| `dataTableWidgetConfigSchema` | `seedSlug`, `columns?` (1–20 aliases), `pageSize?` (int 1–25), `orderByColumn?`, `orderDirection?` (ASC, DESC) |
| `textWidgetConfigSchema` | `content` (string, may be empty), `align?` (left, center) |
| `recentContentWidgetConfigSchema` | `seedSlug`, `variant?` (list, cards) |
| `pendingDraftsWidgetConfigSchema` | `seedSlug`, `variant?` (counter, list) |
| `publicationStatsWidgetConfigSchema` | `variant?` (trio, single) |
| `quickDraftWidgetConfigSchema` | `variant?` (minimal, expanded) |
| `setupChecklistWidgetConfigSchema` | `variant?` (full, compact) |
| `emptyWidgetConfigSchema` | none |
| disabled types | keep today's options: `activityFeed` (`seedSlug`, `variant?` feed/compact, `limit?`), `mediaGallery` (`seedSlug`, `variant?` grid/unused), `siteStatus` (`variant?` badge/pill-row), `storage` (`variant?` bar/gauge, `totalBytes?`) |

`seedSlug` and every column are non-empty strings. Export the inferred type of each as `<Name>WidgetConfig`. The dashboard imports these types and declares none.

In `widget.repository.ts` add `export type TimeseriesFormula = Extract<AggregateFormula, { op: 'count' | 'sum' | 'avg' }>`. `useWidgetTimeseries` takes it, `timeseriesFormulaParams` loses its `default` branch and switches exhaustively; export the type from the SDK. `IWidgetRepository` is unchanged.

### T2 — Column rules (`widget-columns.ts`)

```ts
export type WidgetColumnRole = 'number' | 'date' | 'group' | 'match' | 'display' | 'sort'
/** Reads as the detail route does: hidden and masked fields are not exposed. */
export function isWidgetColumnExposed(seed: Seed, alias: string, actor?: ActorContext): boolean
export function isWidgetColumnUsable(seed: Seed, alias: string, role: WidgetColumnRole): boolean
export function usableWidgetColumns(seed: Seed, role: WidgetColumnRole): string[]
```

`isWidgetColumnExposed` is the probe now private in `widget-access.ts:15`; that file calls it (one definition). Roles, all requiring exposure:

| Role | Accepts |
|---|---|
| `number` | `number` branches stored plain |
| `date` | `created_at`, `updated_at`, `date` branches stored plain |
| `group`, `match` | the five system columns; branches stored plain whose type is not `richtext`, `json`, `repeater`, `group` or `file` |
| `display` | any exposed branch, no system column (the table cannot show them) |
| `sort` | system columns; branches whose `resolvePolicies().sort` is true |

"Stored plain" is `resolveClassification(branch).storage === 'plain'`.

### T3 — Contract (`widget-contract.ts`)

```ts
export type CoreWidgetType = 'core/stat' | /* … the 21 types … */ 'core/setup-checklist'
export interface WidgetColumnUse { option: string; alias: string; role: WidgetColumnRole }
export interface CoreWidgetContract {
  summary: string
  configSchema: z.ZodType<Record<string, unknown>>
  /** False: the type is switched off. Not offered, not validated, still storable. */
  available: boolean
  example: Record<string, unknown>
}
export const CORE_WIDGET_CONTRACTS: Readonly<Record<CoreWidgetType, CoreWidgetContract>>
export function isCoreWidgetType(type: string): type is CoreWidgetType
export function isCoreWidgetAvailable(type: string): boolean   // unknown type: true, as isWidgetDisabled is false today
export interface WidgetCatalogEntry { type: CoreWidgetType; summary: string; options: Record<string, unknown>; example: Record<string, unknown> }
/** Generated from the contracts; available types only, sorted by type. `options` is JSON Schema. */
export function widgetCatalog(): WidgetCatalogEntry[]
```

`options` comes from `z.toJSONSchema(configSchema, { io: 'input' })`. `summary` says in one sentence what the widget shows. `available: false` for the six types of `DISABLED_WIDGET_TYPES`; that set is deleted from the dashboard and `isWidgetDisabled` calls `isCoreWidgetAvailable`. Do not re-enable any of them.

If the generic typing of `configSchema` fights the inferred types, keep the record typed with `satisfies` and widen at the read site. No `any`.

### T4 — Check (`widget-config-check.ts`)

```ts
export type WidgetConfigIssueCode =
  | 'unknown_type' | 'unknown_option' | 'missing_option' | 'invalid_value' | 'unknown_column' | 'unusable_column'
export interface WidgetConfigIssue {
  widgetId: string
  widgetType: string
  code: WidgetConfigIssueCode
  /** Dotted path inside `config`, e.g. `formula.column`; '' for `unknown_type`. */
  option: string
  expected: string
  received: string      // JSON of the value, cut at 80 characters; '' when missing
  message: string       // English, complete on its own
  suggestion?: string
}
/** `seeds` null = schema not loaded: options are checked, columns are not. */
export function checkWidgetConfig(
  widget: Pick<DashboardWidgetInstance, 'id' | 'type' | 'config'>, seeds: readonly Seed[] | null,
): WidgetConfigIssue[]
export interface DashboardWidgetsCheck { issues: WidgetConfigIssue[]; unchecked: DashboardWidgetInstance[] }
export function checkDashboardWidgets(layout: DashboardLayout, seeds: readonly Seed[] | null): DashboardWidgetsCheck
```

Rules, in order:
1. `core/locked` → no issue. It is reconciled later, and its editor cannot fix the widget behind it.
2. Type not starting with `core/` → no issue, listed in `unchecked`.
3. `core/` type not in the contract → `unknown_type`, with a suggestion.
4. Unavailable type → no issue.
5. Schema. Every Zod issue becomes one `WidgetConfigIssue`: unrecognised key → `unknown_option` (one per key, with suggestion among the valid options); missing key, or an empty string where text is required → `missing_option`; everything else → `invalid_value` with the accepted values in `expected`.
6. `core/stat` with `formula` or `window` and no `seedSlug` → `missing_option` on `seedSlug`: those options would be ignored.
7. Columns, only when the schema passed and the seed is in `seeds`: not a system column or branch → `unknown_column`; not usable for its role → `unusable_column`. A seed absent from `seeds` adds no issue: `validateDashboardLayout` strips a deleted seed and `reconcileLockedWidgets` refuses an unreadable one, and naming its fields here would reveal them.
8. `countWhere.value` against its branch: `boolean` takes a boolean, `number` takes a number or a numeric string; null always passes.

A field that exists but is not exposed is reported as `unknown_column`, and suggestions come only from `usableWidgetColumns`, so a hidden field is never named. Column uses are read from the config by type (formula columns `number`, or `match` for `countWhere`; `groupColumn` `date`; pie `column` `group`; `columns[i]` `display`; `orderByColumn` `sort`).

Suggestions: export the edit distance from `dashboard-icons.ts` by moving it with its ranking to a new `packages/core/src/engine/seeds/closest-names.ts` (`closestNames(name, candidates, limit = 3)`); `closestDashboardIconNames` calls it. Suggest only when the distance is at most `max(2, floor(length / 3))` or one name contains the other.

Message form: `Widget 'w1' (core/stat), option 'formula.column': 'prize' is not a field of 'products'. Did you mean 'price'?`

Export T1–T4 from `packages/core/src/index.ts` next to l.110.

### T5 — Save and catalog route (API)

`putLayout`, step 3: call `checkDashboardWidgets(result.cleaned, readableSeeds)` right after `validateDashboardLayout`, where `readableSeeds` are the registry seeds with `content:read` for the caller (`viewer.permissions`). Refuse once with both lists: `422 invalid-layout`, `detail` = structural errors then issue messages joined by `; `, `errors` = one item per issue `{ field: "widgets.<id>.config.<option>" (or "widgets.<id>.type"), expected, received, message }`. Nothing is stored. Each `unchecked` widget adds a warning: `Widget '@acme/x' (id=w1) is a custom widget: the server did not check its options.`

`GET /api/dashboard-layout` never refuses an invalid stored widget. `loadStoredRecord` is unchanged.

New route in the same chain: `GET /widgets` → `200 { widgets: WidgetCatalogEntry[] }`. Permission row after `/roles`:
```ts
{ method: 'GET', pattern: /^\/api\/dashboard-layout\/widgets$/, requirement: anyGlobal('manage_layout', 'manage_roles') },
```

Move the preset at `apps/api/src/features/setup/index.ts:335-416` to `demo-dashboard-layout.ts` as `export const DEMO_DASHBOARD_LAYOUT: DashboardLayout`, and drop the `as any`. If a demo widget fails the check, fix the preset, not the rule.

### T6 — Operations and agents

- `operations/types.ts`, on `AgentOperationSpec`: `/** The API answers 428 without the current version of the resource. */ requiresVersion?: true`. Set on `layout.update` and `layout.reset`.
- `catalog.ts`: `agent('layout.widgets', 'GET', '/api/dashboard-layout/widgets', 'settings:read', 'read', 'List the dashboard widgets with their options', DOCS_LAYOUT)`.
- CLI: `layout.widgets` in the operation map and `widgets(query?: SdkQuery): Promise<SdkJson>` in `LayoutNamespace`. `PRECONDITION_OPERATIONS` is derived from `requiresVersion`.
- MCP: `OperationSearchHit.precondition?: string`, set for `signature` and `full`: `Pass { ifMatch } as the last argument: the updatedAt you read, or null for a first save.`
- `agent-templates.ts` and `packages/mcp/SKILL.md`: replace the "Dashboard layout" text with a section on building a home. Steps: read `beech.layout.widgets()`; read `beech.layout.get()` for the layout and its `updatedAt`; edit the returned layout instead of writing a new one, because saving replaces it whole; save with `{ ifMatch }`; on `422` read `error.body.errors`, correct every item and save again; on `409` read again. Say that a warning about a custom widget means its options were not checked. Keep the first-save rule (`manage_roles` at `*`).

### T7 — Home and builder (dashboard)

**Registry.** Adapters import schemas and types from core and delete their own, including both copies of `aggregateFormulaSchema`. `defaultConfig` values stay: an empty `seedSlug` is a widget not configured yet, and the check reports it as `missing_option`.

**Host.** For a `core/` type the host calls `checkWidgetConfig(instance, seeds ?? null)` with `useSchema()`. Any issue renders `WidgetConfigError` instead of the widget. For a custom type an unparsable config renders the same component without a reason. The `console.warn` goes. `defaultConfig` is never used to render.

```ts
export interface WidgetConfigErrorProps { title: string; issues: readonly WidgetConfigIssue[] }
```
Look: the dashed box of `UnavailableGhost` (`widget-ghost.tsx:62-86`), `role="alert"`, the widget's title, then up to three reasons and "and N more". When every issue is `missing_option`, the heading is "Needs setup" (existing key) instead of "Not configured correctly".

**Messages.** `widget-config-messages.ts` exports `widgetIssueText(issue, t)`. Keys `dashboard.widgetConfig.issues.<code>` with `option`, `received`, `suggestion`; option names reuse the builder's labels through a constant map and fall back to the raw path. The English `message` of core is for agents and is not shown.

**Builder.**
- `WidgetBlock` computes the issues with `useMemo` on `[widget.type, widget.config, seeds]` and passes `status?: 'needs-setup' | 'invalid'` to `WidgetGhost`. `ghostKey` includes it. `widgetNeedsSetup` is removed. The `invalid` badge uses the danger status tokens; `needs-setup` is unchanged.
- `WidgetConfigSheet` lists the widget's issues above the options.
- `handleSave` runs `checkDashboardWidgets(result.cleaned, seeds)` after the structural check. With issues it does not call the server: the toast names the first widget by title and its reason, plus how many more.
- `FormulaEditor` takes `ops?: readonly FormulaOp[]`; charts pass `count`, `sum`, `avg`. For `countWhere` on a boolean field the value is a true/false select that stores a boolean.
- Column pickers filter with `isWidgetColumnUsable` and the role of the option.
- Changing the content type in a panel clears the options that name fields of the old one (`formula`, `groupColumn`, `column`, `columns`, `orderByColumn`).
- A cleared text or list field stores nothing (`undefined`), not `''` or `[]`.
- Number inputs get the limits of T1.

New texts go in `de`, `en`, `es`, `fr`, `it`. Read `_config/design_system.html` `#rules` and `#lookup` first.

### T8 — Docs

`dashboard-layout.md`: the new route, step 3, the `errors` items, warnings for custom widgets. `dashboard-builder.md`: what an error in place means. `custom-widgets.md`: an unparsable config shows an error, `defaultConfig` is only the starting point. `cli-workflows.md` near l.274: read the catalog first. `CHANGELOG.md` under Unreleased: Added (catalog), Changed (invalid built-in widgets are refused; an invalid stored one shows an error and blocks the save until fixed), Fixed (a chart set to minimum, maximum, count where or percentage showed a count).

### Tests

- **Unit, `widget-columns.test.ts`** (inline seeds): one case per role accepts and refuses; masked and hidden fields are not exposed; encrypted field refused for number, group and match.
- **Unit, `widget-contract.test.ts`**: every example passes its own check; the catalog leaves out the six disabled types; every option in the catalog has a description; the catalog is JSON-serialisable.
- **Unit, `widget-config-check.test.ts`** (inline seeds):
  - unknown built-in type suggests the close one
  - custom type gives no issue and is listed as unchecked
  - `core/locked` and a disabled type with wrong options give no issue
  - unknown option names it and suggests the close one
  - empty `seedSlug` is `missing_option`
  - several wrong widgets are all reported
  - formula without a content type is refused
  - unknown field, wrong kind of field, hidden field reported as unknown and never suggested
  - `countWhere` value that does not fit its field
  - `minimum` on a chart is refused
  - seeds null checks options and skips fields
  - the default layout passes for a site with seeds and for one without
- **Unit, `demo-dashboard-layout.test.ts`**: the preset passes with the demo seeds.
- **Integration, `dashboard-layout.integration.test.ts`** (extend, same harness):
  - PUT with two invalid widgets answers 422 naming both and stores nothing
  - PUT with a custom widget stores it and warns
  - PUT with a stored invalid widget still in place answers 422; removing it saves
  - PUT by an editor whose locked widget is invalid saves
  - a widget on an unreadable content type is refused without naming its fields
  - GET returns a stored invalid widget unchanged
  - GET `/widgets` lists the catalog for `manage_layout@*` and is 403 for a viewer
- **Unit, permission middleware and OAuth scope tests**: one row each for the new route.
- **Unit, `catalog-search.test.ts`**: `layout.update` shows the precondition, `layout.get` does not.
- **Unit, `sdk-invoke.test.ts`**: `layout.widgets` calls the route; the two precondition cases still pass.
- **Component, `widget-config-error.test.tsx`**: an invalid widget shows its reason and its neighbour still renders; an unconfigured one says "Needs setup"; a deleted field shows the error.
- **Component, existing builder tests**: save with an invalid widget does not call the API and names the widget; changing content type clears field options; a chart offers three formulas.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```bash
pnpm install
pnpm build --filter=@beechcms/core --filter=@beechcms/widget-sdk
pnpm type-check
pnpm lint
pnpm --filter @beechcms/core test:unit
pnpm --filter @beechcms/widget-sdk test:unit
pnpm --filter @beechcms/mcp test
pnpm --filter @beechcms/cli test
pnpm beech test --diff
node scripts/check-design-tokens.mjs --format agent <edited dashboard files>
```
In the dashboard `tsc --noEmit` checks nothing: use `pnpm type-check`. Do not run any React Doctor script or CLI.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] No widget schema, type or list of disabled types is declared outside core.
- [ ] No built-in schema uses `.catch()`, and nothing renders `defaultConfig` for an invalid widget.
- [ ] A PUT with invalid built-in widgets answers one 422 that lists every problem with widget, option and reason, and stores nothing.
- [ ] A custom widget saves and produces a warning.
- [ ] A home with an invalid widget opens, shows the error in place, and saves once that widget is fixed or removed.
- [ ] A home with a disabled type saves.
- [ ] The default home and the demo preset pass the check.
- [ ] `beech.layout.widgets()` returns the catalog generated from the contract.
- [ ] `beech_search` shows the precondition on `layout.update` and `layout.reset`.
- [ ] No answer names a hidden field or a field of a content type the caller cannot read.
- [ ] Texts exist in five languages; design lint, type-check, lint and tests pass.
- [ ] No `any`, no new dependency.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Filters of any kind (sprint 2): no `filters` option, no change to `/api/widget/list|aggregate|growth`.
- Any change to the disabled widgets beyond moving their schemas and flag.
- Storing field ids instead of aliases in widget options.
- A call that validates without saving; per-user homes; the first-save permission.
- Redesign of the settings sheet or of the picker.
