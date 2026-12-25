# Verdict
PASS

# Findings

## Blocking
None open. Found and fixed during the review:
1. `builder/ghosts/archetypes.tsx`: the previews of the number and text widgets ignored the status badge, so a broken number widget looked healthy in the builder. Both show it now, and a test covers every available widget type.
2. `lib/widget-config-messages.ts` and the five locales: a wrong value was shown with JSON quotes and the suggestion with typographic ones. Both use the quotes of the language.
3. `widget-config-check.ts`: an empty text option answered "at least 1 characters". It now says "a non-empty string".
4. `widget-config-schemas.ts`: the catalog said an absent `window` means every entry, while the number and the charts use a month. Every description now names the default the widget renders with, and three controls in the settings sheet that showed another default follow it.

## Non-blocking
5. The table's "columns" text field cannot hold a typed comma (older defect). Moved to sprint 2, together with the system columns missing from the "group by" and "order by" pickers and the two "Title" fields of the number widget.
6. `apps/api/src/shared/db/fixtures/demo-data.fixtures.ts:11` reads the clock when the module loads, and in the Worker that gives 1970: demo dates show December 1969. Older defect, outside this sprint.

# Verification Evidence
- Real instance, using the servers of the e2e harness (Worker with local D1, built dashboard, Edge) and the demo data:
  - `GET /api/dashboard-layout/widgets`: 200, 15 widgets.
  - `PUT` of the demo layout unchanged: 200, no warnings.
  - `PUT` with three broken widgets: 422, three `errors` items with suggestions.
  - The same layout written straight to D1: the home shows the error in the three places and the other widgets work; the builder shows the badges, the settings sheet lists the reason, Save is refused and names the widget.
- `vitest run src/features/dashboard src/locales` (dashboard), `vitest run` (core), `type-check` and `lint` for both, design lint on the edited components: pass after the fixes.
- From the execution log, not repeated here: widget-sdk, mcp, cli, API workerd suites, `pnpm beech test --diff`. CI runs them on the PR.
- Not checked: other locales on screen, dark theme, a narrow screen, a real agent following the new instructions.

# Sprint Documentation
The options of the 21 built-in dashboard widgets moved from the dashboard to one contract in core (`packages/core/src/dashboard-layout/widget-*.ts`). Four readers use it: the save, which refuses a layout with all its problems in one 422; the home, which shows an error in place of a widget instead of falling back to defaults; the builder; and `GET /api/dashboard-layout/widgets`, the catalog for agents. Custom widgets are not checked and produce a warning. The six switched-off types keep their options but are neither offered nor validated. Charts accept only count, sum and average: the other formulas used to draw a count without saying so. A hidden field is reported as unknown and never named. Known limits: options still name fields by alias, so renaming a field breaks the widget until it is fixed. Filters are sprint 2.
