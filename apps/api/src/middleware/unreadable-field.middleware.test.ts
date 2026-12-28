// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { UnreadableFieldError } from '@beechcms/core'
import type { AppEnv } from '../types'
import { describeUnreadableFields } from './unreadable-field.middleware'

describe('describeUnreadableFields', () => {
  const app = new Hono<AppEnv>()
    .use('*', describeUnreadableFields)
    .get('/unreadable', () => { throw new UnreadableFieldError('people', 'e1', 'email') })
    .get('/broken', () => { throw new Error('boom') })
    .onError((_error, context) => context.text('generic', 500))

  it('names the seed, the entry and the field of a value that cannot be opened', async () => {
    const response = await app.request('/unreadable')

    expect(response.status).toBe(500)
    const body = await response.json<{ type: string; detail: string; errors: Array<{ field: string }> }>()
    expect(body.type).toContain('content-unreadable-field')
    expect(body.detail).toContain("entry 'e1' in 'people'")
    expect(body.errors[0].field).toBe('email')
  })

  it('leaves every other error to the application', async () => {
    const response = await app.request('/broken')

    expect(await response.text()).toBe('generic')
  })
})
