# Sprint: Rich Text Image Alt (#1187)

Input: issue #1187 and the decisions taken with it. An alt text field when an image is inserted, an action to edit it later, a "decorative" option rendered as `alt=""`, and a renderer that tells an intended empty text from a missing one. Labels in the five Dashboard languages.

### Pre-Computation Analysis

- **God nodes:** none. `graphify affected render.ts` reports `packages/client/src/richtext/{index,plain-text}.ts` and `richtext.test.ts`.
- **Boundaries:** `packages/client` (renderer), `packages/core` (its renderer, kept at parity by architecture §7), `apps/dashboard` (`components/ui/minimal-tiptap`). `apps/api` is not touched: the sanitizer allowlists node types, not attributes, so a new boolean attribute passes.
- **Impact, stored content:** `image-view-block.tsx` `handleImageLoad` writes the `alt` of the DOM element back into the node, which turns a missing text into `""` as soon as the image loads. Stored documents are therefore full of `alt: ""` that nobody chose, and `""` cannot mean "decorative". The plan adds an explicit attribute and stops that write.
- **Existing tests:** none asserts the current output for an empty `alt`.

### VETO Audit

No D1 query and no schema migration: the document is JSON in an existing column. No cross-slice import: the editor is a shared UI component. No new dependency.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================
The renderers already print an `alt` when there is one. What is missing is the way to write it and a stored value that says "decorative". The attribute is the contract between editor and renderers, so both change together.

==========================================================================
SECTION 2 — CURRENT STATE
==========================================================================
- `apps/dashboard/src/components/ui/minimal-tiptap/components/image/image-edit-block.tsx` inserts a link or files with `src` alone. Its labels are English literals.
- `.../extensions/image/components/image-actions.tsx` lists view, download and copy, with English literals.
- `.../extensions/image/image.ts` declares `alt` with default `null`. `setImages` accepts `alt`.
- `packages/client/src/richtext/render.ts` leaves `alt` out when it is empty. `packages/core/src/content/richtext/richtext-render.ts` uses the stock TipTap image, which prints `alt=""` for any empty string.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================
- `minimal-tiptap/components/image/alt-text-fields.tsx` (new), `image-edit-block.tsx`
- `minimal-tiptap/extensions/image/components/alt-text-dialog.tsx` (new), `image-actions.tsx`, `image-view-block.tsx`
- `minimal-tiptap/extensions/image/image.ts`
- `packages/client/src/richtext/render.ts`, `packages/core/src/content/richtext/richtext-render.ts`
- `apps/dashboard/src/locales/{en,it,de,es,fr}.json`
- Tests: `richtext.test.ts`, `richtext-render.test.ts`, `image-edit-block.test.tsx` (new), `image-alt.test.tsx` (new)
- `docs/build/seo-and-images.md`, `docs/manage/seo-and-alt-text.md`, `docs/features/richtext-editor.md`, `CHANGELOG.md`

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1: the attribute

Image node attribute `decorative: boolean`, default `false`. In HTML (copy and paste inside the editor) it is `data-decorative="true"`. A pasted `alt=""` alone does not set it.

| Stored | Meaning | Rendered |
| --- | --- | --- |
| `decorative: true` | Decorative | `alt=""`, whatever `alt` holds |
| `alt: "text"` | Described | `alt="text"` |
| `alt` null, absent or `""` | Missing | no `alt` attribute |

Both renderers follow this table.

### Task 2: insert

The dialog keeps its two sources, link and files. Choosing one leads to a second step in the same dialog that lists the chosen images, each with its own fields, because several files can be picked at once and one text cannot describe them all. The text is optional: the editor informs, it does not block. "Back" returns to the sources.

### Task 3: edit

`ImageActions` gets `onEditAlt`, present only while the editor is editable. It opens a dialog with the same fields and a Save button. `handleImageLoad` stops writing `alt` and `title`.

### Task 4: fields

```ts
export interface AltText { alt: string; decorative: boolean }
export interface AltTextFieldsProps { value: AltText; onChange: (value: AltText) => void }
```

`Input` with label and hint, and a `Checkbox` with label and hint. While decorative is on, the input is disabled and keeps its text, so that switching off restores it. What is stored is normalised: decorative gives `{ alt: "", decorative: true }`, a blank text gives `{ alt: null, decorative: false }`.

Design system: `Field`, `FieldLabel`, `FieldDescription`, one default `Button` in each dialog, `outline` for the rest.

### Tests

- `packages/client/src/richtext/richtext.test.ts` and `packages/core/src/content/richtext/richtext-render.test.ts` (unit): the three rows of the Task 1 table.
- `image-edit-block.test.tsx` (unit): inserts a link with its text; inserts two files, each with its own text; inserts a decorative image; "Back" inserts nothing.
- `image-alt.test.tsx` (unit, real editor): loading an image leaves a missing text missing; the action stores a new text; the action is absent in a read-only editor.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================
- `pnpm --filter @beechcms/client exec vitest run src/richtext`
- `pnpm --filter @beechcms/core exec vitest run src/content/richtext`
- `pnpm --filter @beechcms/dashboard exec vitest run src/components/ui/minimal-tiptap src/features/richtext-editor src/locales`
- `pnpm --filter @beechcms/dashboard type-check`
- `node scripts/check-design-tokens.mjs --format agent <changed files>`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================
- [x] An image can be described at insertion and later
- [x] A decorative image renders `alt=""`, a missing text renders no `alt`
- [x] Documents saved before this change are not read as decorative
- [x] No English literal is left in the image dialog and menu

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================
- Requiring the text, or checking it when an entry is published
- Alt text stored with the file in the Media library
- Captions, titles and the rest of the editor's untranslated labels
