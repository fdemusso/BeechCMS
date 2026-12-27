// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { generateTimeTrapToken, isSingleChoiceTags, resolveClassification } from '@beechcms/core'
import type { AppEnv } from '../../types'
import { publicReadHandler } from './public-read'
import { publicAddHandler } from './public-add'
import { publicEditHandler } from './public-edit'
import { publicProblem, publicSeedNotFoundProblem, timeTrapNotConfiguredProblem } from '../errors/problem-details'
import { isPubliclyExposed } from '../validation/access-policy'
import { publicSearchRouter } from '../../features/search'

/**
 * Largest body of a public write. The JSON text, its base64 attachments and their decoded copies are all in
 * memory at once, and an isolate that serves other requests too has 128 MB.
 */
const MAX_PUBLIC_BODY_BYTES = 10 * 1024 * 1024

const publicBodyLimit = bodyLimit({
  maxSize: MAX_PUBLIC_BODY_BYTES,
  onError: (c) => publicProblem(c, {
    type: 'request-body-too-large',
    title: 'Payload Too Large',
    status: 413,
    detail: `The request body exceeds ${MAX_PUBLIC_BODY_BYTES} bytes.`,
  }),
})

const publicApp = new Hono<AppEnv>()

publicApp.get('/health', (c) => {
  return c.json({ ok: true, service: 'public-api' }, 200)
})

/** Returns a signed time-trap token for public form submissions. */
publicApp.get('/timetrap/token', async (c) => {
  const secret = c.env.PUBLIC_TIME_TRAP_SECRET
  if (!secret) return timeTrapNotConfiguredProblem(c)
  const token = await generateTimeTrapToken(secret, c.get('clock'))
  return c.json({ token, minDeltaSeconds: 1.5 }, 200)
})

publicApp.route('/search', publicSearchRouter)

/** Returns the scoped public-facing schema for a single seed (e.g. GET /api/v1/public/clienti/schema) */
publicApp.get('/:seed/schema', (c) => {
  const seedSlug = c.req.param('seed') ?? ''
  const seed = c.get('getSeed')(seedSlug)
  if (!seed || !isPubliclyExposed(seed)) {
    return publicSeedNotFoundProblem(c, seedSlug)
  }

  const publicBranches = (seed.branches ?? [])
    .filter(branch => {
      const classification = resolveClassification(branch).classification
      if (branch.policies?.public === false) return false
      if (branch.policies?.public === true) return true
      return classification !== 'internal' && classification !== 'restricted'
    })
    .map(branch => {
      const rawBranch = branch as unknown as Record<string, unknown>
      return {
        alias: branch.alias,
        type: branch.type,
        label: branch.label,
        placeholder: typeof rawBranch.placeholder === 'string' ? rawBranch.placeholder : undefined,
        options: branch.options?.map(({ value, color }) => ({ label: value, value, color })),
        multiple: branch.type === 'tags' ? !isSingleChoiceTags(branch) : undefined,
        helpText: typeof rawBranch.helpText === 'string' ? rawBranch.helpText : undefined,
        requiredOnCreate: branch.requiredOnCreate ?? false,
        default: branch.default,
        textOptions: branch.textOptions,
        policies: {
          classification: resolveClassification(branch).classification,
          public: branch.policies?.public ?? true,
          visibility: branch.policies?.visibility ?? 'full',
        },
      }
    })

  return c.json({
    slug: seed.slug,
    label: seed.label,
    labelPlural: seed.labelPlural,
    allowPublicRead: seed.allowPublicRead ?? false,
    allowPublicPost: seed.allowPublicPost ?? false,
    allowPublicEdit: seed.allowPublicEdit ?? false,
    branches: publicBranches,
  }, 200)
})

publicApp.get('/:seed', publicReadHandler)
publicApp.post('/:seed/add', publicBodyLimit, publicAddHandler)
publicApp.put('/:seed/edit/:id', publicBodyLimit, publicEditHandler)
publicApp.patch('/:seed/edit/:id', publicBodyLimit, publicEditHandler)

export const publicRoutes = publicApp

