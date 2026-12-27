# Docs overhaul

### Pre-Computation Analysis
- Content: 72 hand-written pages, about 118,000 words. `docs/api` is generated, `docs/Sprints` is an archive: both untouched.
- Affected outside `docs/`: `scripts/docs-fact-check.mjs` (new checks), `e2e/` (screenshot run), root `package.json` (fonts, script). No runtime package.
- Existing checks to respect: `docs-fact-check.mjs` compares the CLI command list with `docs/build/cli-workflows.md`, the MCP tools with `docs/reference/mcp-server.md`, sidebar links, SDK imports and legacy key names.

### VETO Audit
No code in `packages/core`, `apps/api` or `apps/dashboard` changes, so no D1 access and no cross-slice import can be introduced.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================
See `stages/00_ideation/output/feature_brief.md`. The theme, the components and the screenshot names come first because every page depends on them.

==========================================================================
SECTION 2 — CURRENT STATE
==========================================================================
- `docs/.vitepress/theme/custom.css`: 829 lines, 203 `!important`, coral used for links, active items and inline code.
- `docs/public/images`: 17 PNG of the old interface, 22 diagrams with raw gradients.
- Two pages contain `mermaid` blocks, which the site shows as source code.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================
Theme, components, home page, screenshot run, checks, and the page map below. `new` marks added pages.

| Area | Pages |
|---|---|
| start | `index`, `first-project` (tutorial), `mcp`, `frameworks/*` (8) |
| build, content model | `index`, `schema-modeling`, `choosing-field-structure`, `schema-manifest`, `field-policies` |
| build, extend | `business-rules`, `entry-templates`, `custom-widgets`, `create-automations` new, `verify-webhooks` new, `add-forms` new, `add-search` new, `localize-content` new, `serve-media` new |
| build, operate | `deploy` new, `upgrade` new, `backup-and-restore` new, `configure-email` new, `troubleshoot` new |
| build, tooling | `cli-workflows`, `local-agent` |
| manage, daily work | `index`, `content-editor`, `views-and-filters` new, `drafts` new, `media-library` new, `import-and-export` new, `use-templates` new, `trash` new, `home-dashboard` new, `account` new |
| manage, administration | `content-types` new, `automations` new, `roles-permissions`, `two-factor-authentication`, `site-settings` new, `data-handling`, `environments` |
| reference, API | `index`, `error-model`, `public-api`, `internal-content`, `drafts-and-trash-api` new, `import-export-api` new, `views-and-notifications-api` new, `account-api` new, `oauth-api` new, `auth-endpoints`, `rbac-api`, `media-engine`, `seed-builder`, `automations-api`, `dashboard-layout`, `widget-api` |
| reference, packages and configuration | `configuration` new, `app-config` new, `client-sdk`, `forms-react` new, `search-client` new, `widget-sdk` new, `mcp-server`, `security-stack`, `threat-map`, `architecture` |
| features (explanation) | the 19 existing pages |
| resources | `index`, `architecture`, `development`, `community-assets`, `/testing`, `/build/vertical-slice-architecture`, `/features/dashboard-builder`, `/features/layout-builder` as the contributor group |

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================
**Page rules.** Frontmatter `title`, `description`, `type`. Structure by type as in `copywriteSkill/structure.md`. No `---` rules between sections, at most two callouts, no emoji.

**Components available in Markdown.**
- `<Shot name="media-library" alt="..." caption="..." />`: a screenshot in both themes. `caption` is optional.
- `<Flow :steps="[{ title: '...', detail: '...' }]" />`: a left-to-right sequence drawn with the theme tokens. Only when an order of parts is hard to follow in text.
- `<PackageManagerTabs command="@beechcms/client" />`: install command.
- `<LlmPromptNode framework="React" />`: prompt for AI assistants, framework guides only.
The old SVG diagrams, `mermaid` blocks and PNG files are not used any more.

**Screenshot names.** `setup`, `login`, `home`, `home-builder`, `sidebar`, `content-table`, `content-kanban`, `content-gallery`, `content-filters`, `conditional-colors`, `view-settings`, `bulk-edit`, `row-menu`, `entry-editor`, `entry-richtext`, `referenced-by`, `drafts-hub`, `draft-compare`, `template-menu`, `template-editor`, `trash`, `media-library`, `media-details`, `media-picker`, `import-wizard`, `export-dialog`, `command-palette`, `automations-panel`, `automation-editor`, `content-types`, `content-type-new`, `content-type-fields`, `users`, `roles`, `invitations`, `account-profile`, `two-factor`, `sessions`, `appearance`, `site-settings`, `storage`, `connected-apps`, `notifications`.

**One home for each fact.** Environment variables: `reference/configuration`. Permissions: `manage/roles-permissions`. Error envelope and shared problem types: `reference/error-model`; endpoint-specific errors beside the endpoint. CLI flags: `build/cli-workflows`. Query builder: `reference/client-sdk`. Webhook signature API: `reference/client-sdk`. Field types and policies: `build/schema-modeling` and `build/field-policies`. Other pages link there.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================
- `node scripts/docs-fact-check.mjs`
- `pnpm exec vitepress build docs`
- `pnpm docs:shots` (needs the built Dashboard and Chromium)
- Visual check of the home page and one page per type, light and dark, desktop and mobile.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================
- [ ] Every page in the map exists, has a `type`, and is in the sidebar.
- [ ] Every verified error of the audit is fixed.
- [ ] No page uses an old PNG, an old SVG diagram or a `mermaid` block.
- [ ] Every `<Shot>` name has a light and a dark image that was looked at.
- [ ] The theme tokens equal the design system manifest, and the check enforces it.
- [ ] Every URL that existed before still resolves.
- [ ] The fact check and the site build pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================
Product code, the scaffold template, `docs/api`, `docs/Sprints`, translations, and any change to existing URLs.
