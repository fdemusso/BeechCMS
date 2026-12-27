---
title: Application configuration
description: The createBeechApp function of @beechcms/api and every field of BeechConfig.
type: reference
---

# Application configuration

`createBeechApp(config)` from `@beechcms/api` builds the API as a [Hono](https://hono.dev/) app. The `worker.ts` of a new project is:

```ts
/// <reference types="@cloudflare/workers-types" />
import { createBeechApp } from '@beechcms/api'

export default createBeechApp({ seeds: [] })
```

Environment values are not part of this object. See [Configuration](/reference/configuration).

The package also exports the types `BeechConfig`, `AppEnv`, `Env` and `Variables`.

## Fields for your project

### seeds

`Seed[] | Record<string, Seed>`. Required.

Pass `[]`: content types are read from the database. A non-empty list replaces them with an in-memory set, unless `seedRepository` is given.

### hooks

`BeechHooks`. Default none.

Functions that run before and after writes: `beforeCreate`, `beforeUpdate`, `beforeDelete`, `afterCreate`, `afterUpdate`, `afterDelete`. They apply to every content type, and also to writes made by automations. See [Business rules](/build/business-rules).

```ts
import { createBeechApp } from '@beechcms/api'
import { HookValidationError, type BeechHooks } from '@beechcms/core'

const hooks: BeechHooks = {
  beforeCreate: async (data, ctx) => {
    if (ctx.seed.slug === 'events' && data.end_date < data.start_date) {
      throw new HookValidationError('end_date must be on or after start_date', [
        { field: 'end_date', message: 'must be on or after start_date' },
      ])
    }
    return data
  },
}

export default createBeechApp({ seeds: [], hooks })
```

### customRoutes

`(routers: { publicRouter, protectedRouter }) => void`. Default none.

Adds your own routes.

| Router | Mounted at | Authentication |
| :--- | :--- | :--- |
| `publicRouter` | `/api/custom/public` | None |
| `protectedRouter` | `/api/custom` | A signed-in Dashboard user. No permission is checked. |

```ts
import { createBeechApp } from '@beechcms/api'

export default createBeechApp({
  seeds: [],
  customRoutes: ({ publicRouter, protectedRouter }) => {
    publicRouter.get('/ping', (c) => c.json({ ok: true }))
    protectedRouter.get('/me', (c) => c.json({ email: c.get('jwtPayload').email }))
  },
})
```

### jobs

`JobRegistry`, a map from job name to `(payload, context) => Promise<void>`. Default none.

Enqueue a job from a custom route with `c.get('queue').enqueue(name, payload)`. The context has `repository`, `bucket`, `clock`, `idGenerator`, `queue` and `env`.

With no `QUEUE` binding the job runs in the background of the request that enqueued it. With the binding, it needs a `queue` handler in your Worker, which the package does not provide.

```ts
import { createBeechApp } from '@beechcms/api'

export default createBeechApp({
  seeds: [],
  jobs: {
    log: async (payload) => {
      console.log('job received', payload)
    },
  },
  customRoutes: ({ protectedRouter }) => {
    protectedRouter.post('/log', async (c) => {
      const queued = await c.get('queue').enqueue('log', { at: Date.now() })
      return c.json({ queued })
    })
  },
})
```

## Replacement fields

Each of these replaces a built-in implementation. Leave them out unless you write your own. The interfaces are in `@beechcms/core` (see [`/api/`](/api/)), except `IRateLimiterRegistry`, which the package does not export by name.

| Field | Type | Replaces |
| :--- | :--- | :--- |
| `repository` | `ContentRepository` | Content storage in D1. |
| `seedRepository` | `ISeedRepository` | Content type storage in D1. |
| `mediaRepository` | `MediaRepository` | File records in D1. |
| `bucket` | `BeechBucket` | File storage in R2. |
| `idempotencyRepository` | `IdempotencyRepository` | Records of `Idempotency-Key`. |
| `timeTrapTokenRepository` | `ITimeTrapTokenRepository` | Used anti-bot tokens. |
| `systemStatsRepository` | `SystemStatsRepository` | Storage and usage figures. |
| `automationRepository` | `IAutomationRepository` | Automation storage. |
| `automationRunner` | `IAutomationRunner` | Execution of automation actions. |
| `rateLimiterRegistry` | `IRateLimiterRegistry` | Rate limiters, including those from bindings. |
| `roleGuard` | `IRoleGuard` | The permission check. The default follows the assigned roles. |

## Test fields

`authProviders`, `idGenerator`, `antivirusProvider`, `scheduler` and `contentRevisionRepository` let tests replace the clock, password hashing and tokens, the generated ids, the malware check, background tasks and the cache revision reader. Do not set them in production.
