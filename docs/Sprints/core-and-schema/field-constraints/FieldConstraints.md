# Sprint: Field Constraints (`unique`, `default`, text `pattern` and length) — #975

### Pre-Computation Analysis

a) God nodes: `Branch` / `Seed` (`packages/core/src/engine/types.ts`), `validateAndSanitizeSeedPayload`
(`engine/validation/index.ts`), `generateIndexes` / `planExtendSeed` (`engine/ddl/`), `BaseD1Repository.mapError`.

b) Boundaries: core (types, seed validation, payload validation, DDL, repository errors), API (schema apply,
create paths, error mapping, public schema), dashboard (seed builder, entry create form).

c) Impact:
- The compiled-schema cache key (`validation/cache.ts`) must include the new options or a stale schema is served.
- `planExtendSeed` is additive; removing `unique` needs a `DROP INDEX`, so it needs the previous definition.
- Column rename, retype, drop and orphan drop must carry the unique index with them.
- A partial unique index fails to build over duplicates already stored: pre-check and answer with the field.
- `mapError` currently treats any UNIQUE message containing "slug" as a slug conflict.

### VETO Audit

Constraints live in `Branch` and are enforced by `@beechcms/core` (validation, DDL). No handler builds SQL.
No cross-slice import: the duplicate pre-check goes to `apps/api/src/shared/seeds/`. No D1 migration and no
new dependency: content tables are changed by the engine's own index statements.

## SECTION 1 — WHY THIS SPRINT EXISTS FIRST
These three rules are per-field metadata the engine already has a place for. Cross-field rules and computed
fields need an expression language and are a different design.

## SECTION 2 — CURRENT STATE
Only `slug` is unique (partial index `idx_{slug}_slug_active`). No `Branch.default`. `textSchema` enforces only
the global `maxTextLength`. `numberOptions` is the pattern to copy for per-type options.

## SECTION 3 — DELIVERABLES
Core, API, dashboard, MCP skill/docs, tests. See Section 4.

## SECTION 4 — TASK DETAILS

### 4.1 Contracts (core)
```ts
Branch.policies.unique?: boolean
Branch.default?: string | number | boolean | string[]
Branch.textOptions?: { pattern?: string; minLength?: number; maxLength?: number }
class UniqueConflictError extends RepositoryError { readonly field: string }
```
```sql
CREATE UNIQUE INDEX IF NOT EXISTS "uq_{slug}:{alias}" ON content_{slug}({column})
  WHERE deleted_at IS NULL AND {column} IS NOT NULL AND {column} <> '';
```
`:` cannot occur in a slug or alias, so two branches never share a name (with `_`, `IF NOT EXISTS` could
silently skip a constraint). `{column}` is `{alias}_bidx` for encrypted fields, because ciphertext is random.

### 4.2 Seed validation (fatal)
- `unique`: top-level `text | number | date | relation` (single) only; not localized; encrypted requires the
  blind index (`filter` not disabled).
- `default`: top-level or not at all; `text | number | boolean | date | tags`; not together with `unique`;
  must pass the branch's own value schema.
- `textOptions`: `text` only (sub-fields allowed); non-negative integers, `minLength <= maxLength`;
  `pattern` at most 200 characters and must compile with the `u` flag.

### 4.3 Payload validation
- Pattern matches the whole value (as HTML `pattern`). Length and pattern skip `''`: emptiness belongs to
  `required`. A pattern without `maxLength` caps the value at 1000 characters, to bound regex backtracking.
- Defaults are opt-in (`applyDefaults`): API create, public create, import and automation create. An absent key
  takes the default; an explicit value (including `null`) is kept. `at-least-one-valid-field` still counts only
  what the caller sent. Updates never apply defaults.

### 4.4 DDL lifecycle
`generateIndexes` emits the unique index. `planExtendSeed(seed, cols, draftCols, previous?)` drops the index of
a branch that stopped being unique. Teardown (drop/retype), rename and orphan drop carry it. Draft tables get no
index: publishing is checked on the live table.

### 4.5 API
- `mapError`: parse `content_{slug}.{column}`; `slug` → `SlugConflictError`, else `UniqueConflictError`.
- `409 content-unique-conflict` with `errors[].field` (never the value); public create/edit answer the same.
- Import row error code `duplicate_value`.
- Every apply path pre-checks existing duplicates and answers `422` naming the fields.
- `GET /public/:seed/schema` exposes `default` and `textOptions`.

### 4.6 Dashboard
Create form is prefilled with defaults. Seed builder field editor gets Unique, Default and text options,
using the existing `Switch` / `Input` / `Label` controls.

### 4.7 Tests
- unit, core: seed validation matrix; payload defaults and text options; DDL statements for unique.
- integration, `apps/api/src/features/content/test/integration/`: duplicate create → 409 and one row; trashed
  row releases the value; default persisted; pattern rejected and nothing written.
- integration, seeds slice: making a field unique over duplicates → 422; removing `unique` allows duplicates.

## SECTION 5 — VALIDATION
`node scripts/test-coverage-diff.mjs --base origin/devs`, `turbo run type-check lint`, `check-test-placement`.

## SECTION 6 — ACCEPTANCE CRITERIA
- [ ] A duplicate value of a unique field cannot be stored by any write path.
- [ ] A create without a defaulted field stores the default.
- [ ] A value violating `textOptions` is rejected with the field name.
- [ ] No D1 migration, no new dependency.

## SECTION 7 — OUT OF SCOPE
Cross-field rules, computed fields, database `CHECK` constraints (SQLite cannot add them without rebuilding the
table), composite unique keys, case-insensitive uniqueness, dynamic defaults such as "now".
