# Sprint 3 — EntryTemplateExpressions

Feature: Entry Templates (roadmap: `backlog/ROADMAP.md` §3). Planned 2026-12-08. It follows Sprint 2
`EntryTemplateApply` (archived in `docs/Sprints/EntryTemplateApply/`, commit `e812c12c`) and Sprint 1
`EntryTemplateStorage` (commit `2a6934bb`). Graph at planning time: 34 645 nodes, 50 825 edges, 3 280 communities
(`graphify update . --force` ran first).

### Pre-Computation Analysis

**a) God nodes identified via the CLI**

| Node | Source | Degree | Why it matters here |
|---|---|---|---|
| `publicProblem()` | `apps/api/src/public/errors/problem-details.ts:L140` | 124 | Every refusal goes through it, wrapped by `contentValidationProblem`. No new problem type is added. |
| `AppEnv` | `apps/api/src/types.ts:L305` | 98 | Supplies `clock` (L237) and `siteSettingsRepository` (L251), the two inputs of resolution. No new variable. |
| `validateAndSanitizeSeedPayload()` | `packages/core/src/engine/validation/index.ts:L415` | 31 | The "fits the field" check. At save it now runs on the resolved copy, so a too-long or wrongly typed result is refused. |
| `loadLocaleConfig()` | `apps/api/src/shared/localization/locale-config.ts:L14` | 22 | Already read by both save and use. Locales are pruned before resolution runs. |
| `parseTemplateKey()` | `apps/api/src/features/automations/evaluator/template-grammar.ts:L149` | 18 | The parser to reuse. 12 importers, all inside `features/automations`. |
| `contentValidationProblem()` | `apps/api/src/features/content/handlers/helpers.ts:L19` | 12 | The 400 `content-validation-failed` body. It carries the expression issues as `errors[]`. |
| `interpolate()` | `apps/api/src/features/automations/engine/automation-runner.utils.ts:L18` | 12 | The automations `{{…}}` scanner. Left **untouched**: automations get no escape and no date tokens. |
| `openEntryTemplateForUse()` | `apps/api/src/features/content/handlers/entry-templates.ts:L164` | 5 | Sprint 2's single resolution point. Expressions are resolved here and nowhere else. |

Path checks:
- `graphify path "createEntryFromTemplateHandler" "parseTemplateKey"` finds 6 hops through `entry-templates.router.ts`
  → `types.ts` ← `repository.middleware.ts` → `automation-runner.ts` → `template-grammar.ts`. The content slice
  reaches the parser only through the composition root and imports nothing from `features/automations` today. A
  direct import would be the first cross-slice edge, so the parser moves to `apps/api/src/shared/`.
- `graphify explain "AUTOMATION_RESERVED_WORDS"` shows it is defined in `packages/core/src/automations/automations-grammar-words.ts:L4`
  and consumed by `seed-validation.ts` and `seed-registry.ts`. Adding `today`/`now` to it would make boot throw for
  any existing seed with a field of that alias. The set is not touched.

**b) Architectural boundaries affected**

- `@beechcms/core`: `operations/catalog.ts` changes the summary strings of `entrytemplates.create` and
  `entrytemplates.update`. That is all: no new type, function or export, and no change to `entry-templates/`.
- `apps/api`:
  - `shared/template-grammar/` is new. `template-grammar.ts` and its test move there (`git mv`, contents
    unchanged except one docblock line). `date-expressions.ts` and its test are new.
  - `features/automations`: 12 files change one import specifier each. No behaviour change.
  - content slice:
    - `handlers/entry-template-expressions.ts` (+ test) is new: the seed-aware resolver.
    - `handlers/entry-templates.ts`: `prepareValues`, `openEntryTemplateForUse`, `prefillEntryTemplateHandler` and
      `createEntryFromTemplateHandler` change.
    - One new integration file.
  - No route, RBAC row, migration, repository, error type, permission or scope changes.
- `apps/dashboard`: **untouched** (no route or response type changes; `hc<AppType>()` is unaffected).
- `packages/mcp`: untouched. Agents read the new catalog summaries through `beech_search` and the grammar through
  `beech_docs_search` (`DOCS_CONTENT = 'internal-content.md'`, `catalog.ts:L18`). No MCP integration prompt exists in
  the repo, so the catalog and docs are its equivalent.
- `docs/reference/internal-content.md`: the Entry Templates section gains "Date expressions".

**c) `graphify affected` impact analysis**

- `graphify affected "parseTemplateKey" --depth 2` returns automation nodes only:
  - importers: `automation-runner.utils.ts`, `when-evaluator.ts`, `seed-lookup.ts`, `var-access-resolver.ts`,
    `context-resolver.ts`, plus 6 tests;
  - indirect: `automation-runner.ts`, the 4 executors, `cron-runner.test.ts`, `seed-scoped-refs.integration.test.ts`.
  The tail of CLI nodes in the output comes through generic `main()`-style call edges and is unrelated.
  Conclusion: the move is a pure import-path change for `features/automations`. The automation unit and integration
  suites (Section 5) are the proof that nothing breaks.
- `graphify affected "openEntryTemplateForUse" --depth 2` returns `createEntryFromTemplateHandler()`,
  `prefillEntryTemplateHandler()` and `entry-templates.router.ts`. Its return type grows a field (`issues`); both
  callers are in this file and both are edited here.
- `graphify affected "prepareValues" --depth 2` returns `createEntryTemplateHandler()`,
  `updateEntryTemplateHandler()` and `entry-templates.router.ts`. Its signature stays the same; only the body changes.
- `openTemplate` (authoring projection) is deliberately not changed. Authoring reads return expressions as written.

### VETO Audit

- **Botanical invariant:** no new D1 access. Storage stays Sprint 1's `D1EntryTemplateRepository`, keyed by `br_XX`.
  The resolver works on alias-keyed values after `openEntryTemplateValues` and before `createEntry`. It looks up
  branches by alias on `seed.branches` and never names a physical column. Entry creation still goes through
  `createEntry` → `apiToDb`. Pass.
- **VSA:** the parser is consumed by two slices, so it moves to `apps/api/src/shared/template-grammar/`. The
  content-specific resolver stays in the content slice. After the sprint, `features/content` imports `shared/`
  only, and `features/automations` imports `shared/` only. Zero cross-feature imports. Pass.
- **Why not `@beechcms/core`:** the brief places the dynamic-value resolver in the API app. The parser is BUSL-licensed
  API code and core is MIT, so moving it would relicense it. The dashboard does not need the grammar until Sprint 6,
  and Sprint 6 shows the server's save errors. Shared API module, not core. Pass.
- **Cloudflare purity:** pure functions. Time comes from `IClock`, the timezone from `Intl.DateTimeFormat` (native
  in workerd). No dependency, background job or schema change. Pass.
- **YAGNI cuts applied in this audit:**
  - Automations do **not** gain the date tokens or the escape: `interpolate` is untouched (brief: "without altering
    automation behavior").
  - No `now±N`.
  - Expression checking and resolution are one function, not two, used at save (refuse) and at use (resolve).
  - No new problem type: issues ride the existing `content-validation-failed.errors[]`.
  - Coercion is limited to precision formatting, because only text and date fields accept expressions and both take
    strings.
- **Scope gate:** one sprint. Everything lands in `apps/api` plus two catalog strings, and nothing needs a sequential
  merge.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprint 2 shipped the single server-side resolution point, `openEntryTemplateForUse`, but values are still literal:
`{{today}}` is applied as text. The prefill contract is not final until expressions resolve there. Sprint 5 (the
dashboard menu) consumes that contract, and Sprint 6 (authoring) shows the save-time errors this sprint defines. So
the grammar, its refusal rules and its error shape must exist before any dashboard work.

VSA: the automations parser is reused (brief §4) by moving it into `apps/api/src/shared/`, the API's shared layer,
with no slice importing another. Botanical: resolution runs on alias-keyed values between the Branch-ID-keyed blob
(opened by core) and the engine's write path. It adds no storage and no column knowledge. Rule 12 of the brief: one
place resolves (the server, in `openEntryTemplateForUse`); dashboard and MCP receive resolved values.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

- **Parser:** `apps/api/src/features/automations/evaluator/template-grammar.ts`. `parseTemplateKey(raw)`
  (L149) returns `simple | scoped | var_access | null`. A key with no `:` and no `[`/`(` is the fast path
  `{ kind: 'simple', path }` (L189). So `today`, `now`, `today+7` and `today - 3` all parse as `simple` today. The
  file re-exports `AUTOMATION_RESERVED_WORDS` from core (L29), and `automations.schema.ts:L9` imports it from there.
  The file's only import is `@beechcms/core`.
- **Automations scanner:** `interpolate` (`automation-runner.utils.ts:L18`) uses
  `/\{\{\s*([^{}]+?)\s*\}\}/g` and always yields strings. It has no escape.
- **Reserved words:** `packages/core/src/automations/automations-grammar-words.ts:L4`. Branch aliases are checked
  against it at seed validation and registry boot.
- **Date fields:** a single `BranchType` `'date'` (`packages/core/src/engine/types.ts:L16`). Precision is signalled
  only by `Branch.format` (`types.ts:L110`: `'date' | 'datetime'`). Nothing reads `'datetime'` yet. The dashboard
  picker writes `YYYY-MM-DD` (`apps/dashboard/src/components/ui/date-picker-input.tsx:L117`). The engine accepts
  `YYYY-MM-DD` and `YYYY-MM-DDTHH:mm(:ss)Z` (`schema-builders.ts:L23` `isValidIsoDate`, `dateSchema` L194).
- **Text fields:** `textSchema` (`schema-builders.ts:L80`) applies `cleanString` (strip control chars and trim,
  `primitives.ts:L23`) and a byte limit, `maxTextLength`. Localized text values are locale dictionaries, validated
  per locale under the path `alias.locale`.
- **Time and timezone:** `context.get('clock').now()` (ms, `IClock` in `packages/core/src/common/clock.ts:L9`).
  `siteSettingsRepository.getAll()` returns `timezone` (IANA, default `'Europe/Rome'`, `site-settings.repository.d1.ts:L12`).
- **Save path** (`handlers/entry-templates.ts:L97`, `prepareValues`):
  1. `checkEntryTemplateFields`.
  2. Confidential gate.
  3. `validateAndSanitizeSeedPayload` (required checks off).
  4. `sealEntryTemplateValues(validation.data)`.
- **Use path:**
  - `openEntryTemplateForUse` (L164) returns `{ values, localeConfig }`.
  - Prefill (L246) runs `checkEntryTemplateValuesForUse`.
  - Create-from-template (L267) calls `createEntry(context, seed, { ...opened.values, ...normalizeBody(body) })`.
  - `normalizeBody` is at `helpers.ts:L15` and `createEntry` at `create.ts:L53`.
- **Authoring projection:** `openTemplate` (L136) serves `GET`/`POST`/`PATCH` responses. Unchanged.
- **Router chain** (`entry-templates.router.ts:L36-42`, unchanged):
  - management routes: `requireSeed` [→ `requireEntryTemplate`] [→ `zodJson`];
  - use routes: `requireSeed` → `requireSeedPermission('content:read')` → `requireEntryTemplate` [→ `zodJson`].
- **Test harness:** `createTestHarness({ nowMs })` injects a `FixedClock` (`packages/testing/src/harness.ts:L64`,
  default `Date.UTC(2026, 0, 1)`). `site_settings` is not reset between tests. Suites clear it themselves
  (`content-localization.integration.test.ts:L43-44`) and configure it through `PUT /api/settings` (L52).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Moved (`git mv`, contents unchanged except the docblock line named in Task 1):
- `apps/api/src/features/automations/evaluator/template-grammar.ts` → `apps/api/src/shared/template-grammar/template-grammar.ts`
- `apps/api/src/features/automations/evaluator/template-grammar.test.ts` → `apps/api/src/shared/template-grammar/template-grammar.test.ts`

Created:
- `apps/api/src/shared/template-grammar/date-expressions.ts`
- `apps/api/src/shared/template-grammar/date-expressions.test.ts`
- `apps/api/src/features/content/handlers/entry-template-expressions.ts`
- `apps/api/src/features/content/handlers/entry-template-expressions.test.ts`
- `apps/api/src/features/content/test/integration/content-entry-template-expressions.integration.test.ts`

Edited:
- 12 automation files, import specifier only (list in Task 1).
- `apps/api/src/features/content/handlers/entry-templates.ts`
- `packages/core/src/operations/catalog.ts` (2 summary strings)
- `docs/reference/internal-content.md` (Entry Templates section)

Not touched: `interpolate`, `AUTOMATION_RESERVED_WORDS`, `packages/core/src/entry-templates/*`, routers, RBAC,
migrations, dashboard, `packages/mcp`.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Move the parser to the API shared layer

Approach: `git mv` both files to `apps/api/src/shared/template-grammar/`, then rewrite each importer's specifier. A
re-export shim is not left behind: it would be a second path to the same module. The move makes the parser
consumable by two slices without a cross-slice import.

- In the moved `template-grammar.ts`, change only docblock line 6 to: `Pure template-key parser shared by the
  automation engine and entry template date expressions.` Nothing else changes: code, the `AUTOMATION_RESERVED_WORDS`
  re-export, the existing `as any` at L234 and the Sprint TODO all stay. The moved test keeps importing `./template-grammar`.
- Importers. Each moves to `'../../../shared/template-grammar/template-grammar'`, the same relative depth from every
  automations subfolder:
  - `features/automations/api/automations.schema.ts:L9` (`AUTOMATION_RESERVED_WORDS`)
  - `features/automations/engine/automation-runner.utils.ts:L6`
  - `features/automations/engine/automation-runner.test.ts:L10`
  - `features/automations/filters/when-evaluator.ts:L7`
  - `features/automations/filters/when-evaluator.test.ts:L9`
  - `features/automations/evaluator/var-access-resolver.ts:L5`
  - `features/automations/evaluator/var-access-resolver.test.ts:L8`
  - `features/automations/evaluator/seed-lookup.ts:L8-9` (two lines)
  - `features/automations/evaluator/context-resolver.ts:L6`
  - `features/automations/evaluator/context-resolver.test.ts:L8`
  - `features/automations/executors/set-variable.executor.test.ts:L9`
  - `features/automations/executors/action-executors.test.ts:L19` (inline `import('…').ParsedKey`)
- After the edit, `grep -rn "evaluator/template-grammar" apps/api/src` must return nothing.

### Task 2 — Date expressions (shared grammar extension)

File: `apps/api/src/shared/template-grammar/date-expressions.ts`. Pure, imports only `./template-grammar`. It never
throws.

Exported building blocks (verbatim):

```ts
/** Largest |N| in `today+N` / `today-N`. Keeps every result a four-digit year. */
export const MAX_DATE_EXPRESSION_OFFSET_DAYS = 9999

export type DateExpressionKey =
  | { token: 'today'; offsetDays: number }
  | { token: 'now' }

/** `date` → `YYYY-MM-DD`; `instant` → `YYYY-MM-DDTHH:mm:ssZ`. */
export type DateExpressionPrecision = 'date' | 'instant'

export interface DateExpressionClock {
  /** IClock.now(), unix ms. */
  nowMs: number
  /** IANA zone from site_settings.timezone; an unknown zone behaves as 'UTC'. */
  timeZone: string
}

export type TemplateTextSegment =
  | { kind: 'literal'; text: string }
  | { kind: 'expression'; key: DateExpressionKey; source: string }

export type TemplateTextScan =
  | { ok: true; segments: TemplateTextSegment[] }
  | { ok: false; source: string }

export function parseDateExpressionKey(raw: string): DateExpressionKey | null
export function scanTemplateText(text: string): TemplateTextScan
export function containsDateExpression(text: string): boolean
export function formatDateExpression(
  key: DateExpressionKey,
  precision: DateExpressionPrecision,
  clock: DateExpressionClock,
): string
```

Rules:
- **`parseDateExpressionKey`** first calls `parseTemplateKey(raw)`. Only a `{ kind: 'simple' }` result can qualify.
  Its `path` must match, case-sensitively, `today`, `now`, or `today`, a sign (`+`/`-`) and 1–4 digits, with optional
  whitespace around the sign.
  - The offset is a signed integer with |N| ≤ `MAX_DATE_EXPRESSION_OFFSET_DAYS`. `today+0` equals `today`, and
    `{ token: 'today', offsetDays: 0 }` is the shape of plain `today`.
  - `now+1`, `Today`, `today+1.5`, `today+10000`, `title` and any scoped or var_access key return `null`.
  - Routing through `parseTemplateKey` is the reuse the brief asks for. The date tokens are an interpretation of the
    parser's `simple` keys, so the parser itself and automation lookups stay identical.
- **`scanTemplateText`** walks the text left to right.
  - `\{{` is a literal `{{`. It is the only escape, and a backslash anywhere else is literal.
  - An unescaped `{{` must open a placeholder: `{{`, a key with no `{` or `}`, then `}}`. The key is trimmed and must
    satisfy `parseDateExpressionKey`. Anything else (unclosed, empty, nested brace, non-date key) is a failure, with
    `source` set to the offending fragment from that `{{` up to and including the first `}}`, or to the end of the
    text when there is none.
  - Text without `{{` is one literal segment. A lone `}}` is literal.
  - Adjacent literals are merged. `source` of an expression segment is the placeholder exactly as written.
- **`containsDateExpression`** is true when any `{{ key }}` in the text, using the automations delimiter shape
  `/\{\{\s*([^{}]+?)\s*\}\}/g`, has a key that `parseDateExpressionKey` accepts. It ignores escapes and other keys.
  It detects expressions in fields that do not accept them, without forbidding legitimate literal `{{…}}` in JSON or
  rich text.
- **`formatDateExpression`**:
  - `today`: take the calendar date of `nowMs` in `timeZone` (via `Intl.DateTimeFormat` with `timeZone` and numeric
    year, month and day parts). Add `offsetDays` calendar days using UTC date arithmetic on that Y-M-D, never
    `offsetDays × 86 400 000`, so DST never shifts the result. Output is `YYYY-MM-DD`.
  - `now` with precision `instant`: `new Date(nowMs).toISOString()` without the milliseconds, giving
    `YYYY-MM-DDTHH:mm:ssZ` (UTC, unambiguous for every reader).
  - `now` with precision `date`: identical to `today`.
  - When `Intl` rejects the zone (`RangeError`), it formats in `'UTC'`. It never throws.

### Task 3 — Seed-aware resolver (content slice)

File: `apps/api/src/features/content/handlers/entry-template-expressions.ts`. It is pure and imports `Seed`,
`ValidationDetail` and `isLocalizedBranch` from `@beechcms/core` and the Task 2 module from
`../../../shared/template-grammar/date-expressions`. It is one function, used both at save (where issues refuse the
write) and at use (where issues drop the value).

```ts
/** `ValidationDetail.expected` values for expression problems (the 400 `content-validation-failed` errors[]). */
export const ENTRY_TEMPLATE_EXPRESSION_EXPECTED = {
  /** Malformed placeholder, or a key that is not a date expression. `received` = the offending fragment. */
  SYNTAX: 'entry-template-expression',
  /** A date expression in a field type that takes none. `received` = the branch type. */
  FIELD: 'entry-template-expression-field',
  /** A date field whose value holds an expression plus other text. `received` = 'text'. */
  WHOLE_VALUE: 'entry-template-expression-whole-value',
} as const

export interface EntryTemplateExpressionResolution {
  /** Alias-keyed values with every expression replaced; a value (or locale) that cannot resolve is left out. */
  values: Record<string, unknown>
  /** One detail per value or locale left out; `field` is `alias` or `alias.locale` (the engine's path shape). */
  issues: ValidationDetail[]
  /** Aliases whose value held `{{` in a text or date field and was rewritten. Save stores these as sent. */
  rewritten: string[]
}

export function resolveEntryTemplateExpressions(
  seed: Seed,
  values: Record<string, unknown>,
  clock: DateExpressionClock,
): EntryTemplateExpressionResolution
```

Rules, per alias of `values`. Aliases the seed lacks pass through untouched, because the caller's field check
handles them:
- **`text` branch, non-localized**: a string containing `{{` is scanned.
  - Success: the segments are joined, with expressions formatted at precision `instant` (`now` gives an instant,
    `today` a date). The alias goes into `rewritten`.
  - Failure: one `SYNTAX` issue on `alias`, and the alias is left out.
  - A string without `{{` passes unchanged, and so does any non-string value (the engine judges it).
- **`text` branch, localized** (`isLocalizedBranch`): each locale string of the dictionary follows the rule above.
  - A failing locale gives an issue on `alias.locale` and is removed from the dictionary. The other locales are kept,
    and an emptied dictionary leaves the alias out.
  - `null` locale values pass unchanged.
  - The alias is in `rewritten` when any locale held `{{`.
- **`date` branch**: a string containing `{{` must scan successfully into exactly one expression segment, with only
  whitespace in literal segments.
  - Scan failure: `SYNTAX`.
  - Scan success with other text: `WHOLE_VALUE`.
  - Precision is `instant` when `branch.format === 'datetime'` and `date` otherwise.
  - On success the value becomes the formatted string and the alias goes into `rewritten`.
  - A string without `{{` passes unchanged.
- **Every other type** (`number`, `boolean`, `json`, `richtext`, `file`, `tags`, `relation`, `repeater`, localized
  or not): every string leaf of the value (recursing through arrays and plain objects) is tested with
  `containsDateExpression`. Any hit gives one `FIELD` issue on `alias` and the alias is left out. No hit means the
  value passes unchanged, including literal `{{…}}`, which these types never resolve.
- Output order follows the input. Same `values` and `clock` give the same output. It never throws.

### Task 4 — Wire the resolver into save and use

File: `apps/api/src/features/content/handlers/entry-templates.ts`.

- New local helper `expressionClock(context): Promise<DateExpressionClock>`. It returns
  `{ nowMs: context.get('clock').now(), timeZone: (await context.get('siteSettingsRepository').getAll()).timezone }`.
  It is called once per request by both paths, so save and use read time the same way.
- **`prepareValues`** (L97). After the confidential gate and before `loadLocaleConfig`:
  1. Run `resolveEntryTemplateExpressions(seed, values, await expressionClock(context))`.
  2. If `issues` is non-empty, return `{ ok: false, response: contentValidationProblem(context, resolution.issues) }`.
     Nothing is saved.
  3. Run the existing `validateAndSanitizeSeedPayload` call on `resolution.values` instead of `values`. A result
     that cannot fit (a date offset in a field turned non-date, `{{now}}` pushing text past `maxTextLength`) is
     refused here by the engine, as the brief requires. Resolution has a fixed length (`today` gives 10 characters,
     `now` gives 20), so fit at save time means fit at use.
  4. Seal `{ ...validation.data, ...pick(values, resolution.rewritten) }`. Rewritten aliases are stored **as sent**,
     so the expression and its `\{{` escapes survive. All others are stored sanitized, as today. Unsanitized raw text
     is safe: at use it is resolved and then sanitized again by `checkEntryTemplateValuesForUse` (prefill) and
     `createEntry` (create).
- **`openEntryTemplateForUse`** (L164). After `openEntryTemplateValues`, run the resolver on the opened values with
  `await expressionClock(context)`. The return type becomes
  `{ values: Record<string, unknown>; issues: ValidationDetail[]; localeConfig: LocaleConfig | undefined }`.
  `values` is the resolved values and `issues` is the resolver's issues. Update the docblock: "Sprint 3 resolves
  dynamic expressions here" becomes a statement of fact. The resolver issues can only arise from fields whose type
  or format changed after save, since save refuses everything else.
- **`prefillEntryTemplateHandler`** (L246):
  - `checkEntryTemplateValuesForUse` runs on `opened.values` (already resolved).
  - `issues` becomes `[...opened.issues, ...check.issues]`.
  - `allValuesDiscarded` keeps its formula on `check.values`.
- **`createEntryFromTemplateHandler`** (L267):
  - `const body = normalizeBody(context.req.valid('json'))`.
  - Blocking issues are the `opened.issues` whose alias (the `field` up to its first `.`) is not a key of `body`.
  - If any are blocking, return `contentValidationProblem(context, blocking)` and create nothing. This follows the
    Sprint 2 rule "create-from-template never pre-filters": a stale value fails unless overridden.
  - Otherwise `createEntry(context, seed, { ...opened.values, ...body })`, as now.
- `openTemplate`, `listEntryTemplatesHandler`, `getEntryTemplateHandler` and `deleteEntryTemplateHandler` are
  unchanged. Authoring reads return the stored expressions as written.

### Task 5 — Catalog summaries

File: `packages/core/src/operations/catalog.ts`. Change only the summary argument:
- L226 `entrytemplates.create` → `'Create an entry template; text and date values may hold date expressions ({{today}}, {{today+N}}, {{now}})'`
- L228 `entrytemplates.update` → `'Rename an entry template or replace its values; values may hold date expressions'`

Reason: these strings are the MCP tool descriptions agents read through `beech_search`. No test pins them (verified:
the summaries appear only in `catalog.ts`).

### Task 6 — Reference docs

File: `docs/reference/internal-content.md`, section `## Entry Templates {#entry-templates}` (L656).
- L658: replace "Values are literal: a `{{…}}` inside a text value is stored as text." with one sentence pointing to
  the new subsection.
- Add a `**Date expressions**` subsection before `**Rules**`, covering:
  - the three tokens;
  - where they are allowed (date: whole value; text: embedded, per locale) and refused (any other type);
  - the precision table (text and `format: 'datetime'` vs other date fields);
  - the timezone rule (`site_settings.timezone`, UTC fallback; `now` always UTC);
  - the `\{{` escape (written `"\\{{"` in JSON);
  - that authoring reads return expressions as written while `prefill` and `…/entries` resolve them at the moment of
    the call;
  - the three `expected` tokens of `content-validation-failed.errors[]`.
- One example request (`{ "title": "Weekly report {{today}}", "publish_on": "{{today+7}}" }`) and the matching
  prefill response.
- Error table: extend the `400 content-validation-failed` cause to "A value does not fit its field type, or a date
  expression is invalid or misplaced".
- Do not edit `packages/mcp/resources/` (generated by `scripts/bundle-resources.mjs` at build).

### Task 7 — Tests

**T1 — unit, `apps/api/src/shared/template-grammar/template-grammar.test.ts`** (moved; no edits). Its 308 unchanged
lines passing at the new path are the evidence that automation parsing is untouched.

**T2 — unit, `apps/api/src/shared/template-grammar/date-expressions.test.ts`.** Fixtures: inline strings and a
literal `DateExpressionClock` (no `Date.now()`, no timers). Magic instants carry a comment explaining why.
`describe('parseDateExpressionKey')`:
- `today`, `now`, `today+7`, `today - 3` and `today+0` return the expected keys.
- `now+1`, `Today`, `today+1.5`, `today+10000`, `title` and `posts:lastone:title` return null.

`describe('scanTemplateText')`:
- `Report {{today}} end` gives three segments: literal, expression, literal.
- `\{{today}}` gives one literal `{{today}}`. `a\b` stays `a\b`.
- An unclosed `Report {{today` fails, with `source` `{{today`.
- `{{title}}` fails, with `source` `{{title}}`.
- `{{}}` fails.
- Text without `{{`, including a lone `}}`, is one literal.

`describe('containsDateExpression')`:
- True for `{"due":"{{ today+1 }}"}`.
- False for `{{title}}` and for text without placeholders.
- True for `\{{today}}`. Comment: escapes are honoured only by the text-field scanner. Non-text fields never
  resolve, so even an escaped token is refused there.

`describe('formatDateExpression')`:
- `today` at `Date.UTC(2026, 2, 28, 23, 30)` in `Europe/Rome` is `2026-03-29`, and in `UTC` it is `2026-03-28`.
  Comment: the instant is 00:30 local, hours before the 2026 EU DST switch.
- `today-29` from that instant in Rome is `2026-02-28`. `today+1` on `2026-12-31` crosses into `2027-01-01`.
- `today+1` across the DST night (from `2026-03-28` local) is `2026-03-29`, not shifted.
- `now` with `instant` is `2026-03-28T23:30:00Z`, with no milliseconds even when `nowMs` has some.
- `now` with `date` equals `today`.
- An unknown zone `Mars/Base` formats as UTC.

**T3 — unit, `apps/api/src/features/content/handlers/entry-template-expressions.test.ts`.** The fixture seed is a
local `defineSeed`: the canonical seeds have no `date` branch and no localized branch, the same justification as
`et_contacts` in Sprint 1 (Rule 3.5; the header comment says so). Branches:
- `title` (text)
- `summary` (text, localized)
- `publish_on` (date)
- `starts_at` (date, `format: 'datetime'`)
- `attendees` (number)
- `body` (richtext)
- `meta` (json)
- `steps` (repeater with a text sub-field)

Fixed clock literal. `describe('resolveEntryTemplateExpressions')`:
- An embedded `{{today}}` in `title` resolves to the date. The alias is in `rewritten`, with no issues.
- `{{now}}` in `title` resolves to the instant.
- `{{today+7}}` as the whole of `publish_on` resolves to the date.
- `{{now}}` in `publish_on` resolves to a date, and in `starts_at` to an instant.
- `Due {{today}}` in `publish_on` gives a `WHOLE_VALUE` issue on `publish_on`, and the value is left out.
- `{{tdoay}}` in `title` gives a `SYNTAX` issue with `received` `{{tdoay}}`, and the value is left out.
- `\{{today}}` in `title` resolves to the literal `{{today}}`, and the alias is in `rewritten`.
- `"{{today+1}}"` in `attendees` gives a `FIELD` issue with `received` `number`.
- `{{today}}` inside `body`, `meta` or a `steps` item text gives a `FIELD` issue on each alias (one matrix row each).
- A literal `{{title}}` inside `meta` passes unchanged, with no issue.
- `summary` with `{ en: 'Week {{today}}', it: 'Settimana {{tdoay}}' }` keeps `en` resolved, drops `it`, and gives an
  issue on `summary.it`.
- Values without `{{` and aliases the seed lacks come back identical, with `rewritten` empty.

**T4 — integration, `apps/api/src/features/content/test/integration/content-entry-template-expressions.integration.test.ts`.**
`describe('content slice — entry template expressions (real D1)')`. Setup:
- Harness with `nowMs: Date.UTC(2026, 2, 28, 23, 30)`, with a comment: 00:30 on 2026-03-29 in Europe/Rome.
- Seeds `[...CANONICAL_SEEDS, eventsSeed]`. `eventsSeed` is a local `defineSeed` named `et_events`, with branches
  `title` (text, required), `summary` (text, localized), `publish_on` (date), `starts_at` (date, `datetime`),
  `attendees` (number) and `meta` (json). It has a Rule 3.5 comment, and slug and ids follow the `et_contacts`
  pattern.
- `beforeEach` runs `DELETE FROM site_settings`, with the comment from `content-localization.integration.test.ts:L43`.
  The default zone is then `Europe/Rome`, with a magic-value comment pointing to `site-settings.repository.d1.ts:L12`.
- Tests that need locales call `PUT /api/settings` with `{ locales: ['it','en'], defaultLocale: 'it' }` in ARRANGE.
- Local helpers `createTemplate` and `problemSlug` are copied in shape from `content-entry-templates.integration.test.ts`
  (L79-90), declared inside the `describe` (Rule 3.12). Typed bodies; status asserted first.

`describe('POST /api/content/:slug/entry-templates')`:
- An expression template answers 201. `GET` of it returns `title` `Weekly {{today}}` and `publish_on` `{{today+7}}`
  as written. The D1 row's `field_values` holds the raw strings under `br_` ids.
- `{{tdoay}}` in `title` answers 400 `content-validation-failed`, with `errors[0]` field `title` and expected
  `entry-template-expression`. The `entry_templates` count is unchanged.
- `{{today+1}}` in `attendees` answers 400 with expected `entry-template-expression-field`, and nothing is stored.
- `Due {{today}}` in `publish_on` answers 400 with expected `entry-template-expression-whole-value`, and nothing is
  stored.
- `{{today}}` in `meta` answers 400 with `entry-template-expression-field`, and nothing is stored.
- A `\\{{` escape in `title` answers 201, and the stored string keeps the backslash.

`describe('PATCH /api/content/:slug/entry-templates/:templateId')`:
- Replacing values with an invalid expression answers 400, and the row's `field_values` and `updated_at` are
  unchanged.

`describe('GET /api/content/:slug/entry-templates/:templateId/prefill')`:
- With the default zone it answers 200 with:
  - `title` `Weekly 2026-03-29`;
  - `publish_on` `2026-04-05`;
  - `starts_at` `2026-03-28T23:30:00Z` from `{{now}}`;
  - `issues` empty.
- After `PUT /api/settings { timezone: 'UTC' }`, the same template gives `title` `Weekly 2026-03-28`.
- An escaped `\{{today}}` in `title` comes back as the literal `{{today}}`.
- A localized `summary` resolves per locale (`en` and `it` both resolved).
- A stored `{{today}}` under `attendees`'s `br_` id answers 200. The value is left out, `issues` has field
  `attendees` and expected `entry-template-expression-field`, and `title` survives. Use `overwriteStoredValues`
  (shape from the Sprint 2 file L401, with its deliberate-malformed-input docblock) to simulate a field whose type
  changed after save.

`describe('POST /api/content/:slug/entry-templates/:templateId/entries')`:
- `{}` answers 201. The created row read from D1 has the resolved `title` and `publish_on`, and the id matches
  `UUID_V4_PATTERN`.
- A body `title` replaces the template expression; the row holds the body value.
- With the stale stored `{{today}}` under `attendees` (as above), it answers 400 `content-validation-failed` naming
  `attendees`, and `content_et_events` count stays 0.
- With the same stale value and body `{ attendees: 3 }`, it answers 201, and the row has `attendees` 3.

**Regression (unedited suites):**
- all unit tests under `apps/api/src/features/automations`;
- the automations integration files (`automations`, `cron-runner`, `seed-scoped-refs`, `set-variable`);
- `content-entry-templates.integration.test.ts`. Its literal values contain no `{{`. If any does, that is a plan
  defect to report, not a test to edit.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `pnpm run build` in `packages/core/`
- `npx tsc --noEmit` in `packages/core/`, `packages/testing/`, `apps/api/`, `apps/dashboard/`
- From `packages/core/`: `npx vitest run src/operations`
- From `apps/api/`:
  - `npx vitest run src/shared/template-grammar src/features/content/handlers/entry-template-expressions.test.ts src/features/automations`
  - `npx vitest run --config vitest.workers.config.ts src/features/content/test/integration/content-entry-template-expressions.integration.test.ts src/features/content/test/integration/content-entry-templates.integration.test.ts`
  - `npx vitest run --config vitest.workers.config.ts src/features/automations/test/integration`
  - `npx vitest run src/factory.operations-parity.test.ts src/factory.docs-parity.test.ts`
- `grep -rn "evaluator/template-grammar" apps/api/src` → no output
- `pnpm beech test --diff`
- `pnpm lint`
- `graphify update .`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `template-grammar.ts` and its test live in `apps/api/src/shared/template-grammar/`, moved with `git mv`. The
      diff of the file is the single docblock line, and the moved test is byte-identical.
- [ ] No file under `apps/api/src/features/` imports another feature. `features/content` reaches the grammar only
      through `shared/template-grammar/`.
- [ ] `interpolate`, `AUTOMATION_RESERVED_WORDS` and every automation behaviour are unchanged. The automation unit
      and integration suites pass unedited.
- [ ] `{{today}}`, `{{today±N}}` (|N| ≤ 9999) and `{{now}}` resolve as follows:
      - `today` is the site-timezone calendar date `YYYY-MM-DD`, with a UTC fallback for an unknown zone;
      - `now` is the UTC `YYYY-MM-DDTHH:mm:ssZ` in text and `format: 'datetime'` date fields, and the date elsewhere;
      - offsets are calendar days and are DST-safe.
- [ ] `\{{` is the only escape. Any other unescaped `{{` that is not a date expression is refused in text and date
      fields.
- [ ] Expressions are accepted only as the whole value of date fields and embedded in text fields (per locale).
      Any date expression in another type is refused at save.
- [ ] Save refusals answer 400 `content-validation-failed`, with `errors[].expected` one of the three
      `ENTRY_TEMPLATE_EXPRESSION_EXPECTED` values. Nothing is persisted.
- [ ] The resolved copy is engine-validated at save. Rewritten aliases are stored as sent, all others sanitized.
- [ ] `openEntryTemplateForUse` is the only place expressions resolve. Authoring routes return them as written.
- [ ] Prefill reports unresolvable values in `issues` and leaves them out. Create-from-template refuses them with
      400 unless the body overrides the alias.
- [ ] Time comes only from `context.get('clock')`. No `Date.now()` in the new source. Tests use `FixedClock` or
      literal clocks.
- [ ] No new route, RBAC row, permission, scope, problem type, migration or table. No dashboard or `packages/mcp`
      file changed.
- [ ] Two catalog summaries mention date expressions. `internal-content.md` documents the grammar, precision,
      timezone, escape and error tokens.
- [ ] Tests follow `testing_conventions.md` (tier, placement, four zones, typed bodies, state asserted on every
      write and refusal).
- [ ] All Section 5 commands pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Automations gaining `today`/`now`, the `\{{` escape or any scanner change. `interpolate` stays as is.
- Adding words to `AUTOMATION_RESERVED_WORDS`.
- `now±N`, hour or minute offsets, other tokens, the "current user" value (brief §5), and data references
  (`{{title}}`, scoped or var_access keys) in templates.
- Per-user timezones, and a datetime picker or any use of `format: 'datetime'` in the dashboard.
- Expressions in rich text, JSON or repeater fields (brief §5). They are refused, never resolved.
- Media references of templates in the Media Library and the purge: ROADMAP §4 `EntryTemplateMediaReferences`.
- Dashboard consumption of prefill (template list in the "New" dropdown): ROADMAP §5 `EntryTemplatesMenuDashboard`.
- Expression entry next to the date picker and save errors in the dialog: ROADMAP §6 `EntryTemplateAuthoringDashboard`.
- Changes to `packages/core/src/entry-templates/*`, the routers, `PROTECTED_ROUTES`, migrations or `packages/mcp`
  sources, and regenerating `packages/mcp/resources/`.
