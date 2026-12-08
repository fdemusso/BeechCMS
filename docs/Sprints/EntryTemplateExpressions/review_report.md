# Verdict
PASS

# Findings
No blocking findings. Non-blocking observations (no action required for the verdict):

1. `apps/api/src/features/content/handlers/entry-template-expressions.test.ts:117`: plan T3 asks for "one matrix row each" for `body`, `meta` and the `steps` item. They share one `it` with a single act and three expectations. Coverage is complete and the failure message names the alias, so this is not a §8 `MUST` violation.
2. `apps/api/src/features/content/handlers/entry-templates.ts` (`createEntryFromTemplateHandler`, `!(alias in body)`): the `in` operator also matches inherited keys (`constructor`, `toString`). It matters only for a seed alias with such a name, and only to skip a stale-value refusal. `Object.hasOwn(body, alias)` states the intent exactly. The plan wording is "is not a key of body".
3. Process: Sprint 3 is entirely uncommitted. `git diff devs...HEAD` shows only Sprints 1–2, so I reviewed the working tree against `HEAD` (tracked changes, the staged rename and the 5 untracked files). The human must commit the working tree before merging, or the merge carries nothing from this sprint.
4. `stages/00_ideation/idea.md` and `feature_brief.md` show as modified. They are pipeline artifacts, not product code, and are outside the plan's deliverables.

# Verification Evidence

All commands were re-run by me. `execution_log.md` was treated as a claim only.

## Section 5 commands
- `packages/core`: `pnpm run build` OK. `npx tsc --noEmit` reports no errors. `npx vitest run src/operations` gives 4 files, 28 tests passed.
- `npx tsc --noEmit` in `packages/testing`, `apps/api` and `apps/dashboard`: no errors in each.
- `apps/api`: `npx vitest run src/shared/template-grammar src/features/content/handlers/entry-template-expressions.test.ts src/features/automations src/factory.operations-parity.test.ts src/factory.docs-parity.test.ts` gives 22 files, 404 tests passed.
- `apps/api`: `npx vitest run --config vitest.workers.config.ts` on `content-entry-template-expressions` and `content-entry-templates` gives 2 files, 63 tests passed (16 new, 47 Sprint 1–2 unedited).
- `apps/api`: `npx vitest run --config vitest.workers.config.ts src/features/automations/test/integration` gives 4 files, 27 tests passed.
- `grep -rn "evaluator/template-grammar" apps/api/src` gave no output (exit 1).
- `pnpm lint`: 20/20 tasks successful. The output was a Turbo cache replay, valid because the inputs are unchanged.
- `pnpm beech test --diff`: "every selected test run passed". Its coverage gate exits 2 because the workerd tier has no V8 coverage. `entry-templates.ts` is covered only by the workerd integration suites, which I ran above. The same gate trips on Sprint 2 files (`permission.middleware.ts`, `entry-template.repository.d1.ts`), so it is not a test failure.
- `graphify update .`: not re-run. It is a bookkeeping step and does not affect the verdict.

## Invariant audit
- **Move purity:** `git diff --cached -M` reports both files as `rename ... (100%)`. The moved test's blob hash is identical in HEAD, the index and the working tree (`08f7d711…`). The moved `template-grammar.ts` differs from HEAD only at docblock line 6, as the plan specifies.
- **Automations untouched:** the 12 automation files change one import specifier each (`git diff HEAD`). `interpolate` is unchanged apart from its import line, and nothing under `packages/core/src/automations` changed.
- **VSA:** no `features/content` ↔ `features/automations` import in either direction (grep). Both reach the parser only through `shared/template-grammar/`.
- **Botanical:** the resolver is alias-keyed and calls no D1 or physical column. Storage and creation still go through `D1EntryTemplateRepository`, `sealEntryTemplateValues` and `createEntry`.
- **Clock:** `grep Date.now|new Date()` in the new source shows only `new Date(nowMs)` and `Date.UTC(...)` on injected values. Time comes from `context.get('clock').now()`.
- **Out of scope:** `git diff HEAD --stat` on `apps/dashboard`, `packages/mcp`, `entry-templates.router.ts`, `routes.ts`, `packages/core/src/entry-templates` and `apps/api/src/middleware` is empty. No route, RBAC row, migration or problem type was added.

## Plan conformance
- **Task 2 building blocks:** the exported constant, types and four function signatures in `date-expressions.ts` match the plan verbatim.
- **Task 3 building blocks:** the `ENTRY_TEMPLATE_EXPRESSION_EXPECTED` values and the `EntryTemplateExpressionResolution` shape match verbatim.
- **Task 4 behaviour:**
  - `prepareValues` resolves after the confidential gate and before `loadLocaleConfig`, refuses on issues, validates the resolved copy, and stores rewritten aliases as sent.
  - `openEntryTemplateForUse` returns `issues`.
  - Prefill merges `[...opened.issues, ...check.issues]`.
  - Create-from-template refuses non-overridden issues with 400.
  - `openTemplate` and the authoring reads are unchanged.
- **Task 5:** both catalog summaries match the plan strings exactly.
- **Task 6:** the docs diff covers the tokens, placement, precision table, timezone, escape, resolve timing, the three `expected` tokens, the example request and prefill response, and the extended 400 row.

## Adversarial probe (scratchpad `probe.mts`, run with `tsx`)
These inputs behave per spec:
- `{{ today }}`, `{{today+ 5}}` and `{{today\n+1}}` parse.
- `{{today+7}`, `{{{today}}}`, `{{today and {{now}}`, `{{TODAY}}`, `{{today+-1}}` and `{{today++1}}` fail, with `source` from the opener to the first `}}`.
- `a }} {{today}}` keeps the lone closer as a literal.
- `today-9999` from 2026-03-28 gives 1998-11-12, and `today+9999` gives 2053-08-13.
- Zone `''` and zone `Etc/GMT+12` format without throwing.

## Test audit (§8)
The three new files are each in one tier and correctly placed, and each has an SPDX header.
- **Names and zones:** names follow §1. Zones are in order, with one act per test.
- **Fixtures:** `et_events` and `et_expressions` carry Rule 3.5 comments. `overwriteStoredValues` carries the deliberate-malformed-input docblock.
- **Assertions and state:**
  - Status is asserted first and bodies are typed.
  - Every refusal asserts unchanged state (`countTemplates`, `countEvents`, and `storedRow` equality on PATCH).
  - The write path asserts D1 rows under `br_` ids.
  - The clock is a fixed instant with a why-comment.
- **No weak or conditional assertions:** none found.
- **Placement:** `beforeEach` holds the baseline only. The `PUT /api/settings` calls sit in the tests that need them.

## Acceptance criteria (SECTION 6)
All 15 items verified independently: the move and git history, no cross-slice import, automations unchanged, resolution semantics, escape rule, placement rules, 400 tokens with nothing persisted, engine validation on the resolved copy, single resolution point, prefill versus create behaviour, clock source, no new surface, catalog and docs, test conventions, and the Section 5 commands.

## Runtime verification
This sprint changes API behaviour only; the dashboard is untouched.
- I verified it at runtime through the workerd integration tier: real D1, the full middleware chain and the real routes. That covers save refusals, as-written authoring reads, prefill with timezone switching, create-from-template with stale-value override, and the DB state after each write.
- I did **not** start `pnpm beech dev` or issue manual HTTP calls against a dev server.

# Sprint Documentation
Sprint 3 (EntryTemplateExpressions) makes entry template values dynamic. Text fields accept `{{today}}`, `{{today±N}}` and `{{now}}` embedded in the text. Date fields accept one of them as the whole value. Any other field type refuses them.
- `today` is the calendar date in `site_settings.timezone`, with a UTC fallback for an unknown zone. Offsets are DST-safe calendar days (|N| ≤ 9999).
- `now` is a UTC instant in text and `format: 'datetime'` fields, and a date elsewhere. `\{{` is the only escape.
- The automations template-key parser moved by `git mv` to `apps/api/src/shared/template-grammar/`, so two slices share it without a cross-slice import.
- A new seed-aware resolver (`entry-template-expressions.ts`) is the only place expressions resolve. It runs at save and at use, through `openEntryTemplateForUse`.
- Save refuses bad expressions with `400 content-validation-failed`, and `errors[].expected` is one of three tokens (`entry-template-expression`, `…-field`, `…-whole-value`). Nothing is persisted.
- Expressions are validated on a resolved copy but stored as written, so authoring reads return them unresolved. `prefill` resolves them at call time. A value that cannot resolve is dropped into `issues`. Create-from-template answers 400 unless the body overrides that field.
- No deviations from the plan. No route, RBAC row, migration, problem type or dashboard change. Automations did not gain the tokens.
- Known limits:
  - There is no `now±N` and no per-user timezone.
  - Expressions in richtext, json and repeater fields are refused, not resolved.
  - Dashboard consumption of prefill and authoring errors is Sprints 5–6.
  - Sprint 3 must be committed before merge, since the work sits only in the working tree.
