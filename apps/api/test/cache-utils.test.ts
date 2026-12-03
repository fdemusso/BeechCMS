// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { resolveEdgeCache } from '../src/public/utils/cache-utils'
import type { Context } from 'hono'

describe('cache-utils', () => {
  const originalCaches = (globalThis as any).caches

  afterEach(() => {
    if (originalCaches === undefined) {
      delete (globalThis as any).caches
    } else {
      (globalThis as any).caches = originalCaches
    }
  })

  describe('resolveEdgeCache', () => {
    it('returns null if caches is not defined', () => {
      delete (globalThis as any).caches
      const mockCtx = {
        executionCtx: {
          waitUntil: () => {}
        }
      } as unknown as Context

      const result = resolveEdgeCache(mockCtx)
      expect(result).toBeNull()
    })

    it('returns null if executionCtx throws or is missing', () => {
      (globalThis as any).caches = {
        default: {}
      } as any

      // Context with getter that throws
      const mockCtx1 = {} as unknown as Context
      Object.defineProperty(mockCtx1, 'executionCtx', {
        get() {
          throw new Error('No ctx')
        }
      })

      expect(resolveEdgeCache(mockCtx1)).toBeNull()

      const mockCtx2 = {
        executionCtx: null
      } as unknown as Context
      expect(resolveEdgeCache(mockCtx2)).toBeNull()
    })

    it('returns null if executionCtx.waitUntil is missing', () => {
      (globalThis as any).caches = {
        default: {}
      } as any

      const mockCtx = {
        executionCtx: {}
      } as unknown as Context

      expect(resolveEdgeCache(mockCtx)).toBeNull()
    })

    it('returns cache and executionCtx if all conditions are met', () => {
      const mockCache = { put: vi.fn() };
      (globalThis as any).caches = {
        default: mockCache
      } as any

      const mockCtx = {
        executionCtx: {
          waitUntil: vi.fn()
        }
      } as unknown as Context

      const result = resolveEdgeCache(mockCtx)
      expect(result).not.toBeNull()
      expect(result?.cache).toBe(mockCache)
      expect(result?.executionCtx).toBe(mockCtx.executionCtx)
    })
  })
})
