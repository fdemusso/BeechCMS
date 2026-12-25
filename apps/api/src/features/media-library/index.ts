// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library — browse, search, rename and move tracked files, and manage their virtual folders.
 * Mounted at `/api/media-library` (not `/api/media`, which serves public files). Never changes a
 * key, a stored object or a public URL. One method chain so the route types reach `AppType`.
 */
import { Hono } from 'hono'
import {
  createMediaFolderInputSchema,
  deleteMediaFilesInputSchema,
  lookupMediaFilesInputSchema,
  mediaLibraryListQuerySchema,
  moveMediaFilesInputSchema,
  renameMediaFileInputSchema,
  updateMediaFolderInputSchema,
} from '@beechcms/core'
import { zodJson } from '../../shared/utils/zod-json'
import { zodQuery } from '../../shared/utils/zod-query'
import type { AppEnv } from '../../types'
import {
  createFolderHandler,
  deleteFilesHandler,
  deleteFolderHandler,
  fileUsageHandler,
  listFilesHandler,
  listFoldersHandler,
  lookupFilesHandler,
  moveFilesHandler,
  rejectInvalidBody,
  rejectInvalidQuery,
  renameFileHandler,
  updateFolderHandler,
} from './media-library.handlers'

export const mediaLibraryApp = new Hono<AppEnv>()
  .get('/files', zodQuery(mediaLibraryListQuerySchema, rejectInvalidQuery), listFilesHandler)
  .post('/files/move', zodJson(moveMediaFilesInputSchema, rejectInvalidBody), moveFilesHandler)
  .post('/files/lookup', zodJson(lookupMediaFilesInputSchema, rejectInvalidBody), lookupFilesHandler)
  .patch('/files/:key', zodJson(renameMediaFileInputSchema, rejectInvalidBody), renameFileHandler)
  .get('/files/:key/usage', fileUsageHandler)
  .post('/files/delete', zodJson(deleteMediaFilesInputSchema, rejectInvalidBody), deleteFilesHandler)
  .get('/folders', listFoldersHandler)
  .post('/folders', zodJson(createMediaFolderInputSchema, rejectInvalidBody), createFolderHandler)
  .patch('/folders/:folderId', zodJson(updateMediaFolderInputSchema, rejectInvalidBody), updateFolderHandler)
  .delete('/folders/:folderId', deleteFolderHandler)
