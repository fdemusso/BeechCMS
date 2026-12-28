# Sprint: generated types that match the Public API (#1016, #1001)

Closes #1016 and #1001. Target release **0.13.3** (moved from 0.14.0 by the maintainer after review).

**Merge constraint:** none. The maintainer ships this sprint in 0.13.3.

**Re-planned 2026-12-28** after `rejections.md`. Most of this sprint is already implemented, uncommitted, on `feature/generated-types-accuracy`: stay on that branch and apply the items marked **[rework]** on top of it. Everything else is done and stays as written.

### Pre-Computation Analysis

**Null and empty values, verified on real D1 through the public routes.** This replaces the first plan's claim that edit ignores `null`: `removeNullishFields` (`public-edit.ts:29`) removes only `undefined`, and the handler validates with `allowNull: true`.

| Write | Result |
| --- | --- |
| Edit, `null` on an optional branch of any type, or on an optional group sub-field | clears it |
| Edit, `null` on a `requiredOnUpdate` branch | `400` |
| Edit, `null` on a `requiredOnCreate` branch with a column | fails: the column is `NOT NULL` (`ddl.ts:186`) |
| Edit, `null` on a group sub-field that is `requiredOnCreate` only | clears it |
| Edit, `null` for one locale | clears that locale (fails only if it empties a `NOT NULL` column) |
| Add, `null` for one locale | accepted |
| Add, `null` on a top-level text or on a nested sub-field | `400` |
| Edit, `[]` on a repeater or multiple relation | clears it |
| Edit, `null` as `status` or `slug` | `400` |

| Read of an empty value | Result |
| --- | --- |
| Repeater, multiple relation | `[]`, never set or cleared |
| Asset list, tags, other branches | `null` |

One inconsistency stays: the response of the edit that sends `null` to a repeater or multiple relation holds `null`, while the next read holds `[]`. The types therefore refuse `null` there and callers send `[]`.

**Verified against `devs` (2eb40725).**

| Claim in the issues | State |
| --- | --- |
| `richtext` typed `string` | True (`seed-types-generator.ts:43`). The API returns a parsed TipTap object, or a plain string for legacy values. |
| `?` on reads comes from `requiredOnCreate` | True (`:69`). The API returns every public column; an empty one is `null`, not absent. |
| `status` includes `archived` | True (`:14`). `STATUS_VALUES` (`validation/index.ts:153`) refuses it. |
| `create()` takes `Partial` | True (`client/src/types.ts`, `BeechServerClient`). |
| `_includes` missing from rows | True. The API adds it in `relation-include.ts`. |
| Italian header, `import_jobs` in `BeechDatabase` | True. |
| `first-project.md` uses `_includes` without the caveat | **Stale.** It no longer mentions `_includes`. Only `LlmPromptNode.vue:57` does. |
| `where()` untyped | Already fixed (#1146). |
| `include()` takes `string[]` | True. |

**Found while verifying, in scope because the generated types would otherwise stay wrong:**

- `date` is typed `number`. Reads and writes use ISO strings (`serialize.ts`, `deserializeFromDb`; `schema-builders.ts`, `dateSchema`). `created_at` / `updated_at` are numbers.
- A single `file` with `format: 'asset-list'` returns an array but is typed `string`.
- Repeater, multiple relation and asset list always read as arrays, never absent.
- `POST /:seed/add` answers with an echo of the sent fields, without `created_at` / `updated_at`, while `create()` is typed as a full row. Decision (maintainer): the API returns the stored row.

**God nodes:** `generateSeedTypes` (core), `FluentQuery` / `BeechServerClient` (client), `publicAddHandler` (api).

**Boundaries:** `@beechcms/core` (generator, two write predicates), `@beechcms/client` (types), `apps/api` (`public/` only), `@beechcms/cli` (SDK types only). `apps/dashboard`: untouched.

**`graphify affected`:**

- `generateSeedTypes()` → `generate-types.ts`, `types-check.ts`, `beech.mjs`, `seed-types-generator.test.ts`, CLI tests. The signature of `generateSeedTypes` does not change. `types check` will report committed files as stale: expected, changelog entry.
- `publicAddHandler()` → `public-routes.ts`, `factory.ts`. `core-validation.test.ts` does not assert the add response.
- `FluentQuery` → `query-builder.ts`, `client/src/index.ts`.

**Existing tests whose assertions change:** only `packages/core/src/engine/seeds/seed-types-generator.test.ts` (T2 lists the cases). `generated-types.test.ts` and `public-add.test.ts` also have cases this sprint added that the rework corrects (T3, T4). The `add` assertions in `public-add.test.ts`, `public-idempotency.integration.test.ts` and `public-localization-write.integration.test.ts` must keep passing unedited.

### VETO Audit

- **Scope:** every item traces to #1016, #1001 or the maintainer's decision on `create()`. No `include()`-driven narrowing of the result type, no second client generic, no `select()` narrowing.
- **Botanical invariant:** no D1 query is added. The add handler reads through `ContentRepository.findById` and projects with `toFlatPublicEntry`. No field name is hardcoded.
- **VSA:** all API changes are inside `apps/api/src/public/`. No cross-feature import. The write rules shared by handler and generator live in core.
- **Cloudflare purity:** no migration. The add route costs one extra read.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================
The generated file is the contract between a project's schema and its frontend, and `include()` can only be typed once that file says which fields are relations. So the order is: core generator, then client types, then the one server response the types promise. It is one sprint: the pieces ship in one release and are only verifiable together.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================
**In the tree now [rework targets]:** `seed-types-generator.ts` has `HELPERS` with `Beech_Localized` (`:23`), `subFieldProp` (`:107`), `inputType` (`:117`), `readsAsList` (`:128`, includes asset lists), `readProp` (`:132`), `inputProp` (`:140`). The bullets below describe `devs`, before the sprint.

- `packages/core/src/engine/seeds/seed-types-generator.ts`: one interface per seed, used for reads, create and update. Exports `pascalCase`, `tsTypeForBranch`, `interfaceForSeed`, `generateSeedTypes`. Exported from core through `index.ts:132`.
- `packages/core/src/engine/privacy/policies.ts`: `resolveClassification`, `resolvePolicies`, `isBranchVisibleToPublic`, `filterEntryForActor` (hidden removed, `visibility: 'masked'` → mask string for strings, `null` otherwise).
- `apps/api/src/public/handlers/public-add.ts`: inline "disallowed aliases" filter; `buildResponse` echoes `sanitized.data`; used on create and on idempotent replay. The idempotency record stores only `{ id, slug }`.
- `apps/api/src/public/handlers/public-edit.ts`: rejects `internal` / `restricted`, then `!resolvePolicies(b).publicEdit`; drops `null` values (`removeNullishFields`); requires `requiredOnUpdate` fields; already answers with `toFlatPublicEntry`.
- `apps/api/src/public/relations/relation-access.ts`: a relation is includable when `resolvePolicies(branch).public` and the target seed has `allowPublicRead`.
- `packages/client/src/types.ts`: `FilterableField`, `WhereArgument`, `FluentQuery`, `BeechServerClient`, `ListQuery`. `server/client.ts` implements `create` / `update` with `Partial<TRow>`; `result.ts:27` `toRowResult` unwraps `body.data`.
- `packages/cli/src/sdk/types.ts:69`: `SystemKey` is omitted from `SdkEntry.data` and `EntryInput`.
- `packages/forms-react/src/hooks/useBeechForm.ts:510` reads only `data.id` from the add response.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================
Modified:
1. `packages/core/src/engine/privacy/policies.ts`
2. `packages/core/src/engine/seeds/seed-types-generator.ts` and `.test.ts`
3. `packages/client/src/types.ts`, `server/client.ts`, `index.ts`, `tsconfig.json`
4. `apps/api/src/public/handlers/public-add.ts` and `public-add.test.ts`
5. `apps/api/src/public/test/integration/public-idempotency.integration.test.ts`
6. `packages/cli/src/sdk/types.ts`
7. `docs/reference/client-sdk.md`, `docs/reference/public-api.md`, `docs/.vitepress/theme/components/LlmPromptNode.vue`, `docs/api/**` (regenerated), `CHANGELOG.md`

New:
8. `packages/core/src/engine/privacy/public-write.test.ts`
9. `packages/client/src/generated-types.test.ts` and `generated-types.fixture.ts` (written by the snapshot)

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

## T1 — Core: write predicates

In `policies.ts`, next to `isBranchVisibleToPublic`:

```ts
/** True when `POST /:seed/add` accepts a value for the branch. */
export function isPublicAddWritable(branch: Branch): boolean
/** True when `PUT /:seed/edit/:id` accepts a value for the branch. */
export function isPublicEditWritable(branch: Branch): boolean
```

- Both comparisons of the flag are strict (`=== false`, `=== true`): seed validation does not check that it is a boolean. Already in the tree, with its test case.
- Add: false if `policies.public === false`; true if `policies.public === true`; else classification is neither `internal` nor `restricted`. This is the filter now inline in `public-add.ts`.
- Edit: classification neither `internal` nor `restricted`, **and** `resolvePolicies(branch).publicEdit`. This mirrors the two checks of `public-edit.ts`; that handler keeps its own two error messages and is not edited.
- Check that both are reachable from the core entry point, as `isBranchVisibleToPublic` is.

Test `public-write.test.ts` (unit, colocated, inline branches):
- add writability follows `public` first and classification second (one table-driven `it`).
- edit writability refuses internal and restricted even with `publicEdit: true`, and refuses confidential unless `publicEdit: true` (table-driven).

## T2 — Core: generator

Approach: emit three interfaces per seed (read row, create input, update input) and carry the last two on the row as a type-only property, so `createBeechServerClient<BeechDatabase>` keeps its single generic.

Signatures:

```ts
export function tsTypeForBranch(branch: Branch): string // read value of the branch, without top-level `| null`
export function interfaceForSeed(seed: Seed, seeds?: readonly Seed[]): string // default: [seed]
export function generateSeedTypes(seeds: Seed[], options?: SeedTypesOptions): string // unchanged
```

**File layout, in order:** header, fingerprint block (unchanged), the two helpers below (always), the interfaces per seed sorted by slug, `BeechDatabase`, `SeedRegistryTypes`. The file stays free of imports: a CMS project may not have `@beechcms/client`.

Header (replaces `HEADER`):

```
// This file is generated by `beech types generate`. Do not edit it.
```

Helpers (names contain `_`, which `pascalCase` never produces, so no seed can collide):

```ts
/** A rich text document (TipTap). */
export interface Beech_RichText {
  type: 'doc'
  content?: unknown[]
  attrs?: Record<string, unknown>
}

/** A localized value written as one language, or as a `{ locale: value }` dictionary. */
export type Beech_Localized<T> = T | { [locale: string]: T | null }
```

**Shape per seed:**

```ts
export interface Posts {
  id: string
  slug: string
  status: 'draft' | 'review' | 'published'
  title: string
  body: Beech_RichText | string | null
  author: string | null
  _includes?: { author?: Team | null }
  _input?: { create: Posts_Create; update: Posts_Update }
  created_at: number
  updated_at: number
}

export interface Posts_Create { slug?: string; status?: 'draft' | 'review' | 'published'; /* branches */ }
export interface Posts_Update { slug?: string; status?: 'draft' | 'review' | 'published'; /* branches */ }
```

`_input` carries a doc comment saying it is type-only and never present at runtime. Branch aliases start with a lowercase letter (`BRANCH_ALIAS_RE`), so `_input` and `_includes` cannot collide.

**Value types:**

| Branch | Read | Input |
| --- | --- | --- |
| `text` | `string` | `string` |
| `richtext` | `Beech_RichText \| string` | `Beech_RichText \| string` |
| `number` / `boolean` | `number` / `boolean` | same |
| `date` | `string` | `string` |
| `json` | `unknown` | `Record<string, unknown> \| unknown[]` |
| `file` | `string` | `string` |
| `file`, asset list (`isAssetListBranch`) | `string[]` | `string[]` |
| `relation` | `string` / `string[]` | same |
| `tags` | literal union array or `string[]` (as today) | same |
| `repeater` | array of objects | array of objects |
| `group` | object | object |

**Read row rules:**
- Non-null when `requiredOnCreate`; otherwise `T | null`.
- Never `| null`: `repeater` and multiple `relation`. **[rework]** An asset list follows the first rule (`string[] | null` when optional): it reads `null` when empty.
- `policies.visibility === 'masked'`: the type is `string | null`, whatever the branch type.
- `!isBranchVisibleToPublic(branch)`: the key is optional (`?:`), because public reads omit it and the script SDK returns it. No other top-level key is optional.

**Nested objects (repeater row, group):**
- **[rework]** Read: `name: T` only if the sub-field is both `requiredOnCreate` and `requiredOnUpdate`, else `name?: T | null`. An edit can clear or omit a sub-field that is required on create only, and no column constraint protects it. A repeater row has `_id: string`.
- Create input: `name: T` if `requiredOnCreate`, else `name?: T`. No `null`.
- **[rework]** Update input: `name: T` if `requiredOnUpdate`, else `name?: T | null`.
- A repeater row in either input has `_id?: string`.
- A `localized` sub-field in an input type is `Beech_Localized<T>`.

**Input interfaces:**
- Create holds only `isPublicAddWritable` branches; update only `isPublicEditWritable` ones.
- Create: a branch is required when `requiredOnCreate` and `default === undefined`. Update: required when `requiredOnUpdate`.
- Create: no top-level `null`.
- **[rework]** Update: append `| null` when the branch is neither `requiredOnCreate` nor `requiredOnUpdate` and is not a `repeater` or multiple `relation`. `null` clears the field.
- A top-level `localized` branch is `Beech_Localized<T>` (`Beech_Localized<T> | null` where the previous rule applies). **[rework]** A locale may be `null`, which clears that translation.

**`_includes`:** one property per relation branch with `resolvePolicies(b).public` whose target is among the emitted seeds and has `allowPublicRead`. Single: `alias?: Target | null`; multiple: `alias?: Target[]`. A seed with none emits `_includes?: Record<never, never>` (not `Record<string, never>`: its `keyof` is `string`).

**System seeds:** `generateSeedTypes` drops seeds matching `isSystemSeedSlug` before emitting anything. The fingerprint is computed by the CLI over all seeds and stays as is.

**Test cases in `seed-types-generator.test.ts`** (edit these, keep the others):
- `richtext → string` → the rich text union; `date → number` → `string`.
- repeater and group cases → nested `?: T | null` and `_id: string`. **[rework]** Their `requiredOnCreate`-only sub-fields now read `?: T | null`: the assertions of `repeater → …`, `repeater with a file sub-field → …` and `group → …` (`:30-72`) change accordingly. In the group case give `image` `requiredOnUpdate: true` so one sub-field still asserts the non-null form.
- `includes system fields` → no `archived`.
- `starts with the auto-generated banner` → English header.
- `optional branch has ?` → becomes: an optional branch is `body: … | null` without `?`.

Add, one `it` each:
- a masked branch reads `string | null`; a branch hidden from the public is an optional key.
- **[rework]** repeater and multiple relation never read `null`, and an optional asset list reads `string[] | null`.
- **[rework]** update input accepts `null` on an optional branch and refuses it on a `requiredOnCreate` branch, a `requiredOnUpdate` branch, a repeater and a multiple relation (one table-driven `it`).
- **[rework]** a nested update sub-field accepts `null` unless `requiredOnUpdate`, and a nested create sub-field never does.
- create input requires a `requiredOnCreate` branch without default and leaves one with default optional.
- create input omits internal and `public: false` branches; update input also omits confidential ones.
- update input requires `requiredOnUpdate` branches.
- a localized branch accepts a dictionary in input and reads as a plain value.
- `_includes` lists only public relations to publicly readable seeds; a seed without any emits `Record<never, never>`.
- system seeds appear neither as interfaces nor in `BeechDatabase`.

## T3 — Client types

In `types.ts`:

```ts
type TypeOnlyKey = '_includes' | '_input'
/** Keys of the row that are stored fields. */
export type RowField<TRow> = Exclude<Extract<keyof TRow, string>, TypeOnlyKey>
export type IncludableRelation<TRow>
export type CreateInput<TRow>
export type UpdateInput<TRow>
```

- `IncludableRelation`: `string` when `TRow` is `unknown` or has a string index signature, or has no `_includes`; otherwise the keys of `NonNullable<TRow['_includes']>`.
- `CreateInput` / `UpdateInput`: test `string extends keyof TRow` first (→ `Partial<TRow>`), then `'_input' extends keyof TRow` (→ its `create` / `update`), else `Partial<TRow>`. Test the key with `extends keyof`, not with a conditional on the property shape, so hand-written rows never match by accident.
- Use `RowField<TRow>` in `FilterableField`, `select`, `whereRelation`, `orderBy`, and in `ListQuery.filter` / `sort` / `fields`.
- `FluentQuery.include(relations: IncludableRelation<TRow>[])`.
- `BeechServerClient.collection().create(input: CreateInput<…>)`, `.update(id, input: UpdateInput<…>)`. Same two types in `server/client.ts:56-66`. The deprecated `*ContentResource` interfaces keep their signatures.
- Export `CreateInput`, `UpdateInput`, `IncludableRelation`, `RowField` from `index.ts`, and from the `browser` / `server` entry points if they re-export types.
- `query-builder.ts` needs only signature changes; no runtime change.

`tsconfig.json`: add `"**/*.fixture.ts"` to `exclude` so the fixture does not ship in `dist`. `tsconfig.typecheck.json` overrides `exclude`, so it is still type-checked.

**[rework]** The fixture is a file snapshot: delete `generated-types.fixture.ts`, run the client tests to write it again, and read it against T2.

Test `generated-types.test.ts` (unit, inline seeds: a `posts` seed with richtext, date, a required text, a required field with default, a public relation, an internal field; a `team` target; the `import_jobs` system seed). Needs `@beechcms/core` built. Use `toMatchFileSnapshot('./generated-types.fixture.ts')`, then type the client with the fixture's `BeechDatabase`. Type assertions use `// @ts-expect-error`, as at `query-builder.test.ts:461`; never send a request (stub the executor or do not call a terminal method).
- the generator output equals the committed fixture.
- `include()` accepts the public relation and rejects a non-relation and an unknown name.
- `include()` rejects every name on a seed without relations and accepts any on an untyped client.
- `create()` rejects a missing required field, an unknown field and an internal field, and accepts an omitted defaulted field.
- **[rework]** `update()` accepts a partial object, `null` on an optional field and `null` for one locale of a dictionary, and rejects `null` on a required field. Replace the existing case and remove its comment, which is false. Give the `posts` seed a `localized` optional text for the locale assertion.
- `where()` and `select()` reject `_includes`.
- a hand-written row type still accepts any `include()` name and a `Partial` create.

## T4 — API: add answers with the stored row

In `public-add.ts`:
- Replace the inline `disallowedAliases` predicate with `!isPublicAddWritable(branch)`; unknown aliases still pass to the sanitizer.
- Replace `buildResponse` with an async version taking `{ id, slug }`. `data` is `toFlatPublicEntry(await repository.findById(seed, id), seed, undefined, language)` (same call as `public-edit.ts:285`). The envelope `success, id, slug, data, meta` and status `201` do not change.
- Any failure of that read (including a replay of an entry since trashed) is logged with `console.error` and answers `data: { id, slug }`. The entry exists: a `500` here would invite a duplicate.
- Order on create: `repository.create` → idempotency `store` (still only `{ id, slug }`) → read.
- Drop the imports that become unused (`localizePublicEntry`, `localizedAliasesIn`).
- Consequence, intended: `data` now follows the public read rules, so fields that are not public are no longer echoed, masked ones are masked, and defaults and timestamps appear.
- The automation runner still receives what it receives today.

Tests:
- `public-add.test.ts` (unit, existing `leadsSeed` and `StaticContentRepository`):
  - the response carries the stored row with `created_at` and `updated_at`.
  - a confidential field sent with the secret key is stored but absent from the response.
- **[rework]** In the existing case `replays with only id and slug when the entry cannot be read back, and creates nothing`, assert `201` on `first` before reading its body (`public-add.test.ts:254`, testing rule 5.1).
- `public-idempotency.integration.test.ts` (real D1, existing seeds):
  - a replay after the entry was trashed answers `201` with `data` holding only `id` and `slug`.

## T5 — Script SDK types

`packages/cli/src/sdk/types.ts:69`: add `'_includes' | '_input'` to `SystemKey`. Nothing else: `EntryInput` stays derived from the row, since the content API accepts `null` to clear.

## T6 — Docs and changelog

Read `_config/copywriteSkill/README.md` first. No version-bound wording in `docs/`.

- `client-sdk.md`: replace "`_includes` is not part of the row types" (~line 217) and the cast with typed access for generated types; keep one sentence for hand-written rows. In the generated types section (~line 374) state: read rows use `null` for empty fields, dates are ISO strings, `create()` / `update()` are typed by the input types, `include()` accepts only public relations.
- **[rework]** `client-sdk.md:224` is wrong: a hand-written row type accepts any relation name only while it declares no `_includes`; once it does, `include()` accepts just the declared names. Say that.
- **[rework]** `client-sdk.md:390-395`: an empty repeater or multiple relation reads `[]`; `update()` takes `null` to clear an optional field and `[]` to clear a repeater or multiple relation.
- **[rework]** `CHANGELOG.md` "After you update": a hand-written row type that declares `_includes` now limits `include()` to those names; an optional asset list is `string[] | null`.
- `public-api.md` "Response `201`" (~line 269): `data` is the stored entry under the public read rules; update the example and the idempotency paragraph (a replay returns the entry as it is now; only `id` and `slug` if it is gone).
- `LlmPromptNode.vue:57-59`: `.include()` is checked with generated types; `create()` requires the required fields.
- Regenerate `docs/api/**` with `pnpm docs:generate`.
- `CHANGELOG.md`: new `## 0.14.0 — unreleased` above `0.13.3`. "After you update": run `beech types generate`; the build may now fail where code assumed `?` instead of `null`, numeric dates, `status: 'archived'`, a partial `create()`, a non-relation in `include()`, or `import_jobs` in `BeechDatabase`. Also: the `add` response now returns the stored entry.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================
```bash
pnpm --filter @beechcms/core build
pnpm --filter @beechcms/core test
pnpm --filter @beechcms/client test
pnpm --filter @beechcms/client type-check
pnpm --filter @beechcms/client build
pnpm beech test --diff
pnpm run build
pnpm lint
pnpm docs:generate && pnpm docs:check
```

The first run of `generated-types.test.ts` writes the fixture; read it against T2 before committing it, then run `type-check` again.

Manual check of the real output: with a local database, `npx beech types generate`, then `tsc --strict --noEmit` on the generated file.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================
- [ ] Generated rows: rich text union, `date` as `string`, `T | null` for optional fields including asset lists, `[]`-only repeaters and multiple relations, no `archived`, `_includes` typed by target, no system seed, English header.
- [ ] The generated file has no import and compiles under `tsc --strict`.
- [ ] `create()` without a required field does not compile; `include()` with a non-relation does not compile.
- [ ] `update()` accepts `null` on an optional field and on one locale, and refuses it on a required field, a repeater and a multiple relation.
- [ ] Untyped clients, and hand-written row types without `_includes`, compile as before.
- [ ] `POST /:seed/add` returns the stored entry under the public read rules, on create and on replay.
- [ ] The only assertions edited that exist on `devs` are those listed in T2.
- [ ] Type-check, tests, build, lint and docs check pass.
- [ ] Docs and changelog updated. Merged into `devs` for 0.13.3.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================
- Narrowing the result type from `include()` or `select()`.
- `?lang=all` typing (already documented as not matching the row type).
- Changing `public-edit.ts`: its `null` handling, its response after a list is sent `null`, and its `updated_at` stay as they are.
- Changing how a `null` on a `requiredOnCreate` column is answered by the API. The generated types refuse it.
- Removing the deprecated `BrowserContentResource` / `ServerContentResource`.
- Changing the `status` CHECK constraint in the DDL.
- Hand-written row types in `docs/start/frameworks/`.
- Any dashboard change.
