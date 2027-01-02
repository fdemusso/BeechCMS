---
title: Application configuration
description: The createBeechWorker and createBeechApp functions of @beechcms/api and every field of BeechConfig.
type: reference
---

# Application configuration

`createBeechWorker(config)` from `@beechcms/api` builds the whole Worker. The `worker.ts` of a new project is:

```ts
/// <reference types="@cloudflare/workers-types" />
import { createBeechWorker } from '@beechcms/api'

export default createBeechWorker({ seeds: [] })
```

| Handler | What it does | Needs in `wrangler.jsonc` |
| :--- | :--- | :--- |
| `fetch` | The HTTP APIs and the Dashboard | |
| `queue` | Imports, permanent removal of content types, search indexing, [privacy repairs](/reference/seed-builder#repair-stored-values), your own [jobs](#jobs) | The `QUEUE` producer and a consumer for the same queue |
| `scheduled` | Scheduled automations, Trash retention, resuming privacy repairs, periodic clean-up | The cron trigger `* * * * *` |

`createBeechApp(config)` takes the same object and returns only the HTTP part, as a [Hono](https://hono.dev/) app. Use it to mount the API in a Worker of your own. Imports and scheduled automations do not run there.

Environment values are not part of this object. See [Configuration](/reference/configuration).

The package also exports the types `BeechConfig`, `BeechWorker`, `EmailProviderFactory`, `AppEnv`, `Env` and `Variables`.

## Run the cron handler on your machine

`wrangler dev` does not fire cron triggers. With `npm run dev` running, call the handler yourself:

```bash
curl "http://localhost:8789/cdn-cgi/handler/scheduled"
```

Queued jobs run locally with no extra step.

## Fields for your project

### seeds

`Seed[] | Record<string, Seed>`. Required.

Pass `[]`: content types are read from the database. A non-empty list replaces them with an in-memory set, unless `seedRepository` is given.

### hooks

`BeechHooks`. Default none.

Functions that run before and after writes: `beforeCreate`, `beforeUpdate`, `beforeDelete`, `afterCreate`, `afterUpdate`, `afterDelete`. They apply to every content type, and also to writes made by automations. They do not run on imported rows. See [Business rules](/build/business-rules).

```ts
import { createBeechWorker } from '@beechcms/api'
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

export default createBeechWorker({ seeds: [], hooks })
```

### customRoutes

`(routers: { publicRouter, protectedRouter }) => void`. Default none.

Adds your own routes.

| Router | Mounted at | Authentication |
| :--- | :--- | :--- |
| `publicRouter` | `/api/custom/public` | None |
| `protectedRouter` | `/api/custom` | A signed-in Dashboard user. No permission is checked. |

```ts
import { createBeechWorker } from '@beechcms/api'

export default createBeechWorker({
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

The queue delivers the job to the `queue` handler. With no `QUEUE` binding, it runs in the background of the request that enqueued it. A job named like a built-in one, such as `compute_vector`, is ignored.

```ts
import { createBeechWorker } from '@beechcms/api'

export default createBeechWorker({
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

### emailProvider

`(env: Env) => EmailProvider | null`. Default: Resend.

Sends every email of the project, those of automations included, through a service of your own. Return `null` when the service cannot send, for example because its key is missing: email is then off. `EMAIL_PROVIDER=smtp` wins over this field. A failed email is sent again only if the service throws [`EmailSendError`](/api/@beechcms/core/classes/EmailSendError) with `temporary: true`.

```ts
import { createBeechWorker } from '@beechcms/api'
import { PostmarkEmailProvider } from './email'

export default createBeechWorker({
  seeds: [],
  emailProvider: ({ EMAIL_API_KEY }) =>
    EMAIL_API_KEY ? new PostmarkEmailProvider(EMAIL_API_KEY) : null,
})
```

The code of `PostmarkEmailProvider` is in the [reference of `EmailProvider`](/api/@beechcms/core/interfaces/EmailProvider).

## Replacement fields

Each of these replaces a built-in implementation for HTTP requests. The `queue` and `scheduled` handlers always use the bindings. Leave them out unless you write your own. The interfaces are in `@beechcms/core` (see [`/api/`](/api/)), except `IRateLimiterRegistry`, which the package does not export by name.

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

`authProviders`, `idGenerator`, `scheduler` and `contentRevisionRepository` let tests replace the clock, password hashing and tokens, the generated ids, background tasks and the cache revision reader. Do not set them in production.
