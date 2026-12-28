# Sprint 04: coalesce R2 index compiles (#696)

### Pre-Computation Analysis

a) God nodes: `graphify affected compileR2Manifest` returns "No unique node match"; `affected IQueueService --depth 1` shows `HookContext`, `hooks.ts`, `NoOpQueueService`. The rest was mapped with grep on the files below.

b) Boundaries: `@beechcms/core` (`queue/queue.interface.ts` only), `apps/api` (search slice, `shared/db/repositories`, `shared/services/queue`, `index.ts`, one migration). No dashboard.

c) Callers and breakage:
- `compileR2Manifest`: called by the three jobs in `semantic-search.worker.ts`; exported by `search/index.ts`; driven directly by `index-contract.test.ts`, `public-search-index.integration.test.ts`, `semantic-search-compile.integration.test.ts`. Its signature and behaviour do not change.
- `update_r2_manifest`: no code enqueues it today (the hooks enqueue only `compute_vector` and `delete_vector`).
- `IQueueService.enqueue`: the new third parameter is optional, so existing stubs still compile.
- Breaks: `semantic-search.worker.test.ts` (see Task 6). `semantic-search.hooks.test.ts`, `queue.middleware.test.ts`, `import-chunk.worker.test.ts` are unaffected.

### VETO Audit

- Botanical: the new table is a system table, like `media_reference_dirty`; content reads still go through the repository and `D1VectorRepository`. Raw SQL stays in `shared/db/repositories`, none in handlers.
- VSA: job logic stays in `features/search`; SQL in `shared`; `index.ts` imports from `features/search`. No cross-feature import.
- YAGNI: no new core interface for the state repository (one implementation, one consumer). Core gets only the delay option, which the brief asks for.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================
Each vector job reads every vector of the seed and rewrites both R2 objects, so N entries cost N compiles. Vector jobs will only write D1 and mark the seed dirty; one delayed `update_r2_manifest` per window compiles. Everything stays inside the search slice plus one additive queue option.

==========================================================================
SECTION 2 — CURRENT STATE (verified in source)
==========================================================================
- Jobs: `apps/api/src/features/search/jobs/semantic-search.worker.ts` `computeVectorJob` (L254), `deleteVectorJob` (L320), `updateR2ManifestJob` (L355). `compileR2Manifest` (L190) already uses conditional R2 puts, so an older snapshot cannot replace a newer one.
- Queue: `CloudflareQueueService.enqueue` never throws, returns `false` on a failed send. `dispatchQueueBatch` uses `NoOpQueueService` without `env.QUEUE`. `queueMiddleware` falls back to `InMemoryQueueService`, which runs the handler at once.
- `apps/api/wrangler.jsonc`: queue `beech-jobs`, batch 10, timeout 5 s, `max_retries` 3, no dead-letter queue, cron every minute.
- `apps/api/src/index.ts` `scheduled()`: `purgeQueue` (L110) is `CloudflareQueueService | null`.

Checks against code and documentation:

| Question | Finding |
|---|---|
| `delaySeconds` limit | Up to 24 h, on `send` and `retry` ([limits](https://developers.cloudflare.com/queues/platform/limits/), [batching](https://developers.cloudflare.com/queues/configuration/batching-retries/)). Max `max_batch_timeout` is 60 s. |
| Honoured by local `wrangler dev` | Yes. The local-development page is silent; the installed miniflare `broker.worker.js` `#enqueue` holds the message on a timer for `delaySecs`. The timer is in memory, so a restart loses it and the cron recovers. |
| Atomic write + bump + claim | One `db.batch` (a D1 batch is a transaction). |
| First run on an existing database | No state row: the served index was compiled inline by the old code, so nothing to backfill. The first write creates the row. No migration seeding: it would compile every seed, searchable or not. |
| Deleted seed | A dirty row's compile job finds no seed and deletes the row. A clean row is inert; a re-created slug continues its counters. |
| Renamed seed | No seed slug rename exists (only branch alias rename, which does not touch the index state). |

Unpublished entry in the served index (title and vector; content reads stay filtered to published entries, and `serveIndexHandler` still requires `allowPublicRead`):

| | Today | After |
|---|---|---|
| Normal | queue wait (≤ 5 s) + compile | two queue waits (≤ 5 s each) + 15 s + compile, about 25 s |
| Lost message | retries, then stale until the next write | ≤ 120 s lease + 60 s cron, about 3 min |
| HTTP cache on top (unchanged) | 300 s | 300 s |

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================
- new `apps/api/migrations/0061_search_index_state.sql`
- new `apps/api/src/shared/db/repositories/search-index-state.repository.d1.ts`
- new `apps/api/src/features/search/test/integration/search-index-coalescing.integration.test.ts`
- edit `packages/core/src/queue/queue.interface.ts`
- edit `apps/api/src/shared/services/queue/cloudflare-queue-service.ts`, `in-memory-queue-service.ts` (comment)
- edit `apps/api/src/shared/db/repositories/d1-vector.repository.ts`
- edit `apps/api/src/features/search/{constants.ts,index.ts,jobs/semantic-search.worker.ts,jobs/semantic-search.hooks.ts (header comment)}`
- edit `apps/api/src/index.ts` (one import, one `ctx.waitUntil` block)
- edit `semantic-search.worker.test.ts`, `docs/features/search.md`, `docs/build/business-rules.md`

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

## Task 1: queue delay
In `queue.interface.ts`:
```ts
export interface EnqueueOptions {
  /** Seconds to hold the message before delivery. A transport without scheduling may ignore it. */
  delaySeconds?: number
}
enqueue<T>(name: string, payload: T, options?: EnqueueOptions): Promise<boolean>
```
`CloudflareQueueService` passes it to `queue.send` only when given. `InMemoryQueueService` ignores it and says so in its class comment: without a queue binding there is nothing to delay with, so each write compiles as today.

## Task 2: migration `0061_search_index_state.sql`
Header comment in the style of `0054_media_purge_pending.sql`.
```sql
CREATE TABLE IF NOT EXISTS search_index_state (
  seed_slug            TEXT    NOT NULL PRIMARY KEY,
  dirty_generation     INTEGER NOT NULL DEFAULT 0,
  compiled_generation  INTEGER NOT NULL DEFAULT 0,
  claim_expires_at     INTEGER NOT NULL DEFAULT 0
);
```
`claim_expires_at` is unix seconds; 0 means no claim. No index: one row per seed.

## Task 3: `D1SearchIndexStateRepository`
`constructor(db: D1Database)`. Every time value is an argument; no SQL `now`.

- `changeStatements(seedSlug, now, leaseUntil): D1PreparedStatement[]`, two statements, claim last:
```sql
INSERT INTO search_index_state (seed_slug, dirty_generation) VALUES (?1, 1)
ON CONFLICT(seed_slug) DO UPDATE SET dirty_generation = dirty_generation + 1;

UPDATE search_index_state SET claim_expires_at = ?3
WHERE seed_slug = ?1 AND claim_expires_at <= ?2
RETURNING compiled_generation;
```
- `find(seedSlug)`: the row or `null`.
- `complete(seedSlug, after, compiled, leaseUntil): Promise<{ stillDirty: boolean } | null>`; `null` means another delivery already completed:
```sql
UPDATE search_index_state
SET compiled_generation = ?3,
    claim_expires_at = CASE WHEN dirty_generation > ?3 THEN ?4 ELSE 0 END
WHERE seed_slug = ?1 AND compiled_generation = ?2
RETURNING dirty_generation > compiled_generation AS still_dirty;
```
- `claimStale(now, leaseUntil)`: returns `{ seedSlug, compiledGeneration }[]`:
```sql
UPDATE search_index_state SET claim_expires_at = ?2
WHERE dirty_generation > compiled_generation AND claim_expires_at <= ?1
RETURNING seed_slug, compiled_generation;
```
- `release(seedSlug, leaseUntil)`:
```sql
UPDATE search_index_state SET claim_expires_at = 0 WHERE seed_slug = ?1 AND claim_expires_at = ?2;
```
- `forget(seedSlug)`: delete the row.

Clear versus bump: a bump before `complete` makes `dirty_generation > ?3`, so the claim is kept and one successor is sent; a bump after it finds `claim_expires_at = 0` and claims. No interleaving loses a write.

## Task 4: vector writes take companion statements
`saveVector(seed, entryId, vector, companions: readonly D1PreparedStatement[] = []): Promise<D1Result[]>` and the same for `deleteVector`. The vector statement and the companions run in one `db.batch`; the return value is the companions' results. Keep the existing missing-table rules (`isNoSuchTableError`): save creates the table and retries the batch; delete runs the companions alone. Still satisfies `IVectorRepository`.

## Task 5: jobs (`semantic-search.worker.ts`)
Constants in `search/constants.ts`: `INDEX_COALESCE_DELAY_SECONDS = 15`, `INDEX_CLAIM_LEASE_SECONDS = 120`.

`UpdateR2ManifestPayload` becomes `{ seedSlug: string; compiledGeneration: number }`: the generation that was compiled when the claim was taken. It fences the message.

**Vector jobs.** All four write sites (three in `computeVectorJob`, one in `deleteVectorJob`) go through one helper: write with `changeStatements` using `context.clock.nowSeconds()`; if the claim returned a row, enqueue `update_r2_manifest` with the delay; if `enqueue` returns `false`, `release` the claim so the next cron tick takes it. None of them calls `compileR2Manifest`.

Bump even when the delete removed no row: a hard delete has already removed the vector through `ON DELETE CASCADE`, so "0 rows changed" does not mean the index is current.

**Compile step** (plain exported function, wrapped by `updateR2ManifestJob`, reused by the cron):
1. No row, or `row.compiled_generation !== payload.compiledGeneration`: return (redelivery or superseded).
2. Seed not found: `forget`, return.
3. `generation = row.dirty_generation`, read BEFORE the compile.
4. `compileR2Manifest`. A throw propagates: the queue retries the same message; after `max_retries` the lease expires and the cron re-sends.
5. `complete(seedSlug, payload.compiledGeneration, generation, now + lease)`. If `null`, return. If `stillDirty`, enqueue one successor with `compiledGeneration: generation` and the delay; on `false`, release.

**Why the fence (hole in the brief).** A queue backlog longer than the lease makes the cron send a second message while the first is still waiting. With no fence, both would compile and each would schedule successors: parallel chains for as long as writes continue. The compare-and-set in step 5 lets only one of them advance the generation and schedule. The cron re-sends the same `compiledGeneration`, so a late first message stays valid and a long backlog cannot starve the compile.

**Cron drain**, exported from the slice:
```ts
export async function drainSearchIndex(env: Env, queue: IQueueService | null, clock: IClock): Promise<void>
```
`claimStale`, then per row: with a queue, enqueue without delay and release on `false`; without one (`null`), run the compile step inline with `NoOpQueueService` (a still-dirty seed is released and taken next minute). One seed's failure is logged and does not stop the others.

In `index.ts`, add the `ctx.waitUntil(drainSearchIndex(env, purgeQueue, SystemClock).catch(...))` block as the last statement of `scheduled()`, away from the 0.13.2 hunk (which sits before `mediaSigner`).

Update the module and job doc comments that say jobs compile R2.

## Task 6: tests
Edit `semantic-search.worker.test.ts` (unit). The inline mocks gain `batch`, and these cases change their assertion from "R2 written" to "vector written and `update_r2_manifest` enqueued, no R2 put": "computeVectorJob generates embedding …", "deleteVectorJob deletes vector …", and the three guard cases "computeVectorJob deletes the vector and recompiles when …" (rename them). "updateR2ManifestJob updates manifest in R2" and "updateR2ManifestJob skips when the seed is not found" need a state row in the mock and the new payload.

New `search-index-coalescing.integration.test.ts`: real D1 and R2, `FixedClock`, fixtures as in `semantic-search-compile.integration.test.ts` (`delegate`, `holdFirstVectorsPut`). Jobs are called directly with a `JobContext`. Two transports are stubbed because neither has a deterministic local form: a recording `IQueueService` and an `AI` binding returning a fixed 384-number vector. Say so in the header (see the open decision on Rule 0.3). Delete the state row in `beforeEach`.

1. for N = 3 and N = 12, N entries in one window send one compile message and write the manifest once
2. after that one compile the index holds all N entries and the row is clean
3. an unpublished entry leaves the index after the window's compile
4. a permanently deleted entry (vector already cascaded) leaves the index
5. a write landing while a compile is held sends exactly one successor, whose run includes it
6. redelivering a completed message writes nothing to R2
7. a message the cron duplicated and the original both deliver, and only one successor is scheduled
8. a rejected `enqueue` releases the claim and the next drain sends it
9. a lost message is re-sent by the drain after the lease, not before
10. a compile job for a deleted seed removes the state row
11. the worker's `scheduled()` with no queue binding compiles a dirty seed

Extend `semantic-search-compile.integration.test.ts` only if a helper has to be shared inside the slice; its existing cases must stay as they are. Core: no test (type-only). In `cloudflare-queue-service.test.ts` add one case: `delaySeconds` reaches `send`.

## Task 7: docs
- `docs/features/search.md`, under "Loading the Index": writes are grouped, the index follows within about 30 s (about 3 min if a queue message is lost), plus the 300 s HTTP cache.
- `docs/build/business-rules.md` (L113): `enqueue` takes `{ delaySeconds }`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================
Through `node C:/Users/flavi/Desktop/beech-cms/scripts/cpu-slot.mjs --`:
- `pnpm --filter @beechcms/api exec vitest run --config vitest.workers.config.ts src/features/search/test/integration`
- `node scripts/test-coverage-diff.mjs --base origin/devs`
- `pnpm turbo run type-check lint "--filter=...[origin/devs]" --concurrency=2`
- `pnpm lint:migrations` and `node scripts/check-test-placement.mjs`

RED evidence: case 1 on the unfixed code counts N manifest writes.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================
- [ ] No vector job calls `compileR2Manifest`.
- [ ] Compile count in one window is the same for both values of N.
- [ ] Unpublish and delete remove the entry; a write during a compile is included.
- [ ] A lost or rejected compile message is recovered by the cron.
- [ ] No SQL `now`; all times come from `IClock`.
- [ ] Related tests, type-check, lint, migration numbering pass.

Proposed changelog line: "Semantic search compiles the R2 index once per burst of writes instead of once per entry; `IQueueService.enqueue` accepts `delaySeconds` (#696)."

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================
- Hooks ignore a `false` from `enqueue` for `compute_vector` / `delete_vector`: a dropped job is never retried.
- Writes by the queue consumer and cron repositories (imports, automations) run no hooks, and `restore` calls no hook: those entries are not re-indexed.
- Seed deletion leaves the seed's two R2 objects.
- `wrangler.jsonc` batch settings, a dead-letter queue, paging or size limits of the compile itself.
- #1029.
