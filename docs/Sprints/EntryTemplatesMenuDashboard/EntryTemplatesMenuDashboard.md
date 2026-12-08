# Sprint 5 — EntryTemplatesMenuDashboard

Feature: Entry Templates (roadmap: `backlog/ROADMAP.md` §5). Planned 2026-12-08, a follow-up to Sprint 4
`EntryTemplateMediaReferences` (archived in `docs/Sprints/EntryTemplateMediaReferences/`, commit `b685fede`).
Sprints 1–3 (storage, apply, expressions) are archived next to it. Graph at planning time: 34 714 nodes,
50 993 edges, 3 293 communities (`graphify update . --force` run first).

### Pre-Computation Analysis

**a) God nodes identified via the CLI**

| Node | Source | Degree | Why it matters here |
|---|---|---|---|
| `usePermissions()` | `apps/dashboard/src/features/shared/hooks/use-permissions.ts:L60` | 72 | The one visibility source. The workspace derives "can use", "can manage" and "can see the menu" from `can(permission, slug)`. |
| `rpc` | `apps/dashboard/src/lib/rpc.ts:L16` | 45 | Typed `hc<AppType>` client. `contentEntryTemplatesApp` is one chain mounted in `routes.ts:L79`, so `rpc.api.content[":slug"]["entry-templates"]` is already typed. No API change is needed. |
| `useEntryEditorDialog()` | `apps/dashboard/src/features/entry-editor/hooks/use-entry-editor-dialog.tsx:L188` | 20 | The create-mode init block (L428-453) is where values arrive. It gains initial field errors and the touched locales of pre-filled dictionaries. |
| `ContentViewWorkspace()` | `apps/dashboard/src/pages/content-view-workspace.tsx:L51` | 10 | The composition root that wires the new slice to the toolbar and to the modals. |
| `useContentListModals()` | `apps/dashboard/src/features/content-management/hooks/use-content-list-modals.ts:L13` | 8 | Owns the `/create` navigation and the `location.state` handoff (`defaultValues`, L24 and L96-115). |
| `NewEntryButton()` | `apps/dashboard/src/features/content-toolbar/toolbar-components/new-entry-button.tsx:L26` | 3 | Holds the placeholder (L53-57) that this sprint replaces with the template list. |

Path and explain checks:
- `graphify path "ContentToolbar()" "useContentListModals()"` → `ContentToolbar() ← content-view-workspace.tsx → useContentListModals()`. The toolbar and the modals meet only in the page. Wiring templates through the page keeps that true.
- `graphify explain "NewEntryButton()"` → its only importers are `content-toolbar.tsx` and its own test. Its props can change without touching another slice.

**b) Architectural boundaries affected**

- `@beechcms/core`: **untouched**. `EntryTemplateSummary` (`entry-templates/entry-template.ts:L55`) and `EntryTemplatePrefill` (L191) are consumed as type imports.
- `apps/api`: **untouched**. Consumed as-is:
  - `GET /api/content/:slug/entry-templates` (row `permission.middleware.ts:L149`, `content:read`). It answers `EntryTemplateSummary[]` in creation order (`entry-template.repository.d1.ts:L69`, `ORDER BY created_at ASC, rowid ASC`).
  - `GET …/:templateId/prefill` (row L154, `content:create`, plus `content:read` via `requireSeedPermission`). It answers `{ values, issues, allValuesDiscarded }` with dates resolved (`handlers/entry-templates.ts:L268-287`).
- `apps/dashboard`:
  - new slice `features/entry-templates/`: api, hooks, barrel.
  - `features/content-toolbar`: `NewEntryButton` renders the list. `ContentToolbar` forwards one new optional prop.
  - `features/content-management`: `useContentListModals` gains a prefilled-create navigation. `ContentListModals` forwards field errors.
  - `features/entry-editor`: dialog prop `initialFieldErrors`, one pure helper in `lib/localized-form.ts`, and the create init in the hook.
  - `features/settings`: activity label for `entry_template`.
  - `pages/content-view-workspace.tsx`: composition.
  - `locales/*.json`: all five locales.
- `packages/mcp`: untouched.
- `docs/reference/internal-content.md`: one paragraph.

**c) `graphify affected` impact analysis**

- `affected "ContentToolbar()" --depth 2` → `content-toolbar/index.ts`, `content-list.tsx`, `content-view-workspace.tsx`, `drafts-list.tsx`, `automation-panel.test.tsx`, `content-toolbar.test.tsx`, `content-list.test.tsx`, `view-switcher.test.tsx`, `barrels.test.ts`, `dashboard-views-catalogue.test.ts`, `ViewsPicker.tsx`, two content-management hooks, `App.tsx`.
  - The new prop `templateMenu` is optional, so no caller breaks.
  - `drafts-list.tsx:L388` renders the toolbar over a multi-seed virtual seed and passes no `templateMenu`, so its "New" loses the chevron. This is intended: templates belong to one seed, and the old placeholder there had no meaning.
  - `content-toolbar.test.tsx:L50` mocks `NewEntryButton`, so it is unaffected.
- `affected "EntryEditorDialog()" --depth 2` → `ContentListModals.tsx`, `relation.tsx`, `data-table-widget.tsx`, `content-list.tsx`, `App.tsx`, `SeedBuilderPage.tsx` and the cross-slice suites (`entry-editor*.test.tsx`, `relation*.test.tsx`, `schema-form-shell.test.tsx`, `app.test.tsx`).
  - `initialFieldErrors` is optional, so only `ContentListModals` passes it.
  - The touched-locales change applies only when `defaultValues` holds a dictionary for a localized branch. Today's only `defaultValues` producers (Kanban axis value, gallery folder value, drafts `status`) never do, so their payloads stay byte-identical.
- `affected "describeActivity()" --depth 2` → `security-tab.tsx`/`ActivityRow()`, `account-tab.tsx`, `settings-dialog.tsx`, `activity-presentation.test.ts`, `security-tab.test.tsx`. One `case` label is added to an existing fall-through group.
- `affected "contentEntryTemplatesApp" --depth 2` → `routes.ts`, `factory.ts`. The API is not modified. The dashboard only reads its types.
- `explain "useContentListModals()"` → callers are `ContentViewWorkspace()` (and a stale `ContentListPage()` edge: `content-list.tsx` no longer calls it, as a grep confirms) and its own test. The new return members are additive.

### VETO Audit

- **YAGNI:** two read calls, two hooks, one list menu, one prefilled-create path, one dialog prop, one pure helper and one activity label. Nothing else.
  - No authoring UI (Sprint 6).
  - No create-from-template call from the dashboard: brief rule 11 says the dashboard only pre-fills.
  - No new route, permission, problem type or migration.
- **Botanical invariant:** the dashboard never sees `br_XX`. Both responses are alias-keyed (the server maps the boundary in `openEntryTemplateValues`). Prefill values are already resolved and permission-filtered on the server (brief rule 12). The dashboard does not evaluate, re-check or decrypt anything.
- **VSA:** the new `features/entry-templates/` slice imports only `@/lib/rpc`, `@/lib/http/api-error`, `@beechcms/core` types, TanStack Query, `react-i18next` and `sonner`. It imports no other feature slice, like `content-views` (`features/content-views/index.ts:L5-8`).
  - `content-toolbar`, `content-management` and `entry-editor` take plain props: `{ id, name }` items, a values record, and `{ field, message }` errors. They never import the new slice.
  - Only `pages/content-view-workspace.tsx` imports all of them through their barrels.
  - Zero new cross-slice import inside `features/`.
- **Cloudflare purity:** client-only change, with no worker, job or storage change.
- **Rejected during audit:**
  1. Putting the template client and hooks in `content-management`. That slice already owns list, trash, drafts and modals, and templates have their own API surface. A separate slice keeps the barrel boundary that `content-views` already follows.
  2. Passing a template id to the entry dialog and fetching prefill inside it. That would teach the dialog about templates and couple it to Sprint 6's template mode. The dialog stays generic: values plus initial field errors.
  3. Caching prefill in React Query. Expressions resolve "at the moment of use" (brief rule 9), so a cached answer would pre-fill yesterday's `{{today}}`. Prefill is a mutation, fetched per click and never stored.
  4. A banner listing left-out values. Brief rule 5 asks for them to be "reported like any other invalid pre-filled value", so they go through the dialog's existing field-error path (`foldFieldErrors`), plus one count toast.
  5. A `?template=` query parameter on `/create` (deep links). Nobody asked for it, and it would refetch prefill on every reload.
  6. Fetching the list only when the menu opens. That adds open-state plumbing for one small GET. The list is fetched with the page, cached for 30 s, as views are.
  7. Wiring the "New template" item to anything real. Authoring is Sprint 6. The item keeps its placeholder, now translated (roadmap decision).

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprints 1–4 made templates storable, usable through the API, dynamic and safe for media. Editors still see only a
placeholder. This sprint is the first dashboard consumer. It uses only the two read routes whose contracts are now
final (prefill shape fixed in Sprint 2, date resolution in Sprint 3). That is why it comes before authoring: Sprint
6's template mode writes through `/entry-templates` and needs this sprint's menu as its entry point (the
`onNewTemplate` handler).

- **VSA:** a new slice owns the template API. The page is the only place that joins it to the toolbar and to the
  dialog. Every changed component takes plain props, so no feature imports another one.
- **Botanical Engine:** the dashboard handles alias-keyed values only, and the server keeps doing the Branch ID
  mapping, decryption, filtering and expression resolution. The values that reach the dialog are the ones the
  dialog already accepts from Kanban: the entry write shape.

The rollout invariant of the roadmap ends here: editors see the template list. The "New template" item remains a
placeholder for `content:update` holders until Sprint 6.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**The "New" split button** (`content-toolbar/toolbar-components/new-entry-button.tsx`)
- L29-61: a "New" `Button` (L31, `rounded-r-none`) plus a `DropdownMenu` trigger (chevron, L37-45, `aria-label` = `toolbar.newEntry.moreOptions` = "Templates"). Both are disabled without `canCreate`.
- L47-58 is the content: a label `toolbar.newEntry.templates.title`, a description paragraph (L49-51, `px-2 pb-2 text-sm text-muted-foreground`), a separator, and the placeholder item. The placeholder calls `toast.info("Templates are not implemented yet.")`, an untranslated literal.
- L63-72: without `canCreate`, the group is wrapped in a tooltip (`toolbar.newEntry.missingPermission`).
- `content-toolbar.tsx:L57-58` computes `canCreate = can("content:create", seed.slug)`. L335-337 renders the button when the `create` tool is enabled. `ContentToolbarProps.onCreate: () => void` is at `types.ts:L35`.

**Create-mode handoff** (`content-management/hooks/use-content-list-modals.ts`)
- `handleCreate(defaultValues?)` (L96-115) navigates to `/content/${slug}/create${search}`, with `state: { defaultValues }` when given.
- `createDefaults` is read back from `location.state` (L24) and returned (L158).
- `ContentListModals.tsx:L102-113` mounts `EntryEditorDialog` with `defaultValues={createDefaults}`.
- The workspace (`content-view-workspace.tsx:L152-156`) adds the gallery folder default (`folderCreateDefaults`) on toolbar "New".

**Entry dialog** (`entry-editor/`)
- `entry-editor-dialog.tsx:L7-17` props (`defaultValues` "Ignored in edit mode"), forwarded at L21.
- Hook:
  - `fieldErrors` state (`use-entry-editor-dialog.tsx:L236`) is set only from a save failure, via `foldFieldErrors(errors, seedBranches)` (L554). It is cleared on every save (L518).
  - `touchedLocales` (L269) decides which locales of a localized branch are sent: `buildLocalizedPatch` (`lib/localized-form.ts:L134-153`) skips every untouched locale.
  - The create init (L434-453) resets `touchedLocales` to `{}`. **A pre-filled localized dictionary would therefore be dropped from the create payload.** This sprint fixes that, scoped to pre-filled values.
- `ApiFieldError { field, message }` is at `localized-form.ts:L39`. `foldFieldErrors` (L216) maps `summary.en` to the `summary` field with an `EN: ` prefix.

**Slice precedent** (`features/content-views/`)
- `api/content-views.api.ts:L20-23`: a plain `rpc` call, returning `response.json()` typed with a core type.
- `hooks/use-content-views.ts:L20-36`: `CONTENT_VIEWS_QUERY_KEY`, `queryOptions` with `staleTime: 30_000`, `enabled: Boolean(slug)`.
- `onError` toasts live in the hook (L84-89). The barrel's docblock (`index.ts:L5-8`) says it imports no other slice.
- Tests:
  - `test/unit/content-views.api.test.ts`: real `hc`, with `fetch` stubbed by `vi.stubGlobal`.
  - `test/unit/use-content-views.test.tsx`: nested `@/lib/rpc` mock via `vi.hoisted`, plus `sonner` mock.

**Errors**: `problemCode(error)` (`lib/http/api-error.ts:L53`) returns the last segment of the problem `type`. The
prefill 404 for a template deleted since the list loaded is `content-entry-template-not-found`
(`handlers/entry-templates.ts:L49`).

**Activity**: `describeActivity` (`features/settings/lib/activity-presentation.ts:L92`).
- `case "role" | "automation" | "view"` (L166-169) titles a row by `details.name`. The API logs `entry_template` rows with `details: { name }` (`handlers/entry-templates.ts:L232, L264, L316`).
- `en.json:L799-815` `settings.activity.entities` has no `entry_template`.
- The "covers every entity" test lists the entities at `activity-presentation.test.ts:L102`.

**Locales**
- `en.json:L1204-1212` `toolbar.newEntry.*`.
- `locales/locales.test.ts` enforces:
  - key parity across en/it/es/de/fr
  - an `_other` form for each plural
  - `{{var}}` parity
  - depth ≤ 5
  - the glossary: IT keeps "Template" and "entry" in English (`it.json` "entry spostata nel cestino", `glossary.json:L118`).

**Test material**
- `test/cross-slice/content-list.test.tsx` mounts the workspace:
  - It mocks `ContentToolbar` with buttons per prop (L145-185) and `react-router-dom` with `mockNavigate` (L13, L21-26).
  - It mocks `usePermissions` with `can: () => true` (L233).
  - Its "create-entry" test is at L286-291.
- `test/cross-slice/entry-editor-localization.test.tsx` mounts the real dialog for the bilingual seed `loc_posts` (L75-83, `title` and `summary` localized, `sku` plain). `renderEditor(entryId?)` is at L99-114, and the create-payload test at L217-231 uses `payloadOf(mocked.entryPost)`.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Create:
1. `apps/dashboard/src/features/entry-templates/api/entry-templates.api.ts`
2. `apps/dashboard/src/features/entry-templates/hooks/use-entry-templates.ts`
3. `apps/dashboard/src/features/entry-templates/index.ts`
4. `apps/dashboard/src/features/entry-templates/test/unit/entry-templates.api.test.ts`
5. `apps/dashboard/src/features/entry-templates/test/unit/use-entry-templates.test.tsx`

Edit:
6. `apps/dashboard/src/features/content-toolbar/types.ts`: `NewEntryTemplateItem`, `NewEntryTemplateMenu`, plus `ContentToolbarProps.templateMenu`.
7. `apps/dashboard/src/features/content-toolbar/index.ts`: type re-export.
8. `apps/dashboard/src/features/content-toolbar/content-toolbar.tsx`: forward `templateMenu`.
9. `apps/dashboard/src/features/content-toolbar/toolbar-components/new-entry-button.tsx`: the list menu.
10. `apps/dashboard/src/features/content-toolbar/test/unit/new-entry-button.test.tsx`
11. `apps/dashboard/src/features/content-management/hooks/use-content-list-modals.ts`: `handleCreatePrefilled`, `createFieldErrors`.
12. `apps/dashboard/src/features/content-management/components/ContentListModals.tsx`: `createFieldErrors` prop.
13. `apps/dashboard/src/features/entry-editor/entry-editor-dialog.tsx`: `initialFieldErrors` prop.
14. `apps/dashboard/src/features/entry-editor/hooks/use-entry-editor-dialog.tsx`: create init.
15. `apps/dashboard/src/features/entry-editor/lib/localized-form.ts`: `touchedLocalesOf`.
16. `apps/dashboard/src/features/entry-editor/test/unit/localized-form.test.ts`
17. `apps/dashboard/src/test/cross-slice/entry-editor-localization.test.tsx`
18. `apps/dashboard/src/pages/content-view-workspace.tsx`: composition.
19. `apps/dashboard/src/test/cross-slice/content-list.test.tsx`: slice mock, toolbar-mock button, one test.
20. `apps/dashboard/src/test/cross-slice/barrels.test.ts`: one line.
21. `apps/dashboard/src/features/settings/lib/activity-presentation.ts` and `activity-presentation.test.ts`
22. `apps/dashboard/src/locales/{en,it,es,de,fr}.json`
23. `docs/reference/internal-content.md`: one paragraph in `## Entry Templates` (L656).
24. `stages/01_sprint_planning/output/backlog/ROADMAP.md`: done at planning time. The executor does not edit it.

Excluded: any file under `apps/api`, `packages/*` or `src/pages/entry-editor.tsx` (Section 7).

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — The `entry-templates` slice: API calls (`features/entry-templates/api/entry-templates.api.ts`)

Decision: two plain `rpc` calls, shaped like `content-views.api.ts:L20-23`, typed with the core types. The server
contract is the source of truth, so nothing is re-declared.

```ts
import type { EntryTemplatePrefill, EntryTemplateSummary } from "@beechcms/core"

/** The seed's templates without values, in creation order. Needs content:read on the seed. */
export async function fetchEntryTemplates(slug: string): Promise<EntryTemplateSummary[]>

/**
 * The template's values for a new entry, resolved now: dates evaluated, confidential values decrypted, values that no
 * longer fit their field left out and listed in `issues`. Needs content:read and content:create on the seed.
 */
export async function fetchEntryTemplatePrefill(slug: string, templateId: string): Promise<EntryTemplatePrefill>
```

- Calls: `rpc.api.content[":slug"]["entry-templates"].$get({ param: { slug } })` and `rpc.api.content[":slug"]["entry-templates"][":templateId"].prefill.$get({ param: { slug, templateId } })`. Both return `response.json()`.
- A non-2xx answer throws `ApiError` from `apiFetch`. Nothing is caught here.
- Path params are ids and slugs, which never need encoding (unlike upload keys).
- If `tsc` refuses `response.json()` against `EntryTemplatePrefill` because the serialized `values` type is a record of `JSONValue`, narrow with an `as EntryTemplatePrefill` on the return. The shape is the server's own type.

### Task 2 — Hooks (`features/entry-templates/hooks/use-entry-templates.ts`)

```ts
export const ENTRY_TEMPLATES_QUERY_KEY = (slug: string) => ["entry-templates", slug] as const

/** The seed's templates. `enabled` is the caller's content:read AND content:create on the seed. */
export function useEntryTemplates(slug: string, options: { enabled: boolean }): UseQueryResult<EntryTemplateSummary[]>

/** mutate(templateId): fetches the prefill for one use. Never cached: expressions resolve at the moment of use. */
export function useApplyEntryTemplate(slug: string): UseMutationResult<EntryTemplatePrefill, unknown, string>
```

`useEntryTemplates`:
- `useQuery({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug), queryFn: () => fetchEntryTemplates(slug), staleTime: 30_000, enabled: options.enabled && Boolean(slug) })`.
- Copy the shape of `useContentViews` (`content-views/hooks/use-content-views.ts:L22-36`). No `queryOptions` export is needed.

`useApplyEntryTemplate`:
- `useMutation({ mutationFn: (templateId) => fetchEntryTemplatePrefill(slug, templateId), onSuccess, onError })`. Toasts live here, as in `useUpdateContentView` (L84-89), so the page only navigates.
- `onSuccess(prefill)`:
  - `allValuesDiscarded` → `toast.info(t("entryTemplates.apply.allValuesDiscarded"))`.
  - Else, when `issues.length > 0` → `toast.info(t("entryTemplates.apply.valuesLeftOut", { count: issues.length }))`.
  - Else no toast.
  - The two notices never both show. "All discarded" already says it all.
- `onError(error)`:
  - When `problemCode(error) === "content-entry-template-not-found"`, show `toast.error(t("entryTemplates.apply.notFound"))` and `invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })`, so the deleted template leaves the menu.
  - Otherwise `toast.error(t("entryTemplates.apply.failed"))`.
- No `setQueryData` and no cache entry for the prefill.

### Task 3 — Barrel (`features/entry-templates/index.ts`)

- Docblock (2–3 lines): entry templates of a content type, as the "New" menu uses them. Imports no other feature slice. Pages compose it with the toolbar and the entry dialog. Not Seed Builder seed templates.
- Exports: `ENTRY_TEMPLATES_QUERY_KEY`, `useEntryTemplates`, `useApplyEntryTemplate`. The API functions stay internal.

### Task 4 — Toolbar props (`features/content-toolbar/types.ts`, `index.ts`, `content-toolbar.tsx`)

Verbatim, in `types.ts` above `ContentToolbarProps`:

```ts
/** One entry template as the "New" menu lists it. */
export interface NewEntryTemplateItem {
  readonly id: string
  readonly name: string
}

/** The template half of the "New" split button. Omitted: the caller cannot read this content type's templates, so there is no menu. */
export interface NewEntryTemplateMenu {
  /** In the order to show them (creation order); `undefined` while loading. */
  readonly templates: readonly NewEntryTemplateItem[] | undefined
  readonly isError: boolean
  /** content:update on the seed: the "New template" item and the authoring empty state. */
  readonly canManage: boolean
  /** Pre-fills a new entry from the template. */
  readonly onApply: (templateId: string) => void
  readonly onNewTemplate: () => void
}
```

- `ContentToolbarProps` gains `templateMenu?: NewEntryTemplateMenu`, placed after `onCreate` (L35). Doc comment: "Present only on a single content type's views. Omitted (drafts list): no template menu."
- `index.ts` adds `NewEntryTemplateItem` and `NewEntryTemplateMenu` to the `export type` from `./types`.
- `content-toolbar.tsx`:
  - L336 passes `templateMenu={props.templateMenu}` to `NewEntryButton`.
  - Destructure it alongside `onCreate` (L69).
  - No other change.

### Task 5 — The menu (`features/content-toolbar/toolbar-components/new-entry-button.tsx`)

Decision: the dropdown lists templates directly as `DropdownMenuItem`s. This is the existing control. No new
component or icon is needed (design #rules 14: the menu lists the user's tasks).

Props: `NewEntryButtonProps` gains `readonly templateMenu?: NewEntryTemplateMenu` (imported from `../types`).

Rendering rules:
- **No `templateMenu`**: render only the "New" button, with normal radius (drop `rounded-r-none` and `bg-clip-border`). There is no chevron.
- **With `templateMenu`**, the trigger is as today. It is disabled without `canCreate`, and the tooltip wrapper is unchanged (L63-72). Content, in order:
  1. `DropdownMenuLabel` `toolbar.newEntry.templates.title` (unchanged).
  2. Exactly one of:
     - `templates === undefined && !isError` → `<p>` `common.loading`, class `px-2 pb-2 text-sm text-muted-foreground`.
     - `isError` → `<p>` `toolbar.newEntry.templates.loadFailed`, class `px-2 pb-2 text-sm text-status-danger-foreground` (#lookup "Error message text").
     - `templates.length > 0` → one `DropdownMenuItem` per template, in the given order. The text is the name in a `<span className="truncate">`, with no icon. `onSelect={() => onApply(template.id)}`.
     - `templates.length === 0`:
       - `canManage` → the existing description paragraph (`toolbar.newEntry.templates.description`, L49-51 classes).
       - Otherwise → `<p>` `toolbar.newEntry.templates.emptyReadOnly`, with the same classes.
  3. Only when `canManage`: `DropdownMenuSeparator`, then the "New template" item (`Plus` icon, `toolbar.newEntry.newTemplate`, as L54-57) with `onSelect={onNewTemplate}`. Remove the `sonner` import and the code comment at L53.
- When templates exist, the description paragraph is not shown, because the list answers the question (#rules 13).
- Template names are user text: render them as children. They are never passed to `t()`.
- Tokens only: no colour, size or radius outside the classes above.
- The split "New" button keeps its two `variant="default"` halves. It is one control, as today, so #rules 2 is not affected.

### Task 6 — Prefilled create (`content-management/hooks/use-content-list-modals.ts`, `components/ContentListModals.tsx`)

Decision: a second, explicit navigation instead of widening `handleCreate`. `handleCreate` is typed
`(defaultValues | Event)` for `ViewEntryActions` (`shared/view-registry.ts:L76`) and is shared by every renderer.

```ts
/** A field error a create form opens with (a pre-filled value left out by the server). */
export interface CreateFieldError {
  readonly field: string
  readonly message: string
}

/** Values a create form opens with, and the errors of values that could not be pre-filled. */
export interface CreatePrefill {
  readonly defaultValues: Record<string, unknown>
  readonly fieldErrors: readonly CreateFieldError[]
}
```

- `handleCreatePrefilled(prefill: CreatePrefill)` navigates to `/content/${slug}/create${location.search}` with `state: { defaultValues: prefill.defaultValues, fieldErrors: prefill.fieldErrors }`. It is a no-op without `slug`, and is memoised like `handleCreate`.
- `createFieldErrors` is read from `location.state` beside `createDefaults` (L24), typed `readonly CreateFieldError[] | undefined`.
- Both are returned beside `createDefaults` and `handleCreate`.
- Types stay in this file, unexported from the barrel. The page passes the hook's own return values through.
- `ContentListModals`:
  - new prop `createFieldErrors?: readonly { field: string; message: string }[]`, after `createDefaults` (L30).
  - L109 adds `initialFieldErrors={createFieldErrors}`.

### Task 7 — Entry dialog (`entry-editor/entry-editor-dialog.tsx`, `hooks/use-entry-editor-dialog.tsx`, `lib/localized-form.ts`)

Decision: the dialog opens create mode with optional field errors, and it sends every locale it was pre-filled
with. Both are generic (no "template" in the editor). Without the second change, a template's localized values
would show in the form but never reach the server.

**Pure helper** (verbatim signature, in `localized-form.ts` after `markTouched`, L123):

```ts
/**
 * The touched locales of values a create form opens with (an entry template, a Kanban column): every locale key of a
 * localized branch's dictionary. Pre-filled translations count as edits, so `buildLocalizedPatch` sends them.
 */
export function touchedLocalesOf(branches: readonly Branch[], values: Record<string, unknown>): TouchedLocales
```

- For each localized branch (`isLocalizedBranch`) whose alias is an own key of `values`, and whose value is a plain record (the file's `isRecord`, L48): `Object.keys(value)` in order.
- Other aliases, non-record values and non-localized branches are ignored, and the result is `{}` for them.
- Registration is not checked here: the server already dropped unregistered locales, and `buildLocalizedPatch` filters by `config.locales` (L141-143).
- Pure, never throws.

**Dialog prop** (`entry-editor-dialog.tsx`, after `defaultValues`, L16):

```ts
  /** Field errors shown when CREATE mode opens (values the server could not pre-fill). Ignored in edit mode. */
  initialFieldErrors?: readonly ApiFieldError[]
```

It is forwarded in L21. `UseEntryEditorDialogProps` gains the same member after `defaultValues` (L61). Import
`ApiFieldError` as a type from `./lib/localized-form`.

**Create init** (`use-entry-editor-dialog.tsx:L428-453`):
- Track `initialFieldErrors` like `defaultValues`: a `prevInitialFieldErrors` state and one more inequality in the condition.
- In the `seed && isCreate` branch:
  - `setTouchedLocales(touchedLocalesOf(seedBranches, defaultValues ?? {}))` replaces `setTouchedLocales({})`.
  - Add `setFieldErrors(foldFieldErrors(initialFieldErrors ?? [], seedBranches))`.
- Edit mode is untouched. Saving still clears `fieldErrors` first (L518), so a left-out value's error disappears on the next save attempt, like any server error.

### Task 8 — Composition (`pages/content-view-workspace.tsx`)

- Imports: `useEntryTemplates` and `useApplyEntryTemplate` from `@/features/entry-templates`, and `type NewEntryTemplateMenu` from `@/features/content-toolbar`.
- Permissions, from the existing `can` (L53):
  - `canReadTemplates = can("content:read", slug)`
  - `canUseTemplates = canReadTemplates && can("content:create", slug)`
  - `canManageTemplates = can("content:update", slug)`
- `const templates = useEntryTemplates(slug, { enabled: canUseTemplates })` and `const applyTemplate = useApplyEntryTemplate(slug)`.
- Extract the folder default from `handleToolbarCreate` (L152-156) into a memoised `folderDefaults` (same expression, `undefined` outside gallery). `handleToolbarCreate` uses it unchanged.
- `handleApplyTemplate(templateId)`:
  - It returns at once while `applyTemplate.isPending`, so a double click fetches once.
  - Otherwise `applyTemplate.mutate(templateId, { onSuccess: (prefill) => modals.handleCreatePrefilled({ defaultValues: { ...folderDefaults, ...prefill.values }, fieldErrors: prefill.issues }) })`.
  - Template values win over the folder default on the same alias. The folder default still files the entry into the open folder.
- `templateMenu`: `undefined` unless `canReadTemplates`. Otherwise it is memoised as:
  - `templates: templates.data?.map(({ id, name }) => ({ id, name }))`
  - `isError: templates.isError`
  - `canManage: canManageTemplates`
  - `onApply: handleApplyTemplate`
  - `onNewTemplate: () => toast.info(t("toolbar.newEntry.templates.authoringPending"))`
  - `onNewTemplate` is the placeholder that Sprint 6 replaces.
- Pass `templateMenu={templateMenu}` to `ContentToolbar` (after `onCreate`, L206), and `createFieldErrors={modals.createFieldErrors}` to `ContentListModals` (after `createDefaults`, L279).
- Effect on users:
  - A caller with read but without create sees the chevron disabled with the existing tooltip, and no list request is sent.
  - A caller without read gets no chevron at all (brief §4: "does not see templates at all").

### Task 9 — Activity label (`features/settings/lib/activity-presentation.ts`)

Add `case "entry_template":` to the `role`/`automation`/`view` group (L166-168). The title is the template name and
the detail is "Entry template · slug". No new branch logic.

### Task 10 — Locales (`locales/en.json`, `it.json`, `es.json`, `de.json`, `fr.json`)

New keys (en / it verbatim). es, de and fr translate them with the glossary: Template → Plantilla / Vorlage / Modèle,
entry → entrada / Eintrag / entrée. Plural keys copy the per-file shape of `content.deleteDialog.bulkTrashed_*`, so
es and fr add `_many`.

| Key | en | it |
|---|---|---|
| `toolbar.newEntry.templates.emptyReadOnly` | No templates yet. People who can edit this content type can create them. | Ancora nessun template. Chi può modificare questo tipo di contenuto può crearne. |
| `toolbar.newEntry.templates.loadFailed` | Could not load the templates | Impossibile caricare i template |
| `toolbar.newEntry.templates.authoringPending` | Creating templates from the dashboard is not available yet. | La creazione dei template dalla dashboard non è ancora disponibile. |
| `entryTemplates.apply.allValuesDiscarded` | This template's values no longer fit this content type, so the entry starts empty. | I valori di questo template non sono più validi per questo tipo di contenuto: la entry parte vuota. |
| `entryTemplates.apply.valuesLeftOut_one` | {{count}} template value no longer fits its field and was left out | {{count}} valore del template non è più valido per il suo campo ed è stato escluso |
| `entryTemplates.apply.valuesLeftOut_other` | {{count}} template values no longer fit their fields and were left out | {{count}} valori del template non sono più validi per i loro campi e sono stati esclusi |
| `entryTemplates.apply.notFound` | This template no longer exists. | Questo template non esiste più. |
| `entryTemplates.apply.failed` | Could not apply the template | Impossibile applicare il template |
| `settings.activity.entities.entry_template` | Entry template | Template di entry |

- `entryTemplates` is a new top-level domain. Place it next to the other feature domains, in the same position in every file.
- No key is deeper than 4 levels.
- No existing key changes. `toolbar.newEntry.templates.description` and `toolbar.newEntry.newTemplate` are kept as they are.

### Task 11 — Reference docs (`docs/reference/internal-content.md`, `## Entry Templates`, L656-660)

After the paragraph on seed templates (L660), add one paragraph:
- The dashboard lists a content type's templates in the menu next to **New** for users with `content:read` and `content:create`.
- Picking one calls `…/prefill` and opens the entry dialog pre-filled. Values listed in `issues` show as field errors, and nothing is created until the user saves.
- Creating and editing templates from the dashboard is not available yet, so templates are authored through the API or MCP.

Do not describe component names.

### Task 12 — Tests (all dashboard unit tier: jsdom, no network; boundary mocks only)

**`features/entry-templates/test/unit/entry-templates.api.test.ts`** (new)
- Real `hc` with `fetch` stubbed, as in `content-views.api.test.ts:L17-31`. Template ids are UUIDv4 literals (Rule 3.6).
- `describe("fetchEntryTemplates")`:
  - requests `GET /api/content/posts/entry-templates` and returns the summaries unchanged
- `describe("fetchEntryTemplatePrefill")`:
  - requests `GET /api/content/posts/entry-templates/<id>/prefill` and returns `{ values, issues, allValuesDiscarded }` unchanged
  - throws an `ApiError` with status 404 when the template no longer exists

**`features/entry-templates/test/unit/use-entry-templates.test.tsx`** (new)
- Fixture source: a `vi.hoisted` nested `@/lib/rpc` mock (`content: { ":slug": { "entry-templates": { $get, ":templateId": { prefill: { $get } } } } }`), `sonner` mocked with `info` and `error`, and a `react-i18next` identity `t`. Copy `use-content-views.test.tsx:L11-30`. The 404 is a real `ApiError` with `type: "https://beechcms.dev/problems/content-entry-template-not-found"`.
- `describe("useEntryTemplates")`:
  - sends no request while disabled
  - returns the seed's templates in the order the API sends them
- `describe("useApplyEntryTemplate")`:
  - resolves with the prefill and shows no notice when every value was kept
  - shows the all-discarded notice, and not the left-out count, when `allValuesDiscarded` is true
  - shows the left-out count when `issues` holds two details
  - shows the not-found error and refetches the template list when the template was deleted
  - shows the generic failure for any other error and leaves the list untouched

**`features/content-toolbar/test/unit/new-entry-button.test.tsx`** (edit)
- Keep tests L16-27, L59-68 and L70-80 unchanged. They now pass a `templateMenu` fixture built by a file-local `menu(overrides)` helper (Rule 3.12) with two templates, `canManage: true` and `vi.fn()` handlers. L59-68 and L70-80 keep asserting the disabled chevron.
- The placeholder tests (L29-40, L42-57) are replaced because the behaviour changes by plan, not to make code pass:
  - lists the content type's templates by name, in the given order, under "Templates for Posts"
  - picking a template calls `onApply` with its id and does not call `onCreate`
  - shows the authoring description and a New template item to a `content:update` holder when the content type has no template
  - shows the read-only empty state and no New template item to a caller without `content:update`
  - New template calls `onNewTemplate`
  - shows the load error, and no template item, when the list failed
  - renders only the New button, with no templates trigger, when `templateMenu` is omitted
- Remove the `sonner` mock.

**`features/entry-editor/test/unit/localized-form.test.ts`** (edit)
- Fixture source: the file's `TITLE`, `BODY`, `SKU` (L21-24).
- `describe("touchedLocalesOf")`:
  - records every locale key of a pre-filled localized dictionary, per alias
  - ignores non-localized aliases, absent aliases and non-dictionary values

**`test/cross-slice/entry-editor-localization.test.tsx`** (edit)
- Widen the local `renderEditor` (L99-114) with an optional second argument `{ defaultValues?, initialFieldErrors? }` forwarded to `EntryEditorDialog`. Existing calls stay as they are.
- New tests:
  - creating with pre-filled `title: { it: "Scarpa", en: "Shoe" }` sends both locales without the user touching them, and omits `summary`. Comment required: this is a regression guard, because the create form used to reset the touched locales and drop pre-filled translations.
  - opening create with `initialFieldErrors: [{ field: "summary.en", message: "Expected text" }]` shows `EN: Expected text` on the Summary field

**`test/cross-slice/content-list.test.tsx`** (edit)
- Add `vi.mock("@/features/entry-templates", …)`:
  - `useEntryTemplates: () => ({ data: [], isError: false })`
  - `useApplyEntryTemplate: () => ({ mutate: mockApplyTemplate, isPending: false })`
  - `mockApplyTemplate(templateId, options)` calls `options.onSuccess(prefill)` with a fixed prefill.
  - Comment required: without this mock, the workspace's list query would make a real fetch.
- In the `ContentToolbar` mock (L145-185), add `<button onClick={() => props.templateMenu?.onApply(TEMPLATE_ID)}>apply-template</button>`.
- New test, next to L286-291:
  - picking a template navigates to `/content/posts/create` with `state: { defaultValues: <the prefill values>, fieldErrors: <the prefill issues> }`

**`test/cross-slice/barrels.test.ts`** (edit)
- Add `import * as EntryTemplatesIndex from "@/features/entry-templates"` and one `expect(EntryTemplatesIndex.useEntryTemplates).toBeTypeOf("function")` in the existing `it`.

**`features/settings/lib/activity-presentation.test.ts`** (edit)
- Add `"entry_template"` to `entities` (L102).
- New `it`: names an entry template change by the template's name, with "Entry template · posts" as detail. Copy the shape of L84-87.

**Regression net (existing, must stay green unchanged):** `use-entry-editor-dialog.test.tsx`, `entry-editor.test.tsx`,
`content-toolbar.test.tsx`, `view-switcher.test.tsx`, `use-content-list-modals.test.ts`, `locales.test.ts`,
`locale-keys.test.ts`, `security-tab.test.tsx`, the Kanban and gallery suites (their `defaultValues` must produce the
same payloads).

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `npx tsc --noEmit` in `apps/dashboard/`
- From `apps/dashboard/` (use `rtk proxy` so the counts are real):
  - `rtk proxy npx vitest run src/features/entry-templates src/features/content-toolbar src/features/entry-editor src/features/content-management src/features/settings/lib src/test/cross-slice src/locales`
  - `rtk proxy npx vitest run` (full dashboard suite)
- From the repo root: `node scripts/check-design-tokens.mjs --format agent apps/dashboard/src/features/content-toolbar/toolbar-components/new-entry-button.tsx apps/dashboard/src/pages/content-view-workspace.tsx apps/dashboard/src/features/entry-editor/entry-editor-dialog.tsx apps/dashboard/src/features/entry-editor/hooks/use-entry-editor-dialog.tsx`
- `pnpm lint`
- `pnpm beech test --diff`
- `graphify update .`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] The "New" menu of a content type's view lists its templates by name, in creation order. Picking one opens the entry dialog in create mode, pre-filled with the prefill values. "New" itself still opens an empty entry.
- [ ] Values the server left out appear as field errors on their fields (localized paths through `foldFieldErrors`), with one count notice. `allValuesDiscarded` opens an empty dialog with its own notice.
- [ ] Pre-filled localized values are sent on create without being touched. Kanban, gallery and drafts create payloads are unchanged.
- [ ] Prefill is fetched on every pick and never cached. A double pick fetches once. A template deleted meanwhile shows the not-found notice and disappears from the menu.
- [ ] Without `content:read`: no menu trigger and no list request. With read but not create: the trigger is disabled with the existing tooltip, and no list request. With both: the list. Only `content:update` holders see "New template" and the authoring description. Others see the read-only empty state.
- [ ] "New template" still only shows a notice, now through `t()`. No authoring call exists.
- [ ] The drafts list shows "New" without a templates menu.
- [ ] `features/entry-templates/` imports no other feature slice. `content-toolbar`, `content-management` and `entry-editor` do not import it. Only `pages/content-view-workspace.tsx` joins them.
- [ ] Every new string is in all five locales. `locales.test.ts` passes. The UI says "entry template" / "template", never "seed template".
- [ ] `entry_template` activity rows show the template name and "Entry template".
- [ ] Every edited UI file passes `check-design-tokens`: token classes only, the scale `text-sm`, `@/components/icons` only.
- [ ] No `apps/api`, `packages/*` or `src/pages/entry-editor.tsx` change.
- [ ] Every new or changed test follows `testing_conventions.md` (one tier per file, four zones, one act, no `any` in new code, required comments).
- [ ] All Section 5 commands pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

The executor MUST NOT build or modify:

- Template authoring: the template mode of the entry dialog, the template name input, saving to `POST`/`PATCH /entry-templates`, rename and delete from the menu, and expression entry beside the date picker. These are roadmap §6 `EntryTemplateAuthoringDashboard`. "New template" keeps its placeholder handler.
- Any call to `POST …/entry-templates/:templateId/entries` from the dashboard (brief rule 11: the dashboard only pre-fills).
- Any API, core, MCP or migration change, including the list or prefill shapes.
- A dedicated template banner, a `?template=` deep link, a prefill cache, or a lazy list fetch on menu open (VETO Audit 3–6).
- The Media Library usage view (#1108/#1109) and its template counts.
- Template icons, descriptions, ordering or search in the menu (brief §5).
- The legacy `src/pages/entry-editor.tsx` (being removed).
- Seed Builder "seed templates": not touched.
