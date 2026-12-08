# Sprint Plan — MediaUsageDetection (Media Library, sprint 1 of 7)

Roadmap: `output/backlog/ROADMAP.md`. Brief: `stages/00_ideation/output/feature_brief.md` (§2 rules 5, 7, 11; §4
"Usage and used by", "Constraints to verify at architecture stage").

### Pre-Computation Analysis

Graph refreshed with `graphify update . --force` (34 803 nodes, 51 214 edges, 3 296 communities).

**a) God nodes touched**

| Node | Source | Degree | Why it matters here |
|------|--------|--------|---------------------|
| `createBeechApp()` | `apps/api/src/factory.ts:L108` | 192 | Builds the app every integration suite runs; the repository wiring change reaches every suite through it. |
| `D1ContentRepository` | `apps/api/src/shared/db/repositories/content.repository.d1.ts:L127` | 63 | Owns `purge` / `bulkPurge` and the encryption at write (`serializeAndProtect`, L156–182). Not modified: the purge guard runs after it returns. |
| `runRetentionSweep()` | `apps/api/src/features/content/jobs/retention-sweep.ts:L56` | 12 | Cron purge path; its dependency type changes. |
| `repositoryMiddleware()` | `apps/api/src/middleware/repository.middleware.ts:L123` | 5 (fan-out via `AppEnv`) | Binds the scan per isolate (L125, L153–160); the binding is renamed and rebuilt. |

`IContentScanRepository` (core, degree 1) has no graph dependants beyond its file: its consumers reach it through
`AppEnv.Variables`, so the rename is checked by `tsc`, not by the graph.

**b) Architectural boundaries affected**

- `@beechcms/core`: `packages/core/src/media/` gains the usage contract (`IMediaUsageRepository`, `MediaReference`,
  `MediaUsageIndex`); `packages/core/src/content/content-scan.repository.ts` is deleted;
  `IEntryTemplateRepository.listAllStoredValues` (`packages/core/src/entry-templates/entry-template.repository.ts:L42`)
  is deleted. No SQL in core.
- `apps/api` shared infrastructure: `shared/db/repositories/` (scan implementation + cache, renamed),
  `shared/storage/` (purge guard replaces `entry-template-media.ts`), `shared/utils/media-utils.ts` (one extractor,
  one branch-type set), `middleware/repository.middleware.ts`, `types.ts`, `index.ts` (queue + cron wiring).
- `apps/api` feature slices, consumers only: `content` (`handlers/delete.ts`, `handlers/trash.ts`,
  `jobs/retention-sweep.ts`), `seeds` (`seed-media-purge.ts`), `settings` (`settings.handler.ts`), `stats`
  (`stats.handler.ts`). Each imports only from `shared/`.
- `apps/dashboard`: untouched. Every response shape stays the same.

**c) `graphify affected` impact analysis**

- `graphify affected "withoutEntryTemplateMedia" --depth 2` → `deleteHandler()` (delete.ts), `bulkPurgeHandler()`
  (trash.ts), `runRetentionSweep()`, `runSeedMediaPurgeStep()`, routers `crud.router.ts` / `trash.router.ts` /
  `content/index.ts`, `seeds.destructive.ts`, `apps/api/src/index.ts`; tests `entry-template-media.test.ts`,
  `retention-sweep.test.ts`, `content-entry-template-media.integration.test.ts`, `trash-retention.integration.test.ts`
  (`runSweep()` L92), `seed-media-purge.integration.test.ts` (`drainPurge()` L67),
  `seed-repeater-media-purge.integration.test.ts` (`drainPurge()` L96), `seed-atomicity.integration.test.ts`.
  Every one is either edited below or calls the purge functions whose dependency object changes.
- `graphify affected "extractMediaKeysFromData" --depth 2` → the same four purge sites plus `seeds.helpers.ts`,
  `seeds.handler.ts`, `seeds.mcp.ts`, `setup/index.ts` (transitive importers of `seed-media-purge.ts`, which do not call
  the extractor), and `media-utils.test.ts` (both copies). The signature stays the same and only the branch set grows,
  so no importer breaks.
- `graphify affected "D1ContentScanRepository" --depth 2` → `repository.middleware.ts`, `factory.ts` /
  `createBeechApp()`, `d1-content-scan.repository.test.ts`, `apps/api/test/repository-privacy-middleware.test.ts`
  (through the factory only; it does not name the scan).
- `graphify affected "runSeedMediaPurgeStep" --depth 2` → `apps/api/src/index.ts`, the three seed purge integration
  suites. Their `drainPurge()` helpers pass the dependency object that changes.
- `graphify path "deleteHandler" "runSeedMediaPurgeStep"` → 2 hops, through the shared `withoutEntryTemplateMedia()`
  only. `graphify path "runSeedMediaPurgeStep" "runRetentionSweep"` → 2 hops, through `apps/api/src/index.ts`
  (composition root). The content and seeds slices share nothing but `shared/`.
- Tests that name the old contract (grep): `d1-content-scan.repository.test.ts`, `cached-content-scan.repository.test.ts`,
  `settings.handler.test.ts`. Nothing in `apps/dashboard` or `packages/*` other than core references it.

### VETO Audit

- **YAGNI.** The sprint adds one contract, one implementation (a rename of the existing scan), one cache (a rename),
  one guard (a replacement), and no route, table or migration. The reference attribution (`MediaReference`) is
  included now because the contract is the brief's "single largest design decision" (§4). Sprint 4 consumes it
  unchanged, and adding it later would reopen every caller. It costs two extra columns per scanned row (`id`,
  `deleted_at`). A write-time reference table was rejected (see ROADMAP decisions): it multiplies write paths and
  risks under-reporting. → PASS.
- **Botanical invariant.** No D1 query is added to a handler. Every SQL statement lives in
  `D1MediaUsageRepository` behind the core contract, as the scan does today. Column names come from the seed definition
  (`branch.alias`, the physical column name used by the existing scan at `d1-content-scan.repository.ts:L22` and by
  the seed purge at `seed-media-purge.ts:L58–62`), never hardcoded. Classification comes from
  `resolveClassification(branch)`. Branch IDs (`br_XX`) key the template blobs and are only read, never written.
  → PASS.
- **VSA.** The guard, the extractor and the scan live in `apps/api/src/shared/`. `content`, `seeds`, `settings` and
  `stats` import from `shared/` only, with zero imports between feature slices (confirmed by `graphify path` above).
  → PASS.
- **Cloudflare purity.** D1 reads only, R2 deletes through the existing `deleteR2Objects` and seed purge steps, no new
  binding, no background job, no schema change. → PASS.

No violation found. Plan proceeds unchanged.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Every other part of the Media Library stands on one answer: "is this file used, and by what?" Today there are two
answers, and they disagree in ways that already destroy data:

- **The storage report and the orphan cleanup** (`D1ContentScanRepository`) read `file`, `richtext` and `json` columns
  of **active** seeds only. They do not read `repeater` columns. They match `/api/media/<key>` with a regex that does
  not stop at `?`, so a rich-text image served as `/api/media/<key>?w=320` counts as a different key. They do not
  understand the CDN URL form, and they cannot see confidential (encrypted) values. Each gap marks a used file as an
  orphan, and the orphan cleanup then deletes it.
- **The four purge paths** (single purge, bulk purge, retention sweep, seed purge) extract candidates from `file`,
  `json` and `repeater` only, and protect them against entry templates only (`withoutEntryTemplateMedia`). A file
  shared with another entry, a draft, a trashed entry, an avatar or a soft-deleted seed is deleted with the purged
  entry. Sealed template values are skipped.

The brief makes the unification mandatory (rule 5) and the purge protection part of the feature (rule 7). Both must
land before the picker makes shared files normal (Sprint 7) and before the library offers "unused" and "delete"
(Sprints 4 and 6). The sprint is API-internal: no route, no response shape, no permission and no UI changes. It can
merge alone and fixes the live data-loss paths immediately.

- **VSA:** the detection and the purge guard are shared infrastructure (`apps/api/src/shared/`), consumed by four
  slices. No slice imports another.
- **Botanical:** the contract is in `@beechcms/core`, and the D1 implementation reads only through the seed
  definitions. The privacy service decrypts exactly the branches whose classification resolves to `encrypt`.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Contract and implementation**
- `IContentScanRepository.getReferencedMediaKeys(seeds, { fresh })` → `Set<string>`
  (`packages/core/src/content/content-scan.repository.ts:L6–15`), exported at `packages/core/src/index.ts:L72`.
- `D1ContentScanRepository` (`apps/api/src/shared/db/repositories/d1-content-scan.repository.ts`):
  - branch set `file | richtext | json` (L10);
  - live table, plus the drafts table only when `allowDrafts` (L24);
  - `users.avatar_url` (L33) and `entry_templates.field_values` (L38), read raw;
  - its own regex, which stops at `"'\s\\,}]` but not at `?` (L47);
  - a missing table returns `[]`, and any other failure throws (L57–66).
- `CachedContentScanRepository` (`cached-content-scan.repository.ts`): `CONTENT_SCAN_TTL_MS = 60_000` (L8),
  signature = seed slugs/branches (L33), shared in-flight promise, failed scans not cached (L42).

**Wiring**
- `AppEnv.Variables.contentScanRepository` (`apps/api/src/types.ts:L235`).
- `repositoryMiddleware`:
  - override key at L66;
  - per-isolate cache holder at L125;
  - privacy service at L131 (`PrivacyService` when `PRIVACY_MASTER_KEY` is set, else `UnconfiguredPrivacyService`);
  - the scan bound at L153–160;
  - `seedRepository` bound at L195 through `resolveD1SeedRepository` (L106).
- Middleware order: `repositoryMiddleware` runs before `seedRegistryMiddleware`
  (`apps/api/src/middleware/seed-registry.middleware.ts:L13`), so the scan cannot depend on `seedRegistry`. It does
  not need to: it reads `ISeedRepository.listAll()` (`packages/core/src/content/seed.repository.ts:L27`, active +
  soft-deleted `SeedRecord`s) itself.
- The registry (`seedRegistry.all()`) holds active seeds only (`listActive`, `seed.repository.ts:L19–25`). Today's
  callers pass it, so soft-deleted seeds, whose entries are restorable, are never scanned.

**Consumers**
- `settings.handler.ts`: storage report L423–424 (cached), orphan delete L476 (`fresh: true`), response shape
  L440–450 / L486–490.
- `stats.handler.ts`: `media-library` L115–117 (adds referenced-but-untracked keys, L119–134), `unused-media`
  L153, L163–164.
- Purge guard `withoutEntryTemplateMedia(keys, templates, cdnUrl)` (`apps/api/src/shared/storage/entry-template-media.ts:L16`):
  - `content/handlers/delete.ts:L60–74`, after `repository.purge`;
  - `content/handlers/trash.ts:L146–158`, after `bulkPurge`;
  - `content/jobs/retention-sweep.ts:L94–103`, per purged entry, with dependency type L25–28;
  - `seeds/seed-media-purge.ts:L38–49`, purging phase; staging filter L58–60; dependency type L20–28.
- Composition root `apps/api/src/index.ts`: queue purge job L86–97, cron seed purge L118–137, retention sweep
  L139–164. None of them builds a privacy service.

**Extraction**
- `apps/api/src/shared/utils/media-utils.ts`:
  - patterns at L14–15 and the CDN regex at L43 and L82 stop at `?#\s"'`<>()[]{}` (not at `\` or `,`);
  - `extractMediaKeysFromData` (L124) reads `file | json | repeater` (L131), not `richtext`;
  - `extractMediaKeysFromValue` (L140) walks any value, parsing JSON strings (L64–73).
- Storage keys only ever contain `[a-zA-Z0-9._\-/]` (`sanitizeStorageKey`, `features/upload/index.ts:L59–69`;
  confirm-time key regex L226), so adding `\` and `,` to the terminators cannot shorten a real key.

**Encryption**
- At write, a branch with `resolveClassification(branch).storage === 'encrypt'` stores
  `privacyService.encrypt(serialized)` (`content.repository.d1.ts:L165–173`).
- `PrivacyService.decrypt` returns non-`v1:` input unchanged (`packages/core/src/engine/privacy/privacy.service.ts:L119–121`).
- `UnconfiguredPrivacyService.decrypt` throws `PrivacyNotConfiguredError` on `v1:` input (L174–175).
- Template values: `StoredEntryTemplateValue = { v } | { enc }`, where `enc = encrypt(JSON.stringify(value))`
  (`packages/core/src/entry-templates/entry-template.ts:L39–42`, L126–128; the decrypt pattern is at L167).

**Soft delete and drafts**
- Every content table carries `deleted_at` (`packages/core/src/engine/query/active-clause.ts:L13–21`; trashed =
  `deleted_at IS NOT NULL`).
- Drafts table `content_{slug}_drafts` is keyed by `entry_id` (`packages/core/src/engine/ddl/ddl.ts:L212`).

**Docs**
- `docs/reference/media-engine.md:L233` states that references outside `file` fields are not detected (outdated).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Core (`packages/core`)
- CREATE `src/media/media-usage.repository.ts`: contract + types (Task 1).
- EDIT `src/index.ts`: export the new module at the place of L72; drop the `content-scan.repository.js` export.
- DELETE `src/content/content-scan.repository.ts`.
- EDIT `src/entry-templates/entry-template.repository.ts`: delete `listAllStoredValues` (L39–42) (Task 6).

API (`apps/api`)
- EDIT `src/shared/utils/media-utils.ts`: `MEDIA_BEARING_BRANCH_TYPES`, unified terminators (Task 2).
- `git mv src/shared/db/repositories/d1-content-scan.repository.ts → d1-media-usage.repository.ts`, then rewrite
  as `D1MediaUsageRepository` (Task 3).
- `git mv src/shared/db/repositories/cached-content-scan.repository.ts → cached-media-usage.repository.ts`, then
  adapt as `CachedMediaUsageRepository` (Task 4).
- CREATE `src/shared/storage/referenced-media.ts` (`withoutReferencedMedia`). DELETE
  `src/shared/storage/entry-template-media.ts` and `entry-template-media.test.ts` (Task 5).
- EDIT `src/shared/db/repositories/entry-template.repository.d1.ts`: delete `listAllStoredValues` (L75–78) (Task 6).
- EDIT `src/types.ts` (L13 import, L235), `src/middleware/repository.middleware.ts` (L44, L66, L125, L153–160),
  `src/index.ts` (L86–164) (Task 7).
- EDIT `src/features/content/handlers/delete.ts`, `src/features/content/handlers/trash.ts`,
  `src/features/content/jobs/retention-sweep.ts`, `src/features/seeds/seed-media-purge.ts` (Task 8).
- EDIT `src/features/settings/settings.handler.ts`, `src/features/stats/stats.handler.ts` (Task 9).
- Tests: see Task 10.

Docs
- EDIT `docs/reference/media-engine.md` (L233 paragraph and any purge-cascade statement), and
  `docs/features/media-engine.md` wherever it describes reference detection or purge cascades (Task 11).

Excluded: routes, permissions, migrations, dashboard, catalog, MCP.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Core contract `packages/core/src/media/media-usage.repository.ts`

Replace `IContentScanRepository` with a usage index that keeps the source of each reference. The method takes no
seed list, because the registry holds active seeds only and the detection must also see soft-deleted seeds
(SECTION 2). Header MIT like the rest of core. Verbatim building blocks:

```ts
/** Where an entry holds a file. `trash`: the entry row is trashed. `draft`: only its unpublished draft holds it. */
export type MediaEntryReferenceState = 'live' | 'draft' | 'trash'

export type MediaReference =
  | {
      kind: 'entry'
      seedSlug: string
      entryId: string
      /** Branch aliases holding the file, in seed definition order, deduplicated across live row and draft. */
      fields: string[]
      state: MediaEntryReferenceState
    }
  | { kind: 'entry_template'; seedSlug: string; templateId: string }
  | { kind: 'avatar'; userId: string }

export interface MediaUsageIndex {
  /**
   * Every referenced storage key (decoded, as in `media_objects.key`) mapped to its references, one per source.
   * A key absent from the map is referenced by nothing BeechCMS stores.
   */
  readonly references: ReadonlyMap<string, readonly MediaReference[]>
}

export interface IMediaUsageRepository {
  /**
   * The single detection of media usage (feature brief §2 rule 5): every read, delete and purge decision uses it.
   * Covers live, draft and trashed entries of active and soft-deleted seeds, entry templates (sealed values
   * included) and profile pictures. Never under-reports: a value it cannot read rejects the whole scan.
   *
   * A caching implementation may answer from a recent scan; `fresh` forces a new one and is required before any
   * destructive decision.
   */
  scan(options?: { fresh?: boolean }): Promise<MediaUsageIndex>
}
```

Rules:
- An entry contributes **one** reference, even when the file appears in several fields, in several repeater items,
  or in both the live row and its draft.
- State precedence for that one reference:
  1. the live row is trashed → `trash`;
  2. otherwise, the live row holds the file → `live`;
  3. otherwise → `draft`.
- A draft whose live row does not exist counts as `draft`.

### Task 2 — One extractor and one branch-type set (`apps/api/src/shared/utils/media-utils.ts`)

- Export `MEDIA_BEARING_BRANCH_TYPES: ReadonlySet<Branch['type']> = new Set(['file', 'richtext', 'json', 'repeater'])`.
  Comment the why: a rich text body or a JSON value can embed a media URL as freely as a file branch, and a repeater
  stores its items as JSON (reuse the wording of `d1-content-scan.repository.ts:L8–9`).
- `extractMediaKeysFromData` (L124) filters with `MEDIA_BEARING_BRANCH_TYPES` instead of its inline condition (L131).
  Rich text joins the purge candidates: a purged entry's unshared embedded image is now deleted instead of leaking.
  Update the JSDoc (L114–123, Italian, leave the language as is) to list the four types.
- One terminator character class for the three patterns (L14, L15, L43 and L82 build the same class): today's set
  plus `\` and `,`. That is the union of the two current extractors. Keys cannot contain either character (SECTION 2),
  so a JSON-escaped string ending in `\"` or a comma-separated list no longer glues the next character to the key.
  Keep the stop at `?` and `#`: a transform URL (`/api/media/<key>?w=320`) must map to `<key>`.
- No other change: same exports, same signatures, same decoding (`safeDecodeKey`), same JSON-string recursion.

### Task 3 — `D1MediaUsageRepository` (`apps/api/src/shared/db/repositories/d1-media-usage.repository.ts`)

`git mv` from `d1-content-scan.repository.ts`, then rewrite. Signature:

```ts
export class D1MediaUsageRepository implements IMediaUsageRepository {
  constructor(
    db: D1Database,
    seeds: Pick<ISeedRepository, 'listAll'>,
    privacy: IPrivacyService,
    cdnUrl?: string,
  )
  scan(options?: { fresh?: boolean }): Promise<MediaUsageIndex>   // `fresh` ignored: this implementation never caches
}
```

Behaviour, in scan order:
1. **Seeds.** Iterate over `seeds.listAll()` (active and `deleted`). For each seed:
   - The scanned branches are those whose type is in `MEDIA_BEARING_BRANCH_TYPES` and whose
     `resolveClassification(branch).storage !== 'hash'`. Restricted values are hashes: no URL can be recovered from
     them and nothing can resolve the file through them. Comment this at the filter.
   - A seed with no scanned branch is skipped.
2. **Live table** `content_{slug}`: select `id`, `deleted_at` and the scanned aliases. Keep the existing tolerance:
   "no such table" → no rows, any other failure rejects (`readColumns`, L57–66, comment included).
3. **Drafts table** `content_{slug}_drafts`: select `entry_id` and the scanned aliases. Read it **whether or not**
   `allowDrafts` is set now. A seed that stopped allowing drafts may still hold draft rows, and a missing table is
   already tolerated. (Today L24 skips it.)
4. **Per value.** For each non-null value of a scanned branch:
   - When the branch's storage is `encrypt` and the value is a string, pass it through `privacy.decrypt` first
     (plaintext passes unchanged, SECTION 2).
   - Then collect keys with `extractMediaKeysFromValue(value, cdnUrl)`. This one call replaces the private regex
     (L44–55), so the scan and the purges share one extractor.
   - Decryption throws for a missing key or a bad ciphertext. Let it reject the scan: an unreadable value is
     "unknown", never "unused" (brief rule 11).
5. **Entry references.** Fold the per-row keys into one reference per `(seedSlug, entryId)` following Task 1's state
   rule. `fields` lists the aliases in seed order.
6. **Entry templates.** `SELECT id, seed_slug, field_values FROM entry_templates` (same table tolerance).
   - Parse the blob. For each envelope: `{ v }` → extract from `v`; `{ enc }` → `JSON.parse(await privacy.decrypt(enc))`,
     then extract (pattern: `entry-template.ts:L167`). Any failure rejects.
   - One `entry_template` reference per template.
   - All templates are read, including those of soft-deleted seeds, which are restorable with their seed.
7. **Avatars.** `SELECT id, avatar_url FROM users WHERE avatar_url IS NOT NULL`. One `avatar` reference per user
   whose URL yields a key. Keep the comment of L31–32.
8. Return the index. A key gets one entry in the map, with references in the order found (seeds in `listAll` order,
   then templates, then avatars). Order is not part of the contract.

Do not read `content_revisions`: history is not a reference (ROADMAP decisions).

### Task 4 — `CachedMediaUsageRepository` (`cached-media-usage.repository.ts`)

`git mv` from `cached-content-scan.repository.ts`, rename the class and the constant `CONTENT_SCAN_TTL_MS` →
`MEDIA_USAGE_TTL_MS` (value unchanged, `60_000`). Constructor:

```ts
constructor(
  inner: IMediaUsageRepository,
  clock: IClock,
  seeds: Pick<ISeedRepository, 'getRegistryVersion'>,
  ttlMs: number = MEDIA_USAGE_TTL_MS,
)
```

- The cache signature becomes the seed registry version (`getRegistryVersion()`, `seed.repository.ts:L38`), read on
  every non-fresh call. The seed list is no longer an argument. The version is bumped by every seed mutation
  (`seeds.handler.ts`, `setup/index.ts`), including soft delete and restore, which change the scanned tables.
- Everything else is kept: one shared in-flight scan, TTL, `fresh` bypass that replaces the cached entry, failed
  scans evicted (L35–45). Update the class docblock (#840 reference kept) to name the library, the storage report and
  the stats as readers.

### Task 5 — Purge guard `apps/api/src/shared/storage/referenced-media.ts`

```ts
/**
 * `keys` minus every key the usage index still references, in the original order. Always scans fresh.
 * Call it after the purge has committed, so the purged rows no longer count. Rejects when the scan rejects;
 * callers then delete nothing.
 */
export async function withoutReferencedMedia(
  keys: string[],
  usage: Pick<IMediaUsageRepository, 'scan'>,
): Promise<string[]>
```

- Empty input → `[]` without scanning. Duplicates are not removed here (`deleteR2Objects` already dedupes,
  `upload.ts:L46`).
- Delete `entry-template-media.ts` and its test. `EntryTemplateValuesSource` disappears with it.

### Task 6 — Remove `listAllStoredValues`

Its only consumer was `withoutEntryTemplateMedia`. Delete it from `IEntryTemplateRepository`
(`entry-template.repository.ts:L39–42`, JSDoc included) and from `D1EntryTemplateRepository`
(`entry-template.repository.d1.ts:L75–78`). If `parseValues` loses its last caller, keep it: the other readers in
that file use it (verify with grep before deleting anything).

### Task 7 — Wiring

- `types.ts`: import `IMediaUsageRepository` instead of `IContentScanRepository` (L13). Rename the variable
  `contentScanRepository` → `mediaUsageRepository` (L235).
- `repository.middleware.ts`:
  - Rename the override key (L66) and the import (L44). Rename the per-isolate holder (L125); it stays keyed by the
    database binding.
  - Resolve the seed repository once, before the scan is built, as
    `overrides?.seedRepository ?? resolveD1SeedRepository(database)`. Reuse that value at L195 instead of resolving
    it twice.
  - Build the default as `new CachedMediaUsageRepository(new D1MediaUsageRepository(database, seedRepository,
    privacyService, context.env.MEDIA_CDN_URL), resolvedClock, seedRepository)`. The isolate-level instance captures
    the first request's privacy service and CDN URL. Both come from `env`, which is constant per isolate; say so in
    the comment at L125.
- `apps/api/src/index.ts`:
  - Queue purge job (L86–97) and cron seed purge (L118–137): replace `entryTemplateRepository` with
    `mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), privacy, env.MEDIA_CDN_URL)`.
    In the cron, reuse the existing `seedRepository` (L112).
  - Retention sweep (L139–164) uses the same instance. Build `privacy` with the same expression as
    `repository.middleware.ts:L131`, once per handler.
  - Drop the now-unused `D1EntryTemplateRepository` import if nothing else in the file uses it.
  - No cache in these contexts: every guard call is fresh anyway.

### Task 8 — Purge paths use the guard

All four keep their current failure semantics: the purge of the row has succeeded, the media cleanup is best effort,
and a guard or delete failure deletes nothing more and is logged as today.

- `content/handlers/delete.ts:L60–74`: replace `withoutEntryTemplateMedia(…, entryTemplateRepository, cdnUrl)` with
  `withoutReferencedMedia(extractMediaKeysFromData(seed, row, cdnUrl), context.get('mediaUsageRepository'))`.
- `content/handlers/trash.ts:L146–158`: the same, once for all rows of the bulk purge. Files shared only among the
  purged rows are therefore deleted. Comment it: the guard runs after `bulkPurge` committed.
- `content/jobs/retention-sweep.ts`:
  - The dependency `entryTemplateRepository: EntryTemplateValuesSource` (L25–27) becomes
    `mediaUsageRepository: Pick<IMediaUsageRepository, 'scan'>`, with the doc "Keeps files anything else still
    references when entries are purged".
  - Collect the candidate keys of every purged row of the run, then guard and delete **once**, after the seed loop.
    The run deletes at most 25 entries (`RETENTION_SWEEP_MAX_PURGES`), so one fresh scan per run replaces up to 25.
  - One try/catch around that final step, with the same `console.warn` wording, adapted to the whole run. A cleanup
    failure never moves an id out of `purged`.
  - Update the docblock sentence "keeps files an entry template still references" (L49–50) to "keeps files anything
    else still references".
- `seeds/seed-media-purge.ts`:
  - Dependency `entryTemplateRepository` (L25–26) → `mediaUsageRepository: Pick<IMediaUsageRepository, 'scan'>`.
  - The purging phase (L41) calls `withoutReferencedMedia(keys, mediaUsageRepository)`. Rewrite the comment at L40:
    the seed's tables are already dropped and its templates deleted, so any remaining reference belongs to someone
    else.
  - Staging (L58–60) filters branches with `MEDIA_BEARING_BRANCH_TYPES`, which adds rich text.
  - Keep `unstageKey` for kept keys: it is unchanged.

### Task 9 — Report and stats consumers (responses unchanged)

- `settings.handler.ts`:
  - The storage report (L423–424) calls `context.get('mediaUsageRepository').scan()` and tests membership with
    `index.references.has(key)`. Drop the `registeredSeeds` local.
  - The orphan delete (L476) calls `scan({ fresh: true })`. Same 409 `settings-storage-orphan-referenced`, same body.
- `stats.handler.ts`:
  - `media-library` (L115–117): iterate `index.references.keys()` where it iterated the set today.
  - `unused-media` (L153, L163–164): `index.references.has`.
  - Remove the `seeds` locals that become unused.
- Response shapes, status codes and pagination stay byte-for-byte the same. They now also count references from
  soft-deleted seeds, repeaters, CDN URLs, transform URLs, confidential values and sealed template values. That is
  the intended fix, and no dashboard change follows from it.

### Task 10 — Tests

Fixtures:
- Canonical `posts` seed and users from `@beechcms/testing` everywhere they suffice.
- A repeater or a confidential `file` branch is not in the canonical set. Suites that need one declare a local seed
  with `defineSeed` and provision it with `createBeechApp({ seeds: [...] })`, exactly as
  `seeds/test/integration/seed-repeater-media-purge.integration.test.ts:L14–40` does (Rule 3.7 is respected: the
  engine creates the table).
- Confidential integration cases pass `PRIVACY_MASTER_KEY` (a 32+ character test literal, as in
  `apps/api/test/repository-privacy-middleware.test.ts:L41`) through the harness `env` option, which already carries
  `MEDIA_BUCKET` (`content-entry-template-media.integration.test.ts:L79–83`).
- CDN cases pass `MEDIA_CDN_URL`.
- Unit cases use the real `PrivacyService` with a test key (pure WebCrypto, no I/O; Rule 3.10: never mock a pure
  collaborator) and `UnconfiguredPrivacyService` for the failure case.

**Unit — `apps/api/src/shared/db/repositories/d1-media-usage.repository.test.ts`** (`git mv` of
`d1-content-scan.repository.test.ts`; keep its local fake D1 and its eleven cases, re-expressed on `scan()` and
`references`; the `#736` regression comments stay). Seed source: `{ listAll }` returning `SeedRecord`s built from
canonical `posts`. New `it()`s:
- reads the tables of a soft-deleted seed and reports its entry's file
- reports a key held only inside a repeater column
- maps a rich-text `/api/media/<key>?w=320` to `<key>`
- recognises a reference in CDN form when a CDN url is configured
- decrypts a confidential file column and reports its key
- rejects when a confidential value cannot be decrypted (`UnconfiguredPrivacyService`)
- never selects a restricted branch's column
- decrypts a sealed entry template value and attributes it to the template's seed and id
- reads the drafts table of a seed whose `allowDrafts` is false
- gives an entry holding the file in two fields and in its draft one `live` reference listing both fields
- marks a reference held only by a draft as `draft`, and one held by a trashed row as `trash`
- attributes an avatar reference to its user id

**Unit — `apps/api/src/shared/db/repositories/cached-media-usage.repository.test.ts`** (`git mv`; keep the six cases;
fixture `FixedClock`). Replace "does not reuse a scan taken for a different seed schema" with:
- does not reuse a scan taken under a different seed registry version

**Unit — `apps/api/src/shared/storage/referenced-media.test.ts`** (new; `scan` as a `vi.fn` boundary):
- removes every key the index references and keeps the others in their order
- always asks for a fresh scan
- returns an empty list for no keys without scanning
- rejects when the scan rejects

**Unit — `apps/api/src/shared/utils/media-utils.test.ts`** (existing file, add):
- `extractMediaKeysFromData` collects a key from a rich text branch
- `extractMediaKeysFromValue` stops a key at a backslash and at a comma

**Unit — `apps/api/src/features/content/jobs/retention-sweep.test.ts`** (existing):
- Swap the `listAllStoredValues` double (L62, L92, L104) for a `scan` double returning an index.
- Replace L222's case with "keeps a purged entry's file the usage index still references and deletes the other".
- Keep the failure case at L242, now with the scan rejecting.
- Add "scans usage once per run, after the last purge of the run".

**Unit — `apps/api/src/features/settings/settings.handler.test.ts`**: rename the mocked variable and return an index.
No new case.

**Integration (real D1 + R2) — `apps/api/src/features/content/test/integration/content-media-purge.integration.test.ts`**
(`git mv` of `content-entry-template-media.integration.test.ts`; describe `content slice — media purge (real D1 and
R2)`; keep its five cases and helpers). Each case asserts the response status, then the R2 object, the
`media_objects` row and the storage counter (zone 4, as the existing cases do). New `it()`s:
- purging a trashed post keeps a file another live post references
- purging a trashed post keeps a file another post's unpublished draft references
- purging a trashed post keeps a file another trashed post references
- purging a trashed post keeps a file that is a user's active avatar
- purging a trashed post keeps a file another post embeds in its rich text body with `?w=320`
- purging a trashed post keeps a file another post references in CDN form
- purging a trashed post deletes a file embedded only in its own rich text body
- bulk-purging two posts that share one file deletes the file

**Integration — `apps/api/src/features/content/test/integration/trash-retention.integration.test.ts`**:
- `runSweep()` (L92) passes `mediaUsageRepository` instead of `entryTemplateRepository`.
- Add "the retention sweep keeps a file another live post references".

**Integration — `apps/api/src/features/seeds/test/integration/seed-media-purge.integration.test.ts`**:
- `drainPurge()` (L67) passes `mediaUsageRepository`. Apply the same change to `seed-repeater-media-purge.integration.test.ts`
  (L96) and to `seed-atomicity.integration.test.ts`.
- Add "keeps a staged file that a post of another seed references".
- Add "keeps a staged file that an entry of a soft-deleted seed references".
- Add "stages and deletes a file embedded only in the purged seed's rich text".

**Integration — `apps/api/src/features/settings/test/integration/settings-storage.integration.test.ts`** (add under
`GET /api/settings/storage` unless noted):
- excludes a file referenced only inside a repeater field
- excludes a file referenced only by an entry of a soft-deleted seed
- excludes a file referenced only in CDN form
- under `POST /api/settings/storage/orphans/delete`: refuses with 409 `settings-storage-orphan-referenced` a key held
  only by a confidential file field, and the R2 object, the row and the counter are unchanged

Comment each regression case with the mechanism it guards (Rule 6.2.4). Example: "the old scan stopped at `"` but not
at `?`, so a transform URL hid its file".

### Task 11 — Docs

`docs/reference/media-engine.md:L233`: rewrite the paragraph. It must state:
- what counts as a reference: file, rich text, JSON and repeater fields; the `/api/media/` and CDN URL forms, with
  query strings ignored; live, draft and trashed entries of active and soft-deleted seeds; confidential values
  (decrypted for the check); entry templates; profile pictures;
- what does not: restricted fields, content revisions, external sites;
- that an unreadable confidential value makes the check fail rather than report a file as unused;
- that every purge (single, bulk, retention, seed) deletes only files nothing else references, checked after the
  purge.

Apply the same correction wherever `docs/features/media-engine.md` describes detection or purge cascades (grep
"referenced", "orphan", "purge"). Plain, declarative sentences, no sprint names.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```
# packages/core
pnpm run build
npx tsc --noEmit

# apps/api
npx tsc --noEmit
npx vitest run src/shared src/features/content src/features/seeds src/features/settings src/features/stats
npx vitest run src/factory.docs-parity.test.ts src/factory.operations-parity.test.ts

# workspace
pnpm lint
pnpm beech test --diff
```

`grep -rn "IContentScanRepository\|contentScanRepository\|getReferencedMediaKeys\|withoutEntryTemplateMedia\|listAllStoredValues\|CONTENT_SCAN_TTL_MS" apps packages docs/reference docs/features`
must return nothing (archived sprint plans under `docs/Sprints/` are history and are not edited).

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `IMediaUsageRepository`, `MediaReference`, `MediaEntryReferenceState` and `MediaUsageIndex` are exported from
      `@beechcms/core` exactly as in Task 1. `IContentScanRepository` and `listAllStoredValues` no longer exist.
- [ ] One extractor (`extractMediaKeysFromValue` / `extractMediaKeysFromData`) and one branch set
      (`MEDIA_BEARING_BRANCH_TYPES`: file, richtext, json, repeater) are used by the scan, the purge candidates and
      the seed purge staging. No other media-URL regex remains in `apps/api/src` outside `media-utils.ts`.
- [ ] The scan covers active and soft-deleted seeds, live and draft tables (drafts read regardless of
      `allowDrafts`), trashed rows, entry templates with sealed values decrypted, and avatars. It skips restricted
      branches and content revisions.
- [ ] A confidential value or sealed template value that cannot be decrypted rejects the scan. No purge or orphan
      delete deletes anything in that case.
- [ ] Every reference is attributed: one per entry (fields, state `live` / `draft` / `trash`), one per template,
      one per avatar.
- [ ] Single purge, bulk purge, retention sweep and seed purge delete only keys absent from a fresh scan taken after
      the purge. The retention sweep scans once per run.
- [ ] A file shared with another entry (live, draft or trashed), a template, an avatar or an entry of a soft-deleted
      seed survives every purge path. A file shared only among the rows of one bulk purge is deleted.
- [ ] `GET /api/settings/storage`, `POST /api/settings/storage/orphans/delete`, `GET /api/content/stats/media-library`
      and `GET /api/content/stats/unused-media` keep their status codes and response shapes. Only their notion of
      "referenced" widens.
- [ ] No feature slice imports another. The guard, the scan and the extractor live under `apps/api/src/shared/`.
- [ ] Every test of Task 10 exists and passes. The old `entry-template-media` tests are removed, and their behaviours
      are covered by `referenced-media.test.ts` and `content-media-purge.integration.test.ts`. The sealed-value case
      is inverted on purpose: sealed values now count.
- [ ] SECTION 5 commands pass. The grep returns nothing.
- [ ] `docs/reference/media-engine.md` no longer says references outside `file` fields go undetected.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Media permissions, the migration of roles, route re-gating, OAuth scope mapping, the role editor → ROADMAP Sprint 2
  (`MediaPermissions`).
- Folders, display names, the library listing, search, sort, rename, move → Sprint 3 (`MediaFoldersApi`).
- "Used by" with entry titles and the seed-read filter, the `unused` listing filter, the single deletion path with
  confirmation for used files, re-routing `DELETE /api/upload/:key` and the orphan delete through it → Sprint 4
  (`MediaUsageAndDeleteApi`). In this sprint `DELETE /api/upload/:key` keeps deleting without a usage check, as today.
- Any dashboard change, including the Settings storage section and the home media widgets → Sprints 5–7.
- Retiring `/api/settings/storage/orphans/delete`, `/api/content/stats/media-library`, `/api/content/stats/unused-media`
  → Sprint 6.
- Making purges extract candidates from confidential columns of the purged row: the retention sweep's repository
  carries no privacy service, so those files leak to the bucket instead of being deleted. That leaves clutter, which
  the Sprint 6 `Unused` filter shows, and never data loss.
- A key-prefiltered or write-time reference store: the full scan is the contract's implementation until scale proves
  otherwise.
- Content revisions as references, external-site usage, untracked bucket objects (brief rule 13).
- Changes to `deleteR2Objects`, the deletion ledger, the storage counter resync, public serving, transforms.
