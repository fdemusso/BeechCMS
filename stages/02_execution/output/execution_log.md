# Execution log — WidgetFilters (#973, sprint 2 of 2)

## Acceptance criteria

- [ ] The two examples of section 1 can be built from the builder and through `beech.layout.update`. Covered by unit, component and real-D1 tests of each part; not tried in a running instance.
- [x] The number and the table with the same filters, and `window: 'all'`, show the same count (integration test).
- [x] No filter is ignored: the save refuses it, the home shows an error, the route answers 400. The repository also throws on a filter it cannot compile.
- [x] A relative date follows the site time zone and needs no new save the day after (resolver tests, both Europe/Rome clock changes).
- [x] A hidden field cannot be filtered on, not even as the other field.
- [x] The content lists look and behave as before: their tests pass with import changes only; `buildSelectQuery` is unchanged.
- [x] One filter compiler and one set of rules; no `any`, no new dependency.
- [x] Texts in five languages; design lint, type-check, lint and tests pass.
- [ ] Flavio has seen the screenshots (stage 03).

## Validation

| Check | Result |
|---|---|
| `@beechcms/core` unit | 96 files, 1830 passed |
| `@beechcms/widget-sdk` | 2 files, 14 passed |
| `@beechcms/mcp` | 10 files, 101 passed |
| `@beechcms/cli` | 37 files, 274 passed |
| dashboard: `features/dashboard`, `content-toolbar`, `content-management`, `components`, `test/cross-slice`, `locales` | 134 files, 1214 passed |
| api unit: widget, dashboard-layout, stats, entry-template, date-expressions, locale | 9 files, 127 passed |
| api integration (real D1): widget, dashboard-layout, stats, entry-template | 6 files, 142 passed |
| turbo `build type-check lint` (core, api, widget-sdk, mcp, cli, dashboard) | 21 tasks successful |
| `check-design-tokens` on the changed dashboard files | no violations |

The dashboard run prints `ECONNREFUSED 127.0.0.1:3000` lines from a test that reaches the network; no test fails on them.

## Deviations

- Core exports `columnSql` besides `buildColumnCondition`: a field-against-field comparison needs the column expression (localized text).
- `buildColumnCondition` returns a string and throws itself; `contains` escaping lives there, so content lists are untouched.
- Core also exports `filterableWidgetColumns` and `comparableWidgetColumns`, used by both the rules and the builder.
- `suggest` moved to `closest-names.ts` as `suggestName`, shared by the two checks.
- `startOfDayMs` is in `date-expressions.ts`, next to the other time-zone code.
- The route's `filters` schema also caps at 10, like the contract.
- The builder offers the four statuses in a list for a `status` filter, and a tags field with a closed vocabulary offers its options.
- `FieldRow` also accepts a function child, so the `Select` triggers of the sheet (old ones too) are tied to their labels.
- Changed tests beyond the plan's list: the two "skips filters" repository tests (now: throws), the `countWhere` call assertion (new argument), and the data-table panel test (checkboxes in place of the text box).
- Locale keys `columns.placeholder` removed (the text box is gone).

## Notes for the reviewer

- No runtime check and no screenshots were done (no dev server, no Docker).
- `DatePickerInput` reads `YYYY-MM-DD` as UTC midnight: west of UTC it shows the day before, and leaving the box writes that day. This predates the sprint and now also applies to a date filter.
- The pie chart's "Column" picker still offers no system column (not in the plan).
- `growth` with `window: 'all'` still has an empty previous period, with or without filters.
