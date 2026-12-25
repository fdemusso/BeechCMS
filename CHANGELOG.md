# Changelog

## Unreleased

### Added

- Export dialog: it now applies the view's search and filters, can neutralize spreadsheet formulas and explains the row limit (#1033).
- Import: preview of the first rows with the columns that will be ignored, a progress bar against the file's row count and a downloadable error report. Needs migration `0057_import_jobs_total_rows.sql` (#1033).
- Drafts: side-by-side comparison of a pending draft with the current version, a pending / never-published badge and an explained publish conflict. `DraftSummary` gains the required `hasPendingChanges`, which custom content repositories must return (#1033).
- Bulk edit: field and value in one step, and a confirmation that states the new value, the entry names and when a field is emptied (#1033).
- Filters on the number and table dashboard widgets: compare a field with a value, with a day relative to today (`{{today+7}}`) or with another field of the entry. Available in the builder, in the layout API and in the `useWidgetAggregate`, `useWidgetGrowth` and `useWidgetList` hooks. See [Filters](/reference/widget-api#filters) (#973).
- A catalog of the built-in dashboard widgets with their options (JSON Schema) and an example: `GET /api/dashboard-layout/widgets`, `beech.layout.widgets()` for scripts. `beech_search` also says which operations need `{ ifMatch }` (#973).
- Agents can list, create, edit, delete and use entry templates through MCP (#1105). As for other content writes there is no dedicated tool: `beech_search` finds the `entrytemplates.*` operations and a `beech run` script calls them. The `beechcms-mcp` and `beechcms-scripts` agent skills describe entry templates, field aliases, date expressions and creating an entry with overrides. Run `beech agent setup --force` to refresh the skill in an existing project.
- Client SDK: `.latest(n)` on the fluent builder, and `.listAll()`, which reads every page past the 100-entry limit of one request.
- A **Media library** page: folders, search, an **All files** view, an **Unused** filter, upload, rename, move and delete. The details of a file list where it is used: entries (also drafts and trash, and files inside `group` and `repeater` fields), entry templates and avatars.
- `file` fields offer **Choose from library**, also inside a group or a repeater row.
- Five global media permissions: `media:read`, `media:upload`, `media:organize`, `media:delete` and `media:delete_any`. The migration gives each role the ones that match what it could already do. See [Roles and permissions](/manage/roles-permissions).
- The `/api/media-library` routes for folders, files, usage and deletion, described in the [Media Engine reference](/reference/media-engine).

### Changed

- `filters` of `GET /api/widget/list/:seed` has a new shape (`compare` in place of `value`), and `/aggregate` and `/growth` take it too. The operators `=`, `!=`, `neq`, `like`, `>` and `<` are gone, and an unknown operator or field answers `400` instead of being ignored (#973).
- Saving a dashboard layout refuses a built-in widget with wrong options (an unknown option or widget type, a missing value, a field the content type does not have) with `422` and one `errors` item for each. A custom widget is saved with a warning. A stored invalid widget shows an error in its place on the dashboard, instead of being drawn with its default options, and the builder cannot save until it is fixed or removed (#973).
- The **Create New** sidebar entry and its placeholder page (`/content/create-new`) are removed. To create content use the **New** button of a list, BeechPal's **New content** (`Alt+N`) or a draft. The **Nuovo Contenuto** quick action now opens BeechPal.
- Client SDK: with a typed registry, `.where()` no longer compiles with a field name that is neither a key of the row nor a system column. The server ignored such a condition, so the query was not filtered by it.
- Deleting a file that is still in use asks for confirmation. `DELETE /api/upload/:key` has no confirmation and answers `409 media_file_in_use`.
- `GET /stats/media-library` and `GET /stats/unused-media` are removed: use `GET /api/media-library/files`, with `unused=true` for the files nothing uses.

- Ready-made groups in the seed builder: **Image with alt text**, **SEO** and **Button**, when creating or editing a content type.
- The `cover` of the **Article** template is now a group (image, alt text, caption, credits) instead of a single file. Content types that already exist are not changed.
- A group that holds an image works as a cover: in the gallery, in Kanban cards, in the card's Media slot and at the top of the default editor layout. A group aliased `seo` or `seo_*` goes to the SEO tab of that layout.
- A guide, [Choosing a Field Structure](https://github.com/fdemusso/BeechCMS/blob/devs/docs/build/choosing-field-structure.md).
- `text`, `richtext` and `json` sub-fields of a `group` or `repeater` can be `localized`. Writes merge them per language, pairing repeater rows by `_id`, required checks use the default language on the merged value, and the Public API flattens them to the requested language. A write without `_id` that would drop translations answers `400`; bulk edit and `edit_field` refuse these fields.
- The dashboard handles localized sub-fields: the seed builder has the **Localized** switch on the sub-fields of a group or repeater, the Entry Editor edits them one language at a time with the same badge, missing-translation note and **Copy from default** as top-level fields, and a save sends only the languages that changed.
- A `group` field type: one object of named sub-fields (for example an image with its alt text), stored as JSON and read back as an object, or `null` when absent. `defineField.group` declares it in code.
- `file` sub-fields in `group` and `repeater` fields, with the same `accept` and `maxSize` rules as a top-level file. Their media is removed from storage when an entry or a seed is purged.
- Every `repeater` row has an `_id` that follows it when rows are edited, moved or added. The server generates it, clients send it back to keep a row's identity, and rows saved earlier get one from their position without a migration. Reads of a `repeater` field now have this extra key in each row.
- The seed builder creates `group` fields and `file` sub-fields. The Entry Editor shows a group as one block of labelled sub-fields with the required sign and each error at its sub-field, and uploads files inside groups and repeater rows. The table summarises a group with the thumbnail and the first text, and an entry template can hold a group.

### Security

- The VirusTotal check no longer uploads anything (#1113). A public form attachment that VirusTotal did not know was sent in full, with its filename, and reported `clean`. Now only the SHA-256 hash is looked up, and such a file is `unknown`, a new `AntivirusStatus` value that custom code switching on the status must handle. An attachment that is `unknown`, or whose lookup fails, raises an **Attachment not verified** warning. Files uploaded by earlier releases stay at VirusTotal. See [Malware check](/features/forms#malware-check).
- Creating the first administrator requires an operator secret outside `ENV=development`: whoever sent the first `POST /auth/setup` to a fresh deployment became Super Admin (#1112). The request must carry `SETUP_TOKEN` in the `X-Setup-Token` header; without the secret, setup is closed with `503 setup-token-not-configured`. `beech setup:cloudflare` and `beech deploy` issue the token, and the setup wizard reads it from the URL fragment or asks for it.
- Password sign-in has a durable limit of 10 checks per account per 15 minutes, stored in D1 and shared by every Worker instance. The per-account limit was an in-memory bucket per isolate, so guesses spread over many IPs and isolates got a multiple of the documented budget (#1115). The 11th check answers `429` with `Retry-After`, even with the right password. Unknown addresses are counted the same way, so the `429` does not reveal which accounts exist. Password re-checks in `/api/settings` share the same limit. A correct password or a completed password reset clears it: see [Password attempt window](/reference/security-stack#password-attempt-window).

### Fixed

- The number widget no longer shows a "+100%" change when its period is "All time", which has no earlier period, and its settings show the period it really uses when none was chosen (#973).
- In Italian, the "is empty" and "is not empty" conditions of the list filters were worded confusingly: they now read "È vuoto" and "Non è vuoto" (#973).
- The releases of the demo data are dated a few weeks before the installation instead of December 1969.
- A date box no longer moves a stored day back by one west of Greenwich (#973).
- The columns of a dashboard table are picked from a list, in place of a text box that expected field aliases. **Group by** and **Order by** also offer the system columns, such as the creation date (#973).
- A dashboard chart set to minimum, maximum, count where or percentage showed a count. A chart now offers only count, sum and average (#973).
- In the view settings menu, **Filter**, **Sort** and **Visible columns**, and in the Kanban view also **Group by column** and the card size, can be chosen from the keyboard. They were plain buttons inside the menu, which its arrow keys and Enter skipped, so the choice was never applied.
- A group's summary in the content table is no longer cut at 20 characters when there is room for more.
- A sub-field added from the seed builder no longer makes saving the seed fail.
- A file that stops being public (its entry is unpublished or trashed, or its field stops being public) or is deleted is purged from the Cloudflare CDN cache, instead of staying served for up to a year (`max-age=31536000`) (#1133). Set `CF_ZONE_ID` and `CF_API_TOKEN` (Cache Purge only) to enable it: the original and its preset variants are purged by prefix, in batches of 30, queued in D1 and retried on rate limits or failures. See [Who can read a file](/features/media-engine#who-can-read-a-file).

### Upgrade

1. Apply migrations `0052_password_attempts`, `0053_media_public_references`, `0054_media_purge_pending`, `0055_media_permissions` and `0056_media_library_folders`. Locally, run `npm run db:migrate:local` (or `pnpm beech db:migrate` in the monorepo). Remotely, run `npx wrangler d1 migrations apply <your-db> --remote`.

## 0.12.1 — 2026-12-07

A maintenance release: refreshed dependencies and a docs fix, with no new features, no API changes and no migrations. It ships `@beechcms/dashboard` and `@beechcms/cms` 0.12.1 with the new dependencies built in. `@beechcms/api` 0.12.1 carries no code change and is versioned to stay in step with them. `core`, `client`, `cli`, `mcp`, `forms-react` and `widget-sdk` stay at 0.12.0.

### Changed

- **First-run setup needs `SETUP_TOKEN` (#1112).** Installations that already have an account need nothing. A deployment whose setup is still pending, and any new or wiped database outside `ENV=development` (also a staging one, or one provisioned by a script calling `POST /auth/setup`), must set the secret: run `npx beech deploy` in a terminal, or `npx wrangler secret put SETUP_TOKEN` (with `--env production` if you deploy that environment) and send the same value in `X-Setup-Token`. Update `@beechcms/api` and `@beechcms/cli` together.
- The dashboard bundle takes the routine dependency updates: React Router 7.18.7 (the advisories against React Router below 7.18.5 no longer apply), Tiptap 3.35, Radix UI 1.8.2, i18next 26.7, Recharts 3.11 and `reicon-react` 1.2.7 (#1101).
- `reicon-react` 1.2.7 formats each icon's SVG markup over several lines. Nothing changes on screen, but the `textContent` of an element that holds an icon now starts with whitespace, so eight dashboard tests compare it trimmed.

### Fixed

- The docs deploy failed its CLI check because `pnpm beech test:perf` was missing from [CLI workflows](/build/cli-workflows). It is documented now (#1100).

### Internal

- The pnpm overrides require the patched versions of `cross-spawn`, `nanoid`, `ws`, `react-router` and `minimatch`, so `pnpm audit` reports nothing for the workspace. Most of them reach only development tooling (ESLint, VitePress, the test runner), not the published packages (#1100).
- The routine group is a lockfile-only update: no version range in any `package.json` changed.

## Two-factor authentication — 2026-12-05

An optional TOTP second factor for dashboard sign-in, password reset and account security. It ships with `core`, `api`, `cli`, `client`, `cms` and the dashboard, together with the fixes below: see [Two-Factor Authentication](/manage/two-factor-authentication).

### Highlights

- Authenticator-app setup with a QR code drawn in the browser.
- A code step at sign-in.
- Reset by email requires the code.
- The 5-minute confirmation.
- Turning off always needs the password and a code.
- Other sessions are signed out on activate, disable and password change.
- Security events in the activity log: see [Security events](/manage/two-factor-authentication#security-events).
- A per-project `MFA_ENCRYPTION_KEY` generated automatically.
- The lost-authenticator procedure: see [Lost authenticator](/manage/two-factor-authentication#lost-authenticator).

### Added

- `@beechcms/mcp` 2.2.0 teaches the agent about business rules (#972). The new read-only tool `beech_automations` returns the automation rule schema (triggers, `WhenNode` conditions, action shapes, interpolated fields and limits) and, given a `seed`, lists the automations of that seed. Writing stays on `beech.automations.*` scripts behind the existing approval policy. `beech_search` now adds partial matches after the exact ones and finds the new [Business Rules, Hooks & Automations](/build/business-rules) page for queries such as "validation rule" or "custom endpoint". The agent skill and the generated agent templates say when to use hooks, automations or scripts, and state the limits: `after*` hooks cannot roll back, and `mutateField` and `runBatch` skip document hooks. Two tasks join the eval suite, which now has ten.
- `npx beech hooks init [--force]` scaffolds a typed `hooks.ts` and wires it into an unmodified starter `worker.ts`. A customized `hooks.ts` is kept unless you pass `--force`, a customized `worker.ts` is never overwritten, and the command prints the import to add by hand instead: see [CLI workflows](/build/cli-workflows).

### Breaking

- Public reads send `Cache-Control: public, max-age=0, must-revalidate` and an `ETag`, instead of `public, max-age=60`, and answer `304` to a matching `If-None-Match`. A change is visible on the next read, so a client or CDN that relied on the 60-second window now revalidates on every use. Set `PUBLIC_READ_MAX_AGE` to keep a window: see [Response headers and caching](/reference/public-api#response-headers-and-caching) (#1050).
- `PUT /api/settings/password` answers `403 invalid-credentials` for a wrong current password (was `401`), and now keeps the current session while signing out the others.
- Dashboard access tokens carry `sid`, and account-security routes answer `403 session-required` to tokens without it (OAuth, agent intents, and tokens issued before the upgrade), so signed-in users sign in again once.
- `POST /auth/login` can answer `200 { mfaRequired, challenge, expiresIn }` instead of a session, so a custom client must handle it: see [`POST /auth/login`](/reference/auth-endpoints#post-auth-login).
- Webhook deliveries are signed over `${timestamp}.${rawBody}` and the `X-BeechCMS-Signature` header is now `t=<unix_sec>,v1=<hex>` (#1005). `verifyBeechWebhookSignature` in `@beechcms/client` rejects events outside a tolerance window (300 seconds by default), so a captured delivery can no longer be replayed. A receiver that checks an HMAC of the body alone must switch to the client helper or sign `timestamp.body` itself: see [Webhooks](/features/webhooks).
- `@beechcms/client` results are flat (#1002), like Supabase: `.list()` resolves `{ data: Row[], meta, error }` and `.first()`, `.create()` and `.update()` resolve `{ data: Row, error }`. Replace `result.data.data` with `result.data` and `result.data.meta` with `result.meta`; `meta.seed` is gone from single reads and writes. `.first()` with no match now resolves `data: null` and `error: null` instead of a `404` problem: call the new `.firstOrError()` to keep the `404`. The types are `BeechListResult<T>` for `.list()` and `BeechResult<T>` for the rest; `Listable<T>` and `Single<T>` describe the HTTP body only. The HTTP API did not change: see [Result Shape](/reference/client-sdk#result-shape).

### Deprecated

- `@beechcms/client`: `createBeechClient` in `/browser` and `/server`, `BrowserContentResource` and `ServerContentResource` are deprecated and will be removed in the next breaking release (#1004). The alias meant a read-only client in one entrypoint and a read-and-write client in the other, and the two types were never used by either client. Use `createBeechBrowserClient` or `createBeechServerClient`: see [Client SDK](/reference/client-sdk).

### Upgrading

1. Apply migrations `0047_user_mfa`, `0048_user_mfa_attempts`, `0049_refresh_token_confirmation_window` and `0050_content_revisions`. Locally, run `npm run db:migrate:local` (or `pnpm beech db:migrate` in the monorepo). Remotely, run `npx wrangler d1 migrations apply <your-db> --remote`.
2. Run `npx beech init` to generate the local key.
3. In production, set a fresh `npx wrangler secret put MFA_ENCRYPTION_KEY` before anyone turns two-factor on, and never change it.
4. Without the key, everything except two-factor keeps working.
5. If you use `@beechcms/mcp`, approve one new consent in the browser on the next call: the server now requests `automations:read`, and a grant cached by 2.1 is dropped once.

### Fixed

**API & Public API**
- Publishing, editing, trashing or deleting an entry is visible on the next public read instead of up to 60 seconds later, in every Cloudflare location. Each seed has a revision, bumped by database triggers in the same transaction as the write, and the edge cache key includes it, so nothing needs purging. Seeds created before this release get their triggers on the first request after the migration (#1050).
- A public read answers `503 service-overloaded` with `Retry-After: 5` when D1 reports it is overloaded, instead of a `500` that looks like a bug (#1080). Writes keep their `500` path.
- `/admin/` is served by the Worker first, so the dashboard carries the security headers (#1077).
- Role lookups use one D1 round trip instead of two on every authorized request (#1076).

**MCP (`@beechcms/mcp`)**
- A plan from `beech_schema_plan` survives a restart of the MCP server. Plans are kept in `~/.beechcms/mcp-plans/`, one file per plan, single use, with a 10-minute lifetime and readable only by your user, and a plan is never applied to a different API than the one that produced it (#1025).

**Client (`@beechcms/client`)**
- Rich text rendering warns once per call on an unknown node and emits `thead` for tables (#1006).
- The docs state which query-builder and config errors throw and which come back as a `BeechResult` (#1008).

**Dashboard**
- The login form is translated in all five languages and the auth screens follow the design system (#1031).
- Button group corners line up, and the squircle control radius drops to 14 px.
- Icon-only buttons have an accessible name, and `aria-label` and `placeholder` go through `t()`: 13 new keys in English, Italian, Spanish, German and French, plus the pagination, breadcrumb, sidebar and rich text link and image labels.
- Secondary text and meaningful icons use solid colour tokens instead of alpha.
- In the activity feed, the target of a content entry links to its page, and the account menu shows the email only when it differs from the name.

### Measured

- **Public reads** (Cloudflare free plan, custom domain with the edge cache, about 1,000 rows): 10 visits/s held for 10 minutes with 0 failed of 24,000 requests and p95 90.7 ms. Errors start between 40 and 80 visits/s, where D1 sheds load (#430, #1081). Method and numbers in [`docs/testing.md`](https://github.com/fdemusso/BeechCMS/blob/devs/docs/testing.md).
- **Password hashing CPU**: `bcryptjs` at 10 rounds costs 80 to 240 ms of CPU per login on a deployed Worker, and the free plan's documented 10 ms cap was not enforced in those runs. Pure-JS Argon2id exceeded the CPU budget, so the algorithm and the cost factor stay as they are (#1069).

### Internal

- The Botanical Engine generates `rev_*` revision triggers beside the FTS ones, and `ensureRevisionTriggers` installs them on existing seeds (#1050).
- A k6 load suite with `pnpm beech test:perf` and a throwaway Worker for runs against the real platform (`tests/k6/cloud.mjs`) (#430).
- `test:diff` covers every vitest workspace and fails on an untracked source file (#1052).
- `apps/api` tests moved from the deprecated `@cloudflare/vitest-pool-workers` to `@cloudflare/vitest-plugin`, and the whole workspace runs on vitest 5 (#829).
- The unit tier of `apps/api` has a 30-second test timeout, like the flow tier. Tests that log in take about 100 ms alone but can pass the 5-second default when the whole suite runs in parallel, because of the bcrypt cost.
- `check-design-tokens` has three new error rules: an icon-only button without a name (D10), a string literal in `aria-label` or `placeholder` (D11), and opacity or alpha on text (D12). The dashboard has no violations.

## Bug fixes & hardening — 2026-11-25

Follow-up fixes and hardening across the Public API, client SDKs, forms, CLI, MCP, and dashboard.

### Breaking

- **Client**: removed the no-op `validate` option on `list()`, which previously did nothing (#1000).

### Fixed

**API & Public API**
- Public API now answers `404` consistently for private seeds and unpublished entries without leaking other seed slugs (#1015).
- Anonymous public add now defaults to `draft` (while respecting `defaultPublicStatus`), and secret-key writes skip `allowPublicPost` (#1022).
- Public edit leaves `status` unchanged unless the request explicitly sets it, preventing concurrent publishes from being overwritten (#1018).
- Content `PUT /api/content/:slug/:id` leaves `status` unchanged unless the body sends one, preventing concurrent publishes from being overwritten (#1049).
- Public `operation-not-allowed` `403` errors now name the seed flag to enable (#1007).
- Public reads send the same `Cache-Control` on cache miss and hit, with the 60s edge cache window documented (#1017).
- `beech db:migrate` / `bootstrap-d1` now tracks applied migrations in `d1_migrations` and applies pending migrations on an already-initialized local DB (#967).
- RBAC agent intent summaries now resolve and name the account, role, and scope instead of showing raw IDs, and `invitations.create` / `invitations.regenerate` are now `destructive` so OAuth callers require human approval in every environment (#979).

**Client & Search (`@beechcms/client`, `@beechcms/search-client`)**
- Non-JSON `2xx` responses now return an `invalid-response` problem instead of `{ data: null, error: null }` (#998).
- Schema drift check compares `X-Schema-Revision` against a `schemaFingerprint` passed in the client config instead of an empty stub (#999).
- `SearchClient` now sends the publishable key on index and embed requests and reports embed failures (#1009).

**Forms (`@beechcms/forms-react`)**
- Refreshes the single-use time-trap token after answered submits and before expiry (#1013).
- Maps per-field API validation errors onto the corresponding form fields (#1014).
- Replaces the hardcoded Italian loading text with translations and adds accessible draft-dismiss and error references (#1011).
- Keeps classified fields out of local `localStorage` drafts and expires saved drafts (#1010).

**MCP, CLI & Dashboard**
- MCP adds intent readback and `awaiting_result` resilience for clients without form elicitation (#1027).
- OAuth consent screen deduplicates access presets and groups domain permissions (#968).
- Seed builder preserves `defaultPublicStatus` when saving a seed (#1041).
- Quick-start and framework guides drop the reserved `slug` branch (#1023), and `npx` specs pin `@latest` to avoid stale cached versions (#1024).

## Publishable and secret keys — 2026-11-25

Two key roles replace the per-method keys of the Public API: a read-only **publishable** key that is safe in a browser, and a **secret** key for server code. Fixes #995, #996 and #997. Ships with `api`, `client`, `cli` and `cms`.

### Breaking

- **The Worker reads only `BEECH_PUBLISHABLE_KEY` and `BEECH_SECRET_KEY`.** The client takes `publishableKey` (browser) or `secretKey` (server), and passing `apiKey` throws. The browser client refuses `beech_sk_…` values.
- **Two new 403 problem types**: `public-api-secret-key-required` (a publishable key on a write) and `public-api-dev-secret-key` (`beech_sk_dev` while `ENV` is not `development`). The dev secret key is refused outside `ENV=development`.
- **New projects keep their secrets in `.dev.vars`**: `JWT_SECRET`, `BEECH_SECRET_KEY`, `PUBLIC_TIME_TRAP_SECRET` and `PRIVACY_MASTER_KEY`. `vars` in `wrangler.jsonc` holds only `ENV`, `CORS_ORIGINS`, `BEECH_PUBLISHABLE_KEY` and `APP_URL`.

### Upgrading from 0.10.x

1. Run the migration from the project root:

   ```bash
   npx beech keys:migrate
   ```

   It removes `PUBLIC_READ_API_KEY`, `PUBLIC_WRITE_API_KEY`, `JWT_SECRET` and `PUBLIC_TIME_TRAP_SECRET` from the `vars` of `wrangler.jsonc`, adds `BEECH_PUBLISHABLE_KEY` there, and writes `JWT_SECRET`, `BEECH_SECRET_KEY` and `PUBLIC_TIME_TRAP_SECRET` to `.dev.vars`.
2. **Treat the old values as compromised.** They are in the git history. The command writes fresh `JWT_SECRET` and `PUBLIC_TIME_TRAP_SECRET` values, so every session ends, and it never rewrites history.
3. **Production order:** run `npm run deploy` first (Cloudflare refuses a secret whose name is still a plain-text var, error 10053), then `npx wrangler secret put` for `JWT_SECRET`, `BEECH_SECRET_KEY` and `PUBLIC_TIME_TRAP_SECRET`. Never set a new `PRIVACY_MASTER_KEY`.
4. In client code, replace `apiKey` with `publishableKey` and `createBeechBrowserClient`, or with `secretKey` and `createBeechServerClient`, and rename the env vars as in the [client SDK reference](/reference/client-sdk#keys-and-roles).

### Fixed

- The first documented request no longer fails: local keys are fixed values (`beech_pk_dev`, `beech_sk_dev`) and the docs use them.
- One `createBeechServerClient` instance reads and writes.
- Public add and edit no longer answer 500 on seeds with relations.
- `beech setup:cloudflare` merges the R2 credentials into `.dev.vars` instead of overwriting it.
- `beech init` shows the publishable key and reports only whether the secret key is set, and it flags legacy names.

## First run in minutes — 2026-11-25

A new project now goes from nothing to a working admin in two commands, with no Docker and no Cloudflare account: `npx @beechcms/cms my-app`, then `npm run dev`. Fixes #1019, #1020 and #1021. Ships as a minor bump of `cms`, `cli` and `api`.

### Highlights

- **`npm run dev` applies the migrations.** It runs `wrangler d1 migrations apply --local` and then serves the API and dashboard on `http://localhost:8789`; the first admin is created at `/admin`. `beech onboard` is no longer needed.
- **Media uploads work locally.** With only the `MEDIA_BUCKET` binding (wrangler emulates R2), the dashboard falls back to uploading through the Worker. No S3 credentials, no MinIO.
- **The scaffolder installs the project's dependencies** (`--no-install` skips it).
- **A release smoke test.** `scripts/smoke-release.mjs` packs the packages, installs the scaffolder from its tarball, scaffolds a project, installs it with plain npm, type-checks the worker, runs `npm run dev`, creates the admin and uploads an image. It runs in the release pipeline (skip with `--skip-smoke`) and as a CI job; the whole path takes about a minute.

### Breaking

- **The `beech` bin moves from `@beechcms/cms` to `@beechcms/cli`.** Scaffolded projects now depend on `@beechcms/cli`. A project that lists `@beechcms/cms` only to get `beech` must depend on `@beechcms/cli` instead. `@beechcms/cms` keeps a single `cms` bin (`npx @beechcms/cms`); the `@beechcms/cms` and `beechcms` bin aliases are gone.
- **`beech onboard` is removed, and `beech init` no longer touches the database** (`--db`, `--db-name`, `--yes` are gone). Both applied an embedded copy of `0000_v040_base.sql` and never the later migrations. Use `npm run db:migrate:local` or `beech db:migrate`. `beech update` now runs `beech db:migrate` instead of `init --db`.
- **`beech seed:load`, `seed:create`, `validate` and `build` are removed.** They only printed a notice.
- **Monorepo-only commands leave the published CLI**: `dev`, `dev:stop`, `dev:reset`, `dev:tunnel`, `mailpit:clear`, `logs`, `test`, `lint`, `doctor` and `reset` need this repository (Docker stack, Turborepo, test tiers). They run through `pnpm beech` (`scripts/beech.mjs`); `npx beech dev` outside the repository now reports an unknown command.
- A scaffolded project's `deploy` script passes `--var ENV:production`, and `wrangler.jsonc` sets `ENV` to `development` locally. `ENV` decides dev-only behaviour (relaxed rate limits, reset links in responses), so a deploy must say it is production.

### Fixed

- `npx @beechcms/cms` aborted on a clean machine: the published manifest carried the monorepo's `postinstall` (`node scripts/check-docker.mjs`) without shipping the script, and the same hook ran again on the new project's `npm install` (#1019). `@beechcms/cms` is now published from a staging directory with a whitelisted manifest: no scripts, no devDependencies.
- The first `npm install` of a scaffolded project failed with `ERESOLVE`: the template pinned `@cloudflare/workers-types@^4` against the `wrangler@^4.100` the CLI installs (#1020). The template now takes `wrangler` and `workers-types` from the ranges the CLI and API are built against, and the `@beechcms/*` ranges from the versions being released.
- The scaffolded `tsconfig.json` pulled in `lib.dom`, which clashes with `workers-types`; it now sets `lib: ["ES2022"]`.
- `resolveDbName` stripped `//` inside JSON strings, so `"APP_URL": "http://localhost:5173"` broke the parse and the CLI silently fell back to `beech-db` (#1021). It now reads JSONC string-aware (comments and trailing commas), and throws when a config exists but names no D1 database. Only a missing config falls back to the default.
- On Windows, a project path past about 130 characters pushes wrangler's local D1 file over the 260 character limit and wrangler answers `internal error`. The scaffolder warns about long folders and `beech db:migrate` explains the failure.
- Storage messages: a `MEDIA_BUCKET` binding alone no longer logs a warning in development (it warns once in production, where uploads need S3 credentials), and the unconfigured-storage messages no longer point at the monorepo's MinIO stack.
- The dashboard setup checklist hinted `npx beech init --db --local` and `npx beech seed:load --local`; both are gone. The first now says `npm run db:migrate:local`, the second hint is dropped.

### Internal

- `bin/create.mjs` is split: the template builders live in `bin/template.mjs`, the dependency ranges in `scripts/lib/template-versions.mjs` (shipped as `bin/template-versions.json`). The root keeps `@beechcms/api`, `core` and `cli` as devDependencies so a release cascade republishes the scaffolder.
- The monorepo command tests moved to `scripts/dev-cli/__tests__/commands` and now run in CI (`pnpm test:dev-commands`); they were never wired in before. `docs-fact-check` covers both command tables.

## MCP 2.0 — 2026-11-23

`@beechcms/mcp@2.0.0` turns the MCP server from a set of schema tools into an **agent control plane**: an agent can see who it is and what it may do, search the whole operation catalog, and ask the owner to approve anything destructive or publishing, without ever approving for itself. Released with `core`, `api`, `cli`, `widget-sdk` and `cms` at `0.10.1`. Base: `@beechcms/mcp@1.2.0`. Two migrations (`0045`, `0046`).

### Highlights

- **Agent intents** — destructive requests, and publishes in production, made by an OAuth agent are no longer refused with `403 confirmation_required`. The API stores them as an intent (`agent_intents`, migration `0046`), answers `202`, and runs the stored request once the owner approves. Intents expire after 10 minutes.
- **New MCP tools** — `beech_whoami`, `beech_search`, `beech_intents` and `beech_confirm` sit next to the existing schema tools. `beech_confirm` shows one dialog built from the intents the server stored, so an agent cannot reword what the owner approves.
- **Script SDK and `beech run`** — a typed SDK over the operation catalog (`@beechcms/cli/sdk`) and a runner for scripts kept in the project.
- **Measured** — an eval harness runs eight tasks against `@beechcms/mcp@1.2.0` and the working tree: **v1 passes 2 of 8, v2 passes 8 of 8**.

### Breaking

- **OAuth scopes v2** (migration `0045`). Grants issued under the 1.x scopes are dropped once, so every MCP client signs in again after upgrading.
- Agent requests that used to receive `403 confirmation_required` now receive `202` with a pending intent. Clients must treat `202` as "waiting for the owner", not as success.
- `agent:approve` is held only by `beech-mcp`. Other OAuth clients, including the CLI, cannot approve intents.

### Added

**MCP** (`@beechcms/mcp`)
- `beech_whoami`: client, frozen scopes, environment policy and schema version, from the new `GET /api/agent/session`.
- `beech_search`: finds operations in the catalog by what they do.
- `beech_intents` and `beech_confirm`: list pending intents and ask the owner. Decline, cancel, an unsupported client or a failure never approve or reject, and return the dashboard link instead.
- Tool annotations, the real package version in the handshake, and a rewritten `SKILL.md` and README.

**API** (`@beechcms/api`)
- Intent gate after RBAC, with `POST /api/agent/intents/:id/approve` and reject; the stored request replays through the full middleware chain.
- Operation catalog and consent templates for the agent scopes.

**CLI** (`@beechcms/cli`)
- `@beechcms/cli/sdk`: `BeechSdk` covering 108 operations, checked against `OPERATION_CATALOG` in CI. Writes return a `WriteOutcome` (executed, pending intent or dry run). Helpers: `listAll`, `uploadFile`, `importFile`, `waitForImport`.
- `beech run <name|path>` runs `.beech/scripts/<name>.ts` and prints a versioned report (`--json`, `--out`, `--dry-run`, `--arg`).
- `beech agent setup` writes the `.mcp.json` entry, the agent skill, a scripts README and an example script. It is idempotent and never overwrites without `--force`.

**Dashboard**
- Pending agent actions section, an intent review dialog, and connected-apps and activity updates.

**Docs**
- MCP server reference rewritten, a local-agent guide, the confirm dialog `Decision` field, and `ifMatch` for `layout.update` / `layout.reset` (#976).

### Fixed

- `beech_confirm`: a `200` with an unreadable body on approve no longer aborts the loop and hides intents already executed. It is reported as an error item and the rest are still decided.
- Dashboard: a table wider than 2200px no longer stretches the app shell and leaves a gap on the left.
- Dashboard: one icon list for registry, validation and docs (#978, #980).

## 0.10 — 2026-11-23

Covers work on `devs` not yet on `master` (2026-11-04 → 2026-11-20, ~60 commits, 5 locale files, 2 migrations). Base: `core@0.9.9`, `api@0.9.11`, `dashboard@0.9.10`.

### Highlights

- **Dashboard UI/UX foundations** — a written design system contract with a token lint, a refreshed palette, an inset sidebar with icon rail, and a rebuilt Settings area and content type editor. Together they set the visual language the 1.0 UI will build on. Not every screen has been moved onto it yet (see [Known gaps](#known-gaps)).
- **Language support** — the dashboard now ships in five languages: English, Italian, **Spanish, German and French** (#963).
- **BeechPal** — command palette with content search, context actions, quick notes and pins.
- **Content type editor** — guided wizard and a redesigned Danger zone, moved to a dedicated Studio page.
- **Settings** — rebuilt from scratch with a searchable sidebar, semantic pages and an activity feed that reads as sentences.

### Languages

- New dashboard languages: **es, de, fr** next to **en** and **it** (`supportedLngs: en, it, es, de, fr`, fallback `en`).
- Keys standardized across the dashboard (#963). Locale files grew from 1,518 to 1,726 keys per language, and every locale has the same keys as `en`, plural forms aside (`es` and `fr` carry extra plural forms).
- Guard rails in tests: every locale must answer the same keys as `en.json`, every key named in source code must exist in `en.json` (no hardcoded-string fallback), interpolation syntax must match, key naming conventions are enforced.
- Translation glossary (`locales/glossary.json`) lists terms that must not be translated (Slug, Seed, Webhook, API, URL, ID, JSON, …) and a test checks they survive translation.
- Settings has a Language page; the language picker and timezone selector announce names correctly to assistive tech.

### Added

**Design system**
- Design system contract (`_config/design_system.html`) and a design-token lint, with rules for motion, chart palette and status tints.
- Applied across `apps/dashboard`: chart palette, coral signal colour, status tints, builder colours, softer light greys, grey active item, firmer input edge.
- `StatusBadge` used for recent content statuses.

**Navigation**
- Inset sidebar with icon rail, shared page layout and faster navigation (#943).
- Collapsible sidebar groups, pinned settings and a toggle with tooltip.
- Studio section between Main and Content.

**BeechPal command palette** (#961)
- Search, actions, notes and pins; new `users.ui_prefs` column (migration `0044`) holds per-user UI preferences, validated against `uiPreferencesSchema` from `@beechcms/core`.
- Single settings registry feeds both the settings dialog and the palette; the content type builder opens from Cmd-K (new / edit).

**Content type editor** (#949)
- Creation wizard (General → Fields → Dashboard) with starter templates, drafts that survive a reload and a live sidebar preview; fields are added by typing a name and picking a type, alias derived from the name.
- Danger zone for stored content types: Maintenance (search index rebuild, orphan columns) and Field operations (rename, change type, drop), with the impact stated up front and server refusals mirrored as disabled options with a reason. Deleting the whole content type is the footer's red button and asks for the slug.
- Field badges: required, localized (translation icon), privacy tier (globe = public).
- Moved out of Settings into a Studio page.

**Settings**
- Discord-style sidebar: families, search, bookmarks that stay unfolded until the parent is clicked again, log out; tabs merged into Preferences and Team.
- My account, Site and Users & roles rebuilt as sections and rows; order Users → Roles → Invitations; Appearance, Language, Notifications, Connected apps and Storage in the same style.
- Photo circle doubles as the change button with a remove back to initials; password fields get the login eye and strength bar.
- Sessions and activity lists scroll after 3 / 5 rows; revoke shows on hover; lists scroll in `ScrollArea` past five rows.
- Dialog fades in over 220 ms and out 20% quicker.

**Activity log**
- Wider action/entity vocabulary and a `logActivity` helper that records request origin; index on entity (migration `0043`).
- Recorded: sign-ins (IP and place), account and settings changes, people, roles, invitations, connected apps, layout, views and automations; trash, purge, restore, publish, discard, import and media deletes are distinct events.
- Recent activity reads as sentences for every kind of event; the dashboard feed only shows content, media and schema work.

**Content views**
- Table: grouped table scrolls inside with sticky headers, groups animated and persisted; redesigned Layout & style settings; column-header context menu; long cells grow to a cap then wrap, with a themed horizontal scroll.
- Kanban: tinted columns, dynamic card height, card display options.
- Relation labels resolved in gallery and kanban card titles.

**Other**
- Demo data: entry timestamps spread over the last week, brand palette for option colours.
- `ContentRepository.exists()`, used by `draftGuard` (#861).
- Docs: BeechPal sprint documents, activity events, settings history, `limitBytes`; contributing guide updated.

### Changed

- **Removed LaTeX/KaTeX formula support** from the rich text editor (#813).
- System seeds (`import_jobs`) are hidden from `GET /api/seeds` and the Content Types page; the seeds router refuses mutation of system seeds by slug (#947).
- Content type dialog: sliding tab underline, directional content animation, 220 ms fade in / 176 ms out; outside click asks before discarding unsaved edits while the close button closes deliberately.
- Charts redraw once after a resize instead of every frame.
- Editor toolbar: one icon family, steady buttons, keycap tooltips; platform-aware shortcut hint (⌘ on macOS, Ctrl elsewhere) and squared `Kbd` keys.
- `core`: `resolveCandidateIds` returns branches with ids (#946).
- Tooling: `pnpm type-check` exits 0 and the husky pre-push type check is workspace-wide (#944, #948, #951); blocking type-check of every package including tests in CI; `fast-uri` 3.1.9.

### Fixed

- Orphan columns: the `<alias>_bidx` blind-index column of a confidential field was reported as orphan and could be dropped from the Danger zone.
- Entry editor: layout ghosts match the real controls; tag remove overlay sized to the chip; the dialog toolbar stays out of the animated wrapper.
- Recent content widget: unused import dropped, statuses use `StatusBadge`.
- Settings: `pnpm type-check` regression, activity endpoint now sends `entity_id`, Users & roles keep their column headers, timezone selector scrolls with `ScrollArea`, password eye swaps instantly.

### Accessibility

- Content type dialog: tabs, lists and footers use native elements and Radix primitives; labels and hints bound to controls; manifest-owned seeds inert instead of only click-proof; field type picker is a `ToggleGroup` with arrow-key navigation.
- Settings: semantic, autofill-friendly My account markup.

### Known gaps

Not yet on the new design language or not finished. Planned before 1.0:

- **Placeholder pages**: Analytics, Scheduled and Create new render a static "this page will…" box with an untranslated English description (`pages/analytics.tsx`, `pages/scheduled.tsx`, `pages/create-new.tsx`).
- **Auth and onboarding** (login, setup, forgot / reset password, accept invite): only small edits so far (~50 lines changed in total), not yet rebuilt in the new style.
- **Rich text editor**: toolbar polish only (icons, tooltips); no redesign.
- **Import / export, drafts, bulk edit**: light touches only (~100 lines changed in total).
