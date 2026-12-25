# Verdict
REWORK_CODE

The product code passed every check below. The only blocking finding is a MUST rule on test naming: the fix is renaming or moving `describe` blocks, with no change to product code.

# Findings

## Blocking

1. `_config/testing_conventions.md` Rule 1.4 (MUST): a unit `describe()` names the exported symbol, not a scenario.
   - `apps/dashboard/src/features/seed-builder/test/unit/field-presets.test.ts:75`: `describe("preset rules")` should name `buildFieldPreset`.
   - `apps/dashboard/src/features/seed-builder/test/unit/seed-templates.test.ts:94`: `describe("ready-made groups in templates")` should name `buildTemplate`.
   - `apps/dashboard/src/features/content-gallery/test/unit/resolve-card-fields.test.ts`: the case "offers the cover group as the Media slot of the default card" tests `defaultCardConfig` but sits under `describe("resolveCardFields with a cover group")`. Give it its own `describe("defaultCardConfig …")`.

## Non-blocking

1. `apps/dashboard/src/features/content-kanban/utils/kanban-card-display.ts:73-76`: on a Kanban card with no card layout, any string value containing `/` wins over the cover group. A new Article with author "AC/DC" would get a broken thumbnail instead of its cover (with `cover` as a top-level `file` it came first in data order and won). The code does what plan Task 3 says. Found by reading the code, not reproduced.
2. `docs/build/choosing-field-structure.md:52`: the SEO group sits in the SEO tab only when its alias is `seo` or `seo_*`. Line 22 invites typing a name first, which derives another alias and leaves the group in the Data tab.
3. Observed at runtime, not investigated, in code this sprint does not touch: choosing "Fatto" under the Kanban view's "Raggruppa per colonna" did not group the board. I set the axis through the views API instead.

# Verification Evidence

Commands, run from the root:

| Command | Result |
| :--- | :--- |
| `pnpm --filter @beechcms/core build`, `pnpm type-check` | pass, 21/21 tasks |
| `pnpm lint` | pass, 20/20 tasks |
| `check-design-tokens.mjs --format agent` on each changed or new dashboard `.tsx` | exit 0, no output |
| `pnpm --filter @beechcms/core test` | 90 files, 1730 tests passed |
| `pnpm --filter @beechcms/dashboard test` | 310 files, 2781 tests passed |
| `pnpm --filter @beechcms/api test` | 2886 and 1049 tests passed |
| `pnpm docs:check` | pass |
| `test-coverage-diff.mjs --base origin/devs` (temporary `GIT_INDEX_FILE` including untracked files) | pass, 67 changed files; 4 `apps/api` files of earlier sprints NOT MEASURED (workerd tier), not checked by hand |
| `turbo run build --filter=@beechcms/dashboard` | pass (cache hit) |
| `pnpm --filter @beechcms/e2e type-check` | pass |
| `playwright test group-templates` | 2/2 passed |
| `playwright test bulk-transfer -g "CSV export is disabled\|format choice mirrors"` | 3/3 passed |

e2e ran with the installed Chrome through a temporary config in `e2e/`, deleted afterwards together with `.wrangler-e2e`, `.auth` and `test-results`.

Runtime, on a temporary API (port 8897, temporary D1, dead R2/SMTP/webhook endpoints) and dashboard (port 5897), both stopped and their data deleted:

- Created a content type from the Article template plus the SEO group (Italian UI); edited it, added the Button group and saved. Stored definition: `cover` group (image and alt required, caption, credits), `seo`, `cta`.
- New entry: cover group alone at the top of the Data tab, SEO group in the SEO tab. Saving an image without alt text was refused with the error under `cover.alt`.
- Gallery showed the cover group's URL on the cards. Kanban showed it without a card layout.
- Card layout dialog: the group was offered in Media and absent from the metadata toggles. Saved; the server stored `media: {branchId: "br_02"}` and the cards drew the image slot (fallback icon, because the test host does not resolve).

Invariants and conformance: the exported signatures, preset table, aliases and rules of Task 1–3 match the plan; no `apps/api` source change, migration, new cross-slice import or out-of-scope work in the sprint's diff. `isImageMediaBranch` and `isCardEligibleBranch` are unchanged. Core tests use a local copy of canonical `posts` instead of the import the plan names; core cannot depend on `@beechcms/testing`, and other core suites do the same.

Unrelated working-tree changes: the planning edit to `ROADMAP.md`; `pnpm-lock.yaml` was rewritten by pnpm commands and restored.

Not verified: the German, Spanish and French wording; the documentation site rendering in a browser.

# Sprint Documentation

GroupTemplatesAndGuide (sprint 6 of 6, `group` series). The seed builder offers ready-made `image`, `seo` and `cta` groups on new and existing content types; the Article template's `cover` is the same `image` group.
A group holding a single image file works as a cover in the gallery, Kanban, the card's Media slot and the default editor layout; a group aliased `seo`/`seo_*` goes to the SEO tab. The rule lives in `@beechcms/core` (`seed-layout.ts`).
Added the guide `docs/build/choosing-field-structure.md`. No migration and no API source change.
Deviation: preset locale keys are `seedBuilder.presets.<id>.<alias>Label` (the planned layout exceeded the 5-level key limit).
Known limits: "used by" and protected deletion for files in groups wait for the media branches; a group cannot be a relation avatar; `@beechcms/forms-react` does not render groups.
