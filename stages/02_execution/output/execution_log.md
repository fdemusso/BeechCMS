# Execution log: widget contract (#973)

Branch `feat/issue-973-widget-contract`. Plan: `stages/01_sprint_planning/output/WidgetContract.md`. T1 to T8 implemented; no rejection.

## Acceptance criteria

- [x] No widget schema, type or list of disabled types is declared outside core.
- [x] No built-in schema uses `.catch()`, and nothing renders `defaultConfig` for an invalid widget.
- [x] A PUT with invalid built-in widgets answers one 422 that lists every problem with widget, option and reason, and stores nothing.
- [x] A custom widget saves and produces a warning.
- [x] A home with an invalid widget opens, shows the error in place, and saves once that widget is fixed or removed. (Component tests only; not tried in a browser.)
- [x] A home with a disabled type saves.
- [x] The default home and the demo preset pass the check.
- [x] `beech.layout.widgets()` returns the catalog generated from the contract.
- [x] `beech_search` shows the precondition on `layout.update` and `layout.reset`.
- [x] No answer names a hidden field or a field of a content type the caller cannot read.
- [x] Texts exist in five languages; design lint, type-check, lint and tests pass.
- [x] No `any`, no new dependency.

## Validation

| Command | Result |
|---|---|
| `pnpm install` | Done |
| `pnpm build --filter=@beechcms/core --filter=@beechcms/widget-sdk` | 2 successful, 2 total |
| `pnpm type-check` | 21 successful, 21 total |
| `pnpm lint` | 20 successful, 20 total |
| `pnpm --filter @beechcms/core test:unit` | 95 files, 1794 tests passed |
| `pnpm --filter @beechcms/widget-sdk test:unit` | 2 files, 10 tests passed |
| `pnpm --filter @beechcms/mcp test` | 10 files, 101 tests passed |
| `pnpm --filter @beechcms/cli test` | 37 files, 274 tests passed |
| `pnpm beech test --diff` | exit 0. `PASS Tests: every selected test run passed.` `PASS Coverage: all 16 changed file(s) meet the changed-line threshold.` `1 file(s) NOT MEASURED` |
| `apps/api: vitest run --config vitest.workers.config.ts dashboard-layout setup widget` | 5 files, 75 tests passed |
| `apps/dashboard: vitest run src/features/dashboard src/locales` | 35 files, 432 tests passed (before the last merge of `devs`, which touched no file under `features/dashboard`) |
| `node scripts/check-design-tokens.mjs --format agent <40 changed dashboard files>` | exit 0, nothing printed |
| `graphify update .` | graph rebuilt; `graph.html` skipped (too many nodes) |

No React Doctor, Docker, server or deploy command was run.

## Notes

- The file not measured by `test --diff` is `dashboard-layout.handler.ts` (workerd tier has no V8 coverage); its integration suite passes.
- Added beyond the plan's test list: two cases in `use-widget-data.test.tsx`, because the coverage gate failed on the changed line of `use-widget-data.ts`.
- Existing tests changed to follow the new contract: integration layouts now use valid built-in options and the unknown-widget case expects a warning; `builtin-widget-config-fallback.test.tsx` is deleted and the renderer fallback case now expects the error; dashboard block, section and sheet tests stub `useSchema`.
- `BranchAliasSelect` takes `role` in place of the `filter` prop.
- The drag overlay draws the ghost without the "Needs setup" or invalid tag.
- A newly added widget with no content type now blocks Save until one is picked.
- Seen, not changed: the data-table columns text field cannot keep a typed comma; column pickers list only fields, not system columns such as `created_at`.
- `pnpm install` and builds add a `deprecated:` line to `pnpm-lock.yaml`; it was not committed.
