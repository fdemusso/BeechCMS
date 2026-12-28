# Execution log: generated types that match the Public API (#1016, #1001)

Branch `feature/generated-types-accuracy`, from `devs`. Nothing committed.

## Acceptance criteria

- [x] Generated rows: rich text union, `date` as `string`, `T | null` for optional fields including asset lists, `[]`-only repeaters and multiple relations, no `archived`, `_includes` typed by target, no system seed, English header.
- [x] The generated file has no import and compiles under `tsc --strict`.
- [x] `create()` without a required field does not compile; `include()` with a non-relation does not compile.
- [x] `update()` accepts `null` on an optional field and on one locale, and refuses it on a required field, a repeater and a multiple relation (repeater and multiple relation checked on the generated type, not through the client).
- [x] Untyped clients, and hand-written row types without `_includes`, compile as before.
- [x] `POST /:seed/add` returns the stored entry under the public read rules, on create and on replay.
- [x] The only assertions edited that exist on `devs` are those listed in T2.
- [ ] Type-check, tests, build, lint and docs check pass (`beech test --diff` exits 1, see below).
- [ ] Docs and changelog updated (done). Merge into `devs` for 0.13.3 (pending, yours).

## Validation (rework)

| Command | Result |
| --- | --- |
| `pnpm --filter @beechcms/core build` | pass |
| `pnpm --filter @beechcms/core test` | pass, 100 files, 1882 tests |
| `pnpm --filter @beechcms/client test` | pass, 8 files, 170 tests (fixture deleted and written again) |
| `pnpm --filter @beechcms/client type-check` | pass |
| `pnpm --filter @beechcms/client build` | pass, fixture not in `dist` |
| `pnpm beech test --diff` | **exit 1**: all tests and changed-line coverage pass; `scripts/check-tsx-logic.mjs` (commit `3f177407`) is in no tracked workspace |
| `pnpm run build` | pass, 12/12 tasks |
| `pnpm lint` | pass, 20/20 tasks |
| `pnpm docs:generate && pnpm docs:check` | pass (0 errors, 6 warnings) |

## Rework items

- T2: nested read/update, top-level update `| null`, per-locale `null`, asset list `string[] | null`, tests.
- T3: `update()` case replaced, localized field added, fixture regenerated.
- T4: status of the first request asserted in the replay test.
- T6: hand-written `_includes` sentence, `update()` clearing rule, two changelog bullets.

## Notes

- Another session committed `3f177407` and `af849c33` on this branch during the work. `af849c33` answers `400` when an update clears a `requiredOnCreate` field and edits `public-edit.ts`; the plan's statement that the API answer is unchanged is out of date. Its changes were not touched here. A first `beech test --diff`, run while it was half written, failed 10 integration tests; they pass now.
- The manual `beech types generate` check on local D1 was not repeated; the regenerated fixture compiles with `tsc --strict`.
- `public-add.test.ts` has one case beyond the plan (replay when the entry cannot be read back), needed for changed-line coverage.
- `beech types generate` prints a count that includes `import_jobs`, which is no longer emitted. The CLI is outside this sprint.
- `docs/api/` also has changes for symbols this sprint did not touch.
