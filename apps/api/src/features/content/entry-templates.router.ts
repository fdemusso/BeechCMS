// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Hono } from 'hono'
import { createEntryTemplateInputSchema, updateEntryTemplateInputSchema } from '@beechcms/core'
import { requireSeedPermission } from '../../middleware/permission.middleware'
import { zodJson } from '../../shared/utils/zod-json'
import type { AppEnv } from '../../types'
import { contentEntryBodySchema } from './crud.schema'
import { requireSeed } from './seed.middleware'
import { rejectInvalidContentBody } from './handlers/update'
import {
  createEntryFromTemplateHandler,
  createEntryTemplateHandler,
  deleteEntryTemplateHandler,
  getEntryTemplateHandler,
  listEntryTemplatesHandler,
  prefillEntryTemplateHandler,
  rejectInvalidEntryTemplateBody,
  requireEntryTemplate,
  updateEntryTemplateHandler,
} from './handlers/entry-templates'

/**
 * Entry templates of a seed, mounted at `/api/content` ahead of the CRUD router: `/:slug/entry-templates`
 * must win over its `/:slug/:id`. One method chain so the route types reach `AppType`.
 *
 * Every write refuses an unknown seed (and, for PATCH, an unknown template) before the body is read,
 * so the middleware sit ahead of `zodJson`.
 *
 * The two use routes (`prefill`, `entries`) need `content:create` (PROTECTED_ROUTES row) plus `content:read`
 * (`requireSeedPermission`); the read check runs before the template lookup so template ids cannot be probed.
 */
export const contentEntryTemplatesApp = new Hono<AppEnv>()
  .get('/:slug/entry-templates', requireSeed, listEntryTemplatesHandler)
  .post('/:slug/entry-templates', requireSeed, zodJson(createEntryTemplateInputSchema, rejectInvalidEntryTemplateBody), createEntryTemplateHandler)
  .get('/:slug/entry-templates/:templateId', requireSeed, requireEntryTemplate, getEntryTemplateHandler)
  .patch('/:slug/entry-templates/:templateId', requireSeed, requireEntryTemplate, zodJson(updateEntryTemplateInputSchema, rejectInvalidEntryTemplateBody), updateEntryTemplateHandler)
  .delete('/:slug/entry-templates/:templateId', requireSeed, deleteEntryTemplateHandler)
  .get('/:slug/entry-templates/:templateId/prefill', requireSeed, requireSeedPermission('content:read'), requireEntryTemplate, prefillEntryTemplateHandler)
  .post('/:slug/entry-templates/:templateId/entries', requireSeed, requireSeedPermission('content:read'), requireEntryTemplate, zodJson(contentEntryBodySchema, rejectInvalidContentBody), createEntryFromTemplateHandler)
