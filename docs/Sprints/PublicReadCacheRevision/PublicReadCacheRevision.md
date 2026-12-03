# Sprint — PublicReadCacheRevision (#1050)

Replaces the "hope the 60 s window is short enough" public read cache with a cache whose key
changes the instant its content changes. Resolves #1050 (follow-up of #1017).

## SECTION 1 — WHY THIS SPRINT EXISTS FIRST

`publicReadHandler` stores every successful read in `caches.default` for 60 s and nothing ever
invalidates it, so a publish, edit, trash or delete stays invisible for up to 60 s per Cloudflare
location (#1050). The fix must be exact, not a shorter window.

**Decision: generational cache key, not purge.** Each seed has a monotonic revision. The revision
is part of the cache key, so a write makes every old entry unreachable and no entry ever has to
be deleted. The revision is bumped by SQLite triggers that the Botanical Engine generates next to
the FTS triggers, so it is transactional with the write and covers every write path (repository
methods, batch, cascades, import, cron, raw SQL), with no per-handler call to forget.

Why not tag purge (Cloudflare Workers Cache `ctx.cache.purge`), measured on a deployed probe
(2026-12-03, workers.dev and a custom domain):
- A cache hit skips the Worker, so `apiKeyMiddleware` (an access control), `publicRateLimitMiddleware`
  and the analytics counter would not run on hits. A request carrying `Authorization`/`Cookie`
  was served from the shared entry.
- Purge is rate limited to a ~25 burst then ~5/min on every plan, and a refused purge returns
  `success: false` (code 1134) without throwing, so staleness is silent.
- Workers Cache is not exercised by Vitest, so CI could not prove invalidation.
- A read that started before a write can still store its stale body after the purge. A revision
  key has no such race: the key is computed before the read.

Architecture fit: core owns the DDL and the revision contract (core is the single source of
truth); the API slice `public/` owns key composition and HTTP semantics; no cross-slice import;
no raw SQL in handlers; no file bytes through the Worker.

## SECTION 2 — CURRENT STATE (verified)

- `apps/api/src/public/handlers/public-read.ts`: negotiates language, builds the key with
  `languageCacheKey` (`public/localization/public-language.ts:141`, appends `__beech_lang`), reads
  `caches.default` through `resolveEdgeCache` (`shared/utils/edge-cache.ts`), stores through
  `withCachedResponse` (`public/utils/cache-utils.ts`), `Cache-Control: public, max-age=60`.
- Middleware order on `/api/v1/public/*` (`factory.ts`): `schemaRevisionMiddleware`
  (sets `X-Schema-Revision` from `computeSchemaFingerprint`), `publicRateLimitMiddleware`,
  `apiKeyMiddleware`. These must keep running on every request, hit or miss.
- Writers all reach content through `ContentRepository` (`packages/core/src/content/content.repository.ts`)
  but `BeechHooks` fire only for create/update/delete, not for `runBatch`, `bulkUpdate`, `mutateField`,
  `publishDraft`, `restore`, kanban moves, `bulkRestore`/`bulkPurge`. Hooks are a user-facing API, so they
  are not an invalidation point. Repository construction sites: `middleware/repository.middleware.ts:137`,
  `index.ts:109` and `:142` (cron), `shared/jobs/queue-consumer.ts:26`.
- DDL: `packages/core/src/engine/ddl/ddl.ts` `generateFtsTriggers` (line 366) is the precedent for
  per-seed triggers. They are emitted at `seed-ddl.ts:33` (create) and `:133` (alter) and dropped at
  `ddl.ts:296` and `:580`.
- Reads that depend on other seeds: `expandRelations` (`public/relations/relation-include.ts`) and
  `resolveRelationSubqueries` (`public/relations/relation-subquery.ts`) resolve target seeds through `getSeed`.
- `loadPublicLanguage` already does one uncached D1 read per request when a seed is localized, and
  documents that "a version token would cost the same single D1 read".
- Latest migration: `apps/api/migrations/0049_refresh_token_confirmation_window.sql`.
- No open PR touches these files (checked 2026-12-03).

## SECTION 3 — DELIVERABLES

Core (`packages/core`): `generateRevisionTriggers` in `engine/ddl/ddl.ts`, wired into `seed-ddl.ts`
(create, alter, drop); the `CONTENT_REVISION_TABLE` constants and scope helpers; export from the
package index.

API (`apps/api`): migration `0050_content_revisions.sql`; `public/cache/` (revision reader, scope
closure, key and ETag composition); rewrite of `public-read.ts`, `cache-utils.ts`; a reconcile step
that installs the triggers on seed tables that already exist; tests; `docs/` page and changelog entry.

Not delivered: dashboard changes, Workers Cache, KV, per-entry tags.

## SECTION 4 — TASK DETAILS

### 4.0 Spikes first (each ends in a written result in the PR, before any build-out)

Results (2026-12-03):
1. Trigger upsert: works on SQLite (`node:sqlite`, core tests) and on workerd D1 (integration tier). No fallback needed.
2. Write amplification, interleaved A/B in one database (Miniflare D1, 4 cycles): raw inserts of 1 500 rows median 704 ms with vs 663 ms without (+6 %, samples overlap); bulk update of 500 rows 3 496 vs 3 626 ms (no difference); single write 20 vs 15 ms median (14 to 25 vs 12 to 17). All under the 25 % gate, so the triggers stay on every path. The two existing scale bounds (bulk 500 under 800 ms, 5 000-row import under 20 s) fail on this loaded machine with and without the triggers (2 495 vs 2 559 ms, 24 117 vs 27 929 ms), so they are environmental.
3. Retention: the stored copy carries its own `max-age` (300 s) and the client header is rewritten on the way out (`serveStored`), so no `s-maxage` behaviour is needed. Verified end to end against the real Cache API in Miniflare (HIT, MISS, REVALIDATED).
4. Junction tables: `rel_<seed>_<alias>`, a multi-relation write bumps the parent seed; a cascade delete of the target also bumps it (core test).
5. Include depth: not needed, the scope is the transitive relation closure.

The original text of each spike follows.

1. **Trigger UPSERT on D1**: confirm `INSERT ... ON CONFLICT DO UPDATE` inside a trigger body works on
   the workerd D1 used by `vitest.workers.config.ts` and on remote D1 (probe worker on the account,
   deleted afterwards). If not, fall back to `UPDATE` plus `INSERT OR IGNORE` pair.
2. **Write amplification**: with `vitest.scale.config.ts`, compare 10 000-row import and 100-row
   `bulkUpdate` with and without the triggers. Gate: if the overhead on the bulk paths exceeds 25 %,
   switch those paths to one explicit bump per batch and keep the triggers for single-row writes.
3. **`caches.default` retention with `max-age=0`**: the stored response must stay cached while the
   client-facing header is `max-age=0, must-revalidate`. Verify on a deployed probe that `s-maxage`
   governs retention; otherwise store with an internal `Cache-Control` and rewrite on the way out.
4. **Junction table naming and ownership**: read the junction DDL generator and record which parent
   seed a junction write belongs to.
5. **Include depth**: confirm whether `?include` is one level or nested, to size the closure.

### 4.1 Revision storage (core + migration)
Chosen approach: one row per scope in a single table, so the read is one point lookup with `IN (...)`.
Reason: a per-seed column would need a table rewrite per seed and could not carry the settings scope.

```sql
CREATE TABLE IF NOT EXISTS content_revisions (
  scope TEXT PRIMARY KEY,
  revision INTEGER NOT NULL
) WITHOUT ROWID;
```

Scopes are `seed:<slug>` and `site-settings`. Trigger shape generated for each seed table
(`insert`, `update`, `delete`; the update trigger has no column list, so soft delete, restore, draft
publish and counter mutations all bump):

```sql
CREATE TRIGGER IF NOT EXISTS rev_<slug>_insert AFTER INSERT ON content_<slug> BEGIN
  INSERT INTO content_revisions(scope, revision) VALUES ('seed:<slug>', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
```

Junction tables of multi relations get insert and delete triggers that bump the owning (parent)
seed (spike 4). `site_settings` gets the same three triggers in the migration, scope `site-settings`
(the language configuration changes the response). Draft mirror tables and `kanban_positions` get none:
they never reach a public read.

Core exports (verbatim, other code depends on them):

```ts
export const CONTENT_REVISION_TABLE = 'content_revisions'
export const SITE_SETTINGS_SCOPE = 'site-settings'
export function seedRevisionScope(slug: string): string
export function generateRevisionTriggers(seed: Seed): string[]
export function generateRevisionTriggerDrops(seed: Seed): string[]
```

Follow `generateFtsTriggers` (`ddl.ts:366`) for shape, and `seed-ddl.ts:33`, `:133`, `ddl.ts:296`, `:580`
for the create, alter and drop call sites. Dropping a seed never deletes its `content_revisions` row: a recreated seed must continue from the old number, or it could reuse a key a cache still holds. The seed plans (`planCreateSeed`, `planExtendSeed`) also emit `CREATE TABLE IF NOT EXISTS content_revisions` (`generateRevisionTable`) ahead of the triggers, so a database built from the plans alone (CLI, tests) never holds triggers that name a missing table.

**Reconcile for existing seeds**: tables created before this sprint have no revision triggers. Add one
idempotent step that runs `CREATE TRIGGER IF NOT EXISTS` for every registered seed when the seed registry
is built for a database that has not been reconciled (state kept in `content_revisions` under a sentinel
scope, so it runs once per database, not once per isolate). Until it has run, the cache key carries a
`unreconciled` marker and the handler serves without storing. Safe failure: never a stale hit.

### 4.2 Cache key, dependency scopes and ETag (API slice `public/cache/`)
Chosen approach: key = request URL + resolved language + schema fingerprint + revision vector.
Reason: every input that can change the body is in the key, so an entry is valid by construction.

- `publicReadScopes(seed, registry)`: pure; the seed, the transitive closure of every seed reachable
  through relation branches (a safe superset of what `include` and relation filters touch), and
  `site-settings` only when `registryUsesLocalization`. Memoised per registry (`WeakMap`, same pattern
  as `fingerprintCache` in `middleware/schema-revision.ts`).
- `IContentRevisionReader.read(scopes: readonly string[]): Promise<ReadonlyMap<string, number>>`;
  D1 implementation is one `SELECT scope, revision ... WHERE scope IN (...)`; a missing row reads as 0.
  Injected through `AppEnv.Variables` like the other repositories so tests substitute it.
- `publicCacheKey(request, language, fingerprint, revisions)`: extends `languageCacheKey` with
  `__beech_rev=<hash>` and `__beech_schema=<fingerprint>`. Hash is a stable digest of the sorted
  `scope:revision` pairs. Both parameters are stripped from anything user-visible.
- Strong `ETag` derived from the key hash (not the body), so a conditional request is answered with
  `304` after one revision read, without touching the cache or the repository.
- Headers sent to clients: `Cache-Control: public, max-age=0, must-revalidate` by default plus the ETag
  and the existing `Vary`. `PUBLIC_READ_MAX_AGE` (seconds, default unset) lets an operator opt into a
  bounded browser window; it never affects the edge key. Reason: the key makes the edge exact, and a
  fixed `max-age=60` downstream would reintroduce the staleness this sprint removes.
- Edge retention is independent of the client header (spike 3): 300 s, which only bounds what the key cannot see (a changed Worker environment variable). `X-Beech-Cache: HIT | MISS | REVALIDATED | BYPASS` reports what the cache did, for operators and tests.

**Failure policy**: if the revision read fails with a transient or overload error, serve the entry for the
last revision vector this isolate saw for those scopes (stale-if-error, logged, never stored under a new
key), otherwise fall through to the existing `isD1OverloadError` → 503 path. Reason: a cache hit used to
survive a D1 outage; the revision read must not remove that.

### 4.3 Handler rewrite
`public-read.ts`: after the language negotiation (unchanged) read the revisions, build the key, answer
`If-None-Match`, then `match`; on a miss run the read and `put` through `waitUntil` as today. `resolveEdgeCache`
stays (it already returns null outside Workers). `withCachedResponse` and `PUBLIC_READ_CACHE_CONTROL` are
replaced, not kept beside the new path. `media-transform.ts` keeps its own `caches.default` use (out of scope).

### 4.4 Tests (conventions in `_config/testing_conventions.md`, four zones, no fake timers, no `any`)
- `packages/core/src/engine/ddl/ddl.test.ts`: `generateRevisionTriggers` emits three statements for a seed,
  names them `rev_<slug>_*`, covers each junction table of a multi relation, and the drop generator removes
  exactly those.
- `apps/api/src/public/cache/*.test.ts` (unit): scope closure includes relation targets transitively and
  terminates on a cycle; includes `site-settings` only for a localized registry; key and ETag are stable for
  the same input and change when any revision, language or fingerprint changes; unknown revision reads as 0.
- `apps/api/src/public/test/integration/public-read-cache.integration.test.ts` (real D1, `createTestHarness`,
  `CANONICAL_SEEDS`): table-driven over every write path (create, update, publish draft, trash, restore,
  purge, bulk update, mutate field, kanban move, public add, public edit, import chunk, retention sweep):
  after the write the next `GET` returns the new state and the key's revision advanced, and a different
  seed's key did not change. Also: a related seed write changes the key of a read that includes it; a settings
  write changes the key of a localized read; a conditional request with the current ETag gets `304`, with a
  stale one gets `200`; `apiKeyMiddleware` still rejects a keyless request after a keyed one populated the
  cache; a revision read failure serves the last known entry and a first-ever failure returns 503.
- RED evidence: on `origin/devs` the write-then-read assertion fails (the old body is served from cache).
  Revert check: removing the trigger generation makes the table-driven test fail again.

### 4.5 Docs
Public API caching section (`docs/`): the new `Cache-Control`/ETag contract, `PUBLIC_READ_MAX_AGE`, the exact
invalidation guarantee, the stale-if-error rule. Changelog entry for the client-visible header change.
`database_workflow.md`: one line for `content_revisions` and the generated `rev_*` triggers.

## SECTION 5 — VALIDATION

All heavy commands run inside the CPU slot (`node "$MAIN/scripts/cpu-slot.mjs" -- ...`).
- `pnpm --filter @beechcms/core exec vitest run src/engine/ddl/ddl.test.ts`
- `pnpm --filter @beechcms/api exec vitest run --project unit src/public/cache`
- `pnpm --filter @beechcms/api exec vitest run --config vitest.workers.config.ts src/public/test/integration/public-read-cache.integration.test.ts`
- `node scripts/test-coverage-diff.mjs --base origin/devs`
- `pnpm turbo run type-check lint "--filter=...[origin/devs]" --concurrency=2`
- `node scripts/check-test-placement.mjs`
- `pnpm beech db:reset` then `pnpm beech db:migrate` on a database seeded before the migration, to exercise the reconcile step.
- Deployed-preview check with a throwaway Worker (spikes 1 and 3, and one end-to-end write-then-read).

## SECTION 6 — ACCEPTANCE CRITERIA

- [ ] After any write that can change a public read, the very next read returns the new state, from any location.
- [ ] A write to seed A never changes the key of a read that cannot depend on A.
- [ ] A read that includes or filters by seed B changes key when B changes.
- [ ] Revision bump and write commit or roll back together (same D1 batch or trigger).
- [ ] `apiKeyMiddleware`, `publicRateLimitMiddleware` and the analytics counter run on every request.
- [ ] A database created before this sprint is reconciled once, and serves without caching until then.
- [ ] A D1 failure on the revision read never serves content for a revision newer than the isolate has seen.
- [ ] Bulk-path write overhead stays within the spike 2 gate.
- [ ] Public docs and changelog describe the new header contract.
- [ ] No `any`, no cross-slice import, no `caches.default` use left in `public/` outside the key-composed path.
- [ ] Core builds with no Cloudflare type.

## SECTION 7 — OUT OF SCOPE

Cloudflare Workers Cache and `ctx.cache.purge`; KV or Queues bindings; per-entry tags; the media variant
cache and CDN purge (#895); dashboard UI; changing `BeechHooks`; rate limiting or analytics of cached hits.
