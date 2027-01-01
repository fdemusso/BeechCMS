---
title: Architecture
description: How BeechCMS is put together, from the Cloudflare services to the packages, the data model and the request context.
type: explanation
---

# Architecture

BeechCMS is one Cloudflare Worker that serves the API and the Dashboard, with D1 for data and R2 for files. We build on Cloudflare so that a small site needs no server to run or patch. The cost is D1's limits: no interactive transactions, only atomic batches.

## Services

| Service | Holds or does |
|---|---|
| Worker | Hono API, Dashboard static assets |
| D1 | Content, users, permissions, settings |
| R2 | Media, the deletion ledger, search indexes |
| Queues | Background jobs, when bound; otherwise they run in the isolate |
| Workers AI | Embeddings for semantic indexing |
| QStash | Optional, delivers Dashboard notifications only |

## Packages

| Path | Role |
|---|---|
| `apps/api` | The Worker |
| `apps/dashboard` | React single-page admin |
| `packages/core` | Botanical Engine, query builder, repository interfaces |
| `packages/cli` | The `beech` command |
| `packages/client`, `forms-react`, `search-client` | Libraries for sites |
| `packages/api-client` | Internal Node client used by CLI and MCP |
| `packages/mcp` | MCP server for agents |
| `packages/widget-sdk` | Contract for custom widgets |
| `packages/testing` | Test harness |

`core` imports no application. `api` and `dashboard` are organised in [vertical slices](/build/vertical-slice-architecture). In the API, sign-in lives in `src/auth/`, public reads and writes in `src/public/`, and the authenticated features in `src/features/`.

## One table per content type

Each Seed becomes its own table, `content_{slug}`, with a column per field. Numbers stay numbers, relations are foreign keys, and filters use indexes. The alternative, one table of JSON blobs, would avoid schema changes and give up all three.

Every table has `id`, `slug`, `status` (`draft`, `review`, `published`, `archived`), `created_at`, `updated_at` and `deleted_at`. Slugs are unique among live rows only, so a trashed entry does not hold its slug. A Seed with drafts also has `content_{slug}_drafts`, and a multiple relation has its own `rel_{slug}_{alias}` table. A Branch keeps a permanent `id`; its `alias` names the column and can be renamed.

System tables come from `apps/api/migrations/`, among them `users`, `roles`, `seeds`, `media_objects`, `automations`, `content_revisions` and the `oauth_*` tables.

## Reads and writes

Handlers do not write SQL for content. They call `ContentRepository`, an interface in `core` implemented for D1. This gives one place where hooks, field encryption and the trash filter apply.

`SelectOptions.trashed` defaults to `'active'`, so a caller that forgets it cannot return trashed rows. `softDelete` and `purge` run the `beforeDelete` and `afterDelete` hooks, and restoring runs neither. `after*` hooks run once the write is committed and cannot undo it.

A purge first writes an event to the deletion ledger, `_deletion-ledger/{seedSlug}/{entryId}.json` in R2, and only then deletes the row. The event is removed only when a restore saves the entry in between. The ledger is outside D1 so that restoring the database cannot erase the record of an erasure. See [Trash](/features/trash#the-deletion-ledger).

Public reads can be cached at the edge. The cache key includes a revision per Seed that database triggers advance on every write.

## Request context

Handlers are typed with `AppEnv`, defined in `apps/api/src/types.ts`. It separates two things:

- `context.env`: what Cloudflare provides, that is bindings, variables and secrets.
- `context.get(...)`: what middleware builds for the request, such as `repository`, `getSeed`, `bucket`, `privacyService`, `deletionLedger`, `jwtPayload` and `actor`.

A handler depends on the second wherever it can, so tests and self-hosters can swap an implementation. A new variable must be declared in `Variables` and set by a middleware on the request path.

## Storage

Files go through the `BeechBucket` interface. The implementation is chosen from the environment:

| Class | Used when |
|---|---|
| `S3Bucket` | All four `R2_*` S3 settings are present; it can presign uploads |
| `R2BucketAdapter` | Only the `MEDIA_BUCKET` binding is present |
| `NullBucket` | Neither; storage calls answer `503` |

## System Seeds

A system Seed is a content type the platform depends on, so users must not edit it. The only one is `import_jobs`. To add one:

1. Add its slug to `SYSTEM_SEED_SLUGS` in `packages/core/src/engine/seeds/system-seeds.ts`.
2. Set `dashboard: { hidden: true }` in its definition.
3. Create it from a migration, as `0031_import_jobs_seed.sql` does.

The list is matched by slug, so no flag or column is needed. Its effects are described in the [Seed Builder reference](/reference/seed-builder#system-seeds).
