// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { createMiddleware } from 'hono/factory'
import { UnreadableFieldError } from '@beechcms/core'
import { publicProblem, unreadableFieldProblem } from '../public/errors/problem-details'
import type { AppEnv } from '../types'

/**
 * Names the entry and field behind a stored value that cannot be opened, for the handlers that let the error
 * through. Mounted on the authenticated API only: a public caller learns nothing about what is stored.
 */
export const describeUnreadableFields = createMiddleware<AppEnv>(async (context, next) => {
  await next()
  if (context.error instanceof UnreadableFieldError) {
    context.res = publicProblem(context, unreadableFieldProblem(context.error))
  }
})
