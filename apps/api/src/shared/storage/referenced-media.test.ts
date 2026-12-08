// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { IMediaUsageRepository, MediaUsageIndex } from '@beechcms/core'
import { withoutReferencedMedia } from './referenced-media'

function indexOf(...keys: string[]): MediaUsageIndex {
  return { references: new Map(keys.map(key => [key, [{ kind: 'avatar' as const, userId: 'u1' }]])) }
}

describe('withoutReferencedMedia', () => {
  let scan: Mock<IMediaUsageRepository['scan']>

  beforeEach(() => {
    scan = vi.fn<IMediaUsageRepository['scan']>().mockResolvedValue(indexOf('held.png'))
  })

  it('removes every key the index references and keeps the others in their order', async () => {
    const result = await withoutReferencedMedia(['c.png', 'held.png', 'a.png'], { scan })

    expect(result).toEqual(['c.png', 'a.png'])
  })

  it('always asks for a fresh scan', async () => {
    await withoutReferencedMedia(['a.png'], { scan })

    expect(scan).toHaveBeenCalledWith({ fresh: true })
  })

  it('returns an empty list for no keys without scanning', async () => {
    const result = await withoutReferencedMedia([], { scan })

    expect(result).toEqual([])
    expect(scan).not.toHaveBeenCalled()
  })

  it('rejects when the scan rejects', async () => {
    scan.mockRejectedValueOnce(new Error('D1 down'))

    const guarded = withoutReferencedMedia(['a.png'], { scan })

    await expect(guarded).rejects.toThrow('D1 down')
  })
})
