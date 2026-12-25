// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  MEDIA_GRANT_MAX_TTL_SECONDS,
  MEDIA_URL_EXPIRES_PARAM,
  MEDIA_URL_KEY_ID_PARAM,
  MEDIA_URL_SIGNATURE_PARAM,
  type IMediaUrlSigner,
  type MediaUrlSignature,
} from '@beechcms/core'
import { rewriteWorkerMediaUrls } from '../../utils/media-utils'

/**
 * Adds a long-lived read grant to every media URL of this Worker inside an outgoing payload (a webhook body, an
 * email). The payload leaves the API and cannot be refreshed, so the grant lives `MEDIA_GRANT_MAX_TTL_SECONDS`.
 * `escapeHtml` writes the query separator as `&amp;`, for markup.
 */
export type DeliveryMediaGrantor = (text: string, options?: { escapeHtml?: boolean }) => Promise<string>

/** The origins an absolute URL may carry to address this Worker's media route, from the given base URLs. */
export function mediaOriginsOf(...baseUrls: Array<string | undefined>): Set<string> {
  const origins = new Set<string>()
  for (const base of baseUrls) {
    if (!base?.trim()) continue
    try {
      origins.add(new URL(base.trim()).origin.toLowerCase())
    } catch {
      // An invalid base URL never produced a media URL to recognize.
    }
  }
  return origins
}

/**
 * Builds the grantor of one delivery. A public file ignores the grant, so every Worker media URL gets one and the
 * payload never has to know which files are private. Stored content is untouched: grants are minted here, at
 * delivery time, and never saved.
 */
export function createDeliveryMediaGrantor(signer: IMediaUrlSigner, origins: () => ReadonlySet<string>): DeliveryMediaGrantor {
  return async (text, options) => {
    const granted = new Map<string, Promise<MediaUrlSignature>>()
    const result = await rewriteWorkerMediaUrls(text, origins(), async (key, query) => {
      let grant = granted.get(key)
      if (!grant) {
        grant = signer.sign(key, { ttlSeconds: MEDIA_GRANT_MAX_TTL_SECONDS })
        granted.set(key, grant)
      }
      const { kid, exp, sig } = await grant
      query.set(MEDIA_URL_KEY_ID_PARAM, kid)
      query.set(MEDIA_URL_EXPIRES_PARAM, exp)
      query.set(MEDIA_URL_SIGNATURE_PARAM, sig)
      return query
    })
    return options?.escapeHtml ? result.replace(/(&)?(kid=[\w-]+)&(exp=\d+)&(sig=)/g, (_m, lead, kid, exp, sig) => `${lead ? '&amp;' : ''}${kid}&amp;${exp}&amp;${sig}`) : result
  }
}
