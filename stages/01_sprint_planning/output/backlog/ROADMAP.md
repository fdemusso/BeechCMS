# ROADMAP — Dashboard home an agent can build (#973)

Source: `stages/00_ideation/output/feature_brief.md`. Two sprints, one PR each, both to `devs`, in this order.

| # | Sprint | Delivers | Depends on | State |
|---|---|---|---|---|
| 1 | `WidgetContract` | One widget contract in core, refusal of invalid built-in widgets at save, error in place on the home, widget catalog for agents, precondition visible in the operation search, agent instructions | — | planned in detail (`../WidgetContract.md`) |
| 2 | `WidgetFilters` | Filters on `core/data-table` and `core/stat`: fixed value, date relative to today, other field of the same entry; API, SDK hooks and builder UI | 1 | decided below, detailed plan after sprint 1 merges |

Why this split: a filter must be "applied or refused, never ignored". The refusal, the error in place and the catalog are sprint 1. Built first, filters only add one option to two contracts instead of inventing a second validation.

## Sprint 2 — decisions already taken

- **Shape**, stored in `config.filters` (max 10, joined by AND), columns by alias like every other widget option:
  ```ts
  export type WidgetFilterOperator = 'eq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'is_empty' | 'is_not_empty'
  export type WidgetFilterOperand =
    | { kind: 'value'; value: string | number | boolean }
    | { kind: 'date'; expression: string }   // {{today}}, {{today+N}}, {{today-N}}
    | { kind: 'field'; column: string }
  export interface WidgetFilter { column: string; op: WidgetFilterOperator; compare?: WidgetFilterOperand } // compare absent only for is_empty / is_not_empty
  ```
  Same operator names as the content lists. The old widget operators (`=`, `!=`, `neq`, `like`, `>`, `<`) are removed: nothing in the dashboard sends them, and there is no compatibility layer before 1.0.
- **Validation** is one more check in the sprint 1 contract, so the save, the home and the catalog get it together. Comparable kinds for `field`: number with number, date with date (including `created_at`/`updated_at`), boolean with boolean, text with text. `date` operands only on date columns. Encrypted columns are refused.
- **Date expressions**: `date-expressions.ts` moves from `apps/api/src/shared/template-grammar/` to core, so the same parser validates at save and resolves at read. Resolution uses the site time zone and happens per request.
- **SQL**: one filter compiler in the widget repository, used by `list`, `aggregate` and `growth`, so the table and the number cannot disagree. Every filter is part of the WHERE clause, so `countWhere` and `percentageOf` compute within the filtered entries. Unknown operator, column or value: `400`, never dropped. NULL and empty never match a comparison.
- **Day semantics**: on a date column with a time, a day operand covers the whole day in the site time zone (`lte {{today+7}}` includes the seventh day until midnight).
- **UI**: the operator list, the value input and the pill move from `features/content-toolbar` to a shared place, unchanged for the lists. The widget settings sheet adds "compare with": value, day relative to today, another field. Screenshots go to the owner before the PR is final.
- **Panel fixes found in sprint 1**, because the filters sit in the same panels: the table's "columns" text field cannot hold a typed comma, so it becomes a field picker; the "group by" and "order by" pickers do not offer the system columns the contract accepts (`created_at`, `updated_at`, `status`); the number widget shows two fields called "Title".
- **Not in the sprint**: everything in section 5 of the brief.
