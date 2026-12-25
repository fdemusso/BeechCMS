# Execution Log — SubfieldLocalizationServer

## Acceptance criteria

- [x] `localized: true` valid on `text`/`richtext`/`json` sub-fields of `group` and `repeater`; fatal on other types and on encrypted/hashed containers.
- [x] Updating one language of a group sub-field keeps the others, including unregistered ones.
- [x] An omitted localized sub-field stays stored; `null` on the group empties it.
- [x] Updating one language of a row keeps the others after a reorder; translations never move to another row.
- [x] A write without `_id` that would lose translations answers 400 and saves nothing.
- [x] The required default language is enforced on create, update, Public API and import (import: checked by reading `import-chunk.worker.ts`, no new test); an update that does not name it does not fail.
- [x] An update cannot leave a group or row incomplete; stored value unchanged.
- [x] `?lang`, `Accept-Language` and default give flat sub-fields with fallback; `?lang=all` gives dictionaries. (`Accept-Language` on sub-fields is covered by the shared negotiation, not by a new test.)
- [x] Negotiation activates when the only localized field is a sub-field (the cache key follows the same `registryUsesLocalization`; no cache test added).
- [x] `edit_field` and bulk edit refuse containers with localized sub-fields without writing.
- [x] Entry templates save and apply as before; an empty group is not saved.
- [x] A group with cleared translations holds no nested `null` in place of localized sub-fields.
- [x] No D1 migration; `SCHEMA_FINGERPRINT_VERSION` unchanged.
- [x] No import cycle, no new core dependency, no `any` added.
- [x] No `apps/dashboard` file modified.
- [ ] Only existing tests named by the plan were modified: one case was ADDED to `edit-field.executor.test.ts`, not named by the plan (see Notes).
- [x] Docs, CHANGELOG, typedoc and MCP resources updated; `pnpm docs:check` passes.
- [x] `pnpm build`, `pnpm type-check`, tests, coverage against `origin/devs` and lint green.

## Validation

| Command | Result |
| :--- | :--- |
| `pnpm build` | exit 0 |
| `pnpm type-check` | exit 0 |
| `pnpm --filter @beechcms/core test` | 90 files, 1713 tests passed |
| `pnpm --filter @beechcms/api test` | 234 files / 2885 tests and 127 files / 1047 tests passed (before the one extra unit case) |
| `pnpm --filter @beechcms/dashboard test` | 304 files, 2686 tests passed |
| `node scripts/test-coverage-diff.mjs --base origin/devs` (temporary index) | first run exit 2; after the extra case: all selected tests passed, all 47 changed files meet the threshold; 4 files NOT MEASURED |
| `pnpm lint` | exit 0 |
| `pnpm docs:generate` | exit 0 (2 warnings) |
| `pnpm --filter @beechcms/mcp build` | exit 0 |
| `pnpm docs:check` | exit 0 |

`graphify update .` run.

## Notes

- Coverage: the plan places the `edit_field` tests in `action-executors.test.ts`, a Docker-bound `flow` suite that the coverage script does not measure by default, so the new refusal line was uncovered (50%). One unit case was added to `edit-field.executor.test.ts`; no existing expectation changed.
- NOT MEASURED files (workerd only): `bulk.handler.ts`, `draft.handler.ts`, `public-edit.ts` are exercised by integration suites that ran and passed, including both new ones. `seed-media-purge.ts` belongs to an earlier sprint of this branch.
- The draft integration tests use a distinct entry slug per test because the content table persists across tests of the file.
- `pnpm-lock.yaml` restored (pnpm only added a `deprecated:` line).
- `docs/api/**` and `packages/mcp/resources/**` come from the generators only.

## After the review

The review verdict was REWORK_CODE for test form only, with no defect in production code. By Flavio's rule for the
overnight run (relaunch stage 02 only for serious problems, otherwise fix directly) the findings were fixed without a new review:

- Findings 1 and 2: the four error-path tests now assert the failing field; the two `it.each` names state the outcome.
- Finding 3: the test is renamed to what it checks (the removal of an omitted sub-field).
- Findings 4 and 5 need no change.

Re-run after the fix: the touched unit and integration files, `pnpm type-check` and `pnpm lint`. No reviewer issued a PASS for this sprint.
