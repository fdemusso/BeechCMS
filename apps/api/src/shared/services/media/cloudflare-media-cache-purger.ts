// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { MEDIA_PURGE_BATCH_SIZE, type IMediaCachePurger, type MediaPurgeOutcome } from '@beechcms/core'

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4'
/** Cloudflare's code for "too many purge requests"; HTTP 429 carries the same meaning. */
const RATE_LIMIT_CODE = 1134

export interface CloudflarePurgerConfig {
  zoneId: string
  apiToken: string
  /** Hostnames (no scheme) that serve `/api/media/` and belong to the zone. */
  hosts: readonly string[]
}

interface CloudflareErrorBody {
  errors?: Array<{ code?: number }>
}

/** `host/api/media/<key>`, the key encoded the way the API writes it into URLs. */
function prefixFor(host: string, key: string): string {
  return `${host}/api/media/${key.split('/').map(encodeURIComponent).join('/')}`
}

/**
 * Purges a file from Cloudflare's cache by URL prefix: `host/api/media/<key>` drops the original and every
 * `?preset=…` variant (a prefix purge matches URLs with any query string), on every plan.
 *
 * @see https://developers.cloudflare.com/api/resources/cache/methods/purge/
 */
export class CloudflareMediaCachePurger implements IMediaCachePurger {
  readonly enabled = true

  constructor(private readonly config: CloudflarePurgerConfig) {}

  async purge(keys: readonly string[]): Promise<MediaPurgeOutcome> {
    const outcome: MediaPurgeOutcome = { purged: [], failed: [], rateLimited: false }
    // A prefix list of N keys over H hosts is N × H entries, so a request carries 30 / H keys.
    const keysPerRequest = Math.max(1, Math.floor(MEDIA_PURGE_BATCH_SIZE / this.config.hosts.length))
    for (let index = 0; index < keys.length; index += keysPerRequest) {
      const batch = keys.slice(index, index + keysPerRequest)
      if (outcome.rateLimited) {
        outcome.failed.push(...batch)
        continue
      }
      const result = await this.request(batch)
      if (result === 'ok') {
        outcome.purged.push(...batch)
      } else {
        outcome.failed.push(...batch)
        outcome.rateLimited = result === 'rate-limited'
      }
    }
    return outcome
  }

  private async request(keys: readonly string[]): Promise<'ok' | 'failed' | 'rate-limited'> {
    const prefixes = keys.flatMap((key) => this.config.hosts.map((host) => prefixFor(host, key)))
    try {
      const response = await fetch(`${CLOUDFLARE_API}/zones/${this.config.zoneId}/purge_cache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.config.apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes }),
      })
      if (response.ok) return 'ok'
      const body = await response.json<CloudflareErrorBody>().catch((): CloudflareErrorBody => ({}))
      const limited = response.status === 429 || body.errors?.some((error) => error.code === RATE_LIMIT_CODE) === true
      if (!limited) console.error(`[BeechCMS] Cloudflare cache purge refused (HTTP ${response.status}); the files stay queued and are retried.`)
      return limited ? 'rate-limited' : 'failed'
    } catch (error) {
      console.error('[BeechCMS] Cloudflare cache purge failed; the files stay queued and are retried.', error)
      return 'failed'
    }
  }
}

/** Used without `CF_ZONE_ID` and `CF_API_TOKEN`: there is no cache to purge, so every key counts as done. */
export class NoopMediaCachePurger implements IMediaCachePurger {
  readonly enabled = false

  async purge(keys: readonly string[]): Promise<MediaPurgeOutcome> {
    return { purged: [...keys], failed: [], rateLimited: false }
  }
}

export interface MediaCachePurgerEnv {
  CF_ZONE_ID?: string
  CF_API_TOKEN?: string
  MEDIA_BASE_URL?: string
  MEDIA_CDN_URL?: string
}

function hostOf(url: string | undefined): string | null {
  const value = url?.trim()
  if (!value) return null
  try {
    return new URL(value).host.toLowerCase()
  } catch {
    return null
  }
}

let warned = false

/**
 * The purger of this deployment: Cloudflare when `CF_ZONE_ID` and `CF_API_TOKEN` are set, a no-op otherwise. The
 * hosts purged are those of `MEDIA_CDN_URL` and `MEDIA_BASE_URL`: a background purge has no request to learn the
 * Worker's own origin from, so one of them must name it.
 */
export function createMediaCachePurger(env: MediaCachePurgerEnv): IMediaCachePurger {
  const zoneId = env.CF_ZONE_ID?.trim()
  const apiToken = env.CF_API_TOKEN?.trim()
  if (!zoneId || !apiToken) return new NoopMediaCachePurger()
  const hosts = [...new Set([hostOf(env.MEDIA_CDN_URL), hostOf(env.MEDIA_BASE_URL)].filter((host): host is string => host !== null))]
  if (hosts.length === 0) {
    if (!warned) {
      warned = true
      console.warn('[BeechCMS] CF_ZONE_ID and CF_API_TOKEN are set but neither MEDIA_CDN_URL nor MEDIA_BASE_URL is: there is no host to purge, so the media cache is not purged.')
    }
    return new NoopMediaCachePurger()
  }
  return new CloudflareMediaCachePurger({ zoneId, apiToken, hosts })
}
