---
title: Testing
description: For contributors. Run the BeechCMS test tiers and write a test in the right place.
type: how-to
---

# Testing

This page is for contributors to the BeechCMS repository. The binding rules are in `_config/testing_conventions.md`; this page covers what you need for an ordinary change.

## Run the tests

```bash
pnpm build
pnpm beech test --diff
```

`--diff` runs the unit and integration tests related to what your branch changed, with coverage. To run whole tiers:

```bash
pnpm beech test --tier unit,integration
```

| Tier | Runs against | Needs |
|---|---|---|
| `unit` | Code with its collaborators replaced | Nothing |
| `integration` | The API on a real local D1 and R2 in the Workers runtime | Nothing |
| `flow` | Flows across slices, with mail, storage and webhooks | Docker |
| `e2e` | A browser, a Worker on port 8799 and the Dashboard on 5273 | Playwright |
| `scale` | Large data sets | Nothing |

`--diff` never selects `e2e` or `scale`, and runs `flow` only when you name it. `e2e` runs in CI on pull requests to `master` and every night. Before the first local run, install the browser:

```bash
pnpm --filter @beechcms/e2e exec playwright install chromium
pnpm beech test --tier e2e
```

### What `--diff` runs

- A changed test file goes only to the tier that includes it. If that tier was not selected, the file is listed as `NOT RUN`, and the run fails when nothing else tested the change.
- A source file whose compiled JavaScript did not change (types, comments) needs no test.
- A script covered by a `node --test` suite in `scripts/lib` is judged by that suite, in the unit tier.
- A change in `packages/testing` also runs the `apps/api` integration tier, because all its suites use the harness.
- A tier with nothing to select is `SKIPPED`, with the reason, when there is nothing to test or another tier tested the change. Otherwise it fails, names the files and exits 1.
- The integration tier always runs as a whole, so it counts only when the change includes one of its tests. A source change in `apps/api` needs a related unit test, or a new or edited integration test.

## Put the file in the right place

| Test | Place and name |
|---|---|
| Unit | Next to the source, `<subject>.test.ts` |
| API integration | `<slice>/test/integration/<subject>.integration.test.ts` |
| Flow across slices | `apps/api/test/flow/` |
| Dashboard across slices | `apps/dashboard/src/test/cross-slice/` |
| End to end | `e2e/tests/<flow>.e2e.ts` |

A test in one slice never imports another. `pnpm beech lint` checks the placement rules on tracked files.

Every test file starts with the SPDX header used across the repository.

## Write a unit test

A unit test touches no database, network or file system.

```ts
import { describe, expect, it } from 'vitest'
import { isSystemSeedSlug } from '@beechcms/core'

describe('isSystemSeedSlug', () => {
  it('recognises the import jobs seed', () => {
    const slug = 'import_jobs'

    const result = isSystemSeedSlug(slug)

    expect(result).toBe(true)
  })
})
```

## Write an integration test

Use `createTestHarness` from `@beechcms/testing` with the real `env.DB`. It provisions the canonical Seeds (`categories`, `authors`, `posts`) and users, and empties their tables. Only the clock and the token service are faked.

```ts
import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('content slice — integration (real D1)', () => {
  let harness: TestHarness

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
  })

  it('stores a created entry', async () => {
    const admin = await harness.asUser('admin')

    const response = await admin.post('/api/content/posts', { title: 'Hello' })

    expect(response.status).toBe(201)

    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_posts').first<{ n: number }>()
    expect(row?.n).toBe(1)
  })
})
```

Write each test in four blocks separated by a blank line: arrange, one action, assertions on the response, assertions on stored state. Name the behaviour and its outcome, without "should".

`harness.anonymous()` gives a client with no token. `harness.clock` is frozen until you move it. For a custom Seed or hooks, pass `seeds` to the harness and `hooks` to `createBeechApp`.

### Wait for background work

A harness client carries no `ExecutionContext`, so the app skips what depends on one, such as the public read cache. Give the client a `CollectingExecutionContext`, then call `settle()` before asserting:

```ts
import { CollectingExecutionContext } from '@beechcms/testing'

const executionCtx = new CollectingExecutionContext()
const reader = harness.anonymous().withExecutionContext(executionCtx)

await reader.get('/api/v1/public/posts')
await executionCtx.settle()
```

`settle()` waits for everything handed to `waitUntil`, including work registered while it waits, and rejects if any of it failed. With a context, the in-memory queue also runs its jobs in the background, so settle before reading what a job wrote.

## Load tests

The k6 suite in `tests/k6/` is not a test tier. It needs k6 or Docker.

```bash
pnpm beech test:perf smoke
pnpm beech test:perf read --profile load --rows 1000
```

Scenarios are `smoke`, `read`, `auth`, `write`, `rate`, `spa`, `mfa`, `capacity` and `all`, which leaves out `capacity`; profiles are `smoke`, `load` and `stress`. `--target <url>` loads a running stack instead of a local Worker, and `--keep` keeps the database.

`mfa` measures sign-in with two-factor authentication. The runner creates the accounts and enrols them over HTTP. A code is accepted once per account every 30 seconds, so each virtual user has 30 accounts of its own. The local Worker does not enforce Cloudflare's CPU limit, so a local pass does not prove that sign-in fits in it. To check that, run it against a deployed Worker with `--target <url> --provision --profile smoke`.

We also ran the suite against a throwaway Worker on the Cloudflare free plan, created and removed with `node tests/k6/cloud.mjs up` and `down`. With about 1,000 rows, public reads had no errors up to about 40 visits per second (160 requests per second) and started failing between 40 and 80. The limit was D1, which now answers `503` with `Retry-After`. The edge cache lowered latency but did not move that point. These figures describe one run, not a guarantee.
