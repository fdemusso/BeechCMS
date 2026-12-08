# Sprint 4 — EntryTemplateMediaReferences

Feature: Entry Templates (roadmap: `backlog/ROADMAP.md` §4). Planned 2026-12-08. It follows Sprint 3
`EntryTemplateExpressions` (archived in `docs/Sprints/EntryTemplateExpressions/`, commit `514c9300`), Sprint 2
`EntryTemplateApply` (`e812c12c`) and Sprint 1 `EntryTemplateStorage` (`2a6934bb`). Graph at planning time: 34 695
nodes, 50 924 edges, 3 272 communities (`graphify update . --force` ran first).

### Pre-Computation Analysis

**a) God nodes identified via the CLI**

| Node | Source | Degree | Why it matters here |
|---|---|---|---|
| `AppEnv` | `apps/api/src/types.ts:L305` | 98 | Already carries `contentScanRepository` (L235) and `entryTemplateRepository` (L261). No new variable. |
| `D1SeedMediaPurgeRepository` | `apps/api/src/shared/db/repositories/seed-media-purge.repository.d1.ts:L35` | 22 | Gains `unstageKey`, so a staged file that a template still holds can be released without being deleted. |
| `extractMediaKeysFromData()` | `apps/api/src/shared/utils/media-utils.ts:L124` | 11 | The key extractor every purge cascade uses (CDN-aware). The template check must use the same extraction, or a CDN-form URL would escape it. |
| `deleteR2Objects()` | `apps/api/src/shared/storage/upload.ts:L41` | 11 | The delete call of the cascades. **Not changed**: it is also the explicit delete of `DELETE /api/upload/:key` and of the reviewed orphan cleanup. |
| `runRetentionSweep()` | `apps/api/src/features/content/jobs/retention-sweep.ts:L52` | 10 | The third entry-purge cascade (cron). Its deps grow one field. |
| `D1ContentScanRepository` | `apps/api/src/shared/db/repositories/d1-content-scan.repository.ts:L12` | 8 | The single "which keys are referenced" oracle behind every orphan report. Templates are added here. |
| `runSeedMediaPurgeStep()` | `apps/api/src/features/seeds/seed-media-purge.ts:L28` | 8 | Seed purge. Its purging phase must keep a file that another seed's template references. |
| `bulkPurgeHandler()` | `apps/api/src/features/content/handlers/trash.ts:L134` | 8 | Second entry-purge cascade. |

Path checks:
- `graphify path "deleteHandler" "D1EntryTemplateRepository"` finds 4 hops: `delete.ts` → `types.ts` ←
  `repository.middleware.ts` → `D1EntryTemplateRepository`. The content slice reaches the template repository only
  through `AppEnv`, as Sprint 2 already does. No new edge.
- `graphify path "runSeedMediaPurgeStep" "IEntryTemplateRepository"` finds only a 6-hop path through the dashboard's
  type re-exports. The seeds slice has no edge to templates today. It will get one only through the core interface
  type and the shared helper, never through `features/content`.
- `graphify explain "extractMediaKeysFromData"` lists an edge from `seeds.helpers.ts`, but grep finds no use there.
  The edge is stale and nothing in `seeds.helpers.ts` changes.

**b) Architectural boundaries affected**

- `@beechcms/core`: two interface methods, no logic.
  - `IEntryTemplateRepository.listAllStoredValues()` (`entry-templates/entry-template.repository.ts`).
  - `ISeedMediaPurgeRepository.unstageKey()` (`content/seed-media-purge.repository.ts`).
  - No new type, constant or export path. Both interfaces are already exported.
- `apps/api`:
  - `shared/`:
    - `utils/media-utils.ts` exports `extractMediaKeysFromValue`.
    - `storage/entry-template-media.ts` (+ test) is new and holds `withoutEntryTemplateMedia`.
    - `db/repositories/d1-content-scan.repository.ts` also scans `entry_templates`.
    - `entry-template.repository.d1.ts` implements `listAllStoredValues`.
    - `seed-media-purge.repository.d1.ts` implements `unstageKey`.
  - `features/content`: `handlers/delete.ts`, `handlers/trash.ts` and `jobs/retention-sweep.ts` filter their cascade
    keys. One new integration file.
  - `features/seeds`: `seed-media-purge.ts` keeps template-held keys. Its deps grow one field.
  - `index.ts`: wires the template repository into the queue job, the cron purge and the retention sweep.
  - No route, RBAC row, migration, catalog entry, problem type, permission or scope changes.
  - Settings and stats handlers are **untouched**. They inherit the change through `getReferencedMediaKeys`.
- `apps/dashboard`, `packages/mcp`: **untouched**. No response shape changes. The storage widget simply stops listing
  template-held files as orphans.
- Docs: `internal-content.md` (purge cascades + Entry Templates), `media-engine.md` (storage report, 409 row),
  `seed-builder.md` (purge counters).

**c) `graphify affected` impact analysis**

- `graphify affected "extractMediaKeysFromData" --depth 2` returns:
  - the three entry cascades: `deleteHandler`, `trash.ts`, `runRetentionSweep`;
  - `seed-media-purge.ts`;
  - the routers that mount them;
  - `index.ts`;
  - the purge integration suites (`trash-retention`, `seed-media-purge`, `seed-repeater-media-purge`,
    `seed-atomicity`);
  - `media-utils.test.ts` (two copies).

  `extractMediaKeysFromData` itself is not edited. A new sibling export is added, so these callers change only where
  this plan edits them.
- `graphify affected "runSeedMediaPurgeStep" --depth 2` returns `index.ts` and the `drainPurge` helpers of
  `seed-media-purge`, `seed-repeater-media-purge` and `seed-atomicity`. Its deps type gains a required field, so all
  five call sites are edited here. A required field is chosen so that an omitted call site fails to compile instead
  of silently deleting.
- `graphify affected "IContentScanRepository"` and `"ISeedMediaPurgeRepository"` return no nodes: the graph does not
  resolve type-only edges. Grep fills the gap:
  - `ISeedMediaPurgeRepository` is implemented by `D1SeedMediaPurgeRepository` and faked by `makePurgeRepo` in
    `features/seeds/seeds.test.ts:L63`, which gains the new stub.
  - `IEntryTemplateRepository` is implemented only by `D1EntryTemplateRepository`. No fake exists.
  - `IContentScanRepository` is unchanged (same signature, wider scan).
- `getReferencedMediaKeys` (no unique node; grep): callers are `settings.handler.ts:L424` (storage report),
  `settings.handler.ts:L476` (orphan delete, `fresh: true`), `stats.handler.ts:L117` (media library) and
  `stats.handler.ts:L164` (unused media). All of them want the wider set. The unit test
  `d1-content-scan.repository.test.ts` asserts the exact query count, and two of its tests change (Task 3).

### VETO Audit

- **Botanical invariant:** no content table is read or written in a new way. The new reads are system tables:
  - `SELECT field_values FROM entry_templates` (system table, keyed by `br_XX`, migration `0051`);
  - the staging table of the purge job.

  Neither names a content column, and the scan's existing `content_{slug}` projection is untouched. Template values
  are read as stored envelopes. No alias ↔ Branch ID mapping is needed, because a media key is found by URL pattern
  whatever the field. Pass.
- **VSA:** the filter lives in `apps/api/src/shared/storage/`. `features/content` and `features/seeds` import it from
  there. Neither imports the other, and neither imports a template handler. The seeds slice depends only on the core
  interface type `IEntryTemplateRepository`. Pass.
- **Why not `@beechcms/core`:** media-key extraction (`media-utils.ts`, BUSL) and R2 cleanup already live in the
  API's shared layer. Core gains only interface methods, the pattern every repository follows. Pass.
- **Cloudflare purity:** one bounded D1 read (at most 20 rows per seed) per cascade, and no new table, migration,
  queue or job. The seed purge stays a durable, lease-guarded job, and the new method is idempotent like
  `completeKey`. Pass.
- **YAGNI cuts applied in this audit:**
  - No reference table and no write-time bookkeeping. Templates are few and small, so reading all of them at
    decision time is cheaper than keeping an index correct.
  - Protection only against **entry templates**. Purge cascades still do not check other entries (pre-existing, see
    §7).
  - Sealed (`{ enc }`) values are not decrypted for the scan, the same as encrypted content columns today.
  - No usage view ("used by"). It belongs to #1108, which does not exist yet (§7).
  - `CachedContentScanRepository` is unchanged. Its 60 s reuse already applies to entries, and destructive decisions
    already pass `fresh: true`.
- **Scope gate:** one sprint. Everything is `apps/api` plus two core interface lines, and no step needs a separate
  merge.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

A template stores media as URLs, and every entry created from it copies the same URL. Two cleanup paths ignore
templates today:

- **Storage report.** It lists a file that only a template references as an orphan and lets an admin delete it.
- **Purge cascades.** Purging any one entry created from a template deletes the template's file from R2. That breaks
  the template and every sibling entry that still shows the file.

Templates turn this from a rare case (a URL pasted twice) into the normal one. It must be closed before Sprint 5 puts
templates in editors' hands. Once the dropdown exists, the first trashed-and-purged templated entry would delete live
media.

VSA: the check is one shared function in the API's shared layer, consumed by the content and seeds slices without a
cross-import. Botanical: it reads stored template envelopes and media URLs only. It never touches a content column
and never bypasses `D1EntryTemplateRepository` or the purge repository.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

- **Reference oracle:** `D1ContentScanRepository.getReferencedMediaKeys(seeds)` (`d1-content-scan.repository.ts:L15`).
  - For each seed it selects its `file`/`richtext`/`json` columns (aliases are the SQL columns) from `content_{slug}`
    and from `_drafts` when drafts are on.
  - Its `collectMediaKeys` (L39) runs the regex `/\/api\/media\/([^"'\s\\,}\]]+)/g` over the joined row text.
  - System precedent: `users.avatar_url` is scanned unconditionally (L31-34) because it has no seed representation.
  - `readColumns` (L52) tolerates only "no such table" and rethrows anything else, so a failed read never turns
    files into orphans.
  - It is wrapped by `CachedContentScanRepository` (60 s TTL, `fresh` bypass, `cached-content-scan.repository.ts:L30`)
    and wired in `repository.middleware.ts:L153-160`.
- **Consumers of the oracle:**
  - `GET /api/settings/storage` (`settings.handler.ts:L406`, orphans);
  - `POST /api/settings/storage/orphans/delete` (L458, `fresh: true`, `409 settings-storage-orphan-referenced`);
  - `GET /stats/media-library` (`stats.handler.ts:L94`);
  - `GET /stats/unused-media` (L150).
- **Purge cascades (no reference check today):**
  - `deleteHandler`, `?purge=true` (`handlers/delete.ts:L59-69`): `extractMediaKeysFromData(seed, row, cdnUrl)`
    → `deleteR2Objects(context, keys).catch(warn)`.
  - `bulkPurgeHandler` (`handlers/trash.ts:L145-153`): same, over all purged rows.
  - `runRetentionSweep` (`jobs/retention-sweep.ts:L90-95`): same, inside a try, per purged row. Deps are at L17-26.
  - `runSeedMediaPurgeStep` (`features/seeds/seed-media-purge.ts`):
    - staging (L48-61) collects keys from `file`/`json`/`repeater` columns into `seed_media_purge_keys`;
    - `dropAndStartPurge` (`seed-media-purge.repository.d1.ts:L130-152`) drops the tables and deletes the seed's
      `entry_templates` rows in one batch, then sets phase `purging`;
    - purging (L35-46) runs, per staged key, `bucket.delete` and then `completeKey`.
    - `completeKey` (repo L180-199) decrements `system_stats`, deletes the `media_objects` row and the staged key,
      and recomputes `purged_count = staged_count - remaining`.
    - Status: `GET /api/seeds/purges/:id` returns `stagedCount`/`purgedCount` (`seeds.destructive.ts:L114`).
- **Key extraction:** `extractMediaKeysFromData(seed, data, cdnUrl)` (`media-utils.ts:L124`) walks
  `file`/`json`/`repeater` values through the private `collectMediaKeysRecursive` (L62). That function parses JSON
  strings, recurses into arrays and objects, and matches both the CDN prefix and `/api/media/`.
- **Template storage:** `entry_templates.field_values` holds JSON
  `{ "br_XX": { "v": <value> } | { "enc": "<ciphertext>" } }` (migration `0051`; type `StoredEntryTemplateValues`,
  `packages/core/src/entry-templates/entry-template.ts:L40-42`).
  - `D1EntryTemplateRepository` (`entry-template.repository.d1.ts:L56`) parses blobs tolerantly with `parseValues`
    (L32). Its `listBySeed` (L67) is the query pattern to copy.
  - The test harness clears `entry_templates` per test (Sprint 1).
- **Wiring:**
  - Handlers: `context.get('entryTemplateRepository')` (`repository.middleware.ts:L193`).
  - Cron and queue: `apps/api/src/index.ts`, with the queue purge job at L87-93, the cron purge at L125-128 and the
    retention sweep at L140-155. There is no request context there, and repositories are constructed from `env.DB`.
- **Explicit deletes (not cascades):** `DELETE /api/upload/:key` (`features/upload/index.ts:L347`) and the orphan
  cleanup call `deleteR2Objects` on purpose. They are unchanged.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Modified:
- `packages/core/src/entry-templates/entry-template.repository.ts`: `listAllStoredValues`.
- `packages/core/src/content/seed-media-purge.repository.ts`: `unstageKey`.
- `apps/api/src/shared/utils/media-utils.ts`: `extractMediaKeysFromValue`.
- `apps/api/src/shared/db/repositories/entry-template.repository.d1.ts`: `listAllStoredValues`.
- `apps/api/src/shared/db/repositories/seed-media-purge.repository.d1.ts`: `unstageKey`.
- `apps/api/src/shared/db/repositories/d1-content-scan.repository.ts`: template scan.
- `apps/api/src/features/content/handlers/delete.ts`, `handlers/trash.ts`, `jobs/retention-sweep.ts`.
- `apps/api/src/features/seeds/seed-media-purge.ts`.
- `apps/api/src/index.ts`.
- Tests:
  - `media-utils.test.ts` (shared/utils);
  - `d1-content-scan.repository.test.ts`;
  - `retention-sweep.test.ts`;
  - `features/seeds/seeds.test.ts` (stub only);
  - `settings-storage.integration.test.ts`;
  - `seed-media-purge.integration.test.ts`;
  - `seed-repeater-media-purge.integration.test.ts` and `seed-atomicity.integration.test.ts` (dep wiring only).
- `docs/reference/internal-content.md`, `docs/reference/media-engine.md`, `docs/reference/seed-builder.md`.

Created:
- `apps/api/src/shared/storage/entry-template-media.ts` and `entry-template-media.test.ts`.
- `apps/api/src/features/content/test/integration/content-entry-template-media.integration.test.ts`.

Excluded: dashboard, MCP, routes, RBAC, catalog, migrations.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Core interface methods

Approach: add one method to each of two existing interfaces. Reason: the API needs a cross-seed read of template
blobs, and a way to release a staged purge key without deleting it. Both are persistence, so both belong behind the
core interface, as every repository is.

`packages/core/src/entry-templates/entry-template.repository.ts`, append to `IEntryTemplateRepository` (after
`remove`, L37):

```ts
  /**
   * The stored values of every template of every seed, including seeds that are soft-deleted (their templates are
   * restorable with them). Used by media reference checks; order is unspecified.
   */
  listAllStoredValues(): Promise<StoredEntryTemplateValues[]>
```

`packages/core/src/content/seed-media-purge.repository.ts`, append to `ISeedMediaPurgeRepository` (after
`completeKey`, L38):

```ts
  /**
   * Releases a staged key without deleting its object: the key leaves the staging set and `stagedCount`, so
   * `purgedCount` keeps counting deleted objects only. Idempotent; a no-op for a key that is no longer staged.
   */
  unstageKey(id: string, token: string, key: string, now: number): Promise<void>
```

`packages/core` is rebuilt (`pnpm run build`) so `apps/api` sees the new members.

### Task 2 — Repository implementations

`D1EntryTemplateRepository.listAllStoredValues` (`entry-template.repository.d1.ts`):
- Runs `SELECT field_values FROM entry_templates` with no filter, so soft-deleted seeds are included. The table is
  at most 20 rows per seed.
- Maps each row through the existing `parseValues` (L32). A corrupt blob reads as `{}`, consistent with `toRecord`.
  Such a template cannot be opened either, so its files are effectively unused.
- Copy the shape of `listBySeed` (L67-73).

`D1SeedMediaPurgeRepository.unstageKey` (`seed-media-purge.repository.d1.ts`) is one `db.batch`. Copy the structure
of `completeKey` (L180-199). Statements in order:
1. The same `stale-purge-lease` guard as `completeKey` (phase `purging`, matching token). A stale lease aborts the
   batch.
2. `UPDATE seed_media_purge_jobs SET staged_count = staged_count - 1, updated_at = ?` for the job and token, **only
   when** the `(job_id, object_key)` staging row still exists (`AND EXISTS (...)`). It runs before the delete, so a
   replay after a crash never decrements twice.
3. `DELETE FROM seed_media_purge_keys WHERE job_id = ? AND object_key = ?`.

Rules:
- It never touches `system_stats` or `media_objects`. The file stays tracked and counted.
- `purged_count` is not written. It already equals `staged_count - remaining`, and both sides drop by one.
- At `done`, `stagedCount === purgedCount` still holds, and both count deleted objects only.

`features/seeds/seeds.test.ts`: `makePurgeRepo` (L63) gains `unstageKey: vi.fn().mockResolvedValue(undefined)` so it
still satisfies the interface. No test changes.

### Task 3 — Orphan detection counts template references

Approach: `D1ContentScanRepository.getReferencedMediaKeys` reads `entry_templates.field_values` unconditionally,
right after the avatar scan (`d1-content-scan.repository.ts:L31-34`), through the existing `readColumns` and
`collectMediaKeys`. Reason: avatars set the precedent for system references with no seed representation. Every
orphan consumer (storage report, orphan delete 409, media-library, unused-media) inherits the change, and none of
them is edited.

Rules:
- Query string, exactly: `SELECT field_values FROM entry_templates`. Tests assert it.
- The regex runs over the raw JSON blob. Plain `{ "v": "…/api/media/<key>" }` values match whatever the field
  type is. Sealed `{ "enc": … }` ciphertext does not match, the same as encrypted content columns. Over-matching
  (a media URL in a text value) is accepted, because keeping a file is the safe error.
- The comment above the block names the reason, a system reference with no content column, in the style of the
  avatar comment.
- A read failure other than "no such table" propagates, as `readColumns` already guarantees. The table is created by
  migration `0051`, so "no such table" means migrations have not run.

Tests: unit, `apps/api/src/shared/db/repositories/d1-content-scan.repository.test.ts`, mock D1 as the file already
does.
- Edit the first two tests (L24 and L34). The behaviour change is deliberate, so this is not a test bent to pass:
  - rename them to "…but still scans users for avatars and entry templates";
  - change `toHaveBeenCalledTimes(1)` to `2`;
  - add `toHaveBeenCalledWith('SELECT field_values FROM entry_templates')`.
- New `it('protects a file held only by an entry template from being reported as an orphan')`. The blob is
  `{"br_06":{"v":"http://localhost/api/media/template-cover.png"},"br_02":{"enc":"v1:abc"}}`, and the result is
  exactly `{'template-cover.png'}`. Use `makeMockDbPerQuery`.

### Task 4 — `extractMediaKeysFromValue` and the shared filter

`apps/api/src/shared/utils/media-utils.ts`: export a wrapper around the private `collectMediaKeysRecursive` (L62).
Reason: the template check must extract keys exactly the way the cascades do (CDN prefix, JSON strings, nesting),
and that function is private.

```ts
/** Every R2 key referenced anywhere inside `value` (strings, JSON strings, arrays, objects), deduplicated. */
export function extractMediaKeysFromValue(value: unknown, cdnUrl?: string): string[]
```

`extractMediaKeysFromData` is left as it is. Its JSDoc and the file's Italian comments are not rewritten.

New `apps/api/src/shared/storage/entry-template-media.ts` (SPDX header, BUSL):

```ts
import type { IEntryTemplateRepository } from '@beechcms/core'

export type EntryTemplateValuesSource = Pick<IEntryTemplateRepository, 'listAllStoredValues'>

/**
 * `keys` minus every key an entry template still references, in the original order.
 * Used by purge cascades before they delete objects; never by explicit deletes.
 */
export async function withoutEntryTemplateMedia(
  keys: string[],
  templates: EntryTemplateValuesSource,
  cdnUrl?: string,
): Promise<string[]>
```

Rules:
- Empty `keys` → `[]` without calling `listAllStoredValues`. Purges of media-less entries cost no extra read.
- Only plain envelopes count. Every `{ v }` value of every stored blob goes through `extractMediaKeysFromValue(v,
  cdnUrl)`, and `{ enc }` values are skipped (see Task 3).
- Keeps the order of `keys`, and duplicates in `keys` pass through as given (`deleteR2Objects` dedupes).
- A failed `listAllStoredValues` rejects. It never resolves to "nothing referenced": callers treat a failure as
  "delete nothing" (Tasks 5–6).

Tests: unit, `apps/api/src/shared/storage/entry-template-media.test.ts`. The source is a plain object whose
`listAllStoredValues` is a `vi.fn()` (the repository boundary, Rule 3.10). Stored blobs are hand-written
`StoredEntryTemplateValues` literals. That is permitted, because no canonical template fixture exists in
`@beechcms/testing` and the blob shape is the contract under test; say so in a comment.
- `it('removes a key held by a plain template value and keeps the others in order')`
- `it('ignores sealed template values')`
- `it('returns an empty list for no keys without reading templates')`: assert the `vi.fn()` was not called (the
  read is the subject).
- `it('matches a template URL in CDN form when the CDN url is configured')`
- `it('rejects when the templates cannot be read')`

Add to `apps/api/src/shared/utils/media-utils.test.ts` a `describe('extractMediaKeysFromValue')`:
- `it('collects keys from nested arrays, objects and JSON strings, deduplicated')`
- `it('returns no keys for null and for strings without a media URL')`

### Task 5 — Entry purge cascades skip template-held files

Approach: each of the three cascades passes its extracted keys through `withoutEntryTemplateMedia` before
`deleteR2Objects`. Reason: the copy of a template's URL in an entry is the normal case, so the entry does not own
that file.

- `handlers/delete.ts` (L59-69) and `handlers/trash.ts` (`bulkPurgeHandler`, L145-153):
  - the source is `context.get('entryTemplateRepository')` and `cdnUrl` is the same `context.env.MEDIA_CDN_URL`;
  - the filter and the delete form **one** best-effort unit. A failure of either is caught by the existing handler
    (same `ENV !== 'production'` warn and message), and the HTTP response is unchanged;
  - a filter failure deletes nothing;
  - when the filtered list is empty, `deleteR2Objects` is not called.
- `jobs/retention-sweep.ts`:
  - `RetentionSweepDependencies` (L17-26) gains a required `entryTemplateRepository: EntryTemplateValuesSource`
    (imported type from `shared/storage/entry-template-media`), with JSDoc saying it keeps template-held files on
    purge;
  - in the cleanup try (L90-95), the keys are filtered before `deleteR2Objects`, and an empty result skips it;
  - a filter failure is caught by the same `[retention-sweep] R2 cleanup failed` warn. The purge itself is never
    failed, matching L41-47 of its docblock;
  - update the docblock line "R2 media cleanup is best effort" to add "and keeps files an entry template still
    references".
- `apps/api/src/index.ts` (L140-155): pass
  `entryTemplateRepository: new D1EntryTemplateRepository(env.DB, SystemIdGenerator, SystemClock)`. Import from
  `./shared/db/repositories/entry-template.repository.d1`.

Tests:
- Unit, `apps/api/src/features/content/jobs/retention-sweep.test.ts`:
  - the `deps` object (L91-102) gains
    `entryTemplateRepository: { listAllStoredValues: vi.fn().mockResolvedValue([]) }`;
  - new `it('keeps a purged entry\'s file that an entry template references and deletes the other')`: the purged row
    carries two URLs, one held by a stored template value, and `bucketDelete` receives only the other key;
  - new `it('deletes no file and still reports the entry purged when templates cannot be read')`.

  The seed used needs a `file` branch. Build it inline the way the file builds its seeds, since this file already
  hand-builds seeds for the unit tier.
- Integration (workerd, real D1 + R2), new
  `apps/api/src/features/content/test/integration/content-entry-template-media.integration.test.ts`.
  - Docblock: entry purge cascades against real D1 and R2, and the reason the sweep is acted on directly (no HTTP
    surface, the same as `trash-retention.integration.test.ts:L8`).
  - Fixture: `CANONICAL_SEEDS` `posts`, whose field `image` (`br_06`) is a `file`. The harness gets
    `env: { MEDIA_BUCKET }` as in `settings-storage.integration.test.ts:L72-77`.
  - The local `trackMedia(key, size)` copies `settings-storage.integration.test.ts:L30-35`. Rule 3.12 is a SHOULD,
    and moving the helper means editing two existing suites, which is out of scope. The comment says so.
  - Templates are created through `POST /api/content/posts/entry-templates` with
    `values: { image: 'http://localhost/api/media/<key>' }`. Entries are created through the route, trashed with
    `DELETE`, and purged as in each test.
  - Cases:
    - `it('purging a trashed entry keeps a file an entry template still references')`: the act is
      `DELETE …?purge=true`. Expect 200, and the R2 object, the `media_objects` row and the storage counter
      unchanged.
    - `it('purging a trashed entry deletes its file when no entry template references it')`: the control. Expect
      the object and the row gone and the counter decremented.
    - `it('purging after the template was deleted deletes the file')`: the template is deleted in the arrange step.
      This proves the check reads current state.
    - `it('bulk-purge keeps the template-held file and deletes the other file of the batch')`.
    - `it('the retention sweep keeps a template-held file of the entry it purges')`: the act is
      `runRetentionSweep`, with deps built as in `trash-retention.integration.test.ts:L91-110` plus
      `entryTemplateRepository`, at `harness.clock.nowSeconds() + 15 days`. A comment explains the magic value: the
      default retention is 14 days.

### Task 6 — Seed purge keeps files referenced by other seeds' templates

Approach: the purging phase of `runSeedMediaPurgeStep` (`seed-media-purge.ts:L35-46`) filters each page of staged
keys through `withoutEntryTemplateMedia`, once per step. Each key is either deleted (`bucket.delete` +
`completeKey`, as today) or released with `repository.unstageKey`. Reason: `dropAndStartPurge` already deleted the
purged seed's own templates in the same batch that started `purging`. So at this point every remaining template
belongs to another seed, and the check means exactly "other seeds", with no slug parameter. Checking at delete time
also covers a template written after staging.

Rules:
- `SeedMediaPurgeDependencies` (L19-25) gains a required `entryTemplateRepository: EntryTemplateValuesSource`.
- The staging phases (`live`, `drafts`) are unchanged.
- A filter failure throws out of the step. The `finally` releases the lease, nothing on that page is deleted, and the
  queue or cron retries it, as it does for any transient failure today.
- The page-size logic is unchanged. A page whose keys are all released still counts toward `KEY_PAGE_SIZE`, so
  `finish` runs exactly when fewer than 25 keys were listed.
- Known limit, documented and not fixed here: a file referenced only by the purged seed's own templates (and by none
  of its entries) is never staged. It stays in R2 and appears in the storage orphan report.

Wiring:
- `apps/api/src/index.ts` queue job (L87-93): `new D1EntryTemplateRepository(env.DB, context.idGenerator,
  context.clock)`.
- Cron (L125-128): one instance built with `SystemIdGenerator` and `SystemClock`, next to `purgeRepository`
  (L116).
- The test helpers pass `new D1EntryTemplateRepository(env.DB, SystemIdGenerator, harness.clock)`:
  - `seed-media-purge.integration.test.ts`: `drainPurge` (L69) and the direct call at L177;
  - `seed-repeater-media-purge.integration.test.ts` (L98);
  - `seed-atomicity.integration.test.ts` (L110).

  This is wiring only, and no expectation changes.

Tests: integration (workerd, real D1 + R2), add to `seed-media-purge.integration.test.ts`, reusing `arrangeMedia`
(L51) and `drainPurge`:
- `it("keeps a staged file that another seed's entry template references and counts only deleted files")`:
  - arrange: a `posts` template whose `image` is `http://localhost/api/media/live.png`;
  - act: drain the purge of `purge_articles`;
  - assert: phase `done`, `stagedCount` 1, `purgedCount` 1, `live.png` still in R2 and in `media_objects`,
    `draft.png` gone.
- `it("deletes a file referenced by the purged seed's own entry template along with the seed")`: a `purge_articles`
  template holds `live.png`. Both files are gone and the counts are 2/2.

### Task 7 — Storage report coverage

Tests: integration, add to `settings-storage.integration.test.ts`, with a local helper `referenceFromEntryTemplate(key)`
next to `referenceFromAvatar` (L53). It posts a `posts` template whose `image` is the media URL.
- Under `GET /api/settings/storage`: `it('excludes a file referenced only by an entry template from the orphans')`.
  `orphanTotal` stays 51 and the key is absent.
- Under `POST …/orphans/delete`: `it('refuses to delete a key an entry template references')`. Expect 409
  `settings-storage-orphan-referenced`, `keys: [KEY]`, the R2 object present, the row still tracked and the counter
  at 1000.

Add `const TEMPLATE_KEY = 'template-cover.png'` beside the other key constants (L20-23), and include it in the
`beforeEach` bucket delete (L81).

### Task 8 — Docs

- `docs/reference/internal-content.md`:
  - L420 "Cascade behaviour (purge only)": add "A key that an entry template still references is skipped, so the
    template and the entries created from it keep the file."
  - L616 (bulk purge): the same clause.
  - Entry Templates section (from L656): add a `### Media references` subsection with these points:
    - files in template values count as referenced in the storage report, the orphan cleanup (409) and the
      unused-media widget;
    - entry and seed purges keep them;
    - sealed (confidential) values are not inspected;
    - a file used only by a purged seed's own templates stays and shows in the storage report.
- `docs/reference/media-engine.md`:
  - L216: "not referenced by content" becomes "not referenced by content, entry templates or a user avatar".
  - L249 (409 row): "A live or draft content field, an entry template or an active avatar references the key."
- `docs/reference/seed-builder.md` L205: after the counters sentence, add "A staged file that an entry template of
  another seed references is kept and leaves `stagedCount`."

No catalog summary changes: no operation's contract changes.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

- `packages/core`: `pnpm run build`; `npx tsc --noEmit`.
- `packages/testing`, `apps/api`, `apps/dashboard`: `npx tsc --noEmit` (the dashboard checks that the core interface
  change leaks nowhere).
- `apps/api` unit: `npx vitest run src/shared/storage/entry-template-media.test.ts src/shared/utils/media-utils.test.ts
  src/shared/db/repositories/d1-content-scan.repository.test.ts src/shared/db/repositories/cached-content-scan.repository.test.ts
  src/features/content/jobs/retention-sweep.test.ts src/features/seeds/seeds.test.ts src/features/settings/settings.handler.test.ts`
- `apps/api` workers: `npx vitest run --config vitest.workers.config.ts
  src/features/content/test/integration/content-entry-template-media.integration.test.ts
  src/features/content/test/integration/soft-delete.integration.test.ts
  src/features/content/test/integration/trash-retention.integration.test.ts
  src/features/settings/test/integration src/features/stats/test/integration
  src/features/seeds/test/integration/seed-media-purge.integration.test.ts
  src/features/seeds/test/integration/seed-repeater-media-purge.integration.test.ts
  src/features/seeds/test/integration/seed-atomicity.integration.test.ts
  src/features/content/test/integration/content-entry-templates.integration.test.ts`
- `pnpm lint`
- `pnpm beech test --diff`
- `graphify update .`

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `IEntryTemplateRepository.listAllStoredValues` and `ISeedMediaPurgeRepository.unstageKey` exist with the exact
      signatures and JSDoc of Task 1; core adds no other export.
- [ ] `GET /api/settings/storage`, `GET /stats/unused-media` and `GET /stats/media-library` treat a key in a plain
      template value as referenced; `POST /api/settings/storage/orphans/delete` refuses it with 409
      `settings-storage-orphan-referenced`; no settings or stats handler file changed.
- [ ] Single purge, bulk purge and the retention sweep never delete an object a template references; other keys of
      the same entry are still deleted; a failure to read templates deletes nothing and never fails the purge.
- [ ] The seed purge keeps a staged key referenced by another seed's template, without untracking it or touching the
      storage counter; at `done`, `stagedCount === purgedCount` and both count deleted objects only; a key held by
      the purged seed's own template is deleted.
- [ ] `unstageKey` is idempotent (EXISTS-guarded decrement before the delete) and lease-guarded like `completeKey`.
- [ ] Sealed (`{ enc }`) template values are never decrypted by the scan or the filter.
- [ ] `deleteR2Objects`, `DELETE /api/upload/:key` and `CachedContentScanRepository` are unchanged.
- [ ] `withoutEntryTemplateMedia` lives in `apps/api/src/shared/storage/`; no file under `apps/api/src/features/`
      imports another feature.
- [ ] `RetentionSweepDependencies` and `SeedMediaPurgeDependencies` take `entryTemplateRepository` as a required
      field, and all three `index.ts` sites pass it.
- [ ] No route, RBAC row, permission, scope, catalog entry, problem type, migration or table; no `apps/dashboard` or
      `packages/mcp` file changed.
- [ ] Docs updated as in Task 8.
- [ ] Tests follow `testing_conventions.md` (tier, placement, SPDX, four zones, state asserted after every write and
      unchanged after every refusal).
- [ ] All Section 5 commands pass.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- **Media Library "used by" view (#1108 API, #1109 dashboard).** Neither exists yet. When #1108 builds its usage
  lookup, it must count entry templates. Record that on the issue, but do not build the view here. The roadmap's
  original "usage view" deliverable moves there.
- **Cross-entry protection on purge.** Cascades still do not check whether *another entry* uses the same file. This
  is pre-existing. Templates keep it covered while the template exists. After a template drops or changes its file,
  siblings created from it are exposed again, as with any URL shared between entries today. Follow-up issue, not
  this sprint.
- Staging the purged seed's own template-only files for deletion (they surface in the storage report instead).
- Decrypting sealed template values, or CDN-form URLs in the scan oracle. Both are pre-existing scan limits that
  apply to entries too.
- Reference checks on explicit deletes (`DELETE /api/upload/:key`).
- A reference table or write-time bookkeeping of media usage.
- Dashboard work: Sprint 5 `EntryTemplatesMenuDashboard` and Sprint 6 `EntryTemplateAuthoringDashboard`
  (`backlog/ROADMAP.md` §5–6).
- MCP tool or prompt changes.
