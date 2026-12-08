# Execution Log — EntryTemplatesMenuDashboard

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] The "New" menu of a content type's view lists its templates by name, in creation order. Picking one opens the entry dialog in create mode, pre-filled with the prefill values. "New" itself still opens an empty entry.
- [x] Values the server left out appear as field errors on their fields (localized paths through `foldFieldErrors`), with one count notice. `allValuesDiscarded` opens an empty dialog with its own notice.
- [x] Pre-filled localized values are sent on create without being touched. Kanban, gallery and drafts create payloads are unchanged.
- [x] Prefill is fetched on every pick and never cached. A double pick fetches once. A template deleted meanwhile shows the not-found notice and disappears from the menu.
- [x] Without `content:read`: no menu trigger and no list request. With read but not create: the trigger is disabled with the existing tooltip, and no list request. With both: the list. Only `content:update` holders see "New template" and the authoring description. Others see the read-only empty state.
- [x] "New template" still only shows a notice, now through `t()`. No authoring call exists.
- [x] The drafts list shows "New" without a templates menu.
- [x] `features/entry-templates/` imports no other feature slice. `content-toolbar`, `content-management` and `entry-editor` do not import it. Only `pages/content-view-workspace.tsx` joins them.
- [x] Every new string is in all five locales. `locales.test.ts` passes. The UI says "entry template" / "template", never "seed template".
- [x] `entry_template` activity rows show the template name and "Entry template".
- [x] Every edited UI file passes `check-design-tokens`: token classes only, the scale `text-sm`, `@/components/icons` only.
- [x] No `apps/api`, `packages/*` or `src/pages/entry-editor.tsx` change.
- [x] Every new or changed test follows `testing_conventions.md` (one tier per file, four zones, one act, no `any` in new code, required comments).
- [x] All Section 5 commands pass. See the note on `pnpm beech test --diff` below.

## SECTION 5 — VALIDATION

- `npx tsc --noEmit` (apps/dashboard): `TypeScript: No errors found`
- `rtk proxy npx vitest run src/features/entry-templates src/features/content-toolbar src/features/entry-editor src/features/content-management src/features/settings/lib src/test/cross-slice src/locales`: 58 files, 574 tests, all passed (after fixing one assertion in my own new `new-entry-button.test.tsx`, which compared raw `textContent` that includes icon whitespace).
- `rtk proxy npx vitest run` (full dashboard suite): `Test Files 296 passed (296)`, `Tests 2568 passed (2568)`
- `node scripts/check-design-tokens.mjs --format agent <4 files>`: no output, exit 0
- `pnpm lint`: `ESLint: No issues found`
- `pnpm beech test --diff`: `PASS Tests: every selected test run passed.` The coverage gate printed `FAIL Coverage: 3 / 26`, exit 2. The three files are `apps/api/.../handlers/entry-templates.ts`, `permission.middleware.ts` and `entry-template.repository.d1.ts`. They come from the earlier sprints already committed on this branch, and this sprint touches no `apps/api` file.
- `graphify update .`: `Rebuilt: 34755 nodes, 51076 edges, 3287 communities`
