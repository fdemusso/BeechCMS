# Sprint 6 — EntryTemplateAuthoringDashboard

Feature: Entry Templates (roadmap: `backlog/ROADMAP.md` §6). Planned 2026-12-08, a follow-up to Sprint 5
`EntryTemplatesMenuDashboard` (archived in `docs/Sprints/EntryTemplatesMenuDashboard/`, commit `cdd12d2a`). Sprints 1–4
are archived next to it. This is the last sprint of the series. Graph at planning time: 34 739 nodes, 51 067 edges,
3 281 communities (`graphify update . --force` run first).

### Pre-Computation Analysis

**a) God nodes identified via the CLI**

| Node | Source | Degree | Why it matters here |
|---|---|---|---|
| `usePermissions()` | `features/shared/hooks/use-permissions.ts:L60` | 72 | The workspace already derives `canUseTemplates` / `canManageTemplates` from it (`content-view-workspace.tsx:L162-164`). Nothing new is asked of it. |
| `rpc` | `lib/rpc.ts:L16` | 46 | `contentEntryTemplatesApp` is one chain in `AppType`, so `$get`/`$post`/`$patch`/`$delete` on `rpc.api.content[":slug"]["entry-templates"]` are already typed. No API change. |
| `useEntryEditorDialog()` | `features/entry-editor/hooks/use-entry-editor-dialog.tsx:L191` | 23 | Template mode lives here: init, payload, save, title, capabilities. One hook, no fork. |
| `ContentViewWorkspace()` | `pages/content-view-workspace.tsx:L53` | 13 | Composition root. It already wires the menu (L162-193). It now also mounts the template dialog and the delete confirm. |
| `DatePickerInput()` | `components/ui/date-picker-input.tsx:L62` | 7 | It reverts any text that is not a date (L127-142). It needs an opt-in expression mode. |
| `SchemaFormShell()` | `features/entry-editor/renderer/schema-form-shell.tsx:L99` | 6 | Shared with the Seed Builder. It gains one optional slot only. |

Path and explain checks:
- `graphify path "ContentViewWorkspace()" "EntryEditorDialog()"` → `ContentViewWorkspace() ← content-list.tsx → EntryEditorDialog()`. The page layer already imports the dialog's barrel. A second mount from the page adds no new slice edge.
- `graphify explain "useApplyEntryTemplate()"` → the only importers are `content-view-workspace.tsx`, the slice barrel and its own test. The slice can grow without touching another feature.

**b) Architectural boundaries affected**

- `@beechcms/core`: **untouched**. Consumed:
  - types `EntryTemplate` (`entry-templates/entry-template.ts:L65`, `{ values, concealed }`) and `EntryTemplateSummary` (L55)
  - constants `ENTRY_TEMPLATE_NAME_MAX_LENGTH` (L12, 80) and `MAX_ENTRY_TEMPLATES_PER_SEED` (L13, 20)
  - `isConfidentialBranch` (L106) and `resolveClassification` (`engine/privacy/policies.ts:L62`)
- `apps/api`: **untouched**. Consumed as-is (rows `permission.middleware.ts:L149-155`, handlers `features/content/handlers/entry-templates.ts`):
  - `GET …/entry-templates/:templateId` (`content:update`). Values are alias-keyed and expressions are kept as written. Confidential values are withheld (listed in `concealed`) unless the caller holds read+create (L204-212).
  - `POST …/entry-templates` (`content:update`) answers 201 `EntryTemplate`.
  - `PATCH …/:templateId` (`content:update`) answers 200 and replaces `values` whole. It keeps stored confidential entries for a caller who cannot read them (L254-258).
  - `DELETE …/:templateId` answers 204.
  - Errors:
    - 400 `content-validation-failed` with `errors[]` (engine and expression details, `field` = `alias` / `alias.locale`)
    - 409 `content-entry-template-name-taken`, 409 `content-entry-template-limit-reached`
    - 422 `content-invalid-entry-template` (the name)
    - 422 `content-entry-template-unknown-field` / `-restricted-field`, 403 `content-entry-template-confidential-forbidden`
    - 422 `content-dangerous-content`, 404 `content-entry-template-not-found`
- `apps/dashboard`:
  - `features/entry-templates/`: three API calls, three hooks, one route hook.
  - `features/entry-editor/`: template mode (dialog prop, hook, one shell slot, a name field, a pure lib).
  - `components/fields/` and `components/ui/date-picker-input.tsx`: the date expression flag.
  - `features/content-toolbar/`: per-template actions and the limit note in `NewEntryButton`.
  - `pages/content-view-workspace.tsx`: composition. `App.tsx`: one route.
  - `locales/*.json`.
- `packages/mcp`: untouched. `docs/reference/internal-content.md`: one paragraph rewritten.

**c) `graphify affected` impact analysis**

- `affected "useEntryEditorDialog()" --depth 2` → `entry-editor-dialog.tsx`, `index.ts`, `App.tsx`, `ContentListModals.tsx`, `relation.tsx`, `data-table-widget.tsx`, `content-list.tsx`, `use-entry-editor-dialog.test.tsx`, `entry-editor-localization.test.tsx`, `entry-editor.test.tsx`.
  - `templateMode` is optional and no existing caller passes it. Every branch added to the hook is guarded by it.
  - So entry create/edit, drafts, Kanban/gallery defaults and prefill keep byte-identical behaviour.
- `affected "SchemaFormShell()" --depth 2` → adds `SeedBuilderPage.tsx`, the seed-builder barrel, `schema-form-shell.test.tsx`, `seed-builder-page-intent.test.tsx`, `seed-builder-page-purge.test.tsx`.
  - `formLeadSlot` is an optional member of `SchemaFormViewModel`. `useSeedEditorDialog` and the shell test fixtures do not set it, and the shell renders nothing for it.
- `affected "DatePickerInput()" --depth 2` → `date.tsx` (field registry), `automation-value-input.tsx`, `edit-field-form.tsx`, `trigger-conditions.tsx`, `filter-condition-input.tsx`, `filter-pills-bar.tsx`, `conditional-formats-editor.tsx`, `filter-condition-input.test.tsx`, `dropdown-selection-close.test.tsx`.
  - `acceptsExpression` is optional and defaults off, so the automations and filter callers are unchanged.
  - Only `DateEdit` passes it, and only for a branch flagged by template mode.
- `affected "DateEdit()" --depth 2` → `registry.ts`, `FieldEdit.tsx`, `FieldDisplay.tsx`, `repeater-generic-item.tsx`, `field-registry.test.ts`, `components/fields/index.ts`.
  - A repeater sub-branch is never flagged (the flag is set on top-level seed branches only), so repeater dates are unchanged.
- `affected "NewEntryButton()" --depth 2` → `content-toolbar.tsx`, `index.ts`, `new-entry-button.test.tsx`, `content-toolbar.test.tsx` (mocks it), `automation-panel.test.tsx`.
  - `NewEntryTemplateMenu` gains two required members, `onEdit` and `onDelete`. Its only producer is the workspace, and its fixtures are `new-entry-button.test.tsx` and the toolbar mock in `content-list.test.tsx`.
- `affected "ContentViewWorkspace()" --depth 2` → `content-list.tsx`, `App.tsx`.

### VETO Audit

- **YAGNI.** This sprint adds:
  - one dialog prop, one shell slot, one name field and two pure helpers in the editor
  - one opt-in flag on the date picker
  - three calls, three hooks and a route hook in the slice
  - two menu actions, a limit note, one route and one confirm

  It adds no new route, permission, problem type or migration on the server.
- **Botanical invariant.** The dashboard sends and receives alias-keyed values only. The server binds `br_XX`, seals confidential values, checks expressions and enforces the name and limit rules. The dashboard re-implements none of these checks. It refuses only a blank name, to spare a round trip, and the server repeats that check.
- **VSA.**
  - `features/entry-templates/` imports `@/lib/rpc`, `@/lib/http/api-error`, `@beechcms/core`, TanStack Query, `react-router-dom`, `react-i18next` and `sonner`. It imports no other feature slice.
  - `entry-editor` gets template mode as a plain prop. Its result type is structurally the slice's result, so neither side imports the other.
  - `content-toolbar` gets two more callbacks.
  - Only `pages/content-view-workspace.tsx` joins the three. `App.tsx` adds a literal path, like its siblings.
  - Zero new cross-slice import inside `features/`.
- **Cloudflare purity.** Client-only.
- **Rejected during audit:**
  1. **A second view-model hook for templates** driving `SchemaFormShell`. That would fork the localization, payload and dirty-guard logic of `useEntryEditorDialog`, and the brief forbids forking the dialog. Template mode is a prop of the one hook.
  2. **Opening the template dialog from local state.** The dialog's unsaved-changes guard is `useBlocker` (`use-entry-editor-dialog.tsx:L253`), so it only fires on navigation. With local state, closing would drop edits without asking. A route keeps the same close contract as create and edit (`use-content-list-modals.ts:L39-63`). This is not the `?template=` apply deep link Sprint 5 rejected: no prefill is fetched, and a reload reopens the same authoring form.
  3. **A separate inline "Rename" input in the menu.** The template dialog's first field is the name, so rename is "Edit template". A second rename control would duplicate it (#rules 14).
  4. **Turning each template into a submenu for managers.** That costs every manager a second click to use a template (#rules 16). Instead, the name stays a one-click item, and a narrow actions trigger sits beside it.
  5. **Delete in the dialog footer.** The shell's footer delete is the entry's instant soft delete with undo. A template delete is permanent, so it goes through a `ConfirmDialog` owned by the page, the pattern of view delete (`pages/content-list.tsx:L221-230`).
  6. **Preset buttons for expressions in the date popover, and client-side expression validation.** The brief asks for typing and for the check at save. One placeholder example and one hint line answer "how do I write a relative date". The server is the only checker (brief rule 12).
  7. **Letting `content:update` holders without `content:create` manage templates from the dashboard.** The menu is the "New" split button, disabled without create (Sprint 5). Such roles keep the API and MCP. This is recorded in Section 7.
  8. **Optimistic cache writes after a save or delete.** One list refetch (`invalidateQueries` on the slug prefix) is enough. Templates are at most 20 per seed.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprints 1–5 made templates storable, usable and dynamic, and made the dashboard able to apply them. Content managers
still cannot create or maintain a template without the API or MCP: "New template" only shows a notice. This sprint
closes the feature with the last missing surface, authoring. It needs the menu of Sprint 5 as its entry point (the
`onNewTemplate` handler) and the final write contract of Sprints 1 and 3 (expressions checked at save, `concealed`
for callers without read+create).

- **VSA:** the template API, its cache and its route stay in `features/entry-templates/`. The entry dialog learns a
  generic "template mode" input: a name, values, a confidential switch and a submit callback. It never imports the
  slice. The page is the only joint.
- **Botanical Engine:** the form sends the same alias-keyed shape as an entry write, so the server's existing
  `prepareValues` (`handlers/entry-templates.ts:L109-152`) binds, seals and validates it. Expressions travel as
  written and are checked there.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Menu** (`content-toolbar/toolbar-components/new-entry-button.tsx`)
- `TemplateMenuBody` (L31-57) renders the states: error, loading, a list of `DropdownMenuItem`s that apply on select (L44-48), or the empty paragraph.
- "New template" (L90-98) shows only when `canManage`.
- The trigger is disabled without `canCreate` (L82).
- `NewEntryTemplateMenu` (`content-toolbar/types.ts:L20-29`) has `templates`, `isError`, `canManage`, `onApply` and `onNewTemplate`.
- `DropdownMenuSubTrigger` (`components/ui/dropdown-menu.tsx:L218-240`) appends its own `ChevronRight`. `DropdownMenuItem` takes `variant="destructive"` (L70).

**Workspace** (`pages/content-view-workspace.tsx`)
- L162-193 builds `templateMenu`. `onNewTemplate` is still the placeholder `toast.info(t("toolbar.newEntry.templates.authoringPending"))` (L189).
- L244 and L318 carry a stray extra indent from Sprint 5.
- The view-delete confirm precedent is in `pages/content-list.tsx:L110-133` (state + `handleConfirmDeleteView`) and L221-230 (`ConfirmDialog`).

**Routes**
- `App.tsx:L247-271`: `/content/:slug/create`, `/content/:slug/trash`, `/content/:slug/:id` and `/content/:slug` all render `ContentListPage` (the last one with `prefetchLoader`).
- `useContentListModals` reads only `/create` and the `:id` param (`use-content-list-modals.ts:L27-33`). A path with two segments after the slug opens neither dialog.
- `test/cross-slice/app.test.tsx:L65-74` asserts the route list.

**Entry dialog** (`features/entry-editor/`)
- Props: `entry-editor-dialog.tsx:L8-20`, mirrored in `UseEntryEditorDialogProps` (`use-entry-editor-dialog.tsx:L54-67`).
- `isCreate = !entryId` (L204).
- Form state: `formData`, `status`, `slug`, `isDirty` and `fieldErrors` (L233-240). `hasJustSavedRef` (L244) skips the blocker after a save.
- `branchById` comes from `seed.branches` (L276-283). `ColumnRenderer` returns `null` for a branch id missing from it (`renderer/layout-elements.tsx:L122-123`), so a field left out of the map is simply not rendered.
- `handleInputChange` (L291-303) marks touched locales.
- Create init (L432-463) builds `formData` from `createInitialFormData` (L87-101: `false`, an empty doc, `[]`/`null`, `""`) plus `defaultValues`, and sets `touchedLocalesOf` and the initial field errors.
- Saving:
  - `buildPayload` (L491-501) is `prepareSubmissionPayload` (adds `slug`, `status`) plus `buildLocalizedPatch` (touched locales only, a blank one as `null`).
  - `hasInvalidJson` (L504-520) runs first.
  - The 400 handling folds `errors[]` with `foldFieldErrors` and shows the `content.editor.validation.error` count toast (L561-568).
  - `handleSave` (L599-605) dispatches.
- Chrome:
  - title (L615-619), `saveLabel` (L623-637)
  - `capabilities` (L666-672, all true)
  - `useDeclarePageActions(open ? declaration : null)` (L721)
  - the return `isSeedLoading: isSeedLoading || isLocaleConfigPending` (L729)
- The required marker is `branch.requiredOnCreate` (`layout-elements.tsx:L142`). Relation editors read `requiredOnCreate`/`requiredOnUpdate` (`components/fields/edit/relation/relation-single.tsx:L185`).
- `FieldEdit` renders a "Restricted" badge for `privacy === 'hash'` (`components/fields/FieldEdit.tsx:L20-28`).
- `isBlankEditorValue(branch, value)` (`lib/localized-form.ts:L83`) treats as blank: null, blank text, `{}` / blank JSON text, and a doc of empty paragraphs.
- `ApiFieldError` is at L39 and `foldFieldErrors` at L230.

**Shell and view model**
- `SchemaFormViewModel` (`renderer/schema-form-view-model.ts:L32-101`) already has optional slots (`headerSlot`, `localization`, L96-100). It is implemented by this hook and by the Seed Builder's.
- `schema-form-shell.tsx:L294-301`: the form's scroll body starts with the draft notices. The footer delete is gated by `capabilities.delete && !isCreate` (L363). The layout builder and its resume are gated by `capabilities.layoutBuilder` (L202, L249).

**Date field**
- `DateEdit` (`components/fields/edit/date.tsx:L13-24`) forwards to `DatePickerInput` with the `content.editor.selectDate` placeholder.
- `DatePickerInput`:
  - `parseExternalDate` (L54-60) turns any non-date string into an empty display.
  - The external sync is at L94-112.
  - `commitValue` (L127-142) reverts unparseable text.
  - Storage is `YYYY-MM-DD` (L114-125).
- Precedent for a dashboard-only branch flag: `MetaSelectBranch` (`components/fields/types.ts:L7-8`), read by cast in `edit/select.tsx:L15`. The `readOnly` cast is in `edit/text.tsx:L19`. `components/fields/index.ts` exports no types yet.

**Slice** (`features/entry-templates/`)
- `api/entry-templates.api.ts`: `fetchEntryTemplates` and `fetchEntryTemplatePrefill`.
- `hooks/use-entry-templates.ts`: `ENTRY_TEMPLATES_QUERY_KEY(slug) = ["entry-templates", slug]`, `useEntryTemplates`, `useApplyEntryTemplate`. Its toasts sit in the hook.
- The barrel is `index.ts`.
- Precedents to copy:
  - `content-views.api.ts:L25-47` for `$post`/`$patch`/`$delete`
  - `problemCode` (`lib/http/api-error.ts:L53`) and `isApiError` (L48)
  - `use-content-list-modals.ts:L45-63` for keeping the dialog mounted through its 250 ms exit fade

**Locales**
- `en.json`:
  - `content.editor.*` starts near L1016 (`newEntry`, `editEntry`, `selectDate` at L1022)
  - `toolbar.newEntry.*` is at L1205-1216 (with `templates.authoringPending` at L1212)
  - `entryTemplates.apply.*` is at L1338-1346
- i18next is `^26`, with `skipOnVariables` on by default, so an interpolated value such as `"{{today}}"` is printed literally.

**Docs**: `docs/reference/internal-content.md:L662` still says authoring is not available from the dashboard.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Create:
1. `apps/dashboard/src/features/entry-templates/hooks/use-entry-template-editor-route.ts`
2. `apps/dashboard/src/features/entry-templates/test/unit/use-entry-template-editor-route.test.tsx`
3. `apps/dashboard/src/features/entry-editor/lib/template-values.ts`
4. `apps/dashboard/src/features/entry-editor/test/unit/template-values.test.ts`
5. `apps/dashboard/src/features/entry-editor/renderer/template-name-field.tsx`
6. `apps/dashboard/src/test/cross-slice/entry-editor-template-mode.test.tsx`
7. `apps/dashboard/src/components/ui/date-picker-input.test.tsx`

Edit:
8. `features/entry-templates/api/entry-templates.api.ts`, `hooks/use-entry-templates.ts`, `index.ts`
9. `features/entry-templates/test/unit/entry-templates.api.test.ts`, `use-entry-templates.test.tsx`
10. `features/entry-editor/entry-editor-dialog.tsx`, `hooks/use-entry-editor-dialog.tsx`, `index.ts`
11. `features/entry-editor/renderer/schema-form-view-model.ts`, `renderer/schema-form-shell.tsx`
12. `features/entry-editor/test/unit/use-entry-editor-dialog.test.tsx`
13. `components/fields/types.ts`, `components/fields/index.ts`, `components/fields/edit/date.tsx`, `components/ui/date-picker-input.tsx`
14. `features/content-toolbar/types.ts`, `toolbar-components/new-entry-button.tsx`, `test/unit/new-entry-button.test.tsx`
15. `pages/content-view-workspace.tsx`
16. `App.tsx`
17. `test/cross-slice/content-list.test.tsx`, `test/cross-slice/app.test.tsx`, `test/cross-slice/barrels.test.ts`
18. `locales/{en,it,es,de,fr}.json`
19. `docs/reference/internal-content.md`: L662.
20. `stages/01_sprint_planning/output/backlog/ROADMAP.md`: done at planning time. The executor does not edit it.

All dashboard paths are under `apps/dashboard/src/`. Excluded: `apps/api`, `packages/*`, `src/pages/entry-editor.tsx`
and the Seed Builder's seed templates (Section 7).

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Slice API calls (`features/entry-templates/api/entry-templates.api.ts`)

Decision: four plain `rpc` calls shaped like `content-views.api.ts:L25-47`, typed with the core types. The bodies are
exactly the server's `createEntryTemplateInputSchema` (both members sent on update too, so the "at least one" refine
can never fire).

```ts
import type { EntryTemplate } from "@beechcms/core"

/** The body the dashboard sends on create and on update: the whole template. */
export interface EntryTemplateBody {
  name: string
  values: Record<string, unknown>
}

/** The authoring shape: expressions as written, confidential values withheld (in `concealed`) without read+create. */
export async function fetchEntryTemplate(slug: string, templateId: string): Promise<EntryTemplate>
export async function createEntryTemplate(slug: string, body: EntryTemplateBody): Promise<EntryTemplate>
/** Replaces name and values; the server keeps confidential values the caller cannot read. */
export async function updateEntryTemplate(slug: string, templateId: string, body: EntryTemplateBody): Promise<EntryTemplate>
export async function deleteEntryTemplate(slug: string, templateId: string): Promise<void>
```

- Each call is `rpc.api.content[":slug"]["entry-templates"]` (`.$post({ param: { slug }, json })`) or its `[":templateId"]` (`.$get` / `.$patch` / `.$delete` with `param: { slug, templateId }`).
- A non-2xx answer throws `ApiError`. Nothing is caught here.
- If `tsc` refuses `response.json()` against `EntryTemplate` (values serialized as `JSONValue`), narrow with `as EntryTemplate`, as Sprint 5 allowed for the prefill.

### Task 2 — Slice hooks (`features/entry-templates/hooks/use-entry-templates.ts`)

```ts
export const ENTRY_TEMPLATE_QUERY_KEY = (slug: string, templateId: string) => ["entry-templates", slug, templateId] as const

/** One template for the authoring form. `enabled`: content:update on the seed. */
export function useEntryTemplate(slug: string, templateId: string | undefined, options: { enabled: boolean }): UseQueryResult<EntryTemplate>

export interface SaveEntryTemplateInput {
  /** `undefined`: a new template. */
  readonly templateId: string | undefined
  readonly name: string
  readonly values: Record<string, unknown>
}

/** Errors the form shows on itself. `ok: false` without either: already reported by a toast. */
export type EntryTemplateSaveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly nameError?: string; readonly fieldErrors?: readonly { field: string; message: string }[] }

export function useSaveEntryTemplate(slug: string): {
  save: (input: SaveEntryTemplateInput) => Promise<EntryTemplateSaveResult>
  isPending: boolean
}

/** mutate(templateId): deletes for good (no trash). */
export function useDeleteEntryTemplate(slug: string): UseMutationResult<void, unknown, string>
```

`useEntryTemplate`:
- `useQuery({ queryKey: ENTRY_TEMPLATE_QUERY_KEY(slug, templateId!), queryFn, enabled: options.enabled && Boolean(slug && templateId), retry: false })`.
- `retry: false`, because a 404 means the template was deleted, and retrying only delays the notice.
- No `staleTime`: it is an authoring read, and a fresh copy on every open is right.

`useSaveEntryTemplate`:
- Wraps one `useMutation`. `mutationFn` calls `updateEntryTemplate` when `templateId` is set, `createEntryTemplate` otherwise.
- `save` is memoised (`useCallback` on `mutateAsync`, `t`, `queryClient`, `slug`) and never throws. It maps the outcome:
  - Success: `toast.success(t(templateId ? "entryTemplates.editor.saved" : "entryTemplates.editor.created"))`, then `invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })`. That prefix also drops the detail keys. Result `{ ok: true }`.
  - `isApiError(error) && error.status === 400` with a non-empty `error.data?.errors` → `{ ok: false, fieldErrors: error.data.errors }`. No toast here: the dialog shows its own validation toast, as for entries.
  - Otherwise by `problemCode(error)`:
    - `content-entry-template-name-taken` → `{ ok: false, nameError: t("entryTemplates.editor.nameTaken") }`
    - `content-invalid-entry-template` → `{ ok: false, nameError: t("entryTemplates.editor.nameInvalid", { max: ENTRY_TEMPLATE_NAME_MAX_LENGTH }) }`
    - `content-entry-template-limit-reached` → `toast.error(t("entryTemplates.editor.limitReached", { max: MAX_ENTRY_TEMPLATES_PER_SEED }))`, `{ ok: false }`
    - `content-entry-template-not-found` → `toast.error(t("entryTemplates.apply.notFound"))` (reused), list invalidated, `{ ok: false }`
    - `content-dangerous-content` → `toast.error(t("entryTemplates.editor.dangerousContent"))`, `{ ok: false }`
    - anything else (including unknown-field, restricted-field and confidential-forbidden, which the form cannot produce) → `toast.error(t("entryTemplates.editor.saveFailed"))`, `{ ok: false }`
- `isPending` is the mutation's.

`useDeleteEntryTemplate`:
- `useMutation({ mutationFn: (templateId) => deleteEntryTemplate(slug, templateId), onSuccess, onError })`.
- `onSuccess`: `toast.success(t("entryTemplates.delete.done"))` and the list prefix invalidated.
- `onError`:
  - `content-entry-template-not-found` → the list is invalidated silently, because the template is already gone.
  - Otherwise `toast.error(t("entryTemplates.delete.failed"))`.

### Task 3 — Route hook (`features/entry-templates/hooks/use-entry-template-editor-route.ts`)

Decision: the template dialog is route-driven, like the entry dialog (VETO 2). One path, with `new` as the create
sentinel (template ids are UUIDs, so they cannot collide).

```ts
/** Keep in sync with App.tsx (asserted by app.test.tsx). */
export const ENTRY_TEMPLATE_EDITOR_PATH = "/content/:slug/entry-templates/:templateId"
export const NEW_ENTRY_TEMPLATE_ID = "new"

export interface EntryTemplateEditorTarget {
  /** `undefined`: a new template. */
  readonly templateId: string | undefined
}

export interface EntryTemplateEditorRoute {
  /** The template route of this seed is the current location. */
  readonly open: boolean
  /** What the dialog edits. It outlives `open` by the exit fade, so the dialog can fade out. */
  readonly target: EntryTemplateEditorTarget | null
  readonly openNew: () => void
  readonly openEdit: (templateId: string) => void
  readonly close: () => void
}

export function useEntryTemplateEditorRoute(slug: string): EntryTemplateEditorRoute
```

- `open` is true when `useMatch(ENTRY_TEMPLATE_EDITOR_PATH)` matches with `params.slug === slug`. `templateId` is `undefined` when the param is `NEW_ENTRY_TEMPLATE_ID`.
- `openNew` / `openEdit` navigate to `/content/${slug}/entry-templates/${id}${location.search}`. `close` navigates to `/content/${slug}${location.search}`, so the gallery folder and the view stay as they were, as in `handleDialogClose` (`use-content-list-modals.ts:L39-43`).
- `target` is set from the match while open. After close it is cleared 250 ms later. Copy `use-content-list-modals.ts:L45-63`, including its comment's reason.
- All three callbacks are memoised.

**Barrel** (`index.ts`):
- Add `ENTRY_TEMPLATE_EDITOR_PATH`, `NEW_ENTRY_TEMPLATE_ID`, `useEntryTemplateEditorRoute`, `useEntryTemplate`, `useSaveEntryTemplate` and `useDeleteEntryTemplate`.
- Add `export type { EntryTemplateSaveResult, SaveEntryTemplateInput }`.
- Docblock: replace "as the 'New' menu uses them" with "as the 'New' menu uses and manages them". Keep the rest.

### Task 4 — Template mode contract and pure helpers (`features/entry-editor/lib/template-values.ts`)

Verbatim:

```ts
import type { Branch } from "@beechcms/core"
import type { ApiFieldError } from "./localized-form"

/** What a template-mode form saves. */
export interface TemplateModeSubmission {
  readonly name: string
  readonly values: Record<string, unknown>
}

/** A template-mode save: errors the form shows on itself; `ok: false` without either was reported by the caller. */
export type TemplateModeSubmitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly nameError?: string; readonly fieldErrors?: readonly ApiFieldError[] }

/**
 * The dialog edits a named set of pre-filled values (an entry template) instead of an entry: a name field, no required
 * field, no status, slug, drafts, delete, references or layout builder. Restricted fields are never shown.
 */
export interface EntryDialogTemplateMode {
  /** The name the form opens with; "" for a new template. */
  readonly name: string
  /** Alias-keyed values the form opens with, expressions as written; `undefined` while they load. */
  readonly values: Record<string, unknown> | undefined
  /** true when the template already exists (title only). */
  readonly isExisting: boolean
  /** false: confidential fields are not shown and never sent, so the server keeps what it stores (brief rule 7). */
  readonly showsConfidential: boolean
  readonly onSubmit: (submission: TemplateModeSubmission) => Promise<TemplateModeSubmitResult>
}

/**
 * The branches a template-mode form renders: restricted (hashed) fields never, confidential ones only when
 * `showsConfidential`; none required; date fields flagged to take a typed date expression.
 */
export function templateModeBranches(branches: readonly Branch[], showsConfidential: boolean): Branch[]

/**
 * The values a template-mode form saves (a template is partial, brief rule 6): the aliases in `setAliases` (opened with
 * or edited), without the editor's empty values, so clearing a field removes it from the template. A localized
 * dictionary keeps its non-empty locales and is removed when none is left.
 */
export function pickTemplateValues(
  branches: readonly Branch[],
  payload: Record<string, unknown>,
  setAliases: ReadonlySet<string>,
): Record<string, unknown>
```

`templateModeBranches` rules:
- Leave out a branch when `resolveClassification(branch).storage === "hash"`, and when `!showsConfidential && isConfidentialBranch(branch)` (both from `@beechcms/core`).
- Every kept branch is a copy with `requiredOnCreate: false` and `requiredOnUpdate: false`.
- `type === "date"` copies also carry `acceptsDateExpression: true`, typed as `DateExpressionBranch` (Task 7).
- Seed order is kept. The input is never mutated. Pure.

`pickTemplateValues` rules:
- Iterate `branches` in seed order and keep only aliases in `setAliases` that are own keys of `payload`. `slug` and `status` are never branch aliases, so they drop out.
- Localized branch (`isLocalizedBranch`) with a plain-record value: keep the locales whose value is not `isBlankEditorValue(branch, …)`. `buildLocalizedPatch` sends a blank locale as `null`, and `null` is blank. Leave the alias out when no locale is left.
- Any other branch: leave it out when `isBlankEditorValue(branch, value)` or the value is an empty array (an emptied relation or tags field).
- `false` and `0` are values the user set, so they are kept.
- Pure, never throws, same input gives the same output.

### Task 5 — Name field (`features/entry-editor/renderer/template-name-field.tsx`)

```ts
export interface TemplateNameFieldProps {
  readonly value: string
  readonly error: string | undefined
  readonly onChange: (name: string) => void
}
export function TemplateNameField(props: TemplateNameFieldProps): React.JSX.Element
```

- Built from `Field`, `FieldLabel`, `FieldDescription` and `FieldError` (`@/components/ui/field`) and `Input`. This is the design system's Forms pattern: a visible label, with the error shown next to the control.
- Input:
  - `id="entry-template-name"`, `maxLength={ENTRY_TEMPLATE_NAME_MAX_LENGTH}`, `aria-invalid={Boolean(error)}`
  - the label `content.editor.templateMode.nameLabel`
- Description: `content.editor.templateMode.expressionsHint`. Its interpolation values are three file-local constants: `today: "{{today}}"`, `offset: "{{today+7}}"`, `now: "{{now}}"`. They are code, not copy: the grammar tokens of Sprint 3.
- `FieldError` renders only when `error` is set.
- Tokens only. No new colour or size.

### Task 6 — Dialog and hook (`entry-editor-dialog.tsx`, `hooks/use-entry-editor-dialog.tsx`, view model, shell, barrel)

**Dialog prop** (`entry-editor-dialog.tsx`, after `initialFieldErrors`; same member in `UseEntryEditorDialogProps` after L64):

```ts
  /** Edits an entry template instead of an entry; see {@link EntryDialogTemplateMode}. Callers pass no `entryId`. */
  templateMode?: EntryDialogTemplateMode
```

Forward it in the hook call (L24-34).

**View model** (`schema-form-view-model.ts`, after `localization`, L100):

```ts
  /** Rendered first in the form body, above the layout (the entry dialog's template name field). Absent: nothing. */
  formLeadSlot?: React.ReactNode
```

**Shell** (`schema-form-shell.tsx`):
- Destructure `formLeadSlot`.
- Render it as the first child of the form's body `div` (L295, before the draft notice at L297). No other shell change.

**Barrel** (`features/entry-editor/index.ts`): add
`export type { EntryDialogTemplateMode, TemplateModeSubmission, TemplateModeSubmitResult } from "./lib/template-values"`.

**Hook** (`use-entry-editor-dialog.tsx`). Let `isTemplateMode = templateMode !== undefined`. Every change below applies
only when it is true. Without it, the hook behaves exactly as today.

- **State:**
  - `templateName` (string)
  - `templateNameError` (string | undefined)
  - `templateAliases` (`ReadonlySet<string>`, initially empty)
  - `isSavingTemplate` (boolean)
- **Branches:**
  - `const formBranches = isTemplateMode ? templateModeBranches(seedBranches, templateMode.showsConfidential) : seedBranches` (memoised).
  - `branchById` (L276-283) is built from `formBranches`.
  - `seedBranches` stays the full list for `foldFieldErrors`, the locale helpers and `pickTemplateValues`.
- **Init** (the create block, L432-463):
  - Before the block: `const openingValues = isTemplateMode ? templateMode.values : defaultValues`. The block tracks `openingValues` where it tracks `defaultValues` today (`prevDefaultValues`).
  - In the `seed && isCreate` branch, while `isTemplateMode`:
    - Return early without touching state while `openingValues === undefined` (still loading).
    - Otherwise: `formData` = `createInitialFormData(branches)` spread with `openingValues`.
    - `touchedLocales = touchedLocalesOf(seedBranches, openingValues)`.
    - `templateAliases = new Set(Object.keys(openingValues))`.
    - `templateName = templateMode.name`, `templateNameError = undefined`, `fieldErrors = {}`.
  - The entry path of the block is unchanged.
- **Edits:**
  - `handleInputChange` (L291-303) also adds `alias` to `templateAliases` in template mode. It returns the same Set when the alias is already there. Add `isTemplateMode` to its deps.
  - The name field's `onChange` sets `templateName`, clears `templateNameError` and sets `isDirty`.
- **Save** (`handleSaveTemplate`, new, dispatched first in `handleSave`, L599-605):
  1. `if (hasInvalidJson()) return`.
  2. Trim the name. When it is empty, set `templateNameError = t("content.editor.templateMode.nameRequired")` and return without calling `onSubmit`.
  3. Clear `fieldErrors` and `templateNameError`. Set `isSavingTemplate`.
  4. `values = pickTemplateValues(seedBranches, buildPayload(), templateAliases)`.
  5. `await templateMode.onSubmit({ name, values })`. `isSavingTemplate` is cleared in a `finally`.
  6. On `ok`: `setIsDirty(false)`, `hasJustSavedRef.current = true`, `onClose()`. The success toast is the caller's.
  7. Otherwise:
     - `nameError` → `templateNameError`.
     - A non-empty `fieldErrors` → `setFieldErrors(foldFieldErrors(fieldErrors, seedBranches))` plus the existing `content.editor.validation.error` count toast (L565).
     - The dialog stays open.
- **Chrome:**
  - `isBusy` also covers `isSavingTemplate`.
  - Title: `t(templateMode.isExisting ? "content.editor.templateMode.editTitle" : "content.editor.templateMode.newTitle", { label: seed.label })`.
  - `saveLabel` when not busy: `t("content.editor.templateMode.save")`. The busy spinner branch is unchanged.
  - `capabilities`: all five flags false.
  - `formLeadSlot`: `<TemplateNameField value={templateName} error={templateNameError} onChange={…} />`.
  - `isSeedLoading` in the return also covers `templateMode?.values === undefined`, so the shell shows its skeleton while the template loads.
  - `useDeclarePageActions(open && !isTemplateMode ? declaration : null)`: the palette's entry actions (publish, delete) do not apply to a template.
- `isDraftContext`, `status`, `slug` and auto-slug are left as they are. Template mode never sends `status` or `slug`, because `pickTemplateValues` drops them.

### Task 7 — Date expressions (`components/fields/types.ts`, `index.ts`, `edit/date.tsx`, `components/ui/date-picker-input.tsx`)

Decision: a dashboard-only branch flag set by template mode, read by cast in `DateEdit`, exactly like `MetaSelectBranch`
(`types.ts:L7-8`). It needs no prop threading through `LayoutRenderer`, `TabSections` and `ColumnRenderer`.

```ts
/** Dashboard-only flag the entry dialog's template mode sets on date branches: the field also takes a typed date expression. Never persisted. */
export type DateExpressionBranch = Branch & { readonly acceptsDateExpression?: boolean }
```

- `components/fields/index.ts` adds `export type { DateExpressionBranch } from "./types"`.
- `DatePickerInput` gains one optional prop:

  ```ts
    /** Also takes a typed date expression (text holding `{{`), kept and emitted as typed; the server checks it. Off by default. */
    acceptsExpression?: boolean
  ```

  - With it on, an external string value holding `{{` is shown verbatim, with no selected day. This is the sync block, L94-112, and the initial state, L84-88.
  - With it on, `commitValue` (L127-142) checks for `{{` first. Text holding it is kept trimmed and emitted as is through `onChange`.
  - Picking a day in the calendar replaces an expression with that date, as today.
  - Everything else, and all behaviour with the flag off, is unchanged. Use one file-local constant for `"{{"`.
- `DateEdit`:
  - It reads `(branch as DateExpressionBranch).acceptsDateExpression === true`.
  - When set, it passes `acceptsExpression` and the placeholder `t("content.editor.templateMode.datePlaceholder", { example: DATE_EXPRESSION_EXAMPLE })`, with the file-local `DATE_EXPRESSION_EXAMPLE = "{{today+7}}"`.
  - Otherwise it renders as today.
- Text fields need nothing: `{{today}}` is typed as text, and the server resolves it at use.

### Task 8 — Menu actions (`content-toolbar/types.ts`, `toolbar-components/new-entry-button.tsx`)

Verbatim, appended to `NewEntryTemplateMenu` (`types.ts:L20-29`):

```ts
  /** content:update only: opens the template in the entry dialog's template mode (its name and values). */
  readonly onEdit: (templateId: string) => void
  /** content:update only: asks to delete the template. The caller confirms; deletion is permanent. */
  readonly onDelete: (templateId: string) => void
```

Rendering rules (`TemplateMenuBody`, the list branch L41-50). The other states are unchanged.
- **Without `canManage`**, the list is as today: one `DropdownMenuItem` per template that applies on select.
- **With `canManage`**, each template is a row (`div`, `flex items-center`) with two parts:
  1. **The name.** The same `DropdownMenuItem` as today, with `className="min-w-0 flex-1"`, applying on select. Using a template stays one click.
  2. **The actions.** A `DropdownMenuSub`:
     - Its `DropdownMenuSubTrigger` has no children (the component draws the right chevron, #rules 15), `className="shrink-0 px-1.5"` and `aria-label={t("toolbar.newEntry.templates.actions", { name })}`.
     - Its `DropdownMenuSubContent` (in a `DropdownMenuPortal`, `className="w-48"`) holds:
       - "Edit template": `Edit` icon, `toolbar.newEntry.templates.edit`, `onSelect` → `onEdit(id)`
       - "Delete template": `Trash2` icon, `variant="destructive"`, `toolbar.newEntry.templates.delete`, `onSelect` → `onDelete(id)`
- **Limit.** In the `canManage` footer (L90-98), when `templates?.length >= MAX_ENTRY_TEMPLATES_PER_SEED` (core), render a `<p>` `toolbar.newEntry.templates.limitReached` (`{ max }`) with the `MENU_NOTE_CLASS` classes in place of the "New template" item.
- Names are user text and are never passed to `t()` as keys, only as an interpolation value. Icons come from `@/components/icons`.

### Task 9 — Route (`App.tsx`)

Add `{ path: "/content/:slug/entry-templates/:templateId", element: <ProtectedRoute><ContentListPage /></ProtectedRoute> }`
right after the `/content/:slug/create` entry (L247-254). There is no loader, the same as `/create`, because the list
page itself loads the seed. Use a literal path, like its siblings. The slice constant must match it, and `app.test.tsx`
pins the literal.

### Task 10 — Composition (`pages/content-view-workspace.tsx`)

- Imports:
  - from `@/features/entry-templates`: `useEntryTemplate`, `useSaveEntryTemplate`, `useDeleteEntryTemplate`, `useEntryTemplateEditorRoute`
  - from `@/features/entry-editor`: `EntryEditorDialog` and `type EntryDialogTemplateMode`
  - `ConfirmDialog` from `@/components/ui/confirm-dialog`
  - `type NewEntryTemplateItem` from `@/features/content-toolbar`
- Module constant: `const NO_TEMPLATE_VALUES: Record<string, unknown> = {}`. It is the stable "new template" values identity, which the hook's init tracks.
- Hooks, after `applyTemplate` (L166):
  - `templateEditor = useEntryTemplateEditorRoute(slug)`
  - `editingTemplateId = templateEditor.target?.templateId`
  - `editedTemplate = useEntryTemplate(slug, editingTemplateId, { enabled: canManageTemplates })`
  - `saveTemplate = useSaveEntryTemplate(slug)`
  - `deleteTemplate = useDeleteEntryTemplate(slug)`
  - `templatePendingDelete` state, `NewEntryTemplateItem | null`
- `templateMenu` (L181-193):
  - `onNewTemplate: templateEditor.openNew` replaces the placeholder toast.
  - Add `onEdit: templateEditor.openEdit`.
  - Add `onDelete: (id) => setTemplatePendingDelete(templates.data?.find((template) => template.id === id) ?? null)`, keeping `{ id, name }`.
  - Update the deps.
- `templateMode` (memoised; `undefined` when `!templateEditor.target`). When editing:
  - `name: editedTemplate.data?.name ?? ""`
  - `values: editingTemplateId ? editedTemplate.data?.values : NO_TEMPLATE_VALUES`
  - `isExisting: editingTemplateId !== undefined`
  - `showsConfidential: canUseTemplates`. This is the server's read+create rule, and a caller without it cannot see or send confidential values.
  - `onSubmit: (submission) => saveTemplate.save({ templateId: editingTemplateId, ...submission })`
- Load failure: an effect on `editedTemplate.isError` calls `toast.error(t("entryTemplates.editor.loadFailed"))` and then `templateEditor.close()`.
- Render, after `ContentListModals`:
  - `EntryEditorDialog`, only when `templateMode && canManageTemplates`. Props: `schemaSlug={slug}`, `entryId={undefined}`, `isDraftContext={false}`, `open={templateEditor.open}`, `onClose={templateEditor.close}`, `templateMode={templateMode}`.
  - Then a `ConfirmDialog`:
    - `open={templatePendingDelete !== null}`; `onOpenChange` clears it on close.
    - title `entryTemplates.delete.confirmTitle`; description `entryTemplates.delete.confirmDescription` with `{ name }`.
    - `confirmVariant="destructive"`.
    - `onConfirm` calls `deleteTemplate.mutate(templatePendingDelete.id)` and clears the state. Copy `pages/content-list.tsx:L110-133, L221-230`.
- Fix the stray indentation at L244 and L318.
- Behaviour:
  - A direct visit to the template URL by a user without `content:update` mounts nothing. The API would refuse it anyway.
  - A user with update but without create cannot open the menu (Sprint 5 gating), so cannot reach authoring from the dashboard (Section 7).

### Task 11 — Locales (`locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json`)

New keys (en / it verbatim). es, de and fr translate with the glossary: Template → Plantilla / Vorlage / Modèle,
entry → entrada / Eintrag / entrée. Keep every `{{var}}` identical in all five files.

| Key | en | it |
|---|---|---|
| `content.editor.templateMode.newTitle` | New {{label}} template | Nuovo template di {{label}} |
| `content.editor.templateMode.editTitle` | Edit {{label}} template | Modifica template di {{label}} |
| `content.editor.templateMode.nameLabel` | Template name | Nome del template |
| `content.editor.templateMode.nameRequired` | Give the template a name | Dai un nome al template |
| `content.editor.templateMode.expressionsHint` | Text and date fields accept {{today}}, {{offset}} and {{now}}, filled in when the template is used. | I campi di testo e data accettano {{today}}, {{offset}} e {{now}}, compilati quando il template viene usato. |
| `content.editor.templateMode.datePlaceholder` | A date, or {{example}} | Una data, oppure {{example}} |
| `content.editor.templateMode.save` | Save template | Salva template |
| `toolbar.newEntry.templates.actions` | Actions for {{name}} | Azioni per {{name}} |
| `toolbar.newEntry.templates.edit` | Edit template | Modifica template |
| `toolbar.newEntry.templates.delete` | Delete template | Elimina template |
| `toolbar.newEntry.templates.limitReached` | This content type has the maximum of {{max}} templates. | Questo tipo di contenuto ha già il massimo di {{max}} template. |
| `entryTemplates.editor.created` | Template created | Template creato |
| `entryTemplates.editor.saved` | Template saved | Template salvato |
| `entryTemplates.editor.nameTaken` | Another template of this content type already has this name | Un altro template di questo tipo di contenuto ha già questo nome |
| `entryTemplates.editor.nameInvalid` | Use 1 to {{max}} characters | Usa da 1 a {{max}} caratteri |
| `entryTemplates.editor.limitReached` | This content type already has {{max}} templates. Delete one to add another. | Questo tipo di contenuto ha già {{max}} template. Eliminane uno per aggiungerne un altro. |
| `entryTemplates.editor.dangerousContent` | A field holds markup that is not allowed | Un campo contiene markup non consentito |
| `entryTemplates.editor.saveFailed` | Could not save the template | Impossibile salvare il template |
| `entryTemplates.editor.loadFailed` | Could not open the template | Impossibile aprire il template |
| `entryTemplates.delete.confirmTitle` | Delete this template? | Eliminare questo template? |
| `entryTemplates.delete.confirmDescription` | “{{name}}” is deleted for everyone. Entries created from it stay as they are. | “{{name}}” viene eliminato per tutti. Le entry create da questo template restano come sono. |
| `entryTemplates.delete.done` | Template deleted | Template eliminato |
| `entryTemplates.delete.failed` | Could not delete the template | Impossibile eliminare il template |

- Remove `toolbar.newEntry.templates.authoringPending` from all five files. Its only use (workspace L189) is gone.
- No plural keys and no key deeper than 5 levels. No other existing key changes.
- The copy says "template" / "entry template", never "seed template".

### Task 12 — Reference docs (`docs/reference/internal-content.md:L662`)

Replace the last sentence of the paragraph ("Creating and editing templates … through the API or MCP.") with:
- Users with `content:update` also create, edit and delete templates from the same menu.
- Editing opens the entry dialog in template mode: a name, no required fields, and date fields that also take a typed expression.
- Confidential fields are shown only to users with `content:read` and `content:create`.
- Deleting asks for confirmation and is permanent.

Do not describe component names.

### Task 13 — Tests (all dashboard unit tier: jsdom, no network; boundary mocks only)

Shared fixture rule:
- The canonical `posts` seed (`CANONICAL_SEEDS`, `@beechcms/testing`) has no date, confidential, restricted, boolean or localized field.
- The suites below therefore build `{ ...posts, branches: [...posts.branches, …] }` with only these extra branches, as needed:
  - `br_12` `publish_on` (`date`)
  - `br_13` `tax_code` (`text`, `policies: { classification: "confidential" }`)
  - `br_14` `pin` (`text`, `policies: { classification: "restricted" }`)
  - `br_15` `featured` (`boolean`)
  - `br_16` `subtitle` (`text`, `localized: true`)
- Each file says why in a comment (Rule 6.2, non-obvious coupling: the canonical set lacks these types).
- Template ids are UUIDv4 literals.

**`features/entry-editor/test/unit/template-values.test.ts`** (new; pure, no mocks)
- `describe("templateModeBranches")`:
  - leaves out the restricted field always, and the confidential field only when confidential values are not shown
  - marks no field required, so neither `requiredOnCreate` nor `requiredOnUpdate` survives
  - flags date fields, and only date fields, to take a date expression
- `describe("pickTemplateValues")`:
  - keeps only the aliases the template sets and never sends `slug` or `status`
  - drops values the editor produces for an empty field (`""`, `null`, `{}`, `[]`, an empty rich-text doc), so a cleared field leaves the template
  - keeps `false` on a boolean the user set
  - keeps the filled locales of a localized value and drops the field when every locale is blank

**`test/cross-slice/entry-editor-template-mode.test.tsx`** (new)
- Harness: copy `entry-editor-localization.test.tsx:L17-118`, i.e. the `react-router-dom` mock, the `@/lib/rpc` mock (`schema`, `settings`), auth, permissions, `backrefs`, `sonner` and the tooltip stub.
- `renderEditor(templateMode)` mounts the real `EntryEditorDialog` with `entryId: undefined` and an `onSubmit` `vi.fn` resolving `{ ok: true }` unless a test overrides it.
- Docblock: entry-editor + fields + shared; proves the template mode end to end through the real form.
- Tests:
  - opens with the template's name and values, titled "New Post template", with "Save template" and without a required marker, a delete button or the layout control
  - hides the restricted field always, and the confidential field when `showsConfidential` is false
  - saving sends the trimmed name and only the fields the template opened with or the user edited, then closes. The submission excludes untouched booleans and blanks.
  - clearing a field the template opened with removes it from the saved values
  - a blank name shows "Give the template a name" on the name field and does not call `onSubmit`
  - a `nameError` result shows under the name field and keeps the dialog open (`onClose` not called)
  - a `fieldErrors` result shows its message on the matching field
  - a date field shows a stored `{{today+7}}` as written and saves an expression typed into it unchanged

**`features/entry-editor/test/unit/use-entry-editor-dialog.test.tsx`** (edit)
- New `it`: does not publish page actions in template mode.
  - Render the hook with `open: true` and a `templateMode`.
  - Assert `getPageActionDeclarations()` stays empty after the seed loads.
  - Required comment: the palette's entry actions (publish, delete) do not apply to a template.

**`components/ui/date-picker-input.test.tsx`** (new)
- `describe("DatePickerInput")`:
  - shows a stored date expression as written when `acceptsExpression` is set
  - emits a typed expression unchanged on blur when `acceptsExpression` is set
  - reverts typed text that is not a date when `acceptsExpression` is not set. Required comment: regression guard for the automations and filter callers, which must never receive free text.

**`features/entry-templates/test/unit/entry-templates.api.test.ts`** (edit; real `hc`, stubbed `fetch`, as now)
- `describe("fetchEntryTemplate")`:
  - requests `GET /api/content/posts/entry-templates/<id>` and returns the authoring shape unchanged
- `describe("createEntryTemplate")`:
  - sends `POST /api/content/posts/entry-templates` with `{ name, values }` as JSON
- `describe("updateEntryTemplate")`:
  - sends `PATCH /api/content/posts/entry-templates/<id>` with `{ name, values }` as JSON
- `describe("deleteEntryTemplate")`:
  - sends `DELETE /api/content/posts/entry-templates/<id>`

**`features/entry-templates/test/unit/use-entry-templates.test.tsx`** (edit)
- Extend the `vi.hoisted` rpc mock with `$post` and with `":templateId": { $get, $patch, $delete, prefill: { $get } }`. Errors are real `ApiError`s with `https://beechcms.dev/problems/<code>` types.
- `describe("useEntryTemplate")`:
  - sends no request without a template id
  - returns the template's name and values
- `describe("useSaveEntryTemplate")`:
  - creates with POST when there is no template id, shows "created" and refetches the list
  - updates with PATCH when a template id is given and shows "saved"
  - answers a 400 validation failure with its field errors and no toast
  - answers a 409 name conflict with a name error
  - shows the limit notice and answers not ok on a 409 limit
  - shows the generic failure for any other error
- `describe("useDeleteEntryTemplate")`:
  - deletes, shows "deleted" and refetches the list
  - refetches the list without an error toast when the template was already gone

**`features/entry-templates/test/unit/use-entry-template-editor-route.test.tsx`** (new)
- Fixture source: `createMemoryRouter` with a route at `ENTRY_TEMPLATE_EDITOR_PATH` and `/content/:slug`, rendering a probe. The hook is the subject, and the router is real.
- `describe("useEntryTemplateEditorRoute")`:
  - `openNew` goes to `/content/posts/entry-templates/new`, keeps the search, and targets a new template
  - `openEdit` goes to the template's path and targets its id
  - `close` returns to `/content/posts` with the search and reports the route closed
  - reports closed on another seed's template path

**`features/content-toolbar/test/unit/new-entry-button.test.tsx`** (edit)
- `menu()` gains `onEdit` and `onDelete` `vi.fn()`s.
- The tests at L57-64 and L66-76 pass `canManage: false` and expect exactly the two names (no "New template"). The list is now different for managers, and that is a planned behaviour change, not a fix to pass.
- New tests:
  - gives a `content:update` holder one actions control per template, named "Actions for <name>"
  - picking a template's name still applies it in one click for a `content:update` holder
  - Edit template calls `onEdit` with the template's id. Open the submenu with `ArrowRight` on the focused actions control.
  - Delete template calls `onDelete` with the template's id and nothing else (the caller confirms)
  - shows the limit note, and no New template item, when the content type has 20 templates

**`test/cross-slice/content-list.test.tsx`** (edit)
- The slice mock (L33-36):
  - `useEntryTemplates` returns `[{ id: TEMPLATE_ID, name: "Weekly digest", … }]`
  - add `useEntryTemplate: () => ({ data: undefined, isError: false })`
  - add `useSaveEntryTemplate: () => ({ save: vi.fn(), isPending: false })`
  - add `useDeleteEntryTemplate: () => ({ mutate: mockDeleteTemplate })`
  - add `useEntryTemplateEditorRoute: () => ({ open: false, target: null, openNew: mockOpenNewTemplate, openEdit: vi.fn(), close: vi.fn() })`
- Toolbar mock (L180): add `new-template` and `delete-template` buttons calling `templateMenu.onNewTemplate()` and `templateMenu.onDelete(TEMPLATE_ID)`.
- New tests:
  - New template opens the template editor
  - deleting a template asks first, and confirming deletes it. Clicking the real `ConfirmDialog`'s confirm calls `mockDeleteTemplate` with the id.

**`test/cross-slice/app.test.tsx`** (edit): add `"/content/:slug/entry-templates/:templateId"` to the expected paths (L65-74).

**`test/cross-slice/barrels.test.ts`** (edit): one more `expect(EntryTemplatesIndex.useEntryTemplateEditorRoute).toBeTypeOf("function")` in the existing `it`.

**Regression net (existing, must stay green unchanged):**
- `entry-editor-localization.test.tsx`, `entry-editor.test.tsx`, `schema-form-shell.test.tsx`
- the Seed Builder page suites, `filter-condition-input.test.tsx`, `dropdown-selection-close.test.tsx`
- `content-toolbar.test.tsx`, `use-content-list-modals.test.ts`, `use-entry-templates.test.tsx` (the Sprint 5 cases)
- `locales.test.ts`, `locale-keys.test.ts`

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `npx tsc --noEmit` in `apps/dashboard/`
- From `apps/dashboard/` (use `rtk proxy` so the counts are real):
  - `rtk proxy npx vitest run src/features/entry-templates src/features/entry-editor src/features/content-toolbar src/components src/test/cross-slice src/locales`
  - `rtk proxy npx vitest run` (full dashboard suite)
- From the repo root:
  - `node scripts/check-design-tokens.mjs --format agent apps/dashboard/src/features/content-toolbar/toolbar-components/new-entry-button.tsx apps/dashboard/src/pages/content-view-workspace.tsx apps/dashboard/src/features/entry-editor/entry-editor-dialog.tsx apps/dashboard/src/features/entry-editor/hooks/use-entry-editor-dialog.tsx apps/dashboard/src/features/entry-editor/renderer/schema-form-shell.tsx apps/dashboard/src/features/entry-editor/renderer/template-name-field.tsx apps/dashboard/src/components/fields/edit/date.tsx apps/dashboard/src/components/ui/date-picker-input.tsx apps/dashboard/src/App.tsx`
  - `pnpm lint`
  - `pnpm beech test --diff`. The coverage gate's three `apps/api` files from Sprints 1–2 may still print FAIL. This sprint touches no `apps/api` file (see the Sprint 5 log).
  - `graphify update .`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] "New template" opens the entry dialog in template mode, titled "New <type> template": a name field, no required marker, no status, slug, drafts, delete, references or layout control. Saving creates the template and closes, and the menu lists it.
- [ ] A `content:update` holder edits a template from its actions control. The dialog opens with its name and values (expressions as written). Saving replaces them, and changing the name there renames it.
- [ ] Deleting asks through a destructive `ConfirmDialog` and is permanent. The template leaves the menu.
- [ ] Using a template stays one click for everyone, managers included.
- [ ] Only the fields the template opened with or the user edited are saved. Cleared fields and untouched defaults are not. Localized values keep their filled locales.
- [ ] Restricted fields never appear in template mode. Confidential fields appear only with `content:read` + `content:create`. Without them, their stored values survive an edit untouched.
- [ ] Date fields in template mode accept a typed expression and show a stored one as written. Text fields take expressions as text. A bad expression comes back from the server as an error on its field, and nothing is saved.
- [ ] A blank name is refused on the name field without a request. Name conflicts and invalid names show on the name field. The 20-template limit shows in the menu and on a refused save.
- [ ] Closing a dirty template form asks first, as the entry form does (route-driven dialog). The URL `/content/:slug/entry-templates/:templateId|new` reopens it.
- [ ] Without `templateMode`, the entry dialog, the date picker (automations, filters) and the Seed Builder behave exactly as before.
- [ ] `features/entry-templates/` imports no other feature slice. `entry-editor` and `content-toolbar` do not import it. Only `pages/content-view-workspace.tsx` joins them.
- [ ] Every new string is in all five locales and `authoringPending` is gone. `locales.test.ts` passes, and no copy says "seed template".
- [ ] Every edited UI file passes `check-design-tokens`.
- [ ] No `apps/api`, `packages/*` or `src/pages/entry-editor.tsx` change.
- [ ] Every new or changed test follows `testing_conventions.md` (one tier per file, four zones, one act, no `any`, required comments).
- [ ] All Section 5 commands pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

The executor MUST NOT build or modify:

- Any API, core, MCP or migration change, including the template shapes, error codes or permission rows.
- Authoring for `content:update` holders without `content:create`. The "New" menu stays gated by create (Sprint 5), and such roles use the API or MCP (VETO 7).
- A separate inline rename control, or turning template names into submenus (VETO 3–4).
- Expression presets, a client-side expression parser or preview, and expressions in rich text, JSON or repeater fields (VETO 6, brief §5).
- "Save this entry as a template", default or automatic templates, template icons, descriptions, ordering or search (brief §5).
- Any call to `POST …/entry-templates/:templateId/entries` from the dashboard (brief rule 11).
- The Media Library usage view (#1108/#1109).
- The legacy `src/pages/entry-editor.tsx` (being removed).
- Seed Builder "seed templates" and their UI copy.
