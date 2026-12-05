// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import { cleanStr } from '../../shared/utils/query-utils'
import { checkPublicOperation } from '../validation/access-policy'
import { publicProblem, publicSeedNotFoundProblem, internalErrorDetail, isD1OverloadError, serviceOverloadedProblem } from '../errors/problem-details'
import { CACHE_STATUS_HEADER, publicReadCacheControl, resolveEdgeCache, serveAndStore, serveStored, withUncachedClientHeaders } from '../utils/cache-utils'
import { matchesEtag } from '../cache/cache-token'
import { resolvePublicReadCacheKey } from '../cache/resolve-cache-key'
import { readSingleEntry } from './read-single'
import { readListEntries } from './read-list'
import { loadPublicLanguage, setLanguageHeaders } from '../localization/public-language'
import { AppEnv } from '../../types'

export async function publicReadHandler(context: Context<AppEnv>) {
  const seedSlug = context.req.param('seed') ?? ''
  const seed = context.get('getSeed')(seedSlug)
  // 404 for a private seed too (as serve-index does), so a caller cannot tell it from an unknown one.
  if (!seed || !checkPublicOperation(seed, 'read').ok) {
    return publicSeedNotFoundProblem(context, seedSlug)
  }

  const negotiated = await loadPublicLanguage({
    registry: context.get('seedRegistry'),
    settings: context.get('siteSettingsRepository'),
    lang: context.req.query('lang'),
    acceptLanguage: context.req.header('Accept-Language'),
  })
  if (!negotiated.ok) {
    return publicProblem(context, { type: 'invalid-lang', title: 'Bad Request', status: 400, detail: negotiated.detail })
  }
  const language = negotiated.language

  const publishedOnly = context.env.PUBLIC_PUBLISHED_ONLY !== 'false'
  const cacheControl = publicReadCacheControl(context.env.PUBLIC_READ_MAX_AGE)
  const edgeCache = resolveEdgeCache(context)
  // The key carries the revision of every seed this read depends on, so a write moves the read to a new key.
  const cacheEntry = edgeCache
    ? await resolvePublicReadCacheKey({
        request: context.req.raw,
        language,
        seed,
        registry: context.get('seedRegistry'),
        revisions: context.get('contentRevisionRepository'),
        publishedOnly,
      })
    : null
  if (edgeCache && cacheEntry) {
    const clientHeaders = { etag: cacheEntry.etag, cacheControl }
    if (matchesEtag(context.req.header('If-None-Match'), cacheEntry.etag)) {
      setLanguageHeaders(context, language)
      context.header('ETag', clientHeaders.etag)
      context.header('Cache-Control', clientHeaders.cacheControl)
      context.header(CACHE_STATUS_HEADER, 'REVALIDATED')
      return context.body(null, 304)
    }
    const hit = await edgeCache.cache.match(cacheEntry.key)
    if (hit) return serveStored(hit, clientHeaders)
  }
  setLanguageHeaders(context, language)

  const respond = (response: Response): Response => edgeCache && cacheEntry
    ? serveAndStore(edgeCache, cacheEntry.key, response, { etag: cacheEntry.etag, cacheControl })
    : withUncachedClientHeaders(response, cacheControl, edgeCache !== null)

  const query = context.req.query()
  const id = cleanStr(query.id)
  const slug = cleanStr(query.slug)
  const repository = context.get('repository')

  try {
    if (id || slug) {
      const result = await readSingleEntry({ seed, seedSlug, repository, id, slug, publishedOnly, fieldsParam: query.fields, query, getSeed: context.get('getSeed'), language })
      if (!result.ok) {
        return publicProblem(context, { type: 'entry-not-found', title: 'Not Found', status: 404, detail: result.detail })
      }
      return respond(context.json({ data: result.data, meta: result.meta }, 200))
    }

    const result = await readListEntries({ seed, seedSlug, repository, query, publishedOnly, getSeed: context.get('getSeed'), language })
    return respond(context.json(result, 200))
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Invalid subquery:')) {
      return publicProblem(context, { type: 'invalid-subquery', title: 'Invalid Subquery', status: 400, detail: error.message })
    }
    if (error instanceof Error && error.message.startsWith('Invalid filter:')) {
      return publicProblem(context, { type: 'invalid-filter', title: 'Bad Request', status: 400, detail: error.message })
    }
    if (error instanceof Error && error.message.startsWith('Invalid include:')) {
      return publicProblem(context, { type: 'invalid-include', title: 'Invalid Include', status: 400, detail: error.message })
    }
    if (isD1OverloadError(error)) return serviceOverloadedProblem(context)
    console.error('Public read error:', error)
    return publicProblem(context, { type: 'internal-server-error', title: 'Internal Server Error', status: 500, detail: internalErrorDetail(context.env, error) })
  }
}
