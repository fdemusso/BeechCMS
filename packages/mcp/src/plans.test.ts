// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Plan store — real filesystem in a throwaway directory. Process restarts are covered end to end
 * by `integration.test.ts`, which spawns the built server twice over one store.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { savePlan, takePlan, PLAN_TTL_MS } from './plans.js'

const API_URL = 'http://127.0.0.1:8787'
const OTHER_API_URL = 'https://cms.example.com'

const BASE_PLAN = {
  apiUrl: API_URL,
  slug: 'products',
  candidate: { slug: 'products', label: 'Product', branches: [] },
  expectedVersion: 1,
  classification: 'create' as const,
  statements: ['CREATE TABLE content_products (id TEXT PRIMARY KEY)'],
  ftsRebuildNeeded: false,
}

describe('plan store', () => {
  let root: string
  let storeDir: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'beech-mcp-plans-'))
    storeDir = join(root, 'mcp-plans')
    process.env.BEECH_PLAN_STORE = storeDir
  })

  afterEach(() => {
    delete process.env.BEECH_PLAN_STORE
    rmSync(root, { recursive: true, force: true })
  })

  describe('takePlan', () => {
    it('returns a saved plan once', () => {
      const stored = savePlan(BASE_PLAN)

      const result = takePlan(stored.planId, API_URL)

      expect(result).toEqual({ status: 'ok', plan: stored })
    })

    it('is single-use: a second take on the same id is not_found and the file is gone', () => {
      const stored = savePlan(BASE_PLAN)
      takePlan(stored.planId, API_URL)

      const second = takePlan(stored.planId, API_URL)

      expect(second).toEqual({ status: 'not_found' })
      expect(readdirSync(storeDir)).toEqual([])
    })

    it('returns not_found for an unknown planId', () => {
      savePlan(BASE_PLAN)

      const result = takePlan('3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b', API_URL)

      expect(result).toEqual({ status: 'not_found' })
    })

    it('returns not_found when the store directory does not exist yet', () => {
      const result = takePlan('3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b', API_URL)

      expect(result).toEqual({ status: 'not_found' })
    })

    it('expires a plan after the 10-minute TTL and consumes it', () => {
      const stored = savePlan(BASE_PLAN, 0)

      const result = takePlan(stored.planId, API_URL, PLAN_TTL_MS + 1)

      expect(result).toEqual({ status: 'expired' })
      expect(takePlan(stored.planId, API_URL, PLAN_TTL_MS + 1)).toEqual({ status: 'not_found' })
    })

    it('accepts a plan exactly at the TTL boundary', () => {
      const stored = savePlan(BASE_PLAN, 0)

      const result = takePlan(stored.planId, API_URL, PLAN_TTL_MS)

      expect(result.status).toBe('ok')
    })

    it('reports a plan computed against another API as not_found and leaves it for its owner', () => {
      const stored = savePlan(BASE_PLAN)

      const foreign = takePlan(stored.planId, OTHER_API_URL)

      expect(foreign).toEqual({ status: 'not_found' })
      expect(takePlan(stored.planId, API_URL).status).toBe('ok')
    })

    it('never resolves a planId that is a path: a plan file outside the store stays untouched', () => {
      // The planId arrives from the agent and becomes a file name, so `../` must not escape the store.
      const outsidePath = join(root, 'outside.json')
      writeFileSync(outsidePath, JSON.stringify({ ...BASE_PLAN, planId: 'outside', createdAt: 0 }))
      savePlan(BASE_PLAN)

      const result = takePlan('../outside', API_URL, 0)

      expect(result).toEqual({ status: 'not_found' })
      expect(existsSync(outsidePath)).toBe(true)
    })

    it('treats a malformed plan file as not_found and removes it', () => {
      const stored = savePlan(BASE_PLAN)
      writeFileSync(join(storeDir, `${stored.planId}.json`), '{"planId":')

      const result = takePlan(stored.planId, API_URL)

      expect(result).toEqual({ status: 'not_found' })
      expect(readdirSync(storeDir)).toEqual([])
    })
  })

  describe('savePlan', () => {
    it('mints distinct UUID planIds', () => {
      const first = savePlan(BASE_PLAN)
      const second = savePlan(BASE_PLAN)

      expect(first.planId).not.toBe(second.planId)
      expect(first.planId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      expect(readdirSync(storeDir).sort()).toEqual([`${first.planId}.json`, `${second.planId}.json`].sort())
    })

    it('purges expired plans and leaves live ones', () => {
      const expired = savePlan(BASE_PLAN, 0)
      const live = savePlan(BASE_PLAN, PLAN_TTL_MS)

      const fresh = savePlan(BASE_PLAN, PLAN_TTL_MS + 1)

      expect(readdirSync(storeDir).sort()).toEqual([`${live.planId}.json`, `${fresh.planId}.json`].sort())
      expect(takePlan(expired.planId, API_URL, 0)).toEqual({ status: 'not_found' })
    })

    it('rejects instead of handing out a planId that cannot be persisted', () => {
      // A regular file where the directory should be makes the store unwritable on every platform.
      writeFileSync(storeDir, '')

      expect(() => savePlan(BASE_PLAN)).toThrow()
    })
  })
})
