
## 2026-12-07 — EntryTemplateApply.md
- Task 6 catalog entry `entrytemplates.createEntry` uses `publishWhenStatusPublished`; `packages/core/src/operations/catalog.test.ts:108` pins that rule to `content.create`/`content.update` only, so it fails (4 entries vs 3).
- The plan never mentions that test's allowlist; the executor may not edit tests to pass. Plan must either extend the allowlist or choose another risk.
- State: everything else implemented on branch `feature/entry-template-apply` (uncommitted); integration 47/47, regression 64/64, api unit 23/23. Not yet done: docs (Task 7), `pnpm beech test --diff`, `pnpm lint`, graph sync, execution_log.md.
