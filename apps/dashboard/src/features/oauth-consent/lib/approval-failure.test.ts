// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { approvalFailureKey } from './approval-failure'

const problem = (code: string) => ({ type: `https://beechcms.dev/problems/${code}` })

describe('approvalFailureKey', () => {
  it.each(['content-update-conflict', 'draft-save-conflict', 'draft-publish-conflict', 'layout-conflict'])(
    'says the content changed for %s',
    (code) => {
      expect(approvalFailureKey({ status: 409, body: problem(code) })).toBe('oauth.intents.toast.contentChanged')
    },
  )

  it.each([
    ['another 409', 409, problem('relation-in-use')],
    ['another status', 404, problem('content-not-found')],
    ['a body without a type', 409, { error: 'x' }],
    ['a text body', 409, 'content-update-conflict'],
    ['no body', 500, null],
  ])('reports a plain failure for %s', (_label, status, body) => {
    expect(approvalFailureKey({ status, body })).toBe('oauth.intents.toast.failed')
  })
})
