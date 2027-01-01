// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { Hono } from 'hono'
import { z } from 'zod'
import { UnconfiguredPrivacyService, type PrivacyRepairJob } from '@beechcms/core'
import { publicProblem } from '../../public/errors/problem-details'
import { zodJson } from '../../shared/utils/zod-json'
import type { Env, Variables } from '../../types'
import { actorFromContext, getActiveSeed, rejectInvalidBody } from './seeds.helpers'
import { PRIVACY_REPAIR_JOB } from '../../shared/seeds/queue-privacy-repair'

const repairBodySchema = z.object({ dryRun: z.boolean().optional() })

function toResponse({ cursor: _cursor, attempts: _attempts, ...job }: PrivacyRepairJob) {
  return job
}

/** Starting and reading the privacy repair of one seed. The work itself happens in the Worker's job. */
export const privacyRepairApp = new Hono<{ Bindings: Env; Variables: Variables }>()
  .post('/:slug/privacy-repair', zodJson(repairBodySchema, rejectInvalidBody), async (context) => {
    const slug = context.req.param('slug')
    const dryRun = context.req.valid('json').dryRun ?? false

    const existing = await getActiveSeed(context, slug)
    if (existing instanceof Response) return existing

    if (context.get('privacyService') instanceof UnconfiguredPrivacyService) {
      return publicProblem(context, { type: 'privacy-not-configured', title: 'Privacy key not configured', status: 503,
        detail: 'Set PRIVACY_MASTER_KEY: the repair cannot encrypt or hash without it.' })
    }

    const repository = context.get('privacyRepairRepository')
    const pending = () => publicProblem(context, { type: 'privacy-repair-pending', title: 'Privacy repair pending', status: 409,
      detail: `A privacy repair of '${slug}' is already running.` })
    if (await repository.getActiveBySlug(slug)) return pending()

    const actor = actorFromContext(context)
    const jobId = context.get('idGenerator').uuid()
    try {
      await repository.request({ id: jobId, slug, dryRun, requestedBy: actor.id, now: context.get('clock').nowSeconds() })
    } catch (error) {
      // Another request created one in between.
      if (await repository.getActiveBySlug(slug)) return pending()
      throw error
    }

    const queued = await context.get('queue').enqueue(PRIVACY_REPAIR_JOB, { jobId })
    if (!queued) console.warn(`Privacy repair '${jobId}' will resume from the scheduled worker.`)

    void context.get('activityLogger').log({ action: 'update', entityType: 'seed', entityId: slug, details: { op: 'privacy-repair', jobId, dryRun }, actor })

    // A literal the client can discriminate on: inside the object it would widen to `string`.
    const status: 'pending' = 'pending'
    context.header('Location', `/api/seeds/${slug}/privacy-repair`)
    return context.json({ jobId, status }, 202)
  })

  .get('/:slug/privacy-repair', async (context) => {
    const job = await context.get('privacyRepairRepository').getLatestBySlug(context.req.param('slug'))
    if (!job) return publicProblem(context, { type: 'privacy-repair-not-found', title: 'Privacy repair not found',
      status: 404, detail: 'No privacy repair has been run for this seed.' })
    return context.json(toResponse(job), 200)
  })
