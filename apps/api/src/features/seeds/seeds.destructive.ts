// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { Hono } from 'hono'
import type { Branch, Seed } from '@beechcms/core'
import {
  fieldConstraintIssues,
  generateDropColumn,
  generateDropOrphanColumn,
  orphanJunctions,
  tableName,
  planRenameBranch,
  generateRetypeColumn,
  generateRetypeIncompatibleCount,
  planFtsRebuild,
  BRANCH_ALIAS_RE,
  blindIndexOwner,
} from '@beechcms/core'
import { publicProblem, internalErrorDetail } from '../../public/errors/problem-details'
import { zodJson } from '../../shared/utils/zod-json'
import { queuePrivacyRepair } from '../../shared/seeds/queue-privacy-repair'
import { readSeedState } from '../../shared/seeds/read-seed-state'
import type { Env, Variables } from '../../types'
import {
  rejectInvalidBody,
  requireConfirm,
  getActiveSeed,
  getSeedAnyStatus,
  rejectManifestOwned,
  applyDestructiveSeedDef,
  actorFromContext,
  externalReferencers,
  automationReferencesAlias,
  definedColumns,
  type AppContext,
  multiRelationAliases,
} from './seeds.helpers'
import { SEED_MEDIA_PURGE_JOB } from './seed-media-purge'
import { confirmBodySchema, renameBranchBodySchema, retypeBranchBodySchema } from './seeds.schema'

/**
 * A field saved by an earlier version may share its column with the blind index of an encrypted one. Once it is
 * gone that column is empty again, and only the privacy repair can fill it.
 */
async function refillSharedBlindIndex(context: AppContext, definition: Seed, freedAlias: string): Promise<void> {
  if (blindIndexOwner(definition, freedAlias)) await queuePrivacyRepair(context, definition.slug)
}

/**
 * Registered as one method chain so the route types reach `AppType` (see `../../routes.ts`).
 */
export const destructiveApp = new Hono<{ Bindings: Env; Variables: Variables }>()

  /**
   * Starts durable deletion of a content type and its R2 media assets.
   *
   * @remarks
   * Irreversible destructive operation.
   * - Requires body `{ confirm: slug }`.
   * - Checks backref graph and rejects with 409 Conflict if referenced by other active seeds.
   * - Accepts an active or soft-deleted seed; the job records the prior status so a failed DROP restores it.
   * - Immediately hides the seed and records a durable purge job.
   * - Background steps stage media keys, drop tables, then delete R2 objects.
   *
   * @route DELETE /api/seeds/:slug/hard
   * @param slug - Seed slug identifier.
   * @returns 202 Accepted with a purge job ID, or 400/404/409/422 Problem Details on error.
   */
  .delete('/:slug/hard', zodJson(confirmBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')

    const confirmErr = requireConfirm(context, slug, context.req.valid('json'))
    if (confirmErr) return confirmErr

    const purgeRepository = context.get('seedMediaPurgeRepository')
    const pending = await purgeRepository.getActiveBySlug(slug)
    if (pending) {
      return publicProblem(context, { type: 'seed-purge-pending', title: 'Seed purge pending', status: 409,
        detail: `Seed '${slug}' is already being purged.` })
    }

    const existing = await getSeedAnyStatus(context, slug)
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

    const seed = existing.definition
    const jobId = context.get('idGenerator').uuid()
    try {
      await purgeRepository.begin(jobId, seed, context.get('clock').nowSeconds())
    } catch (error) {
      if (await purgeRepository.getActiveBySlug(slug)) {
        return publicProblem(context, { type: 'seed-purge-pending', title: 'Seed purge pending', status: 409,
          detail: `Seed '${slug}' is already being purged.` })
      }
      return publicProblem(context, { type: 'seed-purge-start-failed', title: 'Seed purge could not start',
        status: 422, detail: internalErrorDetail(context.env, error) })
    }

    const queued = await context.get('queue').enqueue(SEED_MEDIA_PURGE_JOB, { jobId })
    if (!queued) console.warn(`Seed purge '${jobId}' will resume from the scheduled worker.`)

    const actor = actorFromContext(context)
    void context.get('activityLogger').log({ action: 'delete', entityType: 'seed', entityId: slug, details: { op: 'hard-delete-start', slug, jobId }, actor })

    // A literal the client can discriminate on: inside the object it would widen to `string`.
    const status: 'pending' = 'pending'
    context.header('Location', `/api/seeds/purges/${jobId}`)
    return context.json({ jobId, status }, 202)
  })

  .get('/purges/:id', async (context) => {
    const job = await context.get('seedMediaPurgeRepository').get(context.req.param('id'))
    if (!job) return publicProblem(context, { type: 'seed-purge-not-found', title: 'Seed purge not found',
      status: 404, detail: 'No seed purge job has this ID.' })
    return context.json({ id: job.id, slug: job.slug, phase: job.phase,
      stagedCount: job.stagedCount, purgedCount: job.purgedCount }, 200)
  })

  /**
   * Drops a single branch (column) from a seed and its database table.
   *
   * @remarks
   * Irreversible destructive operation.
   * - Requires body `{ confirm: "<slug>.<alias>" }`.
   * - Generates destructive DDL (`generateDropColumn`) from what the database holds for the seed, and rebuilds FTS.
   * - Updates the seed definition in `SeedRepository` and bumps the registry version.
   *
   * @route DELETE /api/seeds/:slug/branches/:branchId
   * @param slug - Seed slug identifier.
   * @param branchId - Unique branch identifier.
   * @returns 200 OK with `{ success: true }`, or 400/404/422 Problem Details on error.
   */
  .delete('/:slug/branches/:branchId', zodJson(confirmBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const branchId = context.req.param('branchId')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    const branch = existing.definition.branches.find((b: Branch) => b.id === branchId)
    if (!branch) {
      return publicProblem(context, { type: 'branch-not-found', title: 'Branch not found', status: 404, detail: `No branch with id '${branchId}' in seed '${slug}'.` })
    }

    if (branch.alias === existing.definition.displayNameAlias) {
      return publicProblem(context, {
        type: 'display-branch-drop-not-supported',
        title: 'Drop not supported',
        status: 422,
        detail: `Branch '${branch.alias}' is the display name of seed '${slug}'. Point displayNameAlias at another branch first.`,
      })
    }

    const confirmErr = requireConfirm(context, `${slug}.${branch.alias}`, context.req.valid('json'))
    if (confirmErr) return confirmErr

    const updatedDef: Seed = {
      ...existing.definition,
      branches: existing.definition.branches.filter((b: Branch) => b.id !== branchId),
    }

    const state = await readSeedState(context.get('schemaMutator'), existing.definition)
    // The drop takes the full-text table with it when the column is indexed: rebuild it over the fields that stay.
    const stmts = [...generateDropColumn(existing.definition, branch.alias, state), ...planFtsRebuild(updatedDef, state)]
    const error = await applyDestructiveSeedDef(context, slug, updatedDef, stmts, { op: 'drop-branch', branchId, alias: branch.alias })
    if (error) return error
    await refillSharedBlindIndex(context, existing.definition, branch.alias)

    return context.json({ success: true }, 200)
  })

  /**
   * Drops an orphan field: a physical column, or the junction table of a multi-relation, left behind after its
   * branch was removed from the definition.
   *
   * @remarks
   * Irreversible destructive operation.
   * - Requires body `{ confirm: "<slug>.<column>" }`.
   * - Rejects system columns and defined branches; only columns reported by `GET /:slug/orphans` qualify.
   * - The seed definition is unchanged; only the physical storage (and its draft-table twin) is dropped.
   *
   * @route DELETE /api/seeds/:slug/orphans/:column
   * @param slug - Seed slug identifier.
   * @param column - Orphan column name.
   * @returns 200 OK with `{ success: true }`, or 400/404/422 Problem Details on error.
   */
  .delete('/:slug/orphans/:column', zodJson(confirmBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const column = context.req.param('column')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    const definition = existing.definition
    const mutator = context.get('schemaMutator')
    const columns = await mutator.getColumns(tableName(definition))
    const isColumn = !definedColumns(definition).has(column) && columns?.has(column) === true
    const junctions = orphanJunctions(definition.slug, multiRelationAliases(definition), await mutator.getForeignKeys())
      .get(column) ?? []
    if (!BRANCH_ALIAS_RE.test(column) || (!isColumn && junctions.length === 0)) {
      return publicProblem(context, { type: 'orphan-not-found', title: 'Orphan column not found', status: 404, detail: `Seed '${slug}' has no orphan column '${column}'.` })
    }

    const confirmErr = requireConfirm(context, `${slug}.${column}`, context.req.valid('json'))
    if (confirmErr) return confirmErr

    const state = await readSeedState(mutator, definition)
    const stmts = [
      ...junctions.map(table => `DROP TABLE IF EXISTS ${table};`),
      ...(isColumn ? [...generateDropOrphanColumn(definition, column, state), ...planFtsRebuild(definition, state)] : []),
    ]
    const error = await applyDestructiveSeedDef(context, slug, definition, stmts, { op: 'drop-orphan', alias: column })
    if (error) return error

    return context.json({ success: true }, 200)
  })

  /**
   * Renames a branch alias (column name) within a seed.
   *
   * @remarks
   * Irreversible destructive operation.
   * - Requires body `{ newAlias: string, confirm: "<slug>.<alias>" }`.
   * - Validates `newAlias` against `BRANCH_ALIAS_RE`, reserved words and sibling alias uniqueness.
   * - Generates rename column DDL and FTS rebuild statements.
   * - Scans automations repository for references to the old alias and returns affected automation IDs.
   *
   * @route PATCH /api/seeds/:slug/branches/:branchId/rename
   * @param slug - Seed slug identifier.
   * @param branchId - Unique branch identifier.
   * @returns 200 OK with `{ success: true, affectedAutomations: string[] }`, or 400/404/409/422 Problem Details on error.
   */
  .patch('/:slug/branches/:branchId/rename', zodJson(renameBranchBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const branchId = context.req.param('branchId')
    const { newAlias, confirm } = context.req.valid('json')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    const branch = existing.definition.branches.find((b: Branch) => b.id === branchId)
    if (!branch) {
      return publicProblem(context, { type: 'branch-not-found', title: 'Branch not found', status: 404, detail: `No branch with id '${branchId}' in seed '${slug}'.` })
    }
    if (existing.definition.branches.some((b: Branch) => b.id !== branchId && b.alias.toLowerCase() === newAlias.toLowerCase())) {
      return publicProblem(context, { type: 'duplicate-alias', title: 'Conflict', status: 409, detail: `Seed '${slug}' already has a branch with alias '${newAlias}'.` })
    }

    const confirmErr = requireConfirm(context, `${slug}.${branch.alias}`, { confirm })
    if (confirmErr) return confirmErr

    const renamedDef: Seed = {
      ...existing.definition,
      displayNameAlias: existing.definition.displayNameAlias === branch.alias ? newAlias : existing.definition.displayNameAlias,
      branches: existing.definition.branches.map((b: Branch) =>
        b.id === branchId ? { ...b, alias: newAlias } : b
      ),
    }

    const state = await readSeedState(context.get('schemaMutator'), existing.definition)
    const renameStmts = planRenameBranch(existing.definition, branch.alias, newAlias, state)
    const ftsStmts = planFtsRebuild(renamedDef, state)
  
    const error = await applyDestructiveSeedDef(context, slug, renamedDef, [...renameStmts, ...ftsStmts], { op: 'rename-branch', branchId, from: branch.alias, to: newAlias })
    if (error) return error
    await refillSharedBlindIndex(context, existing.definition, branch.alias)

    let affectedAutomations: string[] = []
    try {
      const automationRepo = context.get('automationRepository')
      if (automationRepo) {
        const automations = await automationRepo.list(slug)
        affectedAutomations = automations
          .filter(a => automationReferencesAlias(a, branch.alias))
          .map(a => a.id)
      }
    } catch { /* non-fatal */ }

    return context.json({ success: true, affectedAutomations }, 200)
  })

  /**
   * Retypes an existing branch to a different data type.
   *
   * @remarks
   * Irreversible destructive operation.
   * - Validates `newType` against supported types (`text`, `number`, `boolean`, `date`, `json`, `richtext`, `file`, `tags`, `relation`, `repeater`, `group`).
   * - Rejects retyping to or from `'repeater'` or `'group'`, and retyping a multi-relation (it has no column).
   * - Retyping to `'relation'` is rejected by seed validation: a retype carries no `targetSeed`.
   * - Requires body `{ newType: string, confirm: "<slug>.<alias>" }`.
   * - Rejects with 422 if any existing value would be zeroed or truncated by the conversion.
   * - Generates column retyping DDL and rebuilds FTS.
   *
   * @route PATCH /api/seeds/:slug/branches/:branchId/retype
   * @param slug - Seed slug identifier.
   * @param branchId - Unique branch identifier.
   * @returns 200 OK with `{ success: true }`, or 400/404/422 Problem Details on error.
   */
  .patch('/:slug/branches/:branchId/retype', zodJson(retypeBranchBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const branchId = context.req.param('branchId')
    const { newType, confirm } = context.req.valid('json')

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing
    const owned = rejectManifestOwned(context, existing)
    if (owned) return owned

    const branch = existing.definition.branches.find((b: Branch) => b.id === branchId)
    if (!branch) {
      return publicProblem(context, { type: 'branch-not-found', title: 'Branch not found', status: 404, detail: `No branch with id '${branchId}' in seed '${slug}'.` })
    }

    if (branch.type === 'repeater' || branch.type === 'group' || newType === 'repeater' || newType === 'group') {
      return publicProblem(context, {
        type: 'retype-not-supported',
        title: 'Retype not supported',
        status: 422,
        detail: "Retyping to or from 'repeater' or 'group' is not supported.",
      })
    }

    if (branch.type === 'relation' && branch.multiple === true) {
      return publicProblem(context, {
        type: 'retype-not-supported',
        title: 'Retype not supported',
        status: 422,
        detail: `Branch '${branch.alias}' is a multi-relation stored in a junction table and has no column to retype.`,
      })
    }

    // Validation does not cover localized on retyped types: without
    // this guard `localized: true` would survive onto a non-localizable type and stored dictionaries would
    // be reinterpreted as the new type. Disabling localization is metadata-only, so the owner can do that first.
    if (branch.localized === true) {
      return publicProblem(context, {
        type: 'retype-localized-not-supported',
        title: 'Retype not supported',
        status: 422,
        detail: `Branch '${branch.alias}' is localized. Disable localization on it before retyping.`,
      })
    }

    const confirmErr = requireConfirm(context, `${slug}.${branch.alias}`, { confirm })
    if (confirmErr) return confirmErr

    const retypedBranch: Branch = { ...branch, type: newType }

    const constraintIssues = fieldConstraintIssues({ ...existing.definition, branches: [retypedBranch] })
    if (constraintIssues.length > 0) {
      return publicProblem(context, {
        type: 'retype-not-supported',
        title: 'Retype not supported',
        status: 422,
        detail: `${constraintIssues.join('; ')}. Remove that setting before retyping.`,
      })
    }

    const state = await readSeedState(context.get('schemaMutator'), existing.definition)
    const incompatible = await context.get('schemaMutator').sumCounts(generateRetypeIncompatibleCount(existing.definition, retypedBranch, state))
    if (incompatible > 0) {
      return publicProblem(context, {
        type: 'retype-data-incompatible',
        title: 'Retype would lose data',
        status: 422,
        detail: `${incompatible} existing value(s) in '${branch.alias}' cannot be converted to '${newType}' without data loss. Fix or clear them first.`,
      })
    }
    const retypedDef: Seed = {
      ...existing.definition,
      branches: existing.definition.branches.map((b: Branch) => b.id === branchId ? retypedBranch : b),
    }

    const retypeStmts = generateRetypeColumn(existing.definition, retypedBranch, state)
    const ftsStmts = planFtsRebuild(retypedDef, state)

    const error = await applyDestructiveSeedDef(context, slug, retypedDef, [...retypeStmts, ...ftsStmts], { op: 'retype-branch', branchId, from: branch.type, to: newType })
    if (error) return error

    return context.json({ success: true }, 200)
  })
