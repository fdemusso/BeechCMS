# Execution log — GroupFieldContract

## SECTION 6 — Acceptance criteria

- [x] `BranchType` has `'group'`; `COMPOSITE_BRANCH_TYPES`, `SUBFIELD_DISALLOWED_TYPES`, `isCompositeBranch`, `isGroupValueEmpty` exported from `@beechcms/core`.
- [x] No local copy of the disallowed sub-types set in `seed-validation.ts` or `schema-builders.ts`.
- [x] `group` without `fields` fatal; `group`/`repeater`/`relation` sub-field fatal; `file` sub-field valid in `group` and `repeater`; existing seeds unchanged.
- [x] `group` written and read as object, absent or all-empty = `null`.
- [x] Sub-field required only when the group is present (single point: `groupSchema`); required empty group = `required-field`.
- [x] Sub-field error carries the sub-field path (`cover.alt`).
- [x] `accept` / `maxSize` apply to `file` sub-fields.
- [x] `group` defaults `filter`/`sort`/`search` to false; DDL `TEXT`; no migration.
- [x] CSV of a seed with `group` refused (`content-csv-requires-flat-seed`); NDJSON lossless.
- [x] `MEDIA_BEARING_BRANCH_TYPES` in `media-utils.ts` is the only source for `extractMediaKeysFromData` and `seed-media-purge.ts`; group file purged per entry and per seed (integration).
- [x] Retype from/to `group` returns 422.
- [x] `generateSeedTypes` emits an object for `group`; no fingerprint version bump.
- [x] Dashboard compiles; seed builder does not offer `group`; existing group edited with `JsonEdit`.
- [x] Reference docs, MCP resources, typedoc, `CHANGELOG.md` updated.
- [ ] `pnpm beech test` fully green — see known failure below.

## Validation

| Command | Result |
|---|---|
| `pnpm --filter @beechcms/core build`, `@beechcms/testing build` | ok |
| `tsc --noEmit` core / api / dashboard | No errors found (each) |
| `pnpm --filter @beechcms/mcp build` | wrote 876 resources |
| `pnpm turbo run test --continue --force` | core 1604, api 2800 (after fix below), dashboard 2636, mcp 89, client 147, forms-react 62, search-client 25, widget-sdk 8, agent-evals 60, api-client 32 — all passed |
| `pnpm lint` | ESLint: No issues found |
| `pnpm docs:generate` / `pnpm docs:check` | FACT-CHECK PASSED |
| `graphify update .` | graph rebuilt |

## Known failure, not caused by this sprint

`@beechcms/cli` `src/test/sdk-parity.test.ts > every agent operation is an SDK method or a reasoned omission`: the agent operation catalog in core (111 ids) differs from the CLI SDK map (118 ids). No file under `packages/cli`, `packages/mcp` or the operation catalog was touched.

## Existing tests updated (behaviour changed by the plan)

- `seed-validation.test.ts`: `file` sub-field no longer fatal; Fatal 17 message text.
- `schema-builders.test.ts`: `file` removed from the "disallowed sub-types" case.
- `content-repeater.integration.test.ts`: CSV error text now names `group`.
- `content-export.integration.test.ts`: `posts` non-flat branches now include `cover`, `gallery`.

## Notes

- Public single read is `GET /api/v1/public/posts?id=<id>` (query param), not a path segment; the test uses that.
- Public-read of `cover` asserted through `data.cover`.

## Rework (review_report.md, REWORK_CODE)

- [x] `schema-builders.test.ts`: file sub-field test split into valid (URL returned) and rejected-extension tests, one ACT each.
- [x] `media-utils.test.ts`: group media-key test split into deserialized and raw-from-DB tests, one ACT each.
- Validation: `schema-builders.test.ts` 60/60, `media-utils.test.ts` 26/26.
