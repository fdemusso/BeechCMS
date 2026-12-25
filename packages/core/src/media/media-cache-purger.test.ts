// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import { MEDIA_PURGE_BATCH_SIZE } from './media-cache-purger.js'

describe('MEDIA_PURGE_BATCH_SIZE', () => {
  it('stays within the 30 URLs per request every Cloudflare plan accepts', () => {
    expect(MEDIA_PURGE_BATCH_SIZE).toBe(30)
  })
})
