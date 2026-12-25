## 2026-12-25 — GroupTemplatesAndGuide.md

**Found:** Task 2 ("Lingue" and `PresetLabel`) contradicts an existing invariant. It puts `fields.<alias>.label` under `seedBuilder.presets.<id>`, which gives 6-segment keys (e.g. `seedBuilder.presets.image.fields.alt.label`). `apps/dashboard/src/locales/locales.test.ts` forbids keys deeper than 5 (`<domain>.<surface>.<element>.<role>`). `pnpm --filter @beechcms/dashboard test` (SECTION 5) therefore fails: 5 cases, one per language, 10 keys each. The test is not in the plan's table and was not changed.

**Planning needs to decide:** a key layout of at most 5 segments, and the matching `PresetLabel` relative keys. One option: `seedBuilder.presets.<id>.<alias>Label` and `.altHint` (4 segments).

**State of the code:** on `feature/group-field-dashboard`, uncommitted. Every other task is implemented, including tests and docs, with the keys exactly as the plan writes them. A re-run only has to rename the keys (five locale files, `field-presets.ts`, the tests that name them) and re-validate. See `stages/02_execution/output/execution_log.md`.

**Resolved (2026-12-25):** plan and code now use `seedBuilder.presets.<id>.<alias>Label` and `.altHint` (4 segments). A rename only, applied directly, without a new planning run.
