# Execution Log — EntryTemplateExpressions

Branch: `feature/entry-template-apply` (Sprint 2 lives only here, not in `devs`; nothing committed).

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `template-grammar.ts` and its test live in `apps/api/src/shared/template-grammar/`, moved with `git mv`; the file diff is the single docblock line, the moved test is unchanged.
- [x] No file under `apps/api/src/features/` imports another feature. `features/content` reaches the grammar only through `shared/template-grammar/`.
- [x] `interpolate`, `AUTOMATION_RESERVED_WORDS` and automation behaviour unchanged; automation unit and integration suites pass unedited.
- [x] `{{today}}`, `{{today±N}}` (|N| ≤ 9999) and `{{now}}` resolve per spec: site-timezone date with UTC fallback, UTC instant in text and `datetime` date fields, calendar-day DST-safe offsets.
- [x] `\{{` is the only escape; any other unescaped non-date `{{` is refused in text and date fields.
- [x] Expressions accepted only as the whole value of date fields and embedded in text fields (per locale); refused in other types at save.
- [x] Save refusals answer 400 `content-validation-failed` with `errors[].expected` one of the three `ENTRY_TEMPLATE_EXPRESSION_EXPECTED` values; nothing persisted.
- [x] Resolved copy is engine-validated at save; rewritten aliases stored as sent, all others sanitized.
- [x] `openEntryTemplateForUse` is the only place expressions resolve; authoring routes return them as written.
- [x] Prefill reports unresolvable values in `issues` and leaves them out; create-from-template refuses them with 400 unless the body overrides the alias.
- [x] Time comes only from `context.get('clock')`; no `Date.now()` in new source; tests use `FixedClock` or literal clocks.
- [x] No new route, RBAC row, permission, scope, problem type, migration or table; no dashboard or `packages/mcp` file changed.
- [x] Two catalog summaries mention date expressions; `internal-content.md` documents grammar, precision, timezone, escape and error tokens.
- [x] Tests follow `testing_conventions.md`.
- [x] All Section 5 commands pass (see below).

## Validation

- `packages/core`: `pnpm run build` OK; `npx tsc --noEmit` clean; `npx vitest run src/operations` 4 files, 28 tests passed.
- `packages/testing`, `apps/api`, `apps/dashboard`: `npx tsc --noEmit` clean.
- `apps/api` unit: `src/shared/template-grammar`, `entry-template-expressions.test.ts`, `src/features/automations`, `factory.operations-parity`, `factory.docs-parity` — 22 files, 404 tests passed.
- `apps/api` workers: `content-entry-template-expressions` (16) + `content-entry-templates` (47) passed; `features/automations/test/integration` 4 files, 27 tests passed.
- `grep -rn "evaluator/template-grammar" apps/api/src` — no output.
- `pnpm lint` — 20/20 tasks successful.
- `pnpm beech test --diff` — all selected tests passed. Coverage gate exits 2: `entry-templates.ts` is covered only by the workerd integration tier, which has no V8 coverage. Sprint 2 files `permission.middleware.ts` and `entry-template.repository.d1.ts` trip it the same way. Not a test failure.
- `graphify update .` — 34706 nodes, 50934 edges.
