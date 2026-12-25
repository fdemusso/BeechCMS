# ROADMAP — Entry Templates

Source brief: `stages/00_ideation/output/feature_brief.md` (named, per-seed sets of pre-filled entry values, shared
by everyone on the seed, with dynamic date expressions; dashboard and MCP only).
Planned: 2026-12-07. Graph state at planning time: 34 536 nodes, 50 532 edges, 3 260 communities.

The feature crosses boundaries that must merge in order: storage contract + management API (`@beechcms/core` +
`apps/api`) → apply / create-from-template (the single server-side resolution point) → dynamic expressions (grammar
extension plugged into that resolution point) → media references → dashboard use → dashboard authoring. Only the
sprint marked **NEXT** has a detailed plan. The others stay roadmap entries until their turn, and their Task Details
will be written against the codebase that exists then.

Rollout invariant across the whole series: until Sprint 5 ships, the "New template" dropdown item stays the existing
placeholder. The `/entry-templates` API exists with no dashboard consumer, so a half-shipped state is invisible to
editors.

---

## 1. `EntryTemplateStorage` — **DONE** (archived: `docs/Sprints/EntryTemplateStorage/`, commit `2a6934bb`; catalog ids are lowercase `entrytemplates.*`)

- **Goal:** an entry template is a persisted, shared, named set of literal values per seed, bound to fields by
  Branch ID, manageable through the API by holders of `content:update`.
- **Deliverables summary:** core `entry-templates/` module (constants, zod bodies, alias ↔ `br_XX` binding,
  restricted-field refusal, confidential seal/open through `IPrivacyService`, `IEntryTemplateRepository`); migration
  `0051_entry_templates.sql`; `D1EntryTemplateRepository` wired in `repositoryMiddleware`; content-slice routes
  `GET/POST /api/content/:slug/entry-templates`, `GET/PATCH/DELETE /api/content/:slug/entry-templates/:templateId`
  with RBAC rows and catalog entries; name uniqueness and 20-per-seed limit enforced atomically in SQL; activity
  logging (`entry_template`); seed purge deletes the seed's templates; test harness clears the table.
- **Depends on:** nothing.

## 2. `EntryTemplateApply` — **DONE** (archived: `docs/Sprints/EntryTemplateApply/`, commit `e812c12c`; resolution point is `openEntryTemplateForUse`, `handlers/entry-templates.ts:L164`)

- **Goal:** a holder of `content:read` + `content:create` gets a template's values ready to pre-fill, and an agent
  can create an entry from a template with overrides in one validated call.
- **Deliverables summary:** `GET /api/content/:slug/entry-templates/:templateId/prefill` (values decrypted, filtered
  for the actor, each value checked against the field's current type; invalid values reported as issues, never
  blocking the rest; all-discarded → empty values + notice flag); `POST /api/content/:slug/entry-templates/:templateId/entries`
  (template values ⊕ body overrides → the same validation/creation path as `createHandler`, extracted to a shared
  helper inside the content slice so both routes stay one code path); RBAC rows (route gate `content:create`, handler
  adds `content:read`), catalog entries, docs.
- **Depends on:** Sprint 1 (storage, seal/open).

## 3. `EntryTemplateExpressions` — **DONE** (archived: `docs/Sprints/EntryTemplateExpressions/`, commit `514c9300`; resolver `entry-template-expressions.ts`, parser in `apps/api/src/shared/template-grammar/`)

- **Goal:** template values can hold dynamic dates (current date, current moment, day offset) that are checked at
  save and resolved on the server at the moment of use.
- **Deliverables summary:** the pure parser moves (`git mv`, unchanged) from
  `features/automations/evaluator/template-grammar.ts` to `apps/api/src/shared/template-grammar/`, so the content
  slice consumes it without a cross-slice import (automation behaviour unchanged, reserved words untouched); a shared
  `date-expressions.ts` adds the three tokens (`today`, `today±N`, `now`) on top of `parseTemplateKey`'s `simple`
  keys, the `\{{` escape, and the precision and timezone rule; a content-slice resolver
  (`resolveEntryTemplateExpressions`) is used at save (refuse) and in `openEntryTemplateForUse` (resolve). Allowed
  only in date fields (as the whole value) and in text fields (embedded, per locale). Refused anywhere else and when
  the result cannot fit. Docs: `internal-content.md` and the two catalog summaries. No MCP prompt exists: agents learn
  templates from the catalog and `beech_docs_search`.
- **Depends on:** Sprint 2 (resolution point).

## 4. `EntryTemplateMediaReferences` — **DONE** (archived: `docs/Sprints/EntryTemplateMediaReferences/`, commit `b685fede`; filter `withoutEntryTemplateMedia` in `apps/api/src/shared/storage/`)

- **Goal:** a file referenced by a template is never treated as orphaned and never deleted by a purge cascade.
- **Deliverables summary:** `D1ContentScanRepository` scans `entry_templates` (storage report, orphan cleanup 409,
  unused-media, media-library); a shared `withoutEntryTemplateMedia` filter used by the three entry purge cascades
  (single, bulk, retention sweep) and by the seed purge's purging phase, which releases kept keys through a new
  `ISeedMediaPurgeRepository.unstageKey`; `IEntryTemplateRepository.listAllStoredValues`. The Media Library usage
  view is not built here: #1108/#1109 do not exist yet and must count templates when they do.
- **Depends on:** Sprint 1 (storage). Independent of Sprints 2–3; ordered here to keep the API series contiguous.

## 5. `EntryTemplatesMenuDashboard` — **DONE** (archived: `docs/Sprints/EntryTemplatesMenuDashboard/`, commit `cdd12d2a`)

- **Goal:** an editor picks a template from the dropdown next to "New" and the entry dialog opens pre-filled; "New"
  itself still opens an empty entry.
- **Deliverables summary:** dashboard client + React Query hooks for `/entry-templates` and `/prefill`; the "New
  template" placeholder in `new-entry-button.tsx` replaced by the template list + management entry point (empty state
  for users without `content:update`); pre-fill through the entry dialog's existing initial-values path (the one
  Kanban uses) with prefill issues shown as field errors; activity label for `entry_template`; i18n in all locales,
  distinct from Seed Builder "seed templates".
- **Depends on:** Sprints 2 and 3 (prefill contract final).

## 6. `EntryTemplateAuthoringDashboard` — **DONE** (archived: `docs/Sprints/EntryTemplateAuthoringDashboard/`, commit `1268e0c9`)

- **Goal:** a content manager creates, edits, renames and deletes templates through the entry dialog in template
  mode.
- **Deliverables summary:**
  - The template mode of `entry-editor-dialog.tsx`: a name field, no required fields, restricted fields hidden and confidential fields only for read+create. It saves through a caller callback to `/entry-templates`.
  - Per-template Edit/Delete actions beside each name in the "New" menu, with delete confirmed by the page.
  - A route-driven template dialog (`/content/:slug/entry-templates/:templateId|new`).
  - Typed expressions in date fields next to the date picker, with save-time errors on the field.
  - The legacy `src/pages/entry-editor.tsx` is not extended.
- **Depends on:** Sprint 5.

---

## Decisions recorded at planning time (apply to every sprint)

- **Persistence lives in a system table, `entry_templates`**, one row per template, values as one JSON blob keyed by
  `br_XX`. Not `seed_views`, not R2, not the seed definition (brief §2 rule 4, §5).
- **The wire is alias-keyed; storage is `br_XX`-keyed.** The server maps at the boundary (Botanical invariant), so
  the dashboard and MCP send the same alias-keyed payload they send for entries.
- **Everything is named "entry template"** in code, tables, routes (`/entry-templates`), catalog ids
  (`entryTemplates.*`), activity entity type (`entry_template`) and copy, so it never collides with Seed Builder
  "seed templates".
- **Confidential values are sealed per value** (`{ enc }` vs `{ v }` envelope), so a later reclassification never
  makes a stored value unreadable or silently plaintext. No key rotation exists for entries (`packages/cli/src/lib/key-model.ts:24`:
  keys are never rotated), so templates need none.
- **Concurrency is last-write-wins per template row**, writer recorded in `updated_by`. No `If-Match`.
- **Soft-deleting a seed keeps its templates** (restorable, same as `seed_views`); the purge job's drop deletes them.
- **Lives in the `content` API slice** next to saved views, because Sprint 2's create-from-template must reuse the
  entry creation path without a cross-slice import.
- **Prefill filters, create-from-template validates** (decided 2026-12-07, Sprint 2): prefill leaves out values that no
  longer fit their field and reports them as `issues`; create-from-template never pre-filters, so a stale value the
  body does not override fails with the normal `content-validation-failed` and the agent fixes it by overriding.
- **Using a template needs `content:create` (route row) plus `content:read` (`requireSeedPermission` middleware)**;
  both refusals are the gate's 403 `forbidden`.
- **Expression grammar** (decided 2026-12-08, Sprint 3): `{{today}}`, `{{today+N}}` / `{{today-N}}` (N = 0..9999
  calendar days), `{{now}}`. `today` is the calendar date in the site timezone (`site_settings.timezone`; an invalid
  zone falls back to UTC) as `YYYY-MM-DD`. `now` is the UTC instant `YYYY-MM-DDTHH:mm:ssZ` in text fields and in date
  fields with `format: 'datetime'`, and the same as `today` in every other date field. `\{{` is a literal `{{`. Any
  other unescaped `{{` is a syntax error in text and date fields. Authoring reads return expressions as written. Use
  routes return them resolved. Errors reuse `400 content-validation-failed` with new `expected` tokens, and no new
  error type is added.
- **Template media are protected from purge cascades, not only from the orphan report** (decided 2026-12-08,
  Sprint 4): every entry created from a template copies the template's URL, so purging one such entry would delete
  the template's file. Protection is checked at delete time by reading all template blobs (no reference table).
  Sealed values are not inspected, the same as encrypted content columns. Cross-entry sharing stays unprotected
  (pre-existing; follow-up issue).
- **The dashboard reads templates through its own slice, `features/entry-templates/`** (decided 2026-12-08, Sprint 5).
  It imports no other feature slice. `pages/content-view-workspace.tsx` composes it with the toolbar and the entry
  dialog, the way it composes `content-views`. The toolbar and the dialog only take plain props (`{ id, name }`
  items, values, `{ field, message }` errors) and never learn the word "template" from another slice.
- **Prefill is fetched at click time and never cached** (Sprint 5): a cached prefill would carry an old `{{today}}`.
  The dialog receives values and field errors, not a template id. Sprint 6's template mode is a separate input.
- **The "New template" item stays a placeholder until Sprint 6** (Sprint 5). It is shown only to holders of
  `content:update`, and its notice now goes through i18n. Sprint 6 replaces the `onNewTemplate` handler the
  workspace passes. Nothing else in the menu changes.
- **Template mode is a prop of the one entry dialog hook, not a second view model** (decided 2026-12-08, Sprint 6).
  - The dialog takes `templateMode` (name, values, `showsConfidential`, `onSubmit`) and never imports the slice.
  - The slice's save result matches the dialog's result type structurally.
  - Only the fields the template opened with or the user edited are saved, without the editor's empty values.
- **The template dialog is route-driven** (Sprint 6): `/content/:slug/entry-templates/:templateId`, with `new` for
  create. The dialog's unsaved-changes guard only fires on navigation, so local state would drop edits silently.
- **Using a template stays one click for managers** (Sprint 6). Edit and Delete sit in a small actions submenu beside
  each name. Rename is the name field of the edit dialog. Delete is permanent and confirmed by the page.
- **Authoring needs `content:create` in the dashboard** (Sprint 6), because the "New" menu is gated by it.
  `content:update` holders without create keep the API and MCP.
