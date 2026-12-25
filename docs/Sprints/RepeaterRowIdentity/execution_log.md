# Execution Log — RepeaterRowIdentity

Branch `feature/group-field-dashboard` (HEAD `a6c16945`). Nothing committed or pushed.

## Acceptance criteria

- [x] Every row read by the internal API, Public API, drafts and export has an `_id` unique in its list (drafts: checked by reading `getDraft`, which uses `deserializeFromDb`; no dedicated test).
- [x] Moving, editing or adding rows does not change the `_id` of the others.
- [x] Rows already stored work without a migration and keep the id they were first read with.
- [x] A client that sends no `_id` keeps working: the list is replaced and rows get a new `_id`.
- [x] A malformed or repeated `_id`: 400 with the row path, nothing saved.
- [x] The cached schema does not capture the id generator.
- [x] Group shape unchanged, `SCHEMA_FINGERPRINT_VERSION` still 2, no D1 migration.
- [x] No new dependency in core, no `any`.
- [x] Only existing tests named in the plan were modified (`ddl.test.ts:433` has since been added to plan table §c).
- [x] Build, type-check, lint, test and `docs:check` green (coverage diff measured against `origin/devs`, see Notes).

## Validation

| Command | Result |
|---|---|
| `pnpm build` | pass |
| `pnpm type-check` | pass (21/21 tasks) |
| `pnpm --filter @beechcms/core test` | 1639 passed |
| `pnpm --filter @beechcms/api test` | 2878 + 1021 passed |
| `pnpm --filter @beechcms/dashboard test` | 2686 passed |
| `node scripts/test-coverage-diff.mjs --base origin/devs` (what `beech test --diff` runs) | **exit 0**: tests pass, all 35 changed files meet the 80% changed-line threshold |
| `pnpm lint` | pass |
| `pnpm docs:generate`, `@beechcms/mcp` build, `pnpm docs:check` | pass |
| `check-design-tokens.mjs` on `repeater.tsx` | pass |

## Notes

- **Plan amended:** `packages/core/src/engine/ddl/ddl.test.ts:433` (one expectation, now `_id: 'row-0'`, same reason as `serialize.test.ts:84`) was missing from plan table §c. The row was added; the user had delegated the decision.
- **Coverage base:** the earlier failure (22/68 files) was measured against the local `devs`, which is behind `origin/devs`. `pnpm beech test --diff` does not forward `--base`, so the script was run directly; until local `devs` is updated the plain command still counts `devs` history. That plain command was not re-run.
- **Untracked files:** the runner only sees files git knows about. It was run with a temporary index (`GIT_INDEX_FILE` + `git add -N`) so `repeater-rows.ts` (20/20 changed lines) and the new tests were measured; the real index is untouched.
- **Added test:** `apps/api/src/features/automations/filters/filter-translation.test.ts` covers the `group` case of `conditionToFilterGroup` (earlier sprint code, previously listed NOT MEASURED).
- **NOT MEASURED:** `seed-media-purge.ts` (workerd only, no V8 coverage). Checked by hand: `seed-repeater-media-purge.integration.test.ts` purges a `group` sub-field file through the changed line.
- `pnpm docs:generate` also refreshed `docs/api/**` pages for earlier changes that had never been regenerated (media, password attempts, MFA).
- `packages/mcp/resources/**` did not change.
- `pnpm-lock.yaml` picks up an unrelated `deprecated:` line while commands run; restored.
- A PUT whose repeater equals the stored value writes nothing, so positional ids are persisted by the first write that changes the list. Ids read the same either way.
- The dashboard drag test calls `onDragEnd` through a `DndContext` mock: jsdom cannot simulate a pointer drag.
- This re-run changed only the plan table, one API unit test and this log: `build`, the core and dashboard suites, `docs:generate` and the design lint were not re-run (their rows are from the first run).
- No servers were started.
