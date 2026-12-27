---
title: Add business rules
description: Validate writes, compute values, update counters atomically and add endpoints with code in your Worker.
type: how-to
---

# Add business rules

Seeds live in D1. Rules that a Seed cannot express live in code in your Worker, or in automations.

## Choose a mechanism

| Need | Mechanism | Where it lives | Deploy needed? |
|---|---|---|---|
| One field: unique value, default, pattern or length | Schema: `policies.unique`, `default`, `textOptions` | Seed definition | No |
| Cross-field validation, uniqueness across several fields, aborting a write (`422`) | Lifecycle hooks (`beforeCreate`, `beforeUpdate`, `beforeDelete` + `HookValidationError`) | Application code (`hooks.ts`, `worker.ts`) | Yes |
| Server-derived / computed fields before save | Lifecycle hooks (`beforeCreate`, `beforeUpdate` returning modified payload) | Application code | Yes |
| Race-safe counter / stock decrement (`field ± n` with `min`/`max`) | `repository.mutateField(...)` inside a hook or custom route | Application code | Yes |
| Multi-seed atomic writes (`create` / `update` / `mutateField` in one batch) | `repository.runBatch([...])` | Application code | Yes |
| Custom REST endpoints or background queue jobs | `customRoutes` and `jobs` in `createBeechApp(...)` | Application code | Yes |
| Async email, webhook, draft entry creation, or single-field edit on the triggering entry | [Automations](/build/create-automations) | Stored in D1 (dashboard / script); needs [`manage_automations`](/manage/roles-permissions#automations) | No |
| Bulk content updates, imports, or one-off maintenance | Scripts (`beech run` + `beech` SDK) | `.beech/scripts/*.ts` | No |
| Anonymous form submissions, spam protection, rate limits, idempotency | Public API flags (`allowPublicPost`, `defaultPublicStatus`, Time-Trap, `Idempotency-Key`) | Seed definition + Worker config | Seed only |

## Lifecycle hooks

Hooks are configured at Worker startup via `createBeechApp({ hooks })` (see [Architecture](/reference/architecture#programmatic-lifecycle-hooks)). In a project scaffolded with `@beechcms/cms`, generate a typed `hooks.ts` file with:

```bash
npx beech hooks init
```

This creates `hooks.ts` and wires it into `worker.ts` (or prints the import snippet if `worker.ts` was already customized; in the monorepo, wire hooks in `apps/api/src/index.ts`).

### Validate across Branches and compute values

`BeechHooks` run for every Seed, so always scope callbacks with `ctx.seed.slug`. Throw `HookValidationError` from `@beechcms/core` inside a `before*` hook to abort the write with HTTP `422 Unprocessable Entity` and field-level `errors[]`:

```typescript
import { HookValidationError, type BeechHooks } from '@beechcms/core'

export const hooks: BeechHooks = {
  beforeCreate: async (data, ctx) => {
    if (ctx.seed.slug !== 'bookings') return // scope to specific seed

    if (data.end_date && data.start_date && data.end_date < data.start_date) {
      throw new HookValidationError('end_date must be on or after start_date', [
        { field: 'end_date', message: 'must be on or after start_date' },
      ])
    }

    // Return modified payload to compute server-derived fields
    return { ...data, code: `BK-${String(data.customer_ref ?? '').toUpperCase()}` }
  },
}
```

### Update counters and write across Seeds

Use `ctx.repository.mutateField(...)` for stock, quotas, or balances instead of read-modify-write `update()` calls, which race under concurrent requests:

```typescript
// Decrement stock atomically; throws RepositoryError if stock would drop below 0
const { newValue } = await ctx.repository.mutateField(
  productsSeed,
  productId,
  'stock',
  { type: 'decrement', value: quantity },
  { min: 0 },
)
```

For multi-seed writes that must succeed or fail together, use `ctx.repository.runBatch(operations)` (executes in a single D1 `db.batch`), combining `create`, `update`, and `mutateField` entries.

### Limits

1. No rollback for `after*` hooks. D1 has no interactive SQL transactions. `afterCreate`, `afterUpdate`, and `afterDelete` run *after* the write batch commits. An error thrown in `after*` reaches the caller, but the row stays persisted. Put every aborting check in `before*`.
2. `mutateField` and `runBatch` bypass document-level hooks. Neither triggers `beforeCreate`/`afterCreate`/`beforeUpdate`/`afterUpdate`/`beforeDelete`/`afterDelete`.

## Custom endpoints and queue jobs

When business logic needs its own HTTP surface (for example, an atomic checkout endpoint that resolves multiple seeds and calls `runBatch`, or a third-party callback), register `customRoutes` in `createBeechApp(...)`:

```typescript
import { createBeechApp } from '@beechcms/api'
import { hooks } from './hooks'

export default createBeechApp({
  seeds: [],
  hooks,
  customRoutes: ({ publicRouter, protectedRouter }) => {
    // Mounted at /api/custom/public/* (no auth middleware)
    publicRouter.get('/health', (c) => c.json({ ok: true }))

    // Mounted at /api/custom/* (requires dashboard JWT + active account)
    protectedRouter.post('/checkout', async (c) => {
      const repo = c.get('repository')
      const registry = c.get('seedRegistry')
      // Use repo.mutateField / repo.runBatch here, never raw c.env.DB.prepare()
      return c.json({ ok: true, seeds: registry.all().length })
    })
  },
})
```

For asynchronous background work, register `jobs` on `createBeechApp({ jobs })` and enqueue from hooks via `ctx.queue?.enqueue(name, payload)` or from custom routes via `c.get('queue').enqueue(name, payload)`. A scaffolded project has no `queue` handler, so do not add a `QUEUE` binding: without it, a job runs in the background of the request that enqueued it. With a queue, a third argument `{ delaySeconds }` holds the message before delivery, for up to 24 hours; without one, the job runs at once.

## Automations

For an email, a webhook, a draft entry or a single-field edit after a write, configure an automation instead of writing code. It is stored in D1 and needs no deploy. See [Create automations](/build/create-automations).

Automation writes (`edit_field`, `create_entry`) go through the repository and call your hooks. Guard against a hook that writes back what the automation wrote.

## Public form submissions

For anonymous intake such as leads or bookings, set `allowPublicPost` and `defaultPublicStatus` on the Seed instead of writing an endpoint. See [Add a public form](/build/add-forms).
