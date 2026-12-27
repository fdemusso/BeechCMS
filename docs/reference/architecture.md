---
title: Architecture reference
description: Request pipeline, middleware order, context variables, lifecycle hooks and packages of BeechCMS, for contributors.
type: reference
keywords: hooks, lifecycle hooks, beforeCreate, beforeUpdate, beforeDelete, afterCreate, HookValidationError, middleware, context variables, request pipeline, custom endpoint
---

# Architecture reference

The API is a Hono application on Cloudflare Workers, organized in feature slices with repository interfaces between handlers and storage. For the design and its reasons, see [Architecture](/resources/architecture).

## Entry points

`createBeechApp(config)` in `apps/api/src/factory.ts` returns the Hono application. `createBeechWorker(config)` in `apps/api/src/worker.ts` wraps it and adds the `queue` and `scheduled` handlers. The published package exports both from `apps/api/src/package.ts`. A project created with `npx @beechcms/cms` and the monorepo's `apps/api/src/index.ts` use `createBeechWorker`.

## Route order

Routes are mounted in this order:

| Order | Prefix | Gate |
|---|---|---|
| 1 | `/auth/*`, `/oauth/*` | Each handler |
| 2 | `/api/v1/public/*` | Schema revision, rate limit, API key |
| 3 | `/api/webhooks/*` | QStash signature |
| 4 | `GET /api/media/:key` | None |
| 5 | `/api/custom/public/*` | None |
| 6 | `/api/custom/*` | JWT, active account, media grant |
| 7 | `/api/*` | See [protected chain](#protected-chain) |
| 8 | `/admin/*` | Static Dashboard |

Inside the protected router (`routes.ts`) the order is settings, schema, Dashboard layout, seeds, RBAC, agent, content, widgets, automations, search, media library and uploads. Several routers share `/content`, and the first match wins: notifications, stats, field rotation, drafts, backrefs, transfer, views, entry templates, trash, CRUD, features.

## Middleware order

Every request:

1. `repositoryMiddleware`
2. `seedRegistryMiddleware`
3. `storageMiddleware`
4. `queueMiddleware`
5. `mediaReferenceDrainMiddleware`
6. `authProvidersMiddleware`
7. `rateLimiterMiddleware`
8. `observabilityMiddleware`
9. CORS
10. Security headers (outside `/admin`)
11. Analytics (`/api/*`)

### Protected chain

1. `authMiddleware({ acceptOAuth: true })`
2. `oauthScopeMiddleware`
3. `permissionMiddleware`
4. `mediaGrantMiddleware`
5. `agentIntentGate`

The mechanisms are described in the [security stack](/reference/security-stack).

## Context variables

Read them with `c.get(name)`. The type is `Variables` in `apps/api/src/types.ts`.

| Set by | Variables |
|---|---|
| Repository middleware | `repository`, `deletionLedger`, `privacyService`, `clock`, `idGenerator`, `scheduler`, `mfaService`, `passwordAttemptGuard`, `antivirusProvider`, `schemaMutator`, `roleGuard`, `mediaPurgeQueue`, `mediaCachePurger` |
| Repository middleware: `…Repository` | `idempotency`, `media`, `mediaReference`, `mediaLibrary`, `mediaUsage`, `systemStats`, `user`, `session`, `passwordResetToken`, `activityLog`, `notification`, `widget`, `search`, `analytics`, `automation`, `siteSettings`, `demoData`, `setupChecklist`, `seedLayout`, `contentView`, `entryTemplate`, `contentRevision`, `seed`, `seedMediaPurge`, `dashboardLayout`, `timeTrapToken`, `oauthClient`, `oauthAuthorizationCode`, `oauthToken`, `oauthConsent`, `role`, `roleAssignment`, `invitation`, `agentIntent`, `backref` |
| Seed registry middleware | `seedRegistry`, `getSeed`, `backrefMap` |
| Storage middleware | `bucket`, `imageTransformer`, `mediaUrlSigner` |
| Queue middleware | `queue`: Cloudflare Queues with a `QUEUE` binding, otherwise in memory |
| Auth providers middleware | `hashProvider`, `tokenService` |
| Rate limiter middleware | `rateLimiters` |
| Observability middleware | `activityLogger`, `notificationService` |
| Auth middleware | `jwtPayload`, `oauthGrant` |
| Permission middleware | `effectivePermissions` |
| Agent intent gate | `intentDispatcher` |

`automationRunner` and `actor` are also part of the type.

## Content repository

Handlers reach content through the `ContentRepository` interface of `@beechcms/core` (`packages/core/src/content/content.repository.ts`), implemented for D1. D1 has no interactive transactions: multi-statement writes use `database.batch`.

## Programmatic lifecycle hooks

`BeechConfig.hooks` accepts a `BeechHooks` object. The hooks apply to every Seed; test `ctx.seed.slug` to limit one.

| Hook | Arguments | May return |
|---|---|---|
| `beforeCreate` | `(data, ctx)` | A replacement payload, keyed by alias |
| `beforeUpdate` | `(id, patches, ctx)` | Replacement patches |
| `beforeDelete` | `(id, ctx)` | |
| `afterCreate` | `(entry, ctx)` | |
| `afterUpdate` | `(entry, ctx)` | |
| `afterDelete` | `(id, ctx)` | |

| `HookContext` | Type | Description |
|---|---|---|
| `seed` | `Seed` | Seed of the write |
| `repository` | `ContentRepository` | For reads and writes from the hook |
| `actor` | `{ id, email? }`, optional | Absent for system operations |
| `db` | `unknown` | Native database; writing to it bypasses the Botanical Engine |
| `queue` | `IQueueService`, optional | For background jobs |

An error thrown by a `before*` hook stops the write. A `HookValidationError` answers `422` with an `errors[]` array. `after*` hooks run after the write is committed, so their errors do not undo it.

```typescript
import { createBeechWorker } from '@beechcms/api'
import { HookValidationError } from '@beechcms/core'

export default createBeechWorker({
  seeds: [],
  hooks: {
    beforeCreate: (data, ctx) => {
      if (ctx.seed.slug !== 'events') return
      if (data.endDate < data.startDate) {
        throw new HookValidationError('endDate must not be before startDate', [
          { field: 'endDate', message: 'must be on or after startDate' },
        ])
      }
    },
  },
})
```

See [Business rules](/build/business-rules) for `mutateField`, `runBatch`, custom endpoints and the choice between hooks and automations.

## Packages

| Path | Package | Published | License |
|---|---|---|---|
| `apps/api` | `@beechcms/api` | Yes | BUSL-1.1 |
| `apps/dashboard` | Dashboard | | BUSL-1.1 |
| `packages/core` | `@beechcms/core` | Yes | MIT |
| `packages/cli` | `@beechcms/cli` | Yes | MIT |
| `packages/client` | `@beechcms/client` | Yes | MIT |
| `packages/forms-react` | `@beechcms/forms-react` | Yes | MIT |
| `packages/search-client` | `@beechcms/search-client` | Yes | MIT |
| `packages/widget-sdk` | `@beechcms/widget-sdk` | Yes | MIT |
| `packages/mcp` | `@beechcms/mcp` | Yes | MIT |
| `packages/api-client` | Internal API client | No | |
| `packages/testing` | `@beechcms/testing` | No | BUSL-1.1 |
