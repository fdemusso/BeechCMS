# Verdict
PASS

# Findings

## Blocking

None.

## Non-blocking

1. **A read type can say non-null where the API returns `null`.** `packages/core/src/engine/seeds/seed-types-generator.ts` (`readProp`, and `subFieldProp` for nested fields). `generateAddColumn` (`packages/core/src/engine/ddl/ddl.ts:253`) adds no `NOT NULL`, so a `requiredOnCreate` field added to a Seed that already has entries reads `null` on the older ones. Verified on real D1: the list route answered `"late": null` for a field the generator types `late: string`. This follows the plan, and `devs` typed it non-optional too. The generator sees only Seed definitions, so it cannot tell which columns are `NOT NULL`. Decide whether `docs/reference/client-sdk.md` should say it.
2. **For the maintainer to confirm: a replay shows later admin edits, also on a Seed that is not publicly readable.** `apps/api/src/public/handlers/public-add.ts` (`buildResponse`). Verified on real D1 with `allowPublicRead: false`: after an admin edit, the same key and body returned the edited value of a field with default policies. Only a caller holding that key and the same body can do this, while the key lasts. It follows the plan and is documented in `public-api.md`. A field staff write on a form-like Seed needs a classification or visibility that hides it.
3. **`pnpm beech test --diff` exits 1, for a reason outside this sprint.** `scripts/check-tsx-logic.mjs`, added by `3f177407` on this branch, is in no tracked workspace. All test files and the changed-line coverage pass. Register or exclude it in `scripts/lib/test-tiers.mjs` before opening the PR.
4. `packages/client/src/generated-types.test.ts` (`create()`, `update()` and hand-written row cases): `expect(calls).toBeTypeOf('function')` can never fail (testing rule 5.7). The real assertions are the `@ts-expect-error` lines, which `type-check` enforces, so this is filler rather than a weak test.
5. `beech types generate` reports "6 interface(s)" on a database where it emits 5 Seeds, because the count includes `import_jobs` (`packages/cli/src/commands/generate-types.ts:48`). The CLI is outside this sprint.
6. `docs/api/**` also has regenerated pages for symbols this sprint did not change.

## Not part of this sprint

`af849c33` and `3f177407` were committed on this branch during the work. `af849c33` edits `public-edit.ts`, so the plan's statement that the edit answer is unchanged is out of date. It was not reviewed here; the generated update types agree with it for the cases tested.

# Verification Evidence

| Command | Result |
| --- | --- |
| `pnpm --filter @beechcms/core build` | exit 0 |
| `pnpm --filter @beechcms/core test` | 100 files, 1882 tests passed |
| `pnpm --filter @beechcms/client test` | 8 files, 170 tests passed |
| `pnpm --filter @beechcms/client type-check` | exit 0; `tsc --listFilesOnly` includes the new test and fixture |
| `pnpm --filter @beechcms/client build` | exit 0, no fixture in `dist` |
| `pnpm beech test --diff` | **exit 1** (finding 3); all test files passed, coverage passed for 7 changed files |
| `pnpm run build` | 12/12 tasks |
| `pnpm lint` | 20/20 tasks |
| `pnpm docs:generate && pnpm docs:check` | passed |

- Manual check of the real output: `npx beech types generate` on the local D1, written to a temporary directory, then `tsc 7.0.2 --ignoreConfig --strict --noEmit`: exit 0.
- Runtime, temporary integration tests on real D1, deleted afterwards:
  - `add` answered `201` with the stored entry and its timestamps.
  - `edit` with `null` on an optional field answered `200` and `null`.
  - `edit` that empties a required localized field answered `400`.
  - The two cases of findings 1 and 2.
- Previous findings: update types accept `null` on clearable fields (core and client tests); the replay test asserts `201` first (`public-add.test.ts`); the `_includes` sentence in `client-sdk.md` is corrected.
- Invariants: no new D1 query outside `ContentRepository`, no cross-feature import, no migration, no change under `apps/dashboard`.
- Acceptance criteria: met, except "type-check, tests, build, lint and docs check pass" (finding 3) and the merge, which is the maintainer's.
- Not done: no browser check (no UI change). `af849c33` and `3f177407` were not reviewed.
- Independence: this review ran in the same session that wrote the rework, not in a fresh context.

# Sprint Documentation
`beech types generate` now describes what the Public API returns and accepts (#1016, #1001): a read row, a create input and an update input per Seed, and `_includes` typed by target. The client types `include()`, `create()` and `update()` from them, and `POST /:seed/add` returns the stored entry under the public read rules. Shipped in 0.13.3: after the review, the maintainer moved it from 0.14.0.
Key decisions: the input types travel on the row as a type-only `_input` property, so the client keeps one generic; lists are cleared with `[]`, other optional fields with `null`.
Deviations: the plan was re-planned once, because it said public edit ignored `null`.
Known limitations: a required field added after entries exist reads `null` on them although typed non-null; a hand-written row type that declares `_includes` has `include()` narrowed to those names.
