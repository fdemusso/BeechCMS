<architecture_rules>
# Beech CMS - AI Architectural Prompt

You are assisting with the Beech CMS codebase. You MUST strictly adhere to the following architectural rules and constraints:

## 1. Monorepo & Dependencies
- **Topology**: pnpm workspaces with `apps/api` (Hono on CF Workers), `apps/dashboard` (React+Vite SPA), and `packages/core`.
- **CONSTRAINT**: `@beechcms/core` is the Single Source of Truth (types, validation, engine). It MUST NEVER import from `apps/*`.
- **CONSTRAINT**: Apps are pure consumers of `core`. All business logic touching schema, validation, or translation belongs in `core`.

## 2. API Architecture (Vertical Slice Architecture)
- **Topology**: Features live in `apps/api/src/features/<feature_name>`.
- **CONSTRAINT**: Features MUST NEVER import from other features.
- **CONSTRAINT**: Handlers must remain "thin". They only: parse/validate request -> get Repository from Hono context -> call Repository -> handle specific errors -> return HTTP response.

## 3. Database & Repository Pattern
- **Database**: Cloudflare D1 (SQLite at the Edge). Data is stored in per-type tables (`content_{slug}`) using native SQLite types (no JSON blobs).
- **CONSTRAINT**: NEVER write direct SQL (`c.env.DB.prepare`) in handlers, features, widget logic, search logic, or analytics logic.
- **CONSTRAINT**: All database and external operations MUST be routed through Repositories/Interfaces defined in `@beechcms/core` (e.g. `ContentRepository`, `IWidgetRepository`, `ISearchRepository`, `IAnalyticsRepository`).
- **CONSTRAINT**: Repositories are injected via middleware and retrieved from the context (e.g., `c.get('repository')`).

## 4. External Services & Providers
- **Storage**: Abstracted via `BeechBucket`.
  - **CONSTRAINT**: The API Worker MUST NEVER receive file bytes directly. All uploads must use presigned URLs directly from client to storage.
- **Auth & Rate Limiting**: Abstracted via `IHashProvider`, `ITokenService`, `IRateLimiter`.
  - **CONSTRAINT**: External libraries (`bcryptjs`, `jose`, CF RateLimit binding) MUST be isolated to their single respective implementation file.

## 5. System Workflows & Patterns
- **Drafts**: Uses a Mirror Table strategy (`content_{slug}_drafts`).
  - **CONSTRAINT**: Live tables (`content_{slug}`) are NEVER modified by draft endpoints. Promotion is an atomic `INSERT ... SELECT`.
- **Time & Identifiers**: 
  - **CONSTRAINT**: NEVER use `Date.now()` or `crypto.randomUUID()` directly in repositories or services. Always use constructor-injected `IClock` and `IIdGenerator` for deterministic testing. `pnpm lint:determinism` (pre-commit and CI) rejects both in `apps/api/src` and `packages/core/src`.
- **Side Effects (Automations)**:
  - **CONSTRAINT**: Handlers MUST NOT perform synchronous side-effects (e.g. emails, webhooks). Trigger them asynchronously via `c.get('automationRunner').run()` wrapped in `c.get('scheduler').waitUntil()`.
- **Schema Management**: Seeds are DB-resident. Schema mutations (DDL) are calculated by `planSeedDdl` and applied via `ISchemaMutator`.
- **System seeds** (e.g. `import_jobs`): platform-owned content types, identified by slug in `SYSTEM_SEED_SLUGS` (`packages/core/src/engine/seeds/system-seeds.ts`), NOT by a definition flag, `source`, or `dashboard.hidden`.
  - **CONSTRAINT**: Never hard-code a system slug string in feature code; import the constant. `GET /api/seeds` and the Content Types page filter them with `isSystemSeedSlug()`. Full contract in `docs/reference/internal-content.md#system-seeds`.

## 6. Testing
- **Integration**: Uses real services via Docker (MinIO, Mailpit, webhook-tester). NO external mocks.
- **Database**: Uses `D1TestDatabase` (better-sqlite3 in-memory) for exact D1/FTS5 emulation.

## 7. RichText Architecture & Schema Invariants
- **TipTap Schema Parity**: All TipTap marks and nodes supported in `@beechcms/dashboard` (e.g., `textStyle`, `color`, `taskList`, `taskItem`, `underline`, `horizontalRule`, math) MUST be registered in `@beechcms/core` (`createRichTextHtmlExtensions`), allowlisted in `@beechcms/core` validation (`ALLOWED_RICHTEXT_MARK_TYPES`, `ALLOWED_RICHTEXT_NODE_TYPES`), and handled in `@beechcms/client` (`render.ts`).
- **Fault-Tolerant Rendering**: `renderRichText()` in `@beechcms/core` and dashboard display components (e.g. `RichtextDisplay`) MUST defensively catch schema deserialization errors (returning empty string / fallback text) so that malformed or legacy marks never crash table, gallery, or public pages.
## 8. Dashboard Code Placement (`.ts` vs `.tsx`)
- **CONSTRAINT**: A `.tsx` file only renders UI. It may hold local UI state (open, hover, focus, active tab) and call hooks, never data loading, state decisions or payload building.
- **CONSTRAINT**: That logic lives in `.ts` files: hooks in `hooks/`, and decisions that do not need React in pure functions under `lib/`, tested without rendering.
- **CONSTRAINT**: A hook never returns or builds JSX. It returns data and handlers; the component picks the elements. Context providers are the one exception: they need JSX and stay thin.
- **Check**: `pnpm lint:tsx` (pre-commit and CI) fails on new violations. It cannot see a decision written inline in a component. A deliberate exception takes `// tsx-logic-ok: <reason>`.
- **Existing violations** (tracked in #1229, listed in `scripts/tsx-logic-baseline.json`) are not a pattern to copy. New logic never goes into them: put it in a `.ts` file they import.

</architecture_rules>
