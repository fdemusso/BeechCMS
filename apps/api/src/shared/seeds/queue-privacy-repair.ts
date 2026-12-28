// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { Context } from 'hono'
import type { Env, Variables } from '../../types'

export const PRIVACY_REPAIR_JOB = 'privacy-repair'

/**
 * Sends the rows of a seed to the privacy repair job after its definition changed. Called once the change is
 * committed, so it does not throw: a failure is logged and returned for the audit trail.
 */
export async function queuePrivacyRepair(
  context: Context<{ Bindings: Env; Variables: Variables }>,
  slug: string,
): Promise<{ jobId: string } | { error: string }> {
  try {
    const jobId = await context.get('privacyRepairRepository').restart({
      id: context.get('idGenerator').uuid(),
      slug,
      requestedBy: context.get('jwtPayload')?.sub ?? null,
      now: context.get('clock').nowSeconds(),
    })
    const queued = await context.get('queue').enqueue(PRIVACY_REPAIR_JOB, { jobId })
    if (!queued) console.warn(`Privacy repair '${jobId}' will resume from the scheduled worker.`)
    return { jobId }
  } catch (error) {
    console.error(`[privacy-repair] could not queue the repair of '${slug}'`, error)
    return { error: `The stored values were not repaired. Call POST /api/seeds/${slug}/privacy-repair.` }
  }
}
