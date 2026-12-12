// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { MediaLibraryCursor, MediaLibraryOrder, MediaLibrarySort, MediaLibraryType } from './media-library.js'

export interface MediaLibraryFileRecord {
  key: string
  filename: string
  displayName: string | null
  mimeType: string
  sizeBytes: number
  uploadedBy: string
  createdAt: number
  folderId: string | null
}

export interface MediaFolderRecord {
  id: string
  name: string
  parentId: string | null
  fileCount: number
  createdAt: number
  updatedAt: number
  updatedBy: string
}

export interface MediaLibraryQuery {
  /** null = root. Ignored when `allFolders`, `search`, `type` or `excludeKeys` is set. */
  folderId: string | null
  /** Every folder at once; `folderId` is ignored. */
  allFolders: boolean
  search: string | null
  type: MediaLibraryType | null
  /** Narrows the type inside the listing's scope; unlike `type`, it never spans every folder. */
  acceptType: MediaLibraryType | null
  /** Files larger than this are not listed; null = no limit. Never spans every folder. */
  maxSizeBytes: number | null
  sort: MediaLibrarySort
  order: MediaLibraryOrder
  cursor: MediaLibraryCursor | null
  limit: number
  /** Keys never listed. When set, `folderId` is ignored: the result spans every folder (as a search or a type does). */
  excludeKeys: readonly string[] | null
}

export type MediaLibraryFilter = Pick<
  MediaLibraryQuery,
  'folderId' | 'allFolders' | 'search' | 'type' | 'acceptType' | 'maxSizeBytes' | 'excludeKeys'
>
export interface MediaLibrarySummary { files: number; bytes: number }

export interface MediaLibraryPage {
  items: MediaLibraryFileRecord[]
  /** Cursor of the last item when more items follow, else null. */
  nextCursor: MediaLibraryCursor | null
}

export interface NewMediaFolder { name: string; parentId: string | null }
export interface MediaFolderPatch { name?: string; parentId?: string | null }

export type MediaFolderWriteResult =
  | { ok: true; folder: MediaFolderRecord }
  | { ok: false; reason: 'not-found' | 'parent-not-found' | 'name-taken' | 'cycle' | 'too-deep' | 'limit-reached' }

export type MediaFolderDeleteResult =
  | { ok: true; folder: MediaFolderRecord }
  | { ok: false; reason: 'not-found' }
  | { ok: false; reason: 'not-empty'; files: number; folders: number }

export type MediaFilesMoveResult =
  | { ok: true; moved: number }
  | { ok: false; reason: 'folder-not-found' }
  | { ok: false; reason: 'files-not-found'; keys: string[] }

/**
 * Library view of tracked media (`media_objects`) and its virtual folders (`media_folders`).
 * Never changes a key, never touches storage. Every write is one statement or one D1 batch whose
 * guards decide the outcome; a 0-row write is re-read only to name the reason. Implementations own
 * id minting and timestamps (IIdGenerator / IClock injected).
 */
export interface IMediaLibraryRepository {
  listFiles(query: MediaLibraryQuery): Promise<MediaLibraryPage>
  getFile(key: string): Promise<MediaLibraryFileRecord | null>
  /** Tracked rows among `keys`; untracked keys are absent. Order not guaranteed. */
  getFiles(keys: readonly string[]): Promise<MediaLibraryFileRecord[]>
  /** Count and total size of every file the filter matches (no cursor, no limit). */
  summarizeFiles(filter: MediaLibraryFilter): Promise<MediaLibrarySummary>
  /** null resets to the file name. Returns null when the key is not tracked. */
  renameFile(key: string, displayName: string | null): Promise<MediaLibraryFileRecord | null>
  /** All or nothing. `moved` counts the files whose folder actually changed. */
  moveFiles(keys: readonly string[], folderId: string | null): Promise<MediaFilesMoveResult>
  /** Every folder (bounded by MAX_MEDIA_FOLDERS), ordered by name then id. */
  listFolders(): Promise<MediaFolderRecord[]>
  getFolder(id: string): Promise<MediaFolderRecord | null>
  createFolder(input: NewMediaFolder, updatedBy: string): Promise<MediaFolderWriteResult>
  updateFolder(id: string, patch: MediaFolderPatch, updatedBy: string): Promise<MediaFolderWriteResult>
  /** Deletes only an empty folder; returns the deleted row for the activity entry. */
  deleteFolder(id: string): Promise<MediaFolderDeleteResult>
}
