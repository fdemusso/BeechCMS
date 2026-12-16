// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { createMiddleware } from 'hono/factory'
import { BeechBucket } from '@beechcms/core'
import { AppEnv } from '../types'
import { createBucketProvider } from '../shared/storage/factory'
import { CloudflareImagesTransformer } from '../shared/media/cloudflare-images.transformer'
import { HmacMediaUrlSigner } from '../shared/services/media/hmac-media-url-signer'

interface StorageOverrides {
  bucket?: BeechBucket
}

export const storageMiddleware = (overrides?: StorageOverrides) => {
  return createMiddleware<AppEnv>(async (context, next) => {
    if (overrides?.bucket) {
      context.set('bucket', overrides.bucket)
    } else {
      // Determine base URL for getUrl() only if we need to create the provider
      const baseUrl = context.env.MEDIA_BASE_URL?.trim().replace(/\/+$/, '') || new URL(context.req.url).origin
      context.set('bucket', createBucketProvider(context.env, baseUrl))
    }
    context.set('imageTransformer', context.env.IMAGES ? new CloudflareImagesTransformer(context.env.IMAGES) : null)
    // Without a secret no grant can be minted or checked, so private files stay unreadable (fail closed).
    const secret = context.env.JWT_SECRET
    context.set('mediaUrlSigner', secret ? new HmacMediaUrlSigner(secret, context.get('clock')) : null)
    await next()
  })
}
