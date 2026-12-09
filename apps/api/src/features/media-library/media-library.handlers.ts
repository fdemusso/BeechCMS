// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { z } from 'zod'
import {
  MEDIA_LIBRARY_ERRORS,
  decodeMediaLibraryCursor,
  encodeMediaLibraryCursor,
  mediaLibraryTypeOf,
  resolveMediaFolderPaths,
  type createMediaFolderInputSchema,
  type MediaFolder,
  type MediaFolderRecord,
  type MediaFolderWriteResult,
  type MediaLibraryFile,
  type MediaLibraryFileRecord,
  type mediaLibraryListQuerySchema,
  type moveMediaFilesInputSchema,
  type renameMediaFileInputSchema,
  type updateMediaFolderInputSchema,
} from '@beechcms/core'
import { logActivity } from '../../shared/services/activity-log/log-activity'
import type { ZodJsonInput, ZodJsonRefusal } from '../../shared/utils/zod-json'
import type { ZodQueryInput } from '../../shared/utils/zod-query'
import type { AppEnv } from '../../types'

type AppContext = Context<AppEnv>
type JsonContext<S extends z.ZodType, P extends string> = Context<AppEnv, P, ZodJsonInput<S>>

const ROOT_FOLDER_ENTITY_ID = 'root'

function invalidRequest(context: AppContext, field: string) {
  return context.json({ error: MEDIA_LIBRARY_ERRORS.INVALID_REQUEST, field }, 400)
}

function folderNotFound(context: AppContext) {
  return context.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_NOT_FOUND }, 404)
}

function fileNotFound(context: AppContext) {
  return context.json({ error: MEDIA_LIBRARY_ERRORS.FILE_NOT_FOUND }, 404)
}

export function rejectInvalidQuery(context: AppContext, error: z.ZodError) {
  return invalidRequest(context, error.issues[0]?.path.join('.') || 'query')
}

export function rejectInvalidBody(context: AppContext, error: z.ZodError, cause: ZodJsonRefusal) {
  const field = cause === 'malformed' ? '' : error.issues[0]?.path.join('.')
  return invalidRequest(context, field || 'body')
}

function toMediaFolder(record: MediaFolderRecord): MediaFolder {
  return {
    id: record.id,
    name: record.name,
    parentId: record.parentId,
    fileCount: record.fileCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

async function projectFiles(context: AppContext, records: readonly MediaLibraryFileRecord[]): Promise<MediaLibraryFile[]> {
  const folderPaths = resolveMediaFolderPaths(await context.get('mediaLibraryRepository').listFolders())
  const bucket = context.get('bucket')
  return records.map((record) => ({
    key: record.key,
    url: bucket.getUrl(record.key),
    name: record.displayName ?? record.filename,
    displayName: record.displayName,
    filename: record.filename,
    mimeType: record.mimeType,
    type: mediaLibraryTypeOf(record.mimeType),
    sizeBytes: record.sizeBytes,
    uploadedBy: record.uploadedBy,
    createdAt: record.createdAt,
    folderId: record.folderId,
    folderPath: record.folderId === null ? [] : (folderPaths.get(record.folderId) ?? []),
  }))
}

/** Maps a failed folder write to its status and error code. */
function folderWriteFailure(context: AppContext, reason: Extract<MediaFolderWriteResult, { ok: false }>['reason']) {
  switch (reason) {
    case 'not-found':
    case 'parent-not-found':
      return folderNotFound(context)
    case 'name-taken':
      return context.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_NAME_TAKEN }, 409)
    case 'limit-reached':
      return context.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_LIMIT_REACHED }, 409)
    case 'cycle':
      return context.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_CYCLE }, 422)
    case 'too-deep':
      return context.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_TOO_DEEP }, 422)
  }
}

export async function listFilesHandler(
  context: Context<AppEnv, '/files', ZodQueryInput<typeof mediaLibraryListQuerySchema>>,
) {
  const query = context.req.valid('query')
  const repository = context.get('mediaLibraryRepository')

  const folders = await repository.listFolders()
  if (query.q === null && query.folder !== null && !folders.some((folder) => folder.id === query.folder)) {
    return folderNotFound(context)
  }

  let cursor = null
  if (query.cursor !== null) {
    cursor = decodeMediaLibraryCursor(query.cursor)
    if (!cursor || cursor.sort !== query.sort || cursor.order !== query.order) return invalidRequest(context, 'cursor')
  }

  const page = await repository.listFiles({
    folderId: query.folder,
    search: query.q,
    type: query.type,
    sort: query.sort,
    order: query.order,
    cursor,
    limit: query.limit,
  })
  return context.json(
    {
      items: await projectFiles(context, page.items),
      nextCursor: page.nextCursor ? encodeMediaLibraryCursor(page.nextCursor) : null,
    },
    200,
  )
}

export async function renameFileHandler(
  context: JsonContext<typeof renameMediaFileInputSchema, '/files/:key'>,
) {
  const key = context.req.param('key')
  const { displayName } = context.req.valid('json')
  const repository = context.get('mediaLibraryRepository')

  const before = await repository.getFile(key)
  if (!before) return fileNotFound(context)
  const renamed = await repository.renameFile(key, displayName)
  if (!renamed) return fileNotFound(context)

  logActivity(context, {
    action: 'update',
    entityType: 'media',
    entityId: key,
    details: { op: 'rename', name: renamed.displayName ?? renamed.filename, previous: before.displayName ?? before.filename },
  })
  const [file] = await projectFiles(context, [renamed])
  return context.json(file, 200)
}

export async function moveFilesHandler(
  context: JsonContext<typeof moveMediaFilesInputSchema, '/files/move'>,
) {
  const { keys, folderId } = context.req.valid('json')
  const repository = context.get('mediaLibraryRepository')

  const result = await repository.moveFiles(keys, folderId)
  if (!result.ok) {
    return result.reason === 'folder-not-found'
      ? folderNotFound(context)
      : context.json({ error: MEDIA_LIBRARY_ERRORS.FILE_NOT_FOUND, keys: result.keys }, 404)
  }

  if (result.moved > 0) {
    const target = folderId === null ? null : await repository.getFolder(folderId)
    logActivity(context, {
      action: 'bulk_update',
      entityType: 'media',
      entityId: folderId ?? ROOT_FOLDER_ENTITY_ID,
      details: { op: 'move', count: result.moved, folderId, name: target?.name ?? null },
    })
  }
  return context.json({ moved: result.moved }, 200)
}

export async function listFoldersHandler(context: Context<AppEnv, '/folders'>) {
  const folders = await context.get('mediaLibraryRepository').listFolders()
  return context.json({ folders: folders.map(toMediaFolder) }, 200)
}

export async function createFolderHandler(
  context: JsonContext<typeof createMediaFolderInputSchema, '/folders'>,
) {
  const input = context.req.valid('json')

  const result = await context.get('mediaLibraryRepository').createFolder(input, context.get('jwtPayload').sub)
  if (!result.ok) return folderWriteFailure(context, result.reason)

  logActivity(context, {
    action: 'create',
    entityType: 'media',
    entityId: result.folder.id,
    details: { op: 'folder_create', name: result.folder.name, parentId: result.folder.parentId },
  })
  return context.json(toMediaFolder(result.folder), 201)
}

export async function updateFolderHandler(
  context: JsonContext<typeof updateMediaFolderInputSchema, '/folders/:folderId'>,
) {
  const folderId = context.req.param('folderId')
  const patch = context.req.valid('json')

  const result = await context.get('mediaLibraryRepository').updateFolder(folderId, patch, context.get('jwtPayload').sub)
  if (!result.ok) return folderWriteFailure(context, result.reason)

  logActivity(context, {
    action: 'update',
    entityType: 'media',
    entityId: folderId,
    details: { op: 'folder_update', name: result.folder.name, parentId: result.folder.parentId },
  })
  return context.json(toMediaFolder(result.folder), 200)
}

export async function deleteFolderHandler(context: Context<AppEnv, '/folders/:folderId'>) {
  const folderId = context.req.param('folderId')

  const result = await context.get('mediaLibraryRepository').deleteFolder(folderId)
  if (!result.ok) {
    return result.reason === 'not-found'
      ? folderNotFound(context)
      : context.json({ error: MEDIA_LIBRARY_ERRORS.FOLDER_NOT_EMPTY, files: result.files, folders: result.folders }, 409)
  }

  logActivity(context, {
    action: 'delete',
    entityType: 'media',
    entityId: folderId,
    details: { op: 'folder_delete', name: result.folder.name },
  })
  return context.body(null, 204)
}
