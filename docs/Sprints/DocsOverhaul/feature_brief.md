# 1. Feature Definition and Core Value
The public documentation (https://fdemusso.github.io/BeechCMS/) describes a product that has moved on. An audit of the 72 hand-written pages against 0.13.2 found pages that describe screens that do not exist (scheduled publishing, analytics charts), defaults stated the wrong way round, commands that only work in the monorepo, and no page at all for the media library, import and export, saved views, upgrades, or backup. All screenshots predate the redesign, and the site theme breaks most rules of the design system.

The overhaul makes the site true for 0.13.2, organised by what the reader wants to do, and visually part of the same product as the Dashboard.

# 2. Domain Boundaries and Business Rules
- `_config/copywriteSkill/` governs every page: one Diátaxis type per page, its glossary, its anti-patterns. `humanizer.md` runs last, on prose only.
- A claim enters a page only after it was read in the code or executed.
- Existing URLs stay valid. Mixed pages are divided by adding pages, never by moving or deleting a URL.
- The default reader has a project created with `npx @beechcms/cms`. Monorepo commands appear only in contributor pages.
- The site theme takes its values from the token manifest in `_config/design_system.html`; a check fails when they differ.
- Screenshots are produced by a script against a throwaway database, in light and dark theme, cropped to the element they explain.
- Product code is not changed. Defects found on the way are reported to the maintainer.
- A weakness in a published version is not described in a page, a plan or a commit.

# 3. Primary Requirements (User Stories)
* AS A developer new to BeechCMS I WANT one tutorial that ends with a deployed project SO THAT I can judge the product without guessing missing steps
* AS A developer I WANT task pages and exact references SO THAT I can copy working code and look up any option
* AS AN editor I WANT pages that use the words and screens I see in the Dashboard SO THAT I can work without asking a developer
* AS AN operator I WANT pages for deployment, configuration, upgrade, backup and restore SO THAT I can run a project safely
* AS A maintainer I WANT repeatable screenshots and automatic checks SO THAT the site does not drift again

# 4. Secondary Requirements and Logical Constraints
- In 0.13.2 a scaffolded project has only the HTTP handler: no `scheduled` and no `queue` handler. Pages that mention cron automations, background import or semantic indexing must state that limit.
- `/analytics` and `/scheduled` are placeholders in the Dashboard. No page describes them as working.
- No command applies migrations to the remote database. The deploy and upgrade pages give the explicit `wrangler d1 migrations apply` step.

# 5. Out of Scope (Discarded during sparring)
- Translating the site.
- Changing product behaviour, including the scaffold template.
- The TypeDoc output in `docs/api/` and the archive in `docs/Sprints/`.
- Moving or deleting existing URLs.
