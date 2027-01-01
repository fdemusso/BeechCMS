// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { D1Database } from '@cloudflare/workers-types'
import { isDraftTable, MEDIA_CARRYING_BRANCH_TYPES, parseStoredEntryTemplateValues, resolveClassification } from '@beechcms/core'
import type {
  Branch,
  IMediaUsageRepository,
  IPrivacyService,
  ISeedRepository,
  MediaReference,
  MediaUsageIndex,
  Seed,
} from '@beechcms/core'
import { extractMediaKeysFromValue } from '../../utils/media-utils'

type ColumnRow = Record<string, string | null>

/** What one entry holds, merged across its live row and its draft. */
interface EntryHoldings {
  trashed: boolean
  /** key → aliases holding it */
  liveKeys: Map<string, Set<string>>
  draftKeys: Map<string, Set<string>>
}

/**
 * The single detection of media usage. Reads every table that can hold a media URL through the seed definitions,
 * and attributes each key to the entries, templates and users that hold it. Never caches (see
 * `CachedMediaUsageRepository`). A value it cannot read rejects the scan: unknown is never reported as unused.
 */
export class D1MediaUsageRepository implements IMediaUsageRepository {
  constructor(
    private readonly db: D1Database,
    private readonly seeds: Pick<ISeedRepository, 'listAll'>,
    private readonly privacy: IPrivacyService,
  ) {}

  async scan(): Promise<MediaUsageIndex> {
    const references = new Map<string, MediaReference[]>()
    const addReference = (key: string, reference: MediaReference): void => {
      const existing = references.get(key)
      if (existing) existing.push(reference)
      else references.set(key, [reference])
    }

    for (const record of await this.seeds.listAll()) {
      // Restricted values are hashes: no URL can be recovered from them and nothing resolves a file through them.
      const scannedBranches = record.definition.branches.filter(
        branch => MEDIA_CARRYING_BRANCH_TYPES.has(branch.type) && resolveClassification(branch).storage !== 'hash',
      )
      if (scannedBranches.length === 0) continue

      const entries = await this.readEntryHoldings(record.slug, scannedBranches)
      for (const [entryId, holdings] of entries) {
        const keys = new Set([...holdings.liveKeys.keys(), ...holdings.draftKeys.keys()])
        for (const key of keys) {
          const holdingAliases = new Set([...(holdings.liveKeys.get(key) ?? []), ...(holdings.draftKeys.get(key) ?? [])])
          addReference(key, {
            kind: 'entry',
            seedSlug: record.slug,
            entryId,
            fields: scannedBranches.map(branch => branch.alias).filter(alias => holdingAliases.has(alias)),
            state: holdings.trashed ? 'trash' : holdings.liveKeys.has(key) ? 'live' : 'draft',
          })
        }
      }
    }

    await this.collectTemplateReferences(addReference)
    await this.collectAvatarReferences(addReference)

    return { references }
  }

  async readEntryTitles(seed: Seed, entryIds: readonly string[]): Promise<ReadonlyMap<string, unknown>> {
    const titles = new Map<string, unknown>()
    const displayBranch = seed.branches.find(branch => branch.alias === seed.displayNameAlias)
    if (entryIds.length === 0 || !displayBranch) return titles
    const { storage } = resolveClassification(displayBranch)
    if (storage === 'hash') return titles

    // Trashed entries are references too, so no deleted_at filter.
    const rows = await this.readRows(
      `SELECT id, ${displayBranch.alias} AS title FROM content_${seed.slug} WHERE id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(entryIds),
    )
    for (const row of rows) {
      if (row.title == null) continue
      try {
        titles.set(String(row.id), storage === 'encrypt' ? await this.privacy.decrypt(row.title) : row.title)
      } catch {
        // A title is a label, never a usage decision: leave it out.
      }
    }
    return titles
  }

  private async readEntryHoldings(seedSlug: string, branches: Branch[]): Promise<Map<string, EntryHoldings>> {
    const entries = new Map<string, EntryHoldings>()
    const holdingsOf = (entryId: string): EntryHoldings => {
      let holdings = entries.get(entryId)
      if (!holdings) {
        holdings = { trashed: false, liveKeys: new Map(), draftKeys: new Map() }
        entries.set(entryId, holdings)
      }
      return holdings
    }
    const columns = branches.map(branch => branch.alias).join(', ')

    const liveRows = await this.readRows(`SELECT id, deleted_at, ${columns} FROM content_${seedSlug}`)
    for (const row of liveRows) {
      const holdings = holdingsOf(String(row.id))
      holdings.trashed = row.deleted_at != null
      await this.collectRowKeys(row, branches, holdings.liveKeys)
    }

    // A seed that stopped allowing drafts may still hold draft rows, so the table is read either way.
    // The name may also belong to a seed called `{slug}_drafts`, whose entries are read as its own.
    const draftTable = `content_${seedSlug}_drafts`
    const draftColumns = new Set((await this.readRows(`PRAGMA table_info(${draftTable})`)).map(column => String(column.name)))
    const draftRows = isDraftTable(draftColumns) ? await this.readRows(`SELECT entry_id, ${columns} FROM ${draftTable}`) : []
    for (const row of draftRows) {
      await this.collectRowKeys(row, branches, holdingsOf(String(row.entry_id)).draftKeys)
    }

    return entries
  }

  private async collectRowKeys(row: ColumnRow, branches: Branch[], into: Map<string, Set<string>>): Promise<void> {
    for (const branch of branches) {
      const stored = row[branch.alias]
      if (stored == null) continue

      // Plaintext passes through decrypt unchanged; a missing key or bad ciphertext throws and rejects the scan.
      const value = resolveClassification(branch).storage === 'encrypt' ? await this.privacy.decrypt(stored) : stored
      for (const key of extractMediaKeysFromValue(value)) {
        const aliases = into.get(key)
        if (aliases) aliases.add(branch.alias)
        else into.set(key, new Set([branch.alias]))
      }
    }
  }

  private async collectTemplateReferences(addReference: (key: string, reference: MediaReference) => void): Promise<void> {
    // Templates of soft-deleted seeds are read too: they are restorable with their seed.
    const templateRows = await this.readRows('SELECT id, seed_slug, field_values FROM entry_templates')
    for (const row of templateRows) {
      const keys = new Set<string>()
      const stored = parseStoredEntryTemplateValues(JSON.parse(String(row.field_values)))
      for (const envelope of Object.values(stored)) {
        const value = 'enc' in envelope ? (JSON.parse(await this.privacy.decrypt(envelope.enc)) as unknown) : envelope.v
        for (const key of extractMediaKeysFromValue(value)) keys.add(key)
      }
      for (const key of keys) {
        addReference(key, { kind: 'entry_template', seedSlug: String(row.seed_slug), templateId: String(row.id) })
      }
    }
  }

  private async collectAvatarReferences(addReference: (key: string, reference: MediaReference) => void): Promise<void> {
    // The active profile picture is a core system reference with no seed representation,
    // so `users` is scanned unconditionally rather than through the seed loop.
    const avatarRows = await this.readRows('SELECT id, avatar_url FROM users WHERE avatar_url IS NOT NULL')
    for (const row of avatarRows) {
      for (const key of extractMediaKeysFromValue(row.avatar_url)) {
        addReference(key, { kind: 'avatar', userId: String(row.id) })
      }
    }
  }

  private async readRows(sql: string, boundJson?: string): Promise<ColumnRow[]> {
    try {
      const statement = this.db.prepare(sql)
      const result = await (boundJson === undefined ? statement : statement.bind(boundJson)).all<ColumnRow>()
      return result.results ?? []
    } catch (error) {
      // Table not yet created (seed:load not run). Any other failure must surface: a skipped
      // table would make its files look orphaned and offer them for deletion.
      if (error instanceof Error && /no such table/i.test(error.message)) return []
      throw error
    }
  }
}
