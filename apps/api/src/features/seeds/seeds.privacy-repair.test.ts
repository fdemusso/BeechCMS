// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnconfiguredPrivacyService } from '@beechcms/core'
import type { AppEnv } from '../../types'
import { privacyRepairApp } from './seeds.privacy-repair'

const job = { id: 'j1', slug: 'people', phase: 'done', cursor: 'z', attempts: 0, dryRun: false }

describe('privacyRepairApp', () => {
  const repository = { getActiveBySlug: vi.fn(), request: vi.fn(), getLatestBySlug: vi.fn() }
  const queue = { enqueue: vi.fn() }
  const seeds = { get: vi.fn() }
  const logger = { log: vi.fn() }
  let privacyService: unknown

  const app = new Hono<AppEnv>()
    .use('*', async (context, next) => {
      const values: Record<string, unknown> = {
        privacyRepairRepository: repository,
        seedRepository: seeds,
        privacyService,
        queue,
        activityLogger: logger,
        idGenerator: { uuid: () => 'job-1' },
        clock: { nowSeconds: () => 1_700_000_000 },
        jwtPayload: { sub: 'u1', email: 'u@example.com' },
      }
      for (const [key, value] of Object.entries(values)) context.set(key as never, value as never)
      await next()
    })
    .route('/', privacyRepairApp as unknown as Hono<AppEnv>)

  const start = () => app.request('/people/privacy-repair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  const problemType = async (response: Response) => (await response.json<{ type: string }>()).type.split('/').pop()

  beforeEach(() => {
    vi.clearAllMocks()
    privacyService = {}
    seeds.get.mockResolvedValue({ status: 'active' })
    repository.getActiveBySlug.mockResolvedValue(null)
    repository.request.mockResolvedValue(undefined)
    queue.enqueue.mockResolvedValue(true)
  })

  it('answers 202 with the job it created and records who asked', async () => {
    const response = await start()

    expect(response.status).toBe(202)
    expect(await response.json()).toEqual({ jobId: 'job-1', status: 'pending' })
    expect(repository.request).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-1', slug: 'people', dryRun: false }))
    expect(logger.log).toHaveBeenCalledWith(expect.objectContaining({ details: { op: 'privacy-repair', jobId: 'job-1', dryRun: false } }))
  })

  it('still answers 202 without a queue: the cron resumes the job', async () => {
    queue.enqueue.mockResolvedValue(false)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const response = await start()

    expect(response.status).toBe(202)
    warn.mockRestore()
  })

  it('answers 404 for a seed that does not exist', async () => {
    seeds.get.mockResolvedValue(null)

    const response = await start()

    expect(response.status).toBe(404)
    expect(repository.request).not.toHaveBeenCalled()
  })

  it('answers 503 without the master key', async () => {
    privacyService = new UnconfiguredPrivacyService()

    const response = await start()

    expect(response.status).toBe(503)
    expect(repository.request).not.toHaveBeenCalled()
  })

  it.each([
    ['is already running', () => repository.getActiveBySlug.mockResolvedValue(job)],
    ['was created by a simultaneous request', () => {
      repository.getActiveBySlug.mockResolvedValueOnce(null).mockResolvedValue(job)
      repository.request.mockRejectedValue(new Error('UNIQUE constraint failed'))
    }],
  ])('answers 409 when a repair %s', async (_label, arrange) => {
    arrange()

    const response = await start()

    expect(response.status).toBe(409)
    expect(await problemType(response)).toBe('privacy-repair-pending')
    expect(queue.enqueue).not.toHaveBeenCalled()
  })

  it('lets any other failure of the insert surface', async () => {
    repository.request.mockRejectedValue(new Error('disk full'))

    const response = await start()

    expect(response.status).toBe(500)
    expect(queue.enqueue).not.toHaveBeenCalled()
  })

  it('returns the latest job without its internal cursor', async () => {
    repository.getLatestBySlug.mockResolvedValue(job)

    const response = await app.request('/people/privacy-repair')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: 'j1', slug: 'people', phase: 'done', dryRun: false })
  })

  it('answers 404 for a seed never repaired', async () => {
    repository.getLatestBySlug.mockResolvedValue(null)

    const response = await app.request('/people/privacy-repair')

    expect(response.status).toBe(404)
  })
})
