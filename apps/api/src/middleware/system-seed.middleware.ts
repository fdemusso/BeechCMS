// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isSystemSeedSlug } from '@beechcms/core'
import type { MiddlewareHandler } from 'hono'
import { publicProblem } from '../public/errors/problem-details'
import { CONTENT_ERRORS } from '../shared/content/constants'
import type { AppEnv } from '../types'

/** Entries of a system Seed belong to the feature that owns it: the content routes do not serve them. */
export const refuseSystemSeeds: MiddlewareHandler<AppEnv, '/content/:slug/*'> = async (context, next) => {
  if (isSystemSeedSlug(context.req.param('slug'))) {
    return publicProblem(context, {
      type: 'content-seed-not-found',
      title: 'Not Found',
      status: 404,
      detail: CONTENT_ERRORS.SEED_NOT_FOUND,
    })
  }
  await next()
}
