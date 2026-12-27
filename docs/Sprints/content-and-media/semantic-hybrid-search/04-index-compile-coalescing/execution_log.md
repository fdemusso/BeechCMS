# Execution log: Sprint 04, coalesce R2 index compiles (#696)

## Acceptance criteria
- [x] No vector job calls `compileR2Manifest`.
- [x] Compile count in one window is the same for both values of N (3 and 12: one manifest write each).
- [x] Unpublish and delete remove the entry; a write during a compile is included.
- [x] A lost or rejected compile message is recovered by the cron; so is one whose compile threw.
- [x] No SQL `now`; all times come from `IClock`.
- [x] Related tests, type-check, lint, migration numbering pass.

## Validation
- RED (sources at the branch base, new test and migration kept): `expected 3 to be 1`, `expected 12 to be 1`; 10 of 14 cases fail. The 4 that pass there cover behaviour the old inline compile already had or trivially meets (unpublish, permanent delete, deleted seed, scheduled handler).
- Search integration tier: 26 passed. API unit tier (`shared`, `features/search`, `middleware`): 1106 passed.
- `test-coverage-diff --base origin/devs`: integration 1294 passed; unit 4 failed in `d1-vector.repository.test.ts` on that run, fixed afterwards (see notes). Changed-line coverage: not measured (workerd tier).
- `turbo run type-check lint --filter=...[origin/devs]`: 34/34 tasks. Test placement and migration numbering: OK.

## Notes
- The plan missed `d1-vector.repository.test.ts`: its mocks expected `.run()`, and the writes are now one `db.batch`. Updated to the batch.
- `saveVector` / `deleteVector` use overloads: a single `Promise<D1Result[]>` signature does not satisfy `IVectorRepository`.
- The missing-vector-table fallback passed multi-line DDL to `D1Database.exec`, which runs one statement per line, so it failed on real D1 (`D1_EXEC_ERROR: incomplete input`). Fixed, with an integration case.
- The base of this branch predates 0.13.2 now on `origin/devs`; no file of this sprint adds a migration there, and the `index.ts` block is at the end of `scheduled()`.
