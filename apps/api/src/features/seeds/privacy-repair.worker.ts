// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  SystemClock,
  SystemIdGenerator,
  type IPrivacyService,
  type IQueueService,
  type JobHandler,
} from '@beechcms/core'
import { D1PrivacyRepairRepository } from '../../shared/db/repositories/privacy-repair.repository.d1'
import { D1SchemaMutator } from '../../shared/db/migrations/schema-mutator.d1'
import { D1SeedRepository } from '../../shared/db/repositories/seed.repository.d1'
import { PRIVACY_REPAIR_JOB } from '../../shared/seeds/queue-privacy-repair'
import { runPrivacyRepairStep, type PrivacyRepairDependencies } from './privacy-repair'

/** Jobs advanced by one cron tick. */
const RESUMED_PER_TICK = 3

function dependencies(db: D1Database, privacyService: IPrivacyService): PrivacyRepairDependencies {
  return {
    repository: new D1PrivacyRepairRepository(db),
    seedRepository: new D1SeedRepository(db),
    schemaMutator: new D1SchemaMutator(db),
    privacyService,
    clock: SystemClock,
    idGenerator: SystemIdGenerator,
  }
}

/** The queue consumer's handler: one step, then itself again while there is more to do. */
export function privacyRepairQueueJob(db: D1Database, privacyService: IPrivacyService): JobHandler<{ jobId: string }> {
  return async (payload, context) => {
    if (!payload || typeof payload.jobId !== 'string') throw new Error('Invalid privacy repair job payload')
    const more = await runPrivacyRepairStep(payload.jobId, dependencies(db, privacyService))
    if (more) await context.queue.enqueue(PRIVACY_REPAIR_JOB, payload)
  }
}

/** Picks up jobs whose queue message was lost, or that run on an install without a queue. */
export async function resumePrivacyRepairs(db: D1Database, privacyService: IPrivacyService, queue: IQueueService | null): Promise<void> {
  try {
    const deps = dependencies(db, privacyService)
    for (const jobId of await deps.repository.listPendingIds(RESUMED_PER_TICK)) {
      try {
        if (await runPrivacyRepairStep(jobId, deps)) await queue?.enqueue(PRIVACY_REPAIR_JOB, { jobId })
      } catch (error) {
        console.error(`[privacy-repair] job ${jobId} failed; cron will retry`, error)
      }
    }
  } catch (error) {
    console.error('[privacy-repair] listing pending jobs failed; next cron tick retries', error)
  }
}
