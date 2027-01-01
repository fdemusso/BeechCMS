// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * @module features/seeds
 *
 * HTTP route handlers for Seed and Schema Management in BeechCMS.
 *
 * Provides RESTful administration endpoints for Content Types ("Seeds"),
 * executing additive DDL migrations against SQLite/D1, managing branches (fields),
 * rebuilding full-text search (FTS5) virtual tables, and composing sub-routers
 * for destructive operations and MCP agent workflows.
 */

/// <reference types="@cloudflare/workers-types" />
import { Hono } from 'hono'
import type { Branch, Seed } from '@beechcms/core'
import { findPhysicalCollisions, findTableCollisions, isSystemSeedSlug, orphanJunctions, planFtsRebuild } from '@beechcms/core'
import { publicProblem } from '../../public/errors/problem-details'
import { zodJson } from '../../shared/utils/zod-json'
import { readSeedState } from '../../shared/seeds/read-seed-state'
import type { Env, Variables } from '../../types'
import {
  actorFromContext,
  rejectInvalidBody,
  getActiveSeed,
  rejectManifestOwned,
  rejectMalformedBranches,
  externalReferencers,
  assignMissingBranchIds,
  validateAndApplySeedDef,
  validateIncomingBranches,
  definedColumns,
  multiRelationAliases,
} from './seeds.helpers'
import { destructiveApp } from './seeds.destructive'
import { mcpApp } from './seeds.mcp'
import { privacyRepairApp } from './seeds.privacy-repair'
import { branchBodySchema, createSeedBodySchema, seedBodySchema } from './seeds.schema'

/**
 * Registered as one method chain so the route types reach `AppType` (see `../../routes.ts`). The
 * destructive sub-router is a chain too; `mcpApp` serves requests but adds nothing to the types
 * because the dashboard does not call it.
 */
export const seedsApp = new Hono<{ Bindings: Env; Variables: Variables }>()
  /**
   * Mount sub-routers for destructive column/table operations and MCP agent tooling.
   */
  .route('/', destructiveApp)
  .route('/', mcpApp)
  .route('/', privacyRepairApp)

  /**
   * Lists all user-manageable seed records (both active and soft-deleted).
   *
   * @remarks
   * System seeds (`SYSTEM_SEED_SLUGS`, e.g. `import_jobs`) are omitted: they are platform
   * machinery, not content types an admin manages. This is the only seeds route that filters them;
   * `GET /api/seeds/:slug` still resolves one by slug, and `/api/schema` (the runtime registry)
   * is unaffected.
   * Requires `manage_seeds` at the global scope (route table).
   * Emits the current `X-Schema-Version` response header carrying `seed_meta.registry_version`
   * for optimistic concurrency control (OCC) aware clients.
   *
   * @route GET /api/seeds
   * @returns 200 OK with an array of seed records.
   */
  .get('/', async (context) => {
    const repo = context.get('seedRepository')
    const records = (await repo.listAll()).filter(record => !isSystemSeedSlug(record.slug))
    context.header('X-Schema-Version', String(await repo.getRegistryVersion()))
    return context.json(records, 200)
  })

  /**
   * Retrieves a single seed record by slug.
   *
   * @remarks
   * Requires `manage_seeds` at the global scope (route table). Returns the complete seed record including definition, status, and audit metadata.
   *
   * @route GET /api/seeds/:slug
   * @param slug - Seed slug identifier.
   * @returns 200 OK with the seed record, or 404 Problem Details if not found.
   */
  .get('/:slug', async (context) => {
    const slug = context.req.param('slug')
    const record = await context.get('seedRepository').get(slug)
    if (!record) {
      return publicProblem(context, {
        type: 'seed-not-found',
        title: 'Seed not found',
        status: 404,
        detail: `No seed with slug '${slug}'.`,
      })
    }
    return context.json(record, 200)
  })

  /**
   * Creates a new content type (Seed) and initializes its physical database table and FTS index.
   *
   * @remarks
   * - Enforces lowercase alphanumeric/underscore format on `slug`.
   * - Rejects conflicting active seeds with 409 Conflict.
   * - Generates sequential IDs (`b1`, `b2`, ...) for branches lacking explicit IDs.
   * - Infers `displayNameAlias` from the first text branch if not explicitly provided.
   * - Validates seed definitions across the full active set (e.g. cross-seed relations).
   * - Executes DDL to create physical table `content_<slug>` and FTS5 virtual table/triggers.
   * - Registers the seed in `SeedRepository` and records an activity log entry.
   *
   * @route POST /api/seeds
   * @returns 201 Created with `{ slug }`, or 400/409/422 Problem Details on error.
   */
  .post('/', zodJson(createSeedBodySchema, rejectInvalidBody), async (context) => {
    const candidate = context.req.valid('json')
    const slug = candidate.slug

    const repo = context.get('seedRepository')
    if (await context.get('seedMediaPurgeRepository').getActiveBySlug(slug)) {
      return publicProblem(context, { type: 'seed-purge-pending', title: 'Seed purge pending', status: 409,
        detail: `Seed '${slug}' cannot be recreated until its purge finishes.` })
    }
    const existing = await repo.get(slug)

    if (existing?.status === 'active') {
      return publicProblem(context, {
        type: 'slug-conflict',
        title: 'Slug conflict',
        status: 409,
        detail: `An active seed with slug '${slug}' already exists.`,
      })
    }

    const malformed = rejectMalformedBranches(context, candidate.branches)
    if (malformed) return malformed

    // Assign ids to branches that are missing one
    const branches: Branch[] = Array.isArray(candidate.branches) ? candidate.branches : []
    assignMissingBranchIds(branches)

    // Default displayNameAlias to first text branch if not provided
    if (!candidate.displayNameAlias) {
      const firstText = branches.find(b => b.type === 'text')
      if (!firstText) {
        return publicProblem(context, { type: 'invalid-json', title: 'Bad Request', status: 400, detail: 'displayNameAlias is required (or include at least one text branch so it can be inferred).' })
      }
      candidate.displayNameAlias = firstText.alias
    }
    candidate.branches = branches

    const error = await validateAndApplySeedDef(context, slug, candidate, 'create', { slug })
    if (error) return error

    return context.json({ slug }, 201)
  })

  /**
   * Updates an existing seed definition (additive-only).
   *
   * @remarks
   * Replaces the stored seed definition with candidate branches while disallowing silent column drops,
   * alias renames, or type changes. Generates and executes additive DDL (`ADD COLUMN`) for new branches.
   *
   * @route PUT /api/seeds/:slug
   * @param slug - Seed slug identifier.
   * @returns 200 OK with `{ slug }`, or 400/404/422 Problem Details on error.
   */
  .put('/:slug', zodJson(seedBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const incoming = context.req.valid('json')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    const malformed = rejectMalformedBranches(context, incoming.branches)
    if (malformed) return malformed
    const storedBranches = existing.definition.branches
    const incomingBranches: Branch[] = Array.isArray(incoming.branches) ? incoming.branches : []

    const validationError = validateIncomingBranches(incomingBranches, storedBranches, slug, context)
    if (validationError) return validationError

    const candidate: Seed = { ...incoming, slug, branches: incomingBranches }

    const error = await validateAndApplySeedDef(context, slug, candidate, 'update', { slug })
    if (error) return error

    return context.json({ slug }, 200)
  })

  /**
   * Appends a single new branch (field) to an existing seed definition.
   *
   * @remarks
   * Automatically generates a unique sequential branch ID (`nextBranchId`), validates the updated
   * candidate definition against active seeds, applies additive DDL (`ALTER TABLE ... ADD COLUMN`),
   * increments registry version, and logs activity.
   *
   * @route POST /api/seeds/:slug/branches
   * @param slug - Seed slug identifier.
   * @returns 200 OK with `{ id: string }` representing the new branch ID, or 400/404/422 Problem Details on error.
   */
  .post('/:slug/branches', zodJson(branchBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const draft = context.req.valid('json')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    // assignMissingBranchIds mints the id of a branch whose id is falsy.
    const newBranch: Branch = { ...draft, id: draft.id ?? '' }
    assignMissingBranchIds([newBranch], existing.definition.branches)

    const candidate: Seed = {
      ...existing.definition,
      branches: [...existing.definition.branches, newBranch],
    }

    const error = await validateAndApplySeedDef(context, slug, candidate, 'update', { addedBranch: newBranch.id })
    if (error) return error

    return context.json({ id: newBranch.id }, 200)
  })

  /**
   * Soft-deletes a content type (Seed).
   *
   * @remarks
   * Sets seed status to `'deleted'`. Refuses deletion with 409 Conflict if other active seeds
   * hold inbound relation branches pointing to this seed.
   *
   * @route DELETE /api/seeds/:slug
   * @param slug - Seed slug identifier.
   * @returns 200 OK with `{ success: true }`, or 404/409 Problem Details on error.
   */
  .delete('/:slug', async (context) => {
    const slug = context.req.param('slug')
    const repo = context.get('seedRepository')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    const referencers = externalReferencers(context, slug)
    if (referencers.length > 0) {
      return publicProblem(context, {
        type: 'seed-referenced',
        title: 'Seed referenced',
        status: 409,
        detail: `Seed '${slug}' is referenced by: ${referencers.join(', ')}. Remove those relations first.`,
      })
    }

    await repo.softDelete(slug)
    await repo.bumpRegistryVersion()

    const actor = actorFromContext(context)
    void context.get('activityLogger').log({ action: 'delete', entityType: 'seed', entityId: slug, details: { slug }, actor })

    return context.json({ success: true }, 200)
  })

  /**
   * Identifies orphaned database columns that exist in the physical table but are absent from the seed definition.
   *
   * @remarks
   * Compares physical SQLite table columns (`content_<slug>`) against the columns the definition accounts for
   * (system columns, branch aliases, and the `<alias>_bidx` blind index of encrypted branches). A junction table
   * whose multi-relation is no longer defined is listed under the field's alias.
   *
   * @route GET /api/seeds/:slug/orphans
   * @param slug - Seed slug identifier.
   * @returns 200 OK with `{ orphans: string[] }`, or 404 Problem Details if seed not found.
   */
  .get('/:slug/orphans', async (context) => {
    const slug = context.req.param('slug')
    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing

    const schemaMutator = context.get('schemaMutator')
    const dbCols = await schemaMutator.getColumns(`content_${slug}`)
    if (!dbCols) return context.json({ orphans: [] as string[] }, 200)

    const known = definedColumns(existing.definition)
    const columns = [...dbCols].filter((col: string) => !known.has(col))
    const junctions = orphanJunctions(slug, multiRelationAliases(existing.definition), await schemaMutator.getForeignKeys())
    const orphans = [...new Set([...columns, ...junctions.keys()])]
    return context.json({ orphans }, 200)
  })

  /**
   * Rebuilds the FTS5 virtual table and synchronization triggers for a seed.
   *
   * @remarks
   * Executes destructive DDL to drop and recreate the FTS5 virtual table and `content_<slug>`
   * insert/update/delete triggers, ensuring full-text search indexing is in sync with current text branches.
   *
   * @route POST /api/seeds/:slug/fts/rebuild
   * @param slug - Seed slug identifier.
   * @returns 200 OK with `{ success: true }`, or 404/422 Problem Details on error.
   */
  .post('/:slug/fts/rebuild', async (context) => {
    const slug = context.req.param('slug')
    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing

    const definition = existing.definition
    const schemaMutator = context.get('schemaMutator')
    const state = await readSeedState(schemaMutator, definition)
    // The index cannot be built under a name that holds another type's.
    const others = (await context.get('seedRepository').listActive()).filter(seed => seed.slug !== slug)
    const collisions = [...(findTableCollisions([...others, definition]).get(slug) ?? []), ...findPhysicalCollisions(definition, state)]
    if (collisions.length > 0) {
      return publicProblem(context, { type: 'validation-failed', title: 'Validation failed', status: 422, detail: collisions.join('; ') })
    }
    const stmts = planFtsRebuild(definition, state)
    if (stmts.length > 0) await schemaMutator.execDestructive(stmts)

    const actor = actorFromContext(context)
    void context.get('activityLogger').log({ action: 'update', entityType: 'seed', entityId: slug, details: { op: 'fts-rebuild' }, actor })

    return context.json({ success: true }, 200)
  })

export * from './seeds.helpers'
