# Verdict

REWORK_CODE

The product code passed every check, including the runtime ones. The only blocking finding is a test-fixture rule (`MUST`) that the stage contract ranks as blocking.

# Findings

## Blocking

1. **Hand-rolled fixtures where the canonical set already has the shape** (`_config/testing_conventions.md` Rule 3.5, MUST; the plan's Task 9 "Fixture comune").
   - `apps/dashboard/src/features/shared/hooks/use-locale-config.test.tsx:33-41`: `SUB_LOCALIZED_SEED` retypes the canonical `posts.cover` group (same ids `br_12` / `br_12b`, same alias `alt`).
   - `apps/dashboard/src/test/cross-slice/content-list-localization.test.tsx:98-105`: the `loc_albums` seed invents `cover` and `gallery` with an invented sub-field id `br_alt`.
   - Expected: derive both from `CANONICAL_SEEDS` (`posts.cover`, `posts.gallery`) with `localized: true` added to `alt` in a local copy, as `sub-field-localization.test.tsx` and `localized-composites.test.ts` already do. The assertions do not need to change.

## Non-blocking

1. `stages/01_sprint_planning/output/backlog/ROADMAP.md` is modified in the working tree. It is a planning-stage edit, not the executor's work.

# Verification Evidence

## Commands (run by the reviewer on the working tree)

| Command | Result |
|---|---|
| `pnpm build` | exit 0 |
| `pnpm type-check` | exit 0 |
| `pnpm --filter @beechcms/dashboard test` | exit 0, 2748 tests passed |
| `pnpm lint` | exit 0 (19 of 20 tasks from turbo cache) |
| `pnpm lint:tests` | exit 0 |
| `node scripts/check-design-tokens.mjs --format agent <changed non-test .tsx, untracked included>` | exit 0 |
| `node scripts/test-coverage-diff.mjs --base origin/devs` (temporary `GIT_INDEX_FILE`, untracked files under `apps/` added with `-N`) | exit 0, all 57 changed files meet the threshold; 4 `apps/api` files from earlier sprints are NOT MEASURED (workerd tier) |
| `pnpm docs:check` | exit 0 |

`pnpm-lock.yaml` gained only the tw-animate-css `deprecated:` line and was restored. The real git index was not touched.

## Runtime

Own `wrangler dev` on port 18789 with a temporary config, `.dev.vars` and persist directory in the session scratchpad, migrations applied there, serving the freshly built dashboard. The user's stack, database and `.dev.vars` were not used. Seed with a `group` (`alt` text and `caption` rich text, `credit`) and a `repeater` (`alt`, `credit`), content languages `it` (default) and `en`.

- Seed builder: `localized` switched on for text and rich text sub-fields of the group and a text sub-field of the repeater, and was saved (confirmed by `GET /api/seeds/articles`). Setting the group to Restricted-tier "Riservato" disabled the switches, removed `localized` and showed the container reason.
- Switcher shown although no top-level field is localized. Badges, missing note and "Copy from default" work in group and rows, including on the rich text editor.
- Create sent `cover.alt: {it, en}`, the caption in both languages and each row with its `_id`.
- Table shows the Italian alt ("Albero") as the group summary.
- Live edit in English after dragging row 2 above row 1 sent exactly `cover: {alt: {en: "Tree 2"}, credit}` and rows `[{_id, alt: {en: null}, credit}, {_id, credit}]`. The stored entry kept both Italian texts and the new order.
- Draft: the editor showed the draft's English alt; "Salva bozza" sent only `alt: {en: "Draft oak"}` for the group and no `alt` in unchanged rows. The stored draft kept Italian.
- With one content language: no switcher, badges or notes, and the Italian values are shown.

## Code and test review

Read the full source diff, the new source files and the test diffs. No correctness, VSA or Botanical invariant violation found: no file in `packages/` or `apps/api` changed, `components/fields` imports nothing from `features/`, no re-export from `localized-form.ts`, no new dependency. Building blocks match the plan.

## Not verified

- At runtime: file sub-fields and uploads (no R2 on the temporary instance), localized `json` sub-fields, kanban, trash, bulk edit, template mode, a server 400 on a sub-field translation, the warning when localization is switched off, saving with one content language. Upload timing, bulk edit and error folding are covered by the suite; I did not check trash or a localized `json` editor in a browser.
- `localized-options-form.test.tsx` and part of the moved `localized-value.test.ts` were read only in part.

# Sprint Documentation

SubfieldLocalizationDashboard: the Seed Builder can set `localized` on `text`, `richtext` and `json` sub-fields of a `plain` group or repeater, and the Entry Editor edits them one content language at a time with the same badge, missing-translation note and "Copy from default" as top-level fields.
Saves send only the languages that differ from the values the editor opened with; repeater rows pair by `_id`. The per-language logic moved to `lib/localized-value.ts`; the composite patch is in `features/entry-editor/lib/localized-composites.ts`.
Tables and summaries show the default language. Dashboard and docs only; core, API and D1 unchanged.
Known limitations: rows, order and files are shared across languages; a draft row removed by a colleague while being edited is recreated with only the changed languages.
