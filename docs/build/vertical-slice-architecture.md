---
title: Add a feature slice
description: For contributors. Add an API endpoint to the BeechCMS monorepo as a vertical slice, with its permission rule, catalogue entry and test.
type: how-to
---

# Add a feature slice

This page is for contributors to the monorepo. BeechCMS keeps everything a feature needs in one folder, under `apps/api/src/features/` and `apps/dashboard/src/features/`. A change then stays inside one folder, and the price is some repetition between slices.

The example adds `GET /api/entry-summary/:slug/:id`, which returns one entry. Set up the repository first with [Development setup](/resources/development).

## 1. Write the handler

Create `apps/api/src/features/entry-summary/entry-summary.handler.ts`. Read data through `context.get('repository')`, not through D1: handlers stay free of platform calls. Start every source file with the SPDX header used in the neighbouring files.

```ts
import { Hono } from 'hono'
import { EntryNotFoundError, type ActorContext } from '@beechcms/core'
import { publicProblem } from '../../public/errors/problem-details'
import { toEntryEnvelope } from '../../shared/policies/apply-policies'
import type { AppEnv } from '../../types'

export const entrySummaryApp = new Hono<AppEnv>()
  .get('/:slug/:id', async (context) => {
    const seed = context.get('getSeed')(context.req.param('slug'))
    if (!seed) {
      return publicProblem(context, { type: 'content-seed-not-found', title: 'Not Found', status: 404, detail: 'Seed not found' })
    }

    try {
      const item = await context.get('repository').findById(seed, context.req.param('id'))
      const actor: ActorContext = context.get('actor') ?? {
        type: 'authenticated',
        userId: context.get('jwtPayload')?.sub,
      }
      return context.json(toEntryEnvelope(item, seed, actor), 200)
    } catch (error) {
      if (error instanceof EntryNotFoundError) {
        return publicProblem(context, { type: 'content-not-found', title: 'Not Found', status: 404, detail: 'Entry not found' })
      }
      throw error
    }
  })
```

Keep the router a single method chain. The Dashboard's typed client is derived from it, and routes added by separate statements are served but invisible to the client.

`toEntryEnvelope` applies the field visibility policies. Never return a repository row as it is. To validate input, use `zodQuery` and `zodJson` from `apps/api/src/shared/utils/`.

## 2. Export and mount it

Create `apps/api/src/features/entry-summary/index.ts`:

```ts
export { entrySummaryApp } from './entry-summary.handler'
```

In `apps/api/src/routes.ts`, import it and add it to the `protectedRoutes` chain:

```ts
  .route('/entry-summary', entrySummaryApp)
```

The order of that chain matters: Hono answers with the first match. Authentication, OAuth scope and RBAC are applied by the factory, so the slice adds none.

## 3. Add the permission rule

Add a row to `PROTECTED_ROUTES` in `apps/api/src/middleware/permission.middleware.ts`:

```ts
{ method: 'GET', pattern: /^\/api\/entry-summary\/([^/]+)\/[^/]+$/, requirement: perm('content:read', 'capture1') },
```

The list is closed. A route without a row is refused for every caller, and `permission.middleware.test.ts` fails.

## 4. Catalogue the operation

Add an entry to `packages/core/src/operations/catalog.ts`:

```ts
agent('entrySummary.get', 'GET', '/api/entry-summary/:slug/:id', 'content:read', 'read', 'Read one entry'),
```

Use `excluded(...)` with a reason when agents must not call it. `apps/api/src/factory.operations-parity.test.ts` fails for a mounted route that is missing here.

## 5. Test it

Create `apps/api/src/features/entry-summary/test/integration/entry-summary.integration.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('entry-summary slice (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  it('returns the entry', async () => {
    const created = await admin.post('/api/content/posts', { title: 'Hello' })
    const { id } = await created.json<{ id: string }>()

    const response = await admin.get(`/api/entry-summary/posts/${id}`)

    expect(response.status).toBe(200)
  })
})
```

Build `packages/core` after editing the catalogue, then run the tests:

```bash
pnpm --filter @beechcms/core build
pnpm beech test --tier unit,integration
pnpm beech lint
```

See [Testing](/testing) for the tiers.

## 6. Add the Dashboard side

Put the screen in `apps/dashboard/src/features/entry-summary/`, with its components and hooks. Call the API with `rpc` from `src/lib/rpc.ts`, which picks up the new route from `AppType` after `pnpm --filter @beechcms/api build`. A UI change follows the design contract in `_config/design_system.html`.

A slice does not import another slice. Code needed by two goes to `shared/` in the API, or to `components/`, `hooks/` or `lib/` in the Dashboard.
