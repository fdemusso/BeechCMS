# Execution Log — EntryTemplateAuthoringDashboard

Branch: `feature/entry-template-authoring-dashboard` (from `devs`, nothing committed).

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] "New template" opens the entry dialog in template mode, titled "New <type> template": a name field, no required marker, no status, slug, drafts, delete, references or layout control. Saving creates the template and closes, and the menu lists it.
- [x] A `content:update` holder edits a template from its actions control. The dialog opens with its name and values (expressions as written). Saving replaces them, and changing the name there renames it.
- [x] Deleting asks through a destructive `ConfirmDialog` and is permanent. The template leaves the menu.
- [x] Using a template stays one click for everyone, managers included.
- [x] Only the fields the template opened with or the user edited are saved. Cleared fields and untouched defaults are not. Localized values keep their filled locales.
- [x] Restricted fields never appear in template mode. Confidential fields appear only with `content:read` + `content:create`. Without them, their stored values survive an edit untouched.
- [x] Date fields in template mode accept a typed expression and show a stored one as written. Text fields take expressions as text. A bad expression comes back from the server as an error on its field, and nothing is saved.
- [x] A blank name is refused on the name field without a request. Name conflicts and invalid names show on the name field. The 20-template limit shows in the menu and on a refused save.
- [x] Closing a dirty template form asks first, as the entry form does (route-driven dialog). The URL `/content/:slug/entry-templates/:templateId|new` reopens it.
- [x] Without `templateMode`, the entry dialog, the date picker (automations, filters) and the Seed Builder behave exactly as before.
- [x] `features/entry-templates/` imports no other feature slice. `entry-editor` and `content-toolbar` do not import it. Only `pages/content-view-workspace.tsx` joins them.
- [x] Every new string is in all five locales and `authoringPending` is gone. `locales.test.ts` passes, and no copy says "seed template".
- [x] Every edited UI file passes `check-design-tokens`.
- [x] No `apps/api`, `packages/*` or `src/pages/entry-editor.tsx` change.
- [x] Every new or changed test follows `testing_conventions.md` (one tier per file, four zones, one act, no `any`, required comments).
- [x] All Section 5 commands pass.

## SECTION 5 — VALIDATION

- `npx tsc --noEmit` (apps/dashboard): no output, exit 0.
- `npx vitest run src/features/entry-templates src/features/entry-editor src/features/content-toolbar src/components src/test/cross-slice src/locales`: Test Files 91 passed (91), Tests 855 passed (855).
- `npx vitest run` (full dashboard): Test Files 300 passed (300), Tests 2613 passed (2613).
- `node scripts/check-design-tokens.mjs --format agent <9 files>`: no output, exit 0.
- `pnpm lint`: ESLint: No issues found.
- `pnpm beech test --diff`: PASS Tests (53 files, 501 tests). PASS Coverage (3 changed files, changed-line threshold met).
- `graphify update .`: 34799 nodes, 51206 edges, 3285 communities.

## REWORK — review_report.md (REWORK_CODE)

- [x] `template-values.test.ts`: restricted/confidential test split into three single-act tests.
- [x] `template-values.test.ts`: localized test split into "keeps filled locales" and "drops when all blank".
- [x] `content-list.test.tsx`: delete test split into "asks for confirmation" and "deletes once confirmed" (confirm opened in arrange).
- `npx tsc --noEmit` (apps/dashboard): exit 0.
- `npx vitest run template-values.test.ts content-list.test.tsx`: Test Files 2 passed (2), Tests 26 passed (26).
- `graphify update .`: done.
