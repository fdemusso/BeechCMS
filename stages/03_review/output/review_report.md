# Verdict
PASS

Second review, after the rework of the first `REWORK_CODE` report. One caveat needs the human's explicit acceptance (Finding 1 below): `pnpm beech test --diff` still exits 1 because of a test-selection heuristic on type-only core files. No behaviour is affected.

# Findings

1. **Accepted tool limitation, not a code defect (needs human acceptance).** `pnpm beech test --diff` exits 1. Its `packages/core` unit tier reports "no tests were run for the changed files" for 2 changed source files, `media-usage.repository.ts` and `entry-template.repository.ts`. Both are type-only: interfaces and types with no runtime code. A test could not assert anything about them. Every other tier passes. Record this in the sprint archive.

Non-blocking observations:
- `D1MediaUsageRepository.scan()` is declared without the `options` parameter that Task 3 shows (`scan(options?: { fresh?: boolean })`). TypeScript accepts it against `IMediaUsageRepository`, and the plan states that `fresh` is ignored there. It is not a deviation.
- The scan reads `content_{slug}_drafts` even when `allowDrafts` is false. `generateAddColumn` (`packages/core/src/engine/ddl/ddl.ts:246`) adds new branch columns to the live table only. A seed that once had drafts, turned them off and later gained a media-bearing branch makes the scan reject with `no such column`. The storage report and stats then fail and every purge deletes nothing. It fails safe, and the same failure already existed for seeds with `allowDrafts` on.
- Unrelated working-tree changes ride on this branch: `docs/ci/github-actions-migrations.yml` was deleted and `apps/dashboard/ci/` added, and `docs/Sprints/EntryTemplateAuthoringDashboard/` is untracked. Keep them out of this sprint's commit.
- Nothing is committed and `devs` equals HEAD, so I reviewed the working tree against `devs`.

# Verification Evidence

Commands I ran myself, not taken from `execution_log.md`:
- `packages/core`: `pnpm run build` → exit 0. `npx tsc --noEmit` → "TypeScript: No errors found".
- `apps/api`: `npx tsc --noEmit` → "TypeScript: No errors found".
- `apps/api`: `npx vitest run src/shared src/features/content src/features/seeds src/features/settings src/features/stats src/factory.docs-parity.test.ts src/factory.operations-parity.test.ts` → JSON report: 90 files, 1295 / 1295 passed, 0 failed, success true.
- `apps/api`: `npx vitest run --config vitest.workers.config.ts src/features/content src/features/seeds src/features/settings src/features/stats` (real D1 and R2) → 55 files, 533 / 533 passed, exit 0.
- `pnpm lint` → 20 / 20 tasks successful, exit 0.
- `pnpm beech test --diff` → exit 1:
  - `[packages/core] unit`: "no tests were run for the changed files" (2 source files, 0 tests), FAIL. This is the sole failure.
  - `[apps/api] unit`: 13 source + 12 test files, PASS.
  - `[apps/api] integration`: 116 files, 965 / 965 passed, PASS.
  - Changed-line coverage: 8 / 8 files meet 80%. `delete.ts`, `trash.ts` and `seed-media-purge.ts` are "NOT MEASURED" (workerd tier). Their behaviour is covered by the passing integration suites `content-media-purge`, `trash-retention` and `seed-media-purge`.
- `git grep "IContentScanRepository\|contentScanRepository\|getReferencedMediaKeys\|withoutEntryTemplateMedia\|listAllStoredValues\|CONTENT_SCAN_TTL_MS" -- apps packages docs/reference docs/features` → no matches (exit 1).
- Media-URL patterns: `MEDIA_KEY_CLASS` and the three patterns live only in `apps/api/src/shared/utils/media-utils.ts`. The scan, the purge candidates and the seed purge staging all use `extractMediaKeysFromValue` / `extractMediaKeysFromData` and `MEDIA_BEARING_BRANCH_TYPES`.

Re-check of the three findings from the first report:
- **Regression-guard comments (Rule 6.2.4): fixed.** Each new regression case now carries a "why" line naming the old gap. I checked every new case in `content-media-purge` (live, draft, trash, avatar, rich text `?w=320`, CDN, own rich text, bulk shared), `seed-media-purge` (other seed, soft-deleted seed, rich text), `settings-storage` (repeater, soft-deleted seed, CDN, confidential) and `trash-retention` (sweep keeps a live post's file).
- **Cause of the `pnpm beech test --diff` failure: confirmed.** The captured output shows the `packages/core` unit tier as the only failing tier (see above).
- **Canonical fixtures: fixed.** `d1-media-usage.repository.test.ts` takes `posts` from `CANONICAL_SEEDS` for the file, rich text, CDN, draft, trash and soft-deleted cases. The json, repeater, confidential, restricted and no-media cases use a local seed built through `defineSeed` (`seedOf`, line 41). The `br_01` / `br_02` mismatch is gone.

Code review and invariant audit (files read in full: `d1-media-usage.repository.ts`, `referenced-media.ts`, `retention-sweep.ts`, the middleware and `index.ts` wiring, the `media-utils.ts` diff):
- The contract matches Task 1. `withoutReferencedMedia` matches Task 5: an empty input returns `[]` without scanning, and the scan is always `{ fresh: true }`.
- State precedence is trash, then live, then draft. One reference per entry, with `fields` in seed order. Templates and avatars get one reference each. Restricted branches are skipped, and `content_revisions` is not read.
- A decrypt failure for a confidential value or a sealed template value rejects the scan. In the retention sweep, one scan runs after the seed loop, inside a single try/catch, and a cleanup failure never moves an id out of `purged`.
- Wiring: `types.ts:235`, `repository.middleware.ts:126–169` (cached D1 usage repository, per isolate) and `index.ts:97`, `124`, `135`, `160` (plain D1 usage repository for the queue, cron and sweep). No `entryTemplateRepository` remains in the purge paths.
- Invariants: SQL stays in `D1MediaUsageRepository`, driven by seed aliases and `resolveClassification`. No feature slice imports another: the only non-`shared` imports in these slices are `middleware/` and `public/errors`, as before. No schema change, route or dashboard edit, and nothing from SECTION 7.
- Docs: `docs/reference/media-engine.md` lists what counts as a reference, what does not, the decrypt-or-fail rule and the post-purge check. The old "not detected" sentence is gone. The 409 row in the same file and one line in `docs/features/media-engine.md` are updated.

Runtime verification: I did not run `pnpm beech dev`. The sprint changes no response shape, and the real-D1 and R2 integration suites above drive the Hono app and middleware through single purge, bulk purge, retention sweep, seed purge, the storage report and the orphan delete. I treat that as the runtime evidence.

# Sprint Documentation

- Media usage is now detected in one place: `IMediaUsageRepository.scan()` in core, implemented by `D1MediaUsageRepository`. `CachedMediaUsageRepository` serves the readers (60 s TTL, keyed on the seed registry version). The old `IContentScanRepository` and `listAllStoredValues` are gone.
- A reference is any `file`, `richtext`, `json` or `repeater` value in a live, draft or trashed entry of an active or soft-deleted seed. Confidential values are decrypted for the check. Sealed entry template values and profile pictures count too. Restricted fields and content revisions do not. A value that cannot be decrypted rejects the whole scan, so unknown is never treated as unused.
- Every reference is attributed (entry with fields and `live` / `draft` / `trash` state, template, avatar). This is the contract the "Used by" API of a later sprint consumes.
- Single purge, bulk purge, retention sweep and seed purge now delete only keys absent from a fresh scan taken after the purge. A file shared only among the rows of one bulk purge is deleted. The retention sweep scans once per run.
- One extractor and one branch set (`MEDIA_BEARING_BRANCH_TYPES`) serve the scan, the purge candidates and the seed purge staging. Rich text is now a purge candidate, and keys end at `\` and `,` as well as `?` and `#`.
- Deviations from the plan: `settings-storage-scan-cache.integration.test.ts` was updated because its SQL constant counted scans by the old avatar query. Local seeds were added to four integration suites (`trash-retention`, `seed-media-purge`, `settings-storage`, plus the repeater and confidential cases).
- Known limitations: the retention sweep's repository has no privacy service, so confidential files of a purged row stay in the bucket (clutter, never data loss). A drafts table that lacks a newer branch column makes the scan reject, which fails safe. `pnpm beech test --diff` fails on the `packages/core` unit tier because the only changed core files are type-only.

# Next step
Human gate. If you accept the `pnpm beech test --diff` limitation (Finding 1), merge the branch. This is sprint 1 of 7, so run `pnpm pipeline next` afterwards. Keep the unrelated working-tree changes out of the commit. Nothing was merged or archived.
