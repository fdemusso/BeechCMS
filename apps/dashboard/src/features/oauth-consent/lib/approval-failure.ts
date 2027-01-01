// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { AgentIntentApproval } from '../types/oauth.types'

/** Problems a stored request answers with when what it acts on changed after the agent asked. Nothing was written. */
const CONTENT_CHANGED_PROBLEMS: ReadonlySet<string> = new Set([
  'content-update-conflict',
  'draft-save-conflict',
  'draft-publish-conflict',
  'layout-conflict',
])

/** Translation key of the message for an approved request that answered 400 or above. */
export function approvalFailureKey({ status, body }: AgentIntentApproval['result']): string {
  const type = typeof body === 'object' && body !== null && 'type' in body ? body.type : null
  const code = typeof type === 'string' ? type.split('/').pop() : undefined
  return status === 409 && code !== undefined && CONTENT_CHANGED_PROBLEMS.has(code)
    ? 'oauth.intents.toast.contentChanged'
    : 'oauth.intents.toast.failed'
}
