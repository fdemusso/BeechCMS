# WidgetFilters — filters on the table and number widgets

Sprint 2 of 2 of `ROADMAP.md`. Issue #973. Starts from `devs` once sprint 1 (`WidgetContract`, PR 1150) is merged; move this file to `../WidgetFilters.md` when `pnpm pipeline next` has archived sprint 1.

### Pre-Computation Analysis

- **Domain boundary:** `packages/core/src/dashboard-layout/` (contract and checks), `packages/core/src/engine/query/` (one new export), `apps/api/src/features/widget/` and its repository, `packages/widget-sdk/src/hooks/`, `apps/dashboard/src/features/dashboard/`, plus the filter controls that leave `features/content-toolbar`.
- **God nodes touched:** `packages/core/src/index.ts` (exports). `packages/core/src/engine/query/query.ts` serves every content list: it only gains an export, its behaviour does not change.
- **Impact:** `IWidgetRepository.aggregate`, `growth` and `list` are called by `widget.ts` and by `features/stats/stats.handler.ts:121` and `:338`, which pass no filters. `WidgetListFilter` is used only by the widget route and repository.
- **Existing tests that assert behaviour this sprint changes:** `apps/api/src/features/widget/widget.test.ts:161-182` (malformed filters: keep the 400, new messages) and `:337` (`like`, a removed operator: rewrite with `contains`). Tests of the filter controls in `features/content-toolbar/test/unit/{filter-condition-input,shared,dropdown-selection-close}.test.*` follow the files that move.

### VETO Audit

- Data access: SQL only in the repository. PASS
- Cross-slice imports: `features/dashboard` must not import `features/content-toolbar`; the shared controls move to `components/filters/`. PASS
- `br_XX`: filters name columns by alias, like every widget option. PASS
- Migrations: none. PASS

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

"Products below the minimum stock" or "contracts that expire within 7 days" cannot be put on the home today. A fixed value is not enough: a date is wrong the week after, and the minimum stock is another field of the same entry. The table and the number share one filter compiler, so the count above a table always matches its rows.

==========================================================================
SECTION 2 — CURRENT STATE (verified by reading the code)
==========================================================================

- `apps/api/src/shared/db/repositories/d1-widget.repository.ts`: `ALLOWED_FILTER_OPERATORS` (l.31) and `appendFilterCondition` (l.368) return without a word on an unknown operator or column. `aggregate` (l.57) and `growth` (l.74) take no filters.
- `apps/api/src/features/widget/widget.ts`: `/list` parses `filters` and calls `assertFilterable`; nothing in the dashboard or the SDK sends it.
- `packages/core/src/engine/query/query.ts`: `columnSql` (l.70, localized columns) and `buildFilterCondition` (l.353) are private and already do text, number, boolean, tags and emptiness.
- Storage: numbers `REAL`, booleans `INTEGER`, dates `INTEGER` unix seconds. `format: 'date'` branches hold midnight UTC; the others and `created_at` / `updated_at` hold an instant.
- `apps/api/src/shared/template-grammar/date-expressions.ts`: `{{today}}`, `{{today±N}}`, calendar day in the site time zone.
- `StatWidget` defaults `window` to `month`: a number with a filter counts the entries created this month unless `window` is `all`.
- `features/content-toolbar/`: `getOperatorOptions`, `operatorRequiresValue`, `defaultOperatorForType` (`shared.ts`), `FilterConditionInput`. `lib/filter-dsl.ts`: `buildFilterableColumns`, already shared.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

New
- `packages/core/src/dashboard-layout/widget-filters.ts` + `.test.ts`
- `apps/api/src/features/widget/widget-filter-resolver.ts` + `.test.ts`
- `apps/api/src/shared/db/repositories/widget-filter-sql.ts`
- `apps/dashboard/src/components/filters/{filter-condition-input.tsx,filter-operators.ts}` (moved from `features/content-toolbar`, with their tests)
- `apps/dashboard/src/features/dashboard/builder/filters-editor.tsx` + component test
- `apps/dashboard/src/features/dashboard/builder/columns-field.tsx`

Edited
- core: `widget-config-schemas.ts`, `widget-columns.ts`, `widget-config-check.ts`, `widget-contract.ts` (examples), `widget/widget.repository.ts`, `engine/query/query.ts`, `index.ts`, tests
- api: `d1-widget.repository.ts`, `widget.ts`, `widget.schema.ts`, `widget-access.ts`, `date-expressions.ts`, tests
- widget-sdk: `hooks/use-widget-data.ts`, `index.ts`, tests
- dashboard: `stat-widget.tsx`, `data-table-widget.tsx`, `stat-adapters.tsx`, `data-table-adapters.tsx`, `config-fields.tsx`, `change-widget-seed.ts`, `widget-config-messages.ts`, `features/content-toolbar/*` (imports), five locales
- agents and docs: `agent-templates.ts`, `packages/mcp/SKILL.md`, `docs/reference/{widget-api,dashboard-layout}.md`, `docs/features/dashboard-builder.md`, `docs/build/custom-widgets.md`, `CHANGELOG.md`

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### T1 — Contract (`widget-filters.ts`)

```ts
export const MAX_WIDGET_FILTERS = 10
export const MAX_RELATIVE_DAYS = 9999
export const WIDGET_FILTER_OPERATORS = ['eq', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_empty', 'is_not_empty'] as const
export type WidgetFilterOperator = (typeof WIDGET_FILTER_OPERATORS)[number]
export type WidgetFilterOperand =
  | { kind: 'value'; value: string | number | boolean }
  | { kind: 'date'; expression: string }
  | { kind: 'field'; column: string }
export interface WidgetFilter { column: string; op: WidgetFilterOperator; compare?: WidgetFilterOperand }
export type WidgetFilterKind = 'text' | 'number' | 'day' | 'instant' | 'boolean' | 'tags'

export const widgetFilterSchema: z.ZodType<WidgetFilter>            // strict objects, every option described
export function widgetFilterKind(seed: Seed, alias: string): WidgetFilterKind | null   // null: cannot be filtered
export function widgetFilterOperators(kind: WidgetFilterKind): readonly WidgetFilterOperator[]
export function parseRelativeDay(text: string): number | null       // '{{today+7}}' → 7
export function formatRelativeDay(offsetDays: number): string       // 7 → '{{today+7}}'
export type WidgetFilterIssueCode = 'missing_option' | 'invalid_value' | 'unknown_column' | 'unusable_column'
export interface WidgetFilterIssue { path: string; code: WidgetFilterIssueCode; expected: string; value: unknown; problem: string; suggestion?: string }
/** The semantic rules, once: the save, the home and the widget route all call it. */
export function checkWidgetFilter(seed: Seed, filter: WidgetFilter, actor?: ActorContext): WidgetFilterIssue[]
```

`today±N` grammar lives in core from now on; `parseDateExpressionKey` in the API calls it for `today` and keeps `now`. `{{now}}` is not accepted in a filter.

Kinds. A column has one only if it is exposed, stored plain and `resolvePolicies(branch).filter` is true:

| Kind | Columns | Operators besides `is_empty`, `is_not_empty` |
|---|---|---|
| `text` | `id`, `slug`, `status`, `text`, single `relation` (the id of the target) | `eq`, `contains` |
| `number` | `number` | `eq`, `gt`, `gte`, `lt`, `lte` |
| `day` | `date` with `format: 'date'` | same as number |
| `instant` | other `date`, `created_at`, `updated_at` | same as number |
| `boolean` | `boolean` | `eq` |
| `tags` | `tags` | `contains` (the entry has that tag) |

Not filterable: `richtext`, `json`, `repeater`, `group`, `file`, a relation with `multiple`.

Rules of `checkWidgetFilter`:
1. `compare` is required, except for `is_empty` / `is_not_empty`, where it is refused.
2. Operator allowed for the kind.
3. `value`: number for `number`, boolean for `boolean`, non-empty string for `text` and `tags`, `YYYY-MM-DD` that exists for `day` and `instant`.
4. `date`: only for `day` and `instant`, and `parseRelativeDay` must read it.
5. `field`: the other column has the same kind and is not the column itself; not available for `tags` or with `contains`. `day` against `instant` is refused: one is a calendar day and the other a moment, so the same day would compare as different.

`filters: z.array(widgetFilterSchema).max(10).optional()` joins the options of `core/stat` and `core/data-table`. `checkWidgetConfig` runs `checkWidgetFilter` on each and prefixes the path (`filters.0.compare.column`). `core/stat` with `filters` and no `seedSlug` is `missing_option`, like `formula`. In both contract examples add one filter; the examples of `core/stat` set `window: 'all'`, and the `filters` description of `core/stat` says that `window` still applies.

### T2 — Resolution and SQL (API)

`IWidgetRepository`:
```ts
/** Operands already resolved: no expression and no time zone reaches the repository. */
export type ResolvedWidgetFilter =
  | { column: string; op: 'is_empty' | 'is_not_empty' }
  | { column: string; op: WidgetFilterOperator; value: string | number | boolean }
  | { column: string; op: 'eq' | 'gt' | 'gte' | 'lt' | 'lte'; range: { start: number; end: number } } // unix seconds, end excluded
  | { column: string; op: 'eq' | 'gt' | 'gte' | 'lt' | 'lte'; otherColumn: string }
export interface WidgetFilterScope { filters: readonly ResolvedWidgetFilter[]; locale?: SelectLocale }
aggregate(seed, formula, window, scope?: WidgetFilterScope)
growth(seed, formula, window, scope?: WidgetFilterScope)
list(seed, options)   // options.scope replaces options.filters; WidgetListFilter is deleted
```

`widget-filter-resolver.ts`: `parseWidgetFilters(raw: string | undefined)` (JSON plus `z.array(widgetFilterSchema)`) and `resolveWidgetFilters(filters, seed, { nowMs, timeZone })`. A day becomes a range:

- `day` column: midnight UTC of that date to midnight UTC of the next.
- `instant` column: start of that day in the site time zone to the start of the next. Around a clock change the day has 23 or 25 hours, so compute both ends from the zone and never add 86400.

| op | condition |
|---|---|
| `eq` | `col >= start AND col < end` |
| `lt` | `col < start` |
| `lte` | `col < end` |
| `gt` | `col >= end` |
| `gte` | `col >= start` |

`widget-filter-sql.ts` composes the conditions for the three methods. Export from core `buildColumnCondition(seed, table, filter: FilterGroup, bindings, locale?)`, a thin wrapper over `columnSql` and `buildFilterCondition`, and use it for values and emptiness. Fields compare as `a op b`; text `eq` also asks `a != ''`. A NULL never matches, which SQL already gives. A condition that comes back null throws: nothing is skipped. `contains` on text escapes `%`, `_` and `\` in this path; do not change the content lists.

Every filter goes in the `WHERE`, for both periods of `growth`, so `countWhere` and `percentageOf` compute inside the filtered entries.

Routes: `/aggregate`, `/growth` and `/list` take `filters`, the JSON of `WidgetFilter[]`. After parsing, each runs `checkWidgetFilter(seed, filter, actor)`; any issue answers `400` naming the filter and the reason, in the shape these routes use today. The old operators (`=`, `!=`, `neq`, `like`, `>`, `<`) are gone. `assertFilterable` is deleted if nothing uses it. Load the time zone only when a filter needs a day, and the locale config only when a filtered text column is localized (`loadLocaleConfig`, as `features/content/handlers/list.ts:184`).

### T3 — SDK hooks

`useWidgetAggregate` and `useWidgetGrowth` get `filters?: readonly WidgetFilter[]` as last argument; `WidgetListParams` gets `filters?`. They are part of the query key, and an empty list sends no parameter. `StatWidget` and `DataTableWidget` pass `config.filters`. When the table is empty and has filters, the message says no entry matches them.

### T4 — Shared controls

Move `FilterConditionInput` to `components/filters/filter-condition-input.tsx`, and `getOperatorOptions`, `operatorRequiresValue`, `defaultOperatorForType` with their types to `components/filters/filter-operators.ts`. `features/content-toolbar/shared.ts` re-exports nothing: update its imports. The lists do not change in look or behaviour.

### T5 — Filters in the builder (`filters-editor.tsx`)

```ts
export interface FiltersEditorProps {
  seedSlug: string
  value: readonly WidgetFilter[] | undefined
  onChange: (filters: WidgetFilter[] | undefined) => void
}
```
It sits in the settings of the number and table widgets, below the period and the ordering, only when a content type is chosen. The sheet is narrow, so each filter is a small stacked block, not a row:

1. field picker, with a remove button at its right;
2. operator picker, from `widgetFilterOperators(kind)`, labelled like in the lists;
3. "Compare with", shown only when there is a real choice: a value, a day relative to today (dates), another field (when the content type has another comparable one);
4. the operand: the shared value input; or "today" / "days from now" / "days ago" with a number; or a field picker with the comparable fields only.

"Add filter" below, off at 10. No filter means `undefined`. A new filter starts on the first filterable field with its first operator and no operand; the sheet's issue list and the badge then say what is missing, and no operand is invented. Changing the field keeps the operand only when the kind is the same. Between filters show the word for AND in the reader's language.

Existing building blocks only: `Select`, `Input`, `Button`, `FieldRow`. Read `_config/design_system.html` `#rules` and `#lookup` first; no new colour, no nested card shadow, visible labels tied to their control.

`changeWidgetSeed` also clears `filters`. `widgetIssueText` labels `filters.N.*` as "Filter N+1" plus the part.

### T6 — Panel fixes from sprint 1

- `columns-field.tsx`: the table's columns become a list of the fields with role `display`, each with a checkbox; checked ones keep the order in which they were chosen. No selection means `undefined`.
- "Group by" and "Order by" pickers also offer the system columns that `isWidgetColumnUsable` accepts, with translated names.
- `core/stat` has two fields called "Title": the option `label` and the widget title. Remove the `label` field from the panel; the widget title already replaces it. The option stays valid.

### T7 — Agents and docs

Agent instructions, in "Build the dashboard home": the three kinds of operand with one example each, and that a number needs `window: 'all'` to count every entry. `widget-api.md`: replace the `filters` row and "Unknown operators are silently ignored" with the new shape, the day rules and the 400. `custom-widgets.md`: `filters` in the hooks. `CHANGELOG.md`: Added (filters), Changed (`filters` of `/api/widget/list` has a new shape; an unknown operator or column is refused), Fixed (the columns field of the table).

### Tests

- **Unit, core `widget-filters.test.ts`:** kinds per field type, including encrypted, masked, `filter: false` and multiple relation; each rule of `checkWidgetFilter`; `parseRelativeDay` with offsets, spaces, over the limit, `{{now}}`; a hidden other field is reported as unknown.
- **Unit, core `widget-config-check.test.ts`:** a wrong filter names its position; filters without a content type; 11 filters.
- **Unit, API `widget-filter-resolver.test.ts`:** day range for `day` and `instant` columns, a site time zone ahead of UTC near midnight, both clock changes of `Europe/Rome`.
- **Integration (real D1), `features/widget/test/integration/widget-filters.integration.test.ts`:**
  - each operator per kind returns exactly the expected entries
  - field against field, with NULL and empty on either side
  - "within 7 days" includes the seventh day and leaves out the eighth
  - the same filters give the same total in `/list` and `/aggregate`
  - `growth` filters both periods
  - `sum` and `countWhere` compute inside the filtered entries
  - a localized text field compares its default language
  - an unknown operator, an unknown field and a hidden field answer 400
- **Unit, widget-sdk:** filters reach the request and the query key; none, no parameter.
- **Component, `filters-editor.test.tsx`:** add, change field, switch operand kind, remove the last one; only comparable fields are offered; "compare with" is hidden for a boolean field alone.
- **Component, panels:** columns field keeps the chosen order; "Group by" offers the creation date; changing the content type clears the filters.
- **Existing tests of the lists' filters pass unchanged except for their imports.**

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

As in sprint 1, plus `pnpm --filter @beechcms/api` integration tests of `features/widget`. Runtime check in stage 03 on a throwaway instance: "stock below the minimum" and "expires within 7 days" as a table with the matching number above, screenshots of the home and of the settings sheet in Italian, light and dark theme.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] The two examples of section 1 can be built from the builder and through `beech.layout.update`.
- [ ] The number and the table with the same filters, and `window: 'all'`, show the same count.
- [ ] No filter is ignored: the save refuses it, the home shows an error, the route answers 400.
- [ ] A relative date follows the site time zone and needs no new save the day after.
- [ ] A hidden field cannot be filtered on, not even as the other field.
- [ ] The content lists look and behave as before.
- [ ] One filter compiler and one set of rules; no `any`, no new dependency.
- [ ] Texts in five languages; design lint, type-check, lint and tests pass.
- [ ] Flavio has seen the screenshots.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Filters on charts, on the other widgets, and OR between filters.
- An entry picker for relation filters: the value is the id.
- Arithmetic between fields ("stock below twice the minimum").
- Filters that the reader changes from the home.
- Per-user homes, disabled widgets, content list filters.
