# Execution log — MediaUsageDetection

Branch: `feature/media-usage-detection` (from `devs`). Nothing committed.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] `IMediaUsageRepository`, `MediaReference`, `MediaEntryReferenceState`, `MediaUsageIndex` exported from `@beechcms/core` as in Task 1. `IContentScanRepository` and `listAllStoredValues` removed.
- [x] One extractor and one branch set (`MEDIA_BEARING_BRANCH_TYPES`) used by the scan, the purge candidates and the seed purge staging. No other media-URL regex in `apps/api/src` outside `media-utils.ts`.
- [x] Scan covers active and soft-deleted seeds, live and draft tables (drafts read regardless of `allowDrafts`), trashed rows, entry templates with sealed values decrypted, avatars. Skips restricted branches and content revisions.
- [x] An undecryptable confidential or sealed value rejects the scan (`d1-media-usage.repository.test.ts`, `referenced-media.test.ts`).
- [x] Every reference attributed: one per entry (fields, state `live`/`draft`/`trash`), one per template, one per avatar.
- [x] Single purge, bulk purge, retention sweep and seed purge delete only keys absent from a fresh scan taken after the purge. Retention sweep scans once per run.
- [x] A file shared with another entry (live, draft, trashed), a template, an avatar or an entry of a soft-deleted seed survives every purge path. A file shared only among the rows of one bulk purge is deleted.
- [x] Settings storage and stats routes keep status codes and response shapes.
- [x] No feature slice imports another. Guard, scan and extractor live under `apps/api/src/shared/`.
- [x] Every Task 10 test exists and passes. Old `entry-template-media` tests removed.
- [x] SECTION 5 commands run; grep returns nothing (see exceptions below).
- [x] `docs/reference/media-engine.md` no longer says references outside `file` fields go undetected.

## SECTION 5 — VALIDATION

| Command | Result |
|---|---|
| `packages/core`: `pnpm run build`, `npx tsc --noEmit` | pass, no errors |
| `apps/api`: `npx tsc --noEmit` | pass, no errors |
| `apps/api`: `npx vitest run src/shared src/features/content src/features/seeds src/features/settings src/features/stats` + both `factory.*-parity` tests | 1295 / 1295 unit tests pass |
| `apps/api`: `npx vitest run --config vitest.workers.config.ts` on the content, seeds and settings integration suites | 151 / 151 pass |
| `pnpm lint` | `ESLint: No issues found` |
| `pnpm beech test --diff` | `apps/api` unit and integration PASS (965 / 965 integration), changed-line coverage 8 / 8 files meet 80%. `packages/core` unit tier FAIL: "no tests were run for the changed files". The changed core files are type-only (`media-usage.repository.ts`, `entry-template.repository.ts`, `index.ts`) and no test can reach them. |
| `git grep "IContentScanRepository\|contentScanRepository\|getReferencedMediaKeys\|withoutEntryTemplateMedia\|listAllStoredValues\|CONTENT_SCAN_TTL_MS" -- apps packages docs/reference docs/features` | no matches |
| `graphify update .` | done (34 853 nodes, 51 293 edges) |

## Deviations from the plan

- `settings-storage-scan-cache.integration.test.ts`: the plan does not list it. Its `CONTENT_SCAN_SQL` constant counted scans by the old avatar query text, so it is now `SELECT id, avatar_url FROM users WHERE avatar_url IS NOT NULL` (the scan reads the user id for attribution).
- `trash-retention.integration.test.ts`: a local `ret_media` seed with a `file` branch is added to `SEEDS` for the new sweep case.
- `seed-media-purge.integration.test.ts`: `purge_articles` gains a `richtext` branch and a local `purge_keeper` seed is added, for the rich text and soft-deleted-seed cases.
- `settings-storage.integration.test.ts`: the harness now also registers three local seeds (repeater, confidential, archive) and passes `MEDIA_CDN_URL` and `PRIVACY_MASTER_KEY`.
- `stats.handler.ts`: one JSDoc line updated to match the new source of references.

## Rework (review_report.md, REWORK_CODE)

- Finding 1 fixed: one "why" comment naming the old gap added to the 13 uncommented regression cases in `content-media-purge`, `seed-media-purge`, `settings-storage` and `trash-retention` integration tests. Comments only, no behaviour change.
- Finding 2 accepted as a tool limitation (no code change): `pnpm beech test --diff` fails only on the `packages/core` unit tier ("no tests were run for the changed files"). The changed core files are type-only, so a test for them would assert nothing. `apps/api` unit and integration tiers pass. Record in the sprint archive.
- Finding 3 fixed: `d1-media-usage.repository.test.ts` now uses the canonical `posts` seed from `@beechcms/testing` (`body` richtext, `image` file) for every file, richtext, CDN, draft, trash and soft-deleted case. Only the json, repeater, confidential, restricted and no-media cases keep a local seed, now built with `defineSeed`. The `br_01`/`br_02` mismatch is gone.
- Re-validated: `pnpm lint` → `ESLint: No issues found`; `apps/api` `npx tsc --noEmit` → no errors; `d1-media-usage.repository.test.ts` 25 / 25 pass.
