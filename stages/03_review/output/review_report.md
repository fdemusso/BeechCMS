# Verdict
PASS

# Findings

## Blocking
None open. Found and fixed during the review:
1. `registry/builtin/stat-adapters.tsx`, `timeseries-chart-adapters.tsx`: with no period chosen, the settings showed "All time" while the widget used a month.
2. `components/widgets/stat-widget.tsx`: with "All time" the number showed "+100%", although there is no earlier period. The change and its switch are hidden there.
3. `components/ui/date-picker-input.tsx`: a stored `YYYY-MM-DD` was read as UTC and appeared one day early west of Greenwich.
4. `builder/filters-editor.tsx`: the status filter offered raw values, one of them without a label. It offers draft, published and archived, by name.
5. Locales: "Another field" labelled two boxes in a row (the second is now "Compared field"), the relative day reads "After today" / "Before today", and the Italian "is empty" operators, shared with the list filters, are worded plainly.

## Non-blocking
6. `apps/api/src/shared/db/fixtures/demo-data.fixtures.ts:11`: demo dates show December 1969. Older defect, to be fixed in its own PR.

# Verification Evidence
- Real instance, using the servers of the e2e harness (Worker with local D1, built dashboard, Edge), in Italian, with two content types made for it:
  - stock below minimum stock: 3 of 6 products in the number and in the table; the product with stock equal to the minimum is left out.
  - expires from today to `{{today+7}}`: 2 of 5 contracts; day 7 is in, day 8 and an expired one are out.
  - `PUT` of a layout filtering on a misspelled field: 422 naming the option, with a suggestion. `GET /api/widget/list` with an unknown operator: 400 naming the filter.
  - The settings sheet shows the saved filters, and an incomplete new filter marks the widget as to be configured.
- After the fixes: core 1830 passed; API unit and flow 2945 passed; API integration, widget and layout files, 59 passed; dashboard (`src/features/dashboard`, `src/locales`, date picker) 468 passed; `turbo run type-check lint` 34/34 tasks; design lint clean.
- From the execution log, not repeated here: widget-sdk, mcp and cli suites. CI runs them on the PR.
- Not checked: the settings sheet in the dark theme, other locales on screen, a narrow screen, a real agent writing filters.

# Sprint Documentation
The number and table widgets take `filters`: up to the limit in the contract, all of which must match. Each compares a field with a fixed value, with a day relative to today (`{{today+7}}`, the same expressions as entry templates) or with another field of the same entry. The contract lives in `packages/core/src/dashboard-layout/widget-filters.ts` and is used by the save, the catalog, the builder and the widget routes. A wrong filter is refused, never ignored. `filters` of `GET /api/widget/list/:seed` changed shape (`compare` in place of `value`), and `/aggregate` and `/growth` accept it too. Charts have no filters.
