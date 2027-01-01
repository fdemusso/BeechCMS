// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { createMiddleware } from 'hono/factory'
import type { Env, Variables } from '../types'
import { getHydratedRegistry } from '../shared/services/cache/seed-registry-cache'
import { ensureRevisionTriggers } from '../shared/services/cache/revision-triggers'
import { ensureMediaReferenceIndex, mediaPublicationOf } from '../shared/services/media/media-reference-index'
import { ensureLiveReferences } from '../shared/seeds/relation-storage'

/**
 * Hydrates the seed registry from D1 and injects seedRegistry, getSeed, and backrefMap
 * into the context, and makes sure every seed has its revision triggers (see ensureRevisionTriggers) and that the
 * public media reference index follows the current schema (see ensureMediaReferenceIndex). It also removes relation
 * storage left pointing at a deleted content type (see ensureLiveReferences).
 * Must run AFTER repositoryMiddleware (needs seedRepository) and BEFORE any handler that reads the registry.
 */
export const seedRegistryMiddleware = () =>
  createMiddleware<{ Bindings: Env; Variables: Variables }>(async (context, next) => {
    const { registry, backrefMap } = await getHydratedRegistry(context.get('seedRepository'), context.get('clock'))
    await ensureLiveReferences(context.get('schemaMutator'), registry)
    await ensureRevisionTriggers(context.get('contentRevisionRepository'), registry)
    await ensureMediaReferenceIndex(context.get('mediaReferenceRepository'), registry, mediaPublicationOf(context.env))
    context.set('seedRegistry', registry)
    context.set('getSeed', (slug: string) => registry.get(slug))
    context.set('backrefMap', backrefMap)
    await next()
  })
