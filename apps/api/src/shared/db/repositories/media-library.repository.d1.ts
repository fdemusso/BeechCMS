// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  DOCUMENT_MIME_TYPES,
  MAX_MEDIA_FOLDER_DEPTH,
  MAX_MEDIA_FOLDERS,
  type IClock,
  type IIdGenerator,
  type IMediaLibraryRepository,
  type MediaFilesMoveResult,
  type MediaFolderDeleteResult,
  type MediaFolderPatch,
  type MediaFolderRecord,
  type MediaFolderWriteResult,
  type MediaLibraryFileRecord,
  type MediaLibraryFilter,
  type MediaLibraryType,
  type MediaLibraryPage,
  type MediaLibraryQuery,
  type MediaLibrarySort,
  type MediaLibrarySummary,
  type NewMediaFolder,
} from '@beechcms/core'

interface MediaFileRow {
  key: string
  filename: string
  display_name: string | null
  mime_type: string
  size_bytes: number
  uploaded_by: string
  created_at: number
  folder_id: string | null
}

interface MediaFolderRow {
  id: string
  parent_id: string | null
  name: string
  created_at: number
  updated_at: number
  updated_by: string
  file_count: number
}

const FILE_COLUMNS = 'key, filename, display_name, mime_type, size_bytes, uploaded_by, created_at, folder_id'

const FOLDER_SELECT = `
  SELECT f.id, f.parent_id, f.name, f.created_at, f.updated_at, f.updated_by, COALESCE(c.n, 0) AS file_count
  FROM media_folders f
  LEFT JOIN (SELECT folder_id, COUNT(*) AS n FROM media_objects WHERE folder_id IS NOT NULL GROUP BY folder_id) c
    ON c.folder_id = f.id`

/** Base MIME of a row: parameters stripped, lowercased. Same rule as `mediaLibraryTypeOf`. */
const BASE_MIME = "LOWER(TRIM(CASE WHEN INSTR(mime_type, ';') > 0 THEN SUBSTR(mime_type, 1, INSTR(mime_type, ';') - 1) ELSE mime_type END))"

const DOCUMENT_PLACEHOLDERS = DOCUMENT_MIME_TYPES.map(() => '?').join(', ')

const SORT_EXPRESSIONS: Record<MediaLibrarySort, string> = {
  date: 'created_at',
  size: 'size_bytes',
  name: 'COALESCE(display_name, filename) COLLATE NOCASE',
}

/** Depth of a folder, a root folder being 1. */
const DEPTH_OF_FOLDER = `
  WITH RECURSIVE up(id, parent_id, depth) AS (
    SELECT id, parent_id, 1 FROM media_folders WHERE id = ?
    UNION ALL
    SELECT f.id, f.parent_id, up.depth + 1 FROM media_folders f JOIN up ON f.id = up.parent_id WHERE up.depth <= ?
  )
  SELECT MAX(depth) FROM up`

/** Height of the subtree under a folder, a folder without subfolders being 1. */
const HEIGHT_OF_SUBTREE = `
  WITH RECURSIVE down(id, depth) AS (
    SELECT id, 1 FROM media_folders WHERE id = ?
    UNION ALL
    SELECT f.id, down.depth + 1 FROM media_folders f JOIN down ON f.parent_id = down.id WHERE down.depth <= ?
  )
  SELECT MAX(depth) FROM down`

/** The folder itself and every folder below it. */
const SUBTREE_IDS = `
  WITH RECURSIVE down(id) AS (
    SELECT id FROM media_folders WHERE id = ?
    UNION
    SELECT f.id FROM media_folders f JOIN down ON f.parent_id = down.id
  )
  SELECT id FROM down`

function toFileRecord(row: MediaFileRow): MediaLibraryFileRecord {
  return {
    key: row.key,
    filename: row.filename,
    displayName: row.display_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
    folderId: row.folder_id,
  }
}

function toFolderRecord(row: MediaFolderRow): MediaFolderRecord {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    fileCount: row.file_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }
}

function isNameClash(error: unknown): boolean {
  return error instanceof Error && error.message.includes('UNIQUE constraint failed')
}

/** `\`, `%` and `_` match themselves inside a LIKE pattern. */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (character) => `\\${character}`)
}

export class D1MediaLibraryRepository implements IMediaLibraryRepository {
  constructor(
    private readonly db: D1Database,
    private readonly ids: IIdGenerator,
    private readonly clock: IClock,
  ) {}

  private nowSeconds(): number {
    return Math.floor(this.clock.now() / 1000)
  }

  /** WHERE conditions shared by the listing and its summary, so the two can never disagree. */
  private filterConditions(filter: MediaLibraryFilter): { conditions: string[]; params: unknown[] } {
    const conditions: string[] = []
    const params: unknown[] = []

    if (filter.search !== null) {
      const pattern = `%${escapeLike(filter.search)}%`
      conditions.push("(display_name LIKE ? ESCAPE '\\' OR filename LIKE ? ESCAPE '\\')")
      params.push(pattern, pattern)
    }
    if (!filter.allFolders && filter.search === null && filter.type === null && filter.excludeKeys === null) {
      conditions.push('folder_id IS ?')
      params.push(filter.folderId)
    }
    if (filter.excludeKeys !== null) {
      conditions.push('key NOT IN (SELECT value FROM json_each(?))')
      params.push(JSON.stringify(filter.excludeKeys))
    }

    // Both type conditions apply, so `type` and `acceptType` intersect.
    for (const type of [filter.type, filter.acceptType]) {
      if (type === null) continue
      const typeCondition = this.typeConditions(type)
      conditions.push(...typeCondition.conditions)
      params.push(...typeCondition.params)
    }
    if (filter.maxSizeBytes !== null) {
      conditions.push('size_bytes <= ?')
      params.push(filter.maxSizeBytes)
    }
    return { conditions, params }
  }

  /** WHERE conditions of one library type; they classify rows like `mediaLibraryTypeOf`. */
  private typeConditions(type: MediaLibraryType): { conditions: string[]; params: unknown[] } {
    const documentFilter = `${BASE_MIME} IN (${DOCUMENT_PLACEHOLDERS})`
    const mediaPrefixes = ['image/', 'video/', 'audio/']
    const prefixFilter = (prefix: string): string => `SUBSTR(${BASE_MIME}, 1, ${prefix.length}) = '${prefix}'`
    if (type === 'document') return { conditions: [documentFilter], params: [...DOCUMENT_MIME_TYPES] }
    if (type === 'other') {
      return {
        conditions: [...mediaPrefixes.map((prefix) => `NOT ${prefixFilter(prefix)}`), `NOT ${documentFilter}`],
        params: [...DOCUMENT_MIME_TYPES],
      }
    }
    return { conditions: [prefixFilter(`${type}/`)], params: [] }
  }

  async listFiles(query: MediaLibraryQuery): Promise<MediaLibraryPage> {
    const { conditions, params } = this.filterConditions(query)

    const sortExpression = SORT_EXPRESSIONS[query.sort]
    const direction = query.order === 'asc' ? 'ASC' : 'DESC'
    const comparison = query.order === 'asc' ? '>' : '<'
    if (query.cursor !== null) {
      conditions.push(`(${sortExpression} ${comparison} ? OR (${sortExpression} = ? AND key ${comparison} ?))`)
      params.push(query.cursor.value, query.cursor.value, query.cursor.key)
    }

    const where = conditions.length > 0 ? conditions.join(' AND ') : '1 = 1'
    const sql = `SELECT ${FILE_COLUMNS} FROM media_objects WHERE ${where}
      ORDER BY ${sortExpression} ${direction}, key ${direction} LIMIT ?`
    const rs = await this.db.prepare(sql).bind(...params, query.limit + 1).all<MediaFileRow>()

    const rows = rs.results ?? []
    const items = rows.slice(0, query.limit).map(toFileRecord)
    const last = items.at(-1)
    if (rows.length <= query.limit || !last) return { items, nextCursor: null }

    const sortValue = { date: last.createdAt, size: last.sizeBytes, name: last.displayName ?? last.filename }[query.sort]
    return { items, nextCursor: { sort: query.sort, order: query.order, value: sortValue, key: last.key } }
  }

  async getFile(key: string): Promise<MediaLibraryFileRecord | null> {
    const row = await this.db
      .prepare(`SELECT ${FILE_COLUMNS} FROM media_objects WHERE key = ?`)
      .bind(key)
      .first<MediaFileRow>()
    return row ? toFileRecord(row) : null
  }

  async getFiles(keys: readonly string[]): Promise<MediaLibraryFileRecord[]> {
    if (keys.length === 0) return []
    const rs = await this.db
      .prepare(`SELECT ${FILE_COLUMNS} FROM media_objects WHERE key IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(keys))
      .all<MediaFileRow>()
    return (rs.results ?? []).map(toFileRecord)
  }

  async summarizeFiles(filter: MediaLibraryFilter): Promise<MediaLibrarySummary> {
    const { conditions, params } = this.filterConditions(filter)
    const where = conditions.length > 0 ? conditions.join(' AND ') : '1 = 1'
    const row = await this.db
      .prepare(`SELECT COUNT(*) AS files, COALESCE(SUM(size_bytes), 0) AS bytes FROM media_objects WHERE ${where}`)
      .bind(...params)
      .first<MediaLibrarySummary>()
    return { files: row?.files ?? 0, bytes: row?.bytes ?? 0 }
  }

  async renameFile(key: string, displayName: string | null): Promise<MediaLibraryFileRecord | null> {
    const result = await this.db
      .prepare('UPDATE media_objects SET display_name = ? WHERE key = ?')
      .bind(displayName, key)
      .run()
    return result.meta.changes > 0 ? this.getFile(key) : null
  }

  async moveFiles(keys: readonly string[], folderId: string | null): Promise<MediaFilesMoveResult> {
    const distinctKeys = [...new Set(keys)]
    const keysJson = JSON.stringify(distinctKeys)
    // The count guard makes the move all or nothing; the IS NOT guard counts only files that change.
    const result = await this.db
      .prepare(`
        UPDATE media_objects SET folder_id = ?
        WHERE key IN (SELECT value FROM json_each(?))
          AND (SELECT COUNT(*) FROM media_objects WHERE key IN (SELECT value FROM json_each(?))) = ?
          AND (? IS NULL OR EXISTS (SELECT 1 FROM media_folders WHERE id = ?))
          AND folder_id IS NOT ?`)
      .bind(folderId, keysJson, keysJson, distinctKeys.length, folderId, folderId, folderId)
      .run()
    if (result.meta.changes > 0) return { ok: true, moved: result.meta.changes }

    if (folderId !== null && !(await this.getFolder(folderId))) return { ok: false, reason: 'folder-not-found' }
    const present = await this.db
      .prepare('SELECT key FROM media_objects WHERE key IN (SELECT value FROM json_each(?))')
      .bind(keysJson)
      .all<{ key: string }>()
    const presentKeys = new Set((present.results ?? []).map((row) => row.key))
    const missingKeys = distinctKeys.filter((key) => !presentKeys.has(key))
    if (missingKeys.length > 0) return { ok: false, reason: 'files-not-found', keys: missingKeys }
    return { ok: true, moved: 0 }
  }

  async listFolders(): Promise<MediaFolderRecord[]> {
    const rs = await this.db.prepare(`${FOLDER_SELECT} ORDER BY f.name, f.id`).all<MediaFolderRow>()
    return (rs.results ?? []).map(toFolderRecord)
  }

  async getFolder(id: string): Promise<MediaFolderRecord | null> {
    const row = await this.db.prepare(`${FOLDER_SELECT} WHERE f.id = ?`).bind(id).first<MediaFolderRow>()
    return row ? toFolderRecord(row) : null
  }

  async createFolder(input: NewMediaFolder, updatedBy: string): Promise<MediaFolderWriteResult> {
    const id = this.ids.uuid()
    const now = this.nowSeconds()
    // Parent, depth and count guards sit in the INSERT itself: racing creates must not both pass.
    try {
      const result = await this.db
        .prepare(`
          INSERT INTO media_folders (id, parent_id, name, created_at, updated_at, updated_by)
          SELECT ?, ?, ?, ?, ?, ?
          WHERE (? IS NULL OR EXISTS (SELECT 1 FROM media_folders WHERE id = ?))
            AND (? IS NULL OR (${DEPTH_OF_FOLDER}) < ?)
            AND (SELECT COUNT(*) FROM media_folders) < ?`)
        .bind(
          id, input.parentId, input.name, now, now, updatedBy,
          input.parentId, input.parentId,
          input.parentId, input.parentId, MAX_MEDIA_FOLDER_DEPTH, MAX_MEDIA_FOLDER_DEPTH,
          MAX_MEDIA_FOLDERS,
        )
        .run()
      if (result.meta.changes > 0) return this.folderWritten(id)
    } catch (error) {
      if (isNameClash(error)) return { ok: false, reason: 'name-taken' }
      throw error
    }

    if (input.parentId !== null) {
      if (!(await this.getFolder(input.parentId))) return { ok: false, reason: 'parent-not-found' }
      if ((await this.depthOf(input.parentId)) >= MAX_MEDIA_FOLDER_DEPTH) return { ok: false, reason: 'too-deep' }
    }
    return { ok: false, reason: 'limit-reached' }
  }

  async updateFolder(id: string, patch: MediaFolderPatch, updatedBy: string): Promise<MediaFolderWriteResult> {
    const movesParent = patch.parentId !== undefined
    const newParentId = patch.parentId ?? null
    // Cycle, depth and parent guards sit in the UPDATE itself: two moves (A into B, B into A) can
    // never both pass and form a cycle.
    try {
      const result = await this.db
        .prepare(`
          UPDATE media_folders
          SET name       = COALESCE(?, name),
              parent_id  = CASE WHEN ? = 1 THEN ? ELSE parent_id END,
              updated_at = ?,
              updated_by = ?
          WHERE id = ?
            AND (? = 0 OR (
                  (? IS NULL OR EXISTS (SELECT 1 FROM media_folders WHERE id = ?))
              AND (? IS NULL OR ? NOT IN (${SUBTREE_IDS}))
              AND (? IS NULL OR (${DEPTH_OF_FOLDER}) + (${HEIGHT_OF_SUBTREE}) <= ?)))`)
        .bind(
          patch.name ?? null, movesParent ? 1 : 0, newParentId, this.nowSeconds(), updatedBy, id,
          movesParent ? 1 : 0,
          newParentId, newParentId,
          newParentId, newParentId, id,
          newParentId, newParentId, MAX_MEDIA_FOLDER_DEPTH, id, MAX_MEDIA_FOLDER_DEPTH, MAX_MEDIA_FOLDER_DEPTH,
        )
        .run()
      if (result.meta.changes > 0) return this.folderWritten(id)
    } catch (error) {
      if (isNameClash(error)) return { ok: false, reason: 'name-taken' }
      throw error
    }

    if (!(await this.getFolder(id))) return { ok: false, reason: 'not-found' }
    if (newParentId !== null) {
      if (!(await this.getFolder(newParentId))) return { ok: false, reason: 'parent-not-found' }
      const subtree = await this.db.prepare(SUBTREE_IDS).bind(id).all<{ id: string }>()
      if ((subtree.results ?? []).some((row) => row.id === newParentId)) return { ok: false, reason: 'cycle' }
    }
    return { ok: false, reason: 'too-deep' }
  }

  async deleteFolder(id: string): Promise<MediaFolderDeleteResult> {
    const folder = await this.getFolder(id)
    if (!folder) return { ok: false, reason: 'not-found' }
    // Emptiness is checked in the DELETE: a file confirmed or moved in meanwhile wins.
    const result = await this.db
      .prepare(`
        DELETE FROM media_folders
        WHERE id = ?
          AND NOT EXISTS (SELECT 1 FROM media_folders WHERE parent_id = ?)
          AND NOT EXISTS (SELECT 1 FROM media_objects WHERE folder_id = ?)`)
      .bind(id, id, id)
      .run()
    if (result.meta.changes > 0) return { ok: true, folder }

    if (!(await this.getFolder(id))) return { ok: false, reason: 'not-found' }
    const counts = await this.db
      .prepare(`
        SELECT (SELECT COUNT(*) FROM media_objects WHERE folder_id = ?) AS files,
               (SELECT COUNT(*) FROM media_folders WHERE parent_id = ?) AS folders`)
      .bind(id, id)
      .first<{ files: number; folders: number }>()
    return { ok: false, reason: 'not-empty', files: counts?.files ?? 0, folders: counts?.folders ?? 0 }
  }

  private async folderWritten(id: string): Promise<MediaFolderWriteResult> {
    const folder = await this.getFolder(id)
    if (!folder) throw new Error('media_folders write returned no row')
    return { ok: true, folder }
  }

  private async depthOf(folderId: string): Promise<number> {
    const depth = await this.db
      .prepare(DEPTH_OF_FOLDER)
      .bind(folderId, MAX_MEDIA_FOLDER_DEPTH)
      .first<Record<string, number | null>>()
    return Object.values(depth ?? {})[0] ?? 0
  }
}
