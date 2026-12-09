# Verdict
PASS

# Findings
None. Both findings of the previous review (REWORK_CODE) are fixed, and the rework introduced no new defect.

# Verification Evidence

Second review pass, after the executor's rework. I re-ran every Section 5 command that applies to the changed code myself and did not use `execution_log.md` as evidence. vitest output is swallowed by the RTK filter in this shell, so test counts come from the JSON report each run wrote (`.vitest/json/output.json`).

- `pnpm --filter @beechcms/core run build` → `tsc`, exit 0.
- `npx tsc --noEmit` in `packages/core`, `apps/api`, `apps/dashboard`, `packages/cli`, `packages/testing` → "TypeScript: No errors found" in each.
- `packages/core`: `npx vitest run src/media/media-usage.test.ts src/media/media-library.test.ts src/operations/catalog.test.ts` → 31/31 passed, 0 failed.
- `apps/api` unit: `npx vitest run src/factory.operations-parity.test.ts src/factory.docs-parity.test.ts src/middleware/permission.middleware.test.ts src/shared/storage/upload.test.ts src/shared/db/repositories/d1-media-usage.repository.test.ts src/shared/db/repositories/cached-media-usage.repository.test.ts` → 6 files, 81/81 passed.
- `apps/api` workers tier: `npx vitest run --config vitest.workers.config.ts media-library upload-delete media-permissions settings-storage content-media-purge trash-retention seed-media-purge` → 144/144 passed, 0 failed (real D1 and R2). This includes the reworked `media-library-usage.integration.test.ts`.
- `packages/cli`: `npx vitest run src/test/sdk-parity.test.ts` → 5 passed, 1 failed ("every agent operation is an SDK method or a reasoned omission"). The two sets differ by 7 entries (120 vs 127), which matches the pre-existing `entrytemplates.*` gap. Both new operations are mapped in `sdk/operations.ts:168-169` (`media.usage`, `media.deleteFiles`), and the failure involves no `media.*` operation. This meets the plan's pass condition.
- `pnpm docs:check` → "DOCUMENTATION FACT-CHECK PASSED: Code and Docs in 100% parity."
- `pnpm lint` → "ESLint: No issues found".
- Not re-run: `pnpm beech test --diff` and `graphify update . --force`. The unit and workers tiers were run directly above.

Re-check of the two earlier findings:
- Finding 1 (Rule 4.2, hand-assembled auth). `grep -rn "tokenService.issue\|Authorization"` over the media-library test directory and `upload-delete.integration.test.ts` returns no match (exit 1). The guard test at `media-library-usage.integration.test.ts:286-302` now calls `harness.asUser('editor', { env: { PRIVACY_MASTER_KEY: OTHER_PRIVACY_MASTER_KEY } })`. The capability lives in `packages/testing/src/harness.ts`: an `env` option that builds a fresh app instance on the same D1, clock and token service, and merges the env for that client only. The default path is unchanged when `env` is absent.
- Finding 2 (Rule 5.1, status first). `readUsage` (L66) and `listPage` (L70) now return `Promise<Response>`. Every usage and listing test asserts `response.status` before it reads the body, including both responses in the hidden-count test (L182-183), the `type=document` test (L259) and each page of the paging loop (L277). The guard test asserts 503 and 200 on its two responses (L298, L300).
- The two-requests-in-one-`it` note from the previous report is acceptable as a matrix: one arrangement, one cause, status asserted per response.

Invariants and scope, re-confirmed:
- `git status --short apps/dashboard packages/mcp apps/api/migrations` → empty.
- No cross-slice import found under `features/media-library`, `features/upload` and `features/settings`.
- The production code was reviewed in the previous pass and conforms to the plan (building blocks verbatim, decisions honoured, SECTION 4 behaviour holds). The rework touched only `packages/testing/src/harness.ts` and the test file, so that conclusion stands.

Runtime verification: the sprint changes API behaviour only. I verified it through the workers integration tier, which runs the full Hono and middleware chain against real D1 and R2. I did not start `pnpm beech dev` (Docker stack), so there was no manual HTTP exercise of the live server.

# Sprint Documentation
- Shipped: `GET /api/media-library/files/:key/usage` ("used by" per file, filtered by the actor's `content:read`, with a `hiddenCount`), `usageCount` on every listed file, the `unused=true` listing with an exact count and byte summary spanning folders, and `POST /api/media-library/files/delete` (single and bulk, up to 50 keys).
- One deletion path: `deleteMediaFiles` in `shared/storage/` validates existence, then ownership, then a fresh usage scan, then a stateless SHA-256 usage token. `DELETE /api/upload/:key` and `POST /api/settings/storage/orphans/delete` delegate to it, so no other code decides whether a tracked file may be deleted.
- A file in use is refused with 409 `media_file_in_use` and a token. Confirming means resending the token, and any change in the usage invalidates it. Unreadable usage answers 503, never "unused" (`usageCount` is null).
- Deletion reports per file (`deleted`, `failed` with `not_tracked | lookup | storage | tracking`) via `deleteMediaObjects`. `deleteR2Objects` is re-expressed on top of it with its messages unchanged, and its existing tests are unedited.
- Behaviour change, intended: the old upload delete route no longer deletes a file that something uses. The rich text cleanup and the home widget ignore the response, so a refusal is silent there until ROADMAP entry 6 rebuilds them.
- Deviation: the orphan-delete response gains an additive `failed` array. Two existing `toEqual` assertions in `settings-storage.integration.test.ts` were updated for it instead of adding one separate test.
- Test infrastructure: `@beechcms/testing` gained `asUser(user, { env })` (a per-client env override on a fresh app instance) and the media reference helpers (`localMediaUrl`, `createEntryWith`, `saveDraftWith`, `createEntryTemplateWith`, `setAvatar`).
- Known limit: `unused=true` binds every referenced key as one JSON parameter (about 30,000 keys under D1's 2 MB cap), and the scan dominates before that.
