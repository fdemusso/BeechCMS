// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env, Variables } from '../../types'
import { PRIVACY_REPAIR_JOB, queuePrivacyRepair } from './queue-privacy-repair'

describe('queuePrivacyRepair', () => {
  const restart = vi.fn()
  const enqueue = vi.fn()
  const values: Record<string, unknown> = {
    privacyRepairRepository: { restart },
    queue: { enqueue },
    idGenerator: { uuid: () => 'new-id' },
    clock: { nowSeconds: () => 1_700_000_000 },
  }
  const context = { get: (key: string) => values[key] } as unknown as Context<{ Bindings: Env; Variables: Variables }>

  beforeEach(() => {
    vi.clearAllMocks()
    restart.mockResolvedValue('job-1')
    enqueue.mockResolvedValue(true)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => vi.restoreAllMocks())

  it('restarts the job of the seed and queues it', async () => {
    const result = await queuePrivacyRepair(context, 'people')

    expect(result).toEqual({ jobId: 'job-1' })
    expect(restart).toHaveBeenCalledWith({ id: 'new-id', slug: 'people', requestedBy: null, now: 1_700_000_000 })
    expect(enqueue).toHaveBeenCalledWith(PRIVACY_REPAIR_JOB, { jobId: 'job-1' })
  })

  it('keeps the job when there is no queue: the cron resumes it', async () => {
    enqueue.mockResolvedValue(false)

    const result = await queuePrivacyRepair(context, 'people')

    expect(result).toEqual({ jobId: 'job-1' })
  })

  it('returns what to do, without throwing, when the job cannot be saved', async () => {
    restart.mockRejectedValue(new Error('database unavailable'))

    const result = await queuePrivacyRepair(context, 'people')

    expect(result).toEqual({ error: expect.stringContaining('/api/seeds/people/privacy-repair') })
    expect(enqueue).not.toHaveBeenCalled()
  })
})
