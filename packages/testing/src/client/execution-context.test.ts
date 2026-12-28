// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { CollectingExecutionContext } from './execution-context'

describe('CollectingExecutionContext', () => {
  it('settle() waits for work that collected work registers while settling', async () => {
    const executionCtx = new CollectingExecutionContext()
    const finished: string[] = []
    executionCtx.waitUntil(
      Promise.resolve().then(() => {
        executionCtx.waitUntil(Promise.resolve().then(() => Promise.resolve()).then(() => void finished.push('nested')))
        finished.push('outer')
      }),
    )

    await executionCtx.settle()

    expect(finished).toEqual(['outer', 'nested'])
  })

  it('settle() rejects with every failure, after the rest of the work has finished', async () => {
    const executionCtx = new CollectingExecutionContext()
    const finished: string[] = []
    executionCtx.waitUntil(Promise.reject(new Error('first')))
    executionCtx.waitUntil(Promise.resolve().then(() => void finished.push('sibling')))
    executionCtx.waitUntil(Promise.reject(new Error('second')))

    const settling = executionCtx.settle()

    await expect(settling).rejects.toMatchObject({ errors: [new Error('first'), new Error('second')] })
    expect(finished).toEqual(['sibling'])
  })

  it('a rejection is reported by one settle() only', async () => {
    const executionCtx = new CollectingExecutionContext()
    executionCtx.waitUntil(Promise.reject(new Error('once')))
    await expect(executionCtx.settle()).rejects.toThrow('once')

    const again = executionCtx.settle()

    await expect(again).resolves.toBeUndefined()
  })
})
