// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '../../types.js'
import { fingerprintCache, schemaFingerprintOf } from '../../shared/utils/schema-fingerprint.js'

export { fingerprintCache }

export function schemaRevisionMiddleware(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const registry = c.get('seedRegistry')
    if (registry) {
      const fingerprint = await schemaFingerprintOf(registry)
      await next()
      c.res.headers.set('X-Schema-Revision', fingerprint)
    } else {
      await next()
    }
  }
}
