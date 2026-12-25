// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { ARCHIVE_MIME_TYPES, DOCUMENT_MIME_TYPES } from './file-types.js'
import {
  MEDIA_FOLDER_NAME_MAX,
  createMediaFolderInputSchema,
  decodeMediaLibraryCursor,
  deleteMediaFilesInputSchema,
  encodeMediaLibraryCursor,
  lookupMediaFilesInputSchema,
  mediaFolderNameSchema,
  mediaLibraryListQuerySchema,
  mediaLibraryTypeForAccept,
  mediaLibraryTypeOf,
  moveMediaFilesInputSchema,
  resolveMediaFolderPaths,
  updateMediaFolderInputSchema,
  type MediaLibraryCursor,
} from './media-library.js'

describe('mediaLibraryTypeOf', () => {
  it('maps image, video and audio prefixes, every document type and archives to their type, ignoring case and parameters', () => {
    const cases: Array<[string, string]> = [
      ['image/png', 'image'],
      ['IMAGE/WebP; charset=binary', 'image'],
      ['video/mp4', 'video'],
      ['audio/mpeg', 'audio'],
      ...DOCUMENT_MIME_TYPES.map((mime): [string, string] => [mime, 'document']),
      [` ${DOCUMENT_MIME_TYPES[0].toUpperCase()} ; q=1`, 'document'],
      ...ARCHIVE_MIME_TYPES.map((mime): [string, string] => [mime, 'other']),
      ['application/x-unknown', 'other'],
    ]

    const mapped = cases.map(([mime]) => mediaLibraryTypeOf(mime))

    expect(mapped).toEqual(cases.map(([, type]) => type))
  })
})

describe('media library cursor codec', () => {
  const CURSORS: MediaLibraryCursor[] = [
    { sort: 'date', order: 'desc', value: 1700000000, key: 'a.png' },
    { sort: 'size', order: 'asc', value: 0, key: 'b.png' },
    { sort: 'name', order: 'asc', value: 'Ünïcode — name', key: 'c.png' },
  ]
  const encodeRaw = (value: unknown): string => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  it('round-trips each sort', () => {
    const decoded = CURSORS.map((cursor) => decodeMediaLibraryCursor(encodeMediaLibraryCursor(cursor)))

    expect(decoded).toEqual(CURSORS)
  })

  it('returns null for non-base64, non-JSON, unknown sort or order, a wrong value type and an empty key', () => {
    const malformed = [
      '!!not base64!!',
      btoa('not json'),
      encodeRaw({ sort: 'color', order: 'asc', value: 1, key: 'k' }),
      encodeRaw({ sort: 'date', order: 'up', value: 1, key: 'k' }),
      encodeRaw({ sort: 'date', order: 'asc', value: 'text', key: 'k' }),
      encodeRaw({ sort: 'name', order: 'asc', value: 5, key: 'k' }),
      encodeRaw({ sort: 'date', order: 'asc', value: 1, key: '' }),
      encodeRaw({ sort: 'date', order: 'asc', value: 1, key: 'k', extra: true }),
      encodeRaw([1, 2]),
    ]

    const decoded = malformed.map((raw) => decodeMediaLibraryCursor(raw))

    expect(decoded).toEqual(malformed.map(() => null))
  })
})

describe('resolveMediaFolderPaths', () => {
  it('returns root-to-folder paths, starts a path at a folder with a missing parent', () => {
    const folders = [
      { id: 'a', name: 'A', parentId: null },
      { id: 'b', name: 'B', parentId: 'a' },
      { id: 'c', name: 'C', parentId: 'b' },
      { id: 'orphan', name: 'Orphan', parentId: 'gone' },
    ]

    const paths = resolveMediaFolderPaths(folders)

    expect(paths.get('c')).toEqual([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }])
    expect(paths.get('a')).toEqual([{ id: 'a', name: 'A' }])
    expect(paths.get('orphan')).toEqual([{ id: 'orphan', name: 'Orphan' }])
  })

  it('stops on a corrupt cycle instead of looping', () => {
    const folders = [
      { id: 'x', name: 'X', parentId: 'y' },
      { id: 'y', name: 'Y', parentId: 'x' },
    ]

    const paths = resolveMediaFolderPaths(folders)

    expect(paths.get('x')).toEqual([{ id: 'y', name: 'Y' }, { id: 'x', name: 'X' }])
  })
})

describe('mediaFolderNameSchema', () => {
  it('trims a valid name', () => {
    const parsed = mediaFolderNameSchema.safeParse('  Brand  ')

    expect(parsed).toMatchObject({ success: true, data: 'Brand' })
  })

  it('refuses empty, over-long, slash and control-character names', () => {
    const refused = ['', '   ', 'x'.repeat(MEDIA_FOLDER_NAME_MAX + 1), 'a/b', 'tab\there', 'nul\u0000', 'del\u007F']

    const results = refused.map((name) => mediaFolderNameSchema.safeParse(name).success)

    expect(results).toEqual(refused.map(() => false))
  })
})

describe('mediaLibraryListQuerySchema', () => {
  it('defaults to date desc, name asc and limit 50, and maps root to null', () => {
    const byDate = mediaLibraryListQuerySchema.parse({ folder: 'root' })
    const byName = mediaLibraryListQuerySchema.parse({ sort: 'name' })

    expect(byDate).toMatchObject({ folder: null, q: null, type: null, cursor: null, sort: 'date', order: 'desc', limit: 50 })
    expect(byName).toMatchObject({ sort: 'name', order: 'asc' })
  })

  it('parses unused=true to true and an absent or false value to false', () => {
    const flags = [{ unused: 'true' }, {}, { unused: 'false' }].map((query) => mediaLibraryListQuerySchema.parse(query).unused)

    expect(flags).toEqual([true, false, false])
  })

  it('maps folder=all to allFolders true with folder null, and root or an absent folder to allFolders false', () => {
    const parsed = [{ folder: 'all' }, { folder: 'root' }, {}].map((query) => {
      const { folder, allFolders } = mediaLibraryListQuerySchema.parse(query)
      return { folder, allFolders }
    })

    expect(parsed).toEqual([
      { folder: null, allFolders: true },
      { folder: null, allFolders: false },
      { folder: null, allFolders: false },
    ])
  })

  it('keeps ALL as a folder id because the reserved value is case-sensitive', () => {
    const { folder, allFolders } = mediaLibraryListQuerySchema.parse({ folder: 'ALL' })

    expect(folder).toBe('ALL')
    expect(allFolders).toBe(false)
  })

  it('maps accept=image and accept=document to acceptType, and any or an absent accept to null', () => {
    const acceptTypes = [{ accept: 'image' }, { accept: 'document' }, { accept: 'any' }, {}].map(
      (query) => mediaLibraryListQuerySchema.parse(query).acceptType,
    )

    expect(acceptTypes).toEqual(['image', 'document', null, null])
  })

  it('parses maxBytes to a number and refuses 0 or a non-digit value', () => {
    const parsed = mediaLibraryListQuerySchema.parse({ maxBytes: '5242880' })
    const absent = mediaLibraryListQuerySchema.parse({})
    const refused = ['0', '-1', '1.5', 'abc'].map((maxBytes) => mediaLibraryListQuerySchema.safeParse({ maxBytes }).success)

    expect(parsed.maxBytes).toBe(5242880)
    expect(absent.maxBytes).toBeNull()
    expect(refused).toEqual([false, false, false, false])
  })

  it('refuses limit 0 and 101', () => {
    const results = ['0', '101', 'abc'].map((limit) => mediaLibraryListQuerySchema.safeParse({ limit }).success)

    expect(results).toEqual([false, false, false])
  })
})

describe('mediaLibraryTypeForAccept', () => {
  it('maps image, document and any', () => {
    const types = (['image', 'document', 'any'] as const).map(mediaLibraryTypeForAccept)

    expect(types).toEqual(['image', 'document', null])
  })
})

describe('lookupMediaFilesInputSchema', () => {
  it('refuses an empty, duplicated or over-limit key list', () => {
    const fiftyOne = Array.from({ length: 51 }, (_, index) => `k${index}.png`)
    const bodies = [{ keys: [] }, { keys: ['a.png', 'a.png'] }, { keys: fiftyOne }]

    const results = bodies.map((body) => lookupMediaFilesInputSchema.safeParse(body).success)

    expect(results).toEqual([false, false, false])
  })
})

describe('moveMediaFilesInputSchema', () => {
  it('refuses 0 keys, 51 keys and duplicate keys', () => {
    const fiftyOne = Array.from({ length: 51 }, (_, index) => `k${index}.png`)
    const bodies = [{ keys: [], folderId: null }, { keys: fiftyOne, folderId: null }, { keys: ['a.png', 'a.png'], folderId: null }]

    const results = bodies.map((body) => moveMediaFilesInputSchema.safeParse(body).success)

    expect(results).toEqual([false, false, false])
  })
})

describe('deleteMediaFilesInputSchema', () => {
  it('accepts 1 to 50 distinct keys and defaults confirmUsage to null', () => {
    const fifty = Array.from({ length: 50 }, (_, index) => `k${index}.png`)

    const single = deleteMediaFilesInputSchema.parse({ keys: ['a.png'] })
    const maximum = deleteMediaFilesInputSchema.parse({ keys: fifty })

    expect(single).toEqual({ keys: ['a.png'], confirmUsage: null })
    expect(maximum.keys).toHaveLength(50)
  })

  it('refuses 0 keys, 51 keys, duplicate keys and a token that is not 64 hex characters', () => {
    const fiftyOne = Array.from({ length: 51 }, (_, index) => `k${index}.png`)
    const bodies = [
      { keys: [] },
      { keys: fiftyOne },
      { keys: ['a.png', 'a.png'] },
      { keys: ['a.png'], confirmUsage: 'abc' },
      { keys: ['a.png'], confirmUsage: 'G'.repeat(64) },
    ]

    const results = bodies.map((body) => deleteMediaFilesInputSchema.safeParse(body).success)

    expect(results).toEqual([false, false, false, false, false])
  })
})

describe('createMediaFolderInputSchema', () => {
  it('defaults parentId to null', () => {
    const parsed = createMediaFolderInputSchema.parse({ name: 'Brand' })

    expect(parsed).toEqual({ name: 'Brand', parentId: null })
  })
})

describe('updateMediaFolderInputSchema', () => {
  it('refuses an empty object', () => {
    const parsed = updateMediaFolderInputSchema.safeParse({})

    expect(parsed.success).toBe(false)
  })
})
