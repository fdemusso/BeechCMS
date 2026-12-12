// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { z } from 'zod'
import { DOCUMENT_MIME_TYPES, type FileAccept } from './file-types.js'
import type { MediaFolderRecord } from './media-library.repository.js'
import { MEDIA_USAGE_TOKEN_PATTERN } from './media-usage.js'

export const MEDIA_FOLDER_NAME_MAX = 80
export const MEDIA_DISPLAY_NAME_MAX = 255
/** A root folder has depth 1. */
export const MAX_MEDIA_FOLDER_DEPTH = 8
export const MAX_MEDIA_FOLDERS = 1000
/** Keys per bulk request (move, delete). */
export const MEDIA_BULK_LIMIT = 50
export const MEDIA_LIBRARY_PAGE_DEFAULT = 50
export const MEDIA_LIBRARY_PAGE_MAX = 100
export const MEDIA_LIBRARY_SEARCH_MAX = 100
/** Reserved `folder` value of the listing: every folder at once. Folder ids are UUIDs, so it never names a folder. */
export const MEDIA_LIBRARY_ALL_FOLDERS = 'all'

export const MEDIA_LIBRARY_TYPES = ['image', 'video', 'audio', 'document', 'other'] as const
export type MediaLibraryType = (typeof MEDIA_LIBRARY_TYPES)[number]
export const MEDIA_LIBRARY_SORTS = ['date', 'name', 'size'] as const
export type MediaLibrarySort = (typeof MEDIA_LIBRARY_SORTS)[number]
export type MediaLibraryOrder = 'asc' | 'desc'

export const MEDIA_LIBRARY_ERRORS = {
  INVALID_REQUEST: 'media_invalid_request',
  FILE_NOT_FOUND: 'media_file_not_found',
  FOLDER_NOT_FOUND: 'media_folder_not_found',
  FOLDER_NAME_TAKEN: 'media_folder_name_taken',
  FOLDER_NOT_EMPTY: 'media_folder_not_empty',
  FOLDER_CYCLE: 'media_folder_cycle',
  FOLDER_TOO_DEEP: 'media_folder_too_deep',
  FOLDER_LIMIT_REACHED: 'media_folder_limit_reached',
  FILE_IN_USE: 'media_file_in_use',
  DELETE_FORBIDDEN: 'media_delete_forbidden',
  USAGE_UNAVAILABLE: 'media_usage_unavailable',
  DELETE_FAILED: 'media_delete_failed',
} as const

// ---------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------

export interface MediaFolderPathSegment { id: string; name: string }

export interface MediaLibraryFile {
  key: string
  url: string                       // bucket.getUrl(key): the same URL fields store today
  name: string                      // displayName ?? filename
  displayName: string | null
  filename: string
  mimeType: string
  type: MediaLibraryType
  sizeBytes: number
  uploadedBy: string                // users.id; '' for rows tracked without a session
  createdAt: number                 // unix seconds
  folderId: string | null
  folderPath: readonly MediaFolderPathSegment[]   // root → containing folder; [] at the root
  /** References to the file from a recent scan (≤ 60 s old), readable or not; null when usage is unavailable. */
  usageCount: number | null
}

export interface MediaFilesLookupResponse {
  /** Tracked files among the requested keys, in request order. */
  files: MediaLibraryFile[]
  /** Requested keys with no tracked file: deleted, or never library files. */
  missingKeys: string[]
}

export interface MediaLibraryFilesResponse {
  items: MediaLibraryFile[]
  nextCursor: string | null
  /** Count and bytes of every file matching the filter, across all folders; only with `unused=true`. */
  unused: { files: number; bytes: number } | null
}

export interface MediaFolder {
  id: string
  name: string
  parentId: string | null
  fileCount: number                 // files directly inside, not in subfolders
  createdAt: number
  updatedAt: number
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const DOCUMENT_MIME_SET: ReadonlySet<string> = new Set(DOCUMENT_MIME_TYPES)

/**
 * Library type of a MIME type, read from its base type (parameters stripped, lowercased).
 * Archives and anything unknown are `other`. The D1 type filter classifies rows the same way.
 */
export function mediaLibraryTypeOf(mimeType: string): MediaLibraryType {
  const baseType = mimeType.split(';')[0].trim().toLowerCase()
  if (baseType.startsWith('image/')) return 'image'
  if (baseType.startsWith('video/')) return 'video'
  if (baseType.startsWith('audio/')) return 'audio'
  if (DOCUMENT_MIME_SET.has(baseType)) return 'document'
  return 'other'
}

/** Library type that satisfies a field's accepted kind; null for `any` (every type). */
export function mediaLibraryTypeForAccept(accept: FileAccept): MediaLibraryType | null {
  if (accept === 'image') return 'image'
  if (accept === 'document') return 'document'
  return null
}

export interface MediaLibraryCursor { sort: MediaLibrarySort; order: MediaLibraryOrder; value: number | string; key: string }

/** Opaque keyset cursor: base64url of the UTF-8 JSON object. */
export function encodeMediaLibraryCursor(cursor: MediaLibraryCursor): string {
  const bytes = new TextEncoder().encode(JSON.stringify(cursor))
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Returns null for anything that is not a cursor this module minted. Never throws. */
export function decodeMediaLibraryCursor(raw: string): MediaLibraryCursor | null {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(raw)) return null
    const binary = atob(raw.replace(/-/g, '+').replace(/_/g, '/'))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const { sort, order, value, key, ...unknownKeys } = parsed as Record<string, unknown>
    if (Object.keys(unknownKeys).length > 0) return null
    if (!(MEDIA_LIBRARY_SORTS as readonly unknown[]).includes(sort)) return null
    if (order !== 'asc' && order !== 'desc') return null
    if (typeof key !== 'string' || key === '') return null
    const expectedValueType = sort === 'name' ? 'string' : 'number'
    if (typeof value !== expectedValueType) return null
    return { sort, order, value, key } as MediaLibraryCursor
  } catch {
    return null
  }
}

/**
 * Path of every folder from the root down to the folder itself. A folder whose parent is missing
 * starts a path; a corrupt cycle stops at the first repeat.
 */
export function resolveMediaFolderPaths(
  folders: readonly Pick<MediaFolderRecord, 'id' | 'name' | 'parentId'>[],
): ReadonlyMap<string, readonly MediaFolderPathSegment[]> {
  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const paths = new Map<string, readonly MediaFolderPathSegment[]>()
  for (const folder of folders) {
    const segments: MediaFolderPathSegment[] = []
    const visited = new Set<string>()
    let current = folderById.get(folder.id)
    while (current && !visited.has(current.id)) {
      visited.add(current.id)
      segments.push({ id: current.id, name: current.name })
      current = current.parentId === null ? undefined : folderById.get(current.parentId)
    }
    paths.set(folder.id, segments.reverse())
  }
  return paths
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

const CONTROL_OR_SLASH = /[/\u0000-\u001F\u007F]/

export const mediaFolderNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MEDIA_FOLDER_NAME_MAX)
  .refine((name) => !CONTROL_OR_SLASH.test(name), 'Folder names cannot contain "/" or control characters')

const folderIdSchema = z.string().min(1)

export const mediaLibraryListQuerySchema = z
  .object({
    folder: folderIdSchema.optional(),
    q: z.string().trim().max(MEDIA_LIBRARY_SEARCH_MAX).optional().transform((term) => term || null),
    type: z.enum(MEDIA_LIBRARY_TYPES).optional().transform((type) => type ?? null),
    accept: z.enum(['image', 'document', 'any']).optional(),
    maxBytes: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER))
      .optional(),
    unused: z.enum(['true', 'false']).optional().transform((flag) => flag === 'true'),
    sort: z.enum(MEDIA_LIBRARY_SORTS).default('date'),
    order: z.enum(['asc', 'desc']).optional(),
    cursor: z.string().optional().transform((cursor) => cursor ?? null),
    limit: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(MEDIA_LIBRARY_PAGE_MAX))
      .default(MEDIA_LIBRARY_PAGE_DEFAULT),
  })
  .transform(({ accept, maxBytes, ...query }) => {
    const allFolders = query.folder === MEDIA_LIBRARY_ALL_FOLDERS
    const isRoot = query.folder === undefined || query.folder === 'root'
    return {
      ...query,
      acceptType: mediaLibraryTypeForAccept(accept ?? 'any'),
      maxBytes: maxBytes ?? null,
      folder: allFolders || isRoot ? null : (query.folder ?? null),
      allFolders,
      order: query.order ?? ((query.sort === 'name' ? 'asc' : 'desc') as MediaLibraryOrder),
    }
  })

export const renameMediaFileInputSchema = z.object({
  displayName: z.string().trim().min(1).max(MEDIA_DISPLAY_NAME_MAX).nullable(),
})

export const mediaKeysSchema = z
  .array(z.string().min(1))
  .min(1)
  .max(MEDIA_BULK_LIMIT)
  .refine((keys) => new Set(keys).size === keys.length, 'Keys must be distinct')

export const moveMediaFilesInputSchema = z.object({
  keys: mediaKeysSchema,
  folderId: folderIdSchema.nullable(),
})

export const deleteMediaFilesInputSchema = z.object({
  keys: mediaKeysSchema,
  /** The `usageToken` of a previous `media_file_in_use` refusal; required to delete files in use. */
  confirmUsage: z.string().regex(MEDIA_USAGE_TOKEN_PATTERN).nullable().default(null),
})

export const lookupMediaFilesInputSchema = z.object({ keys: mediaKeysSchema })

export const createMediaFolderInputSchema = z.object({
  name: mediaFolderNameSchema,
  parentId: folderIdSchema.nullable().default(null),
})

export const updateMediaFolderInputSchema = z
  .object({
    name: mediaFolderNameSchema.optional(),
    parentId: folderIdSchema.nullable().optional(),
  })
  .refine((patch) => patch.name !== undefined || patch.parentId !== undefined, 'Nothing to update')
