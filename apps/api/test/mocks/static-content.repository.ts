// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  ContentRepository,
  EntryNotFoundError,
  RepositoryError,
  SlugConflictError,
  DraftSaveConflictError,
  type BulkFieldUpdate,
  type BatchWrite,
  type PublishDraftOptions,
  type RepositoryOptions,
  type SaveDraftOptions,
  type VersionedDraft,
  type PurgeResult,
  type PurgeOptions,
  type BulkDeleteResult,
  type TrashedMode,
  Seed,
  SelectOptions,
  DraftSummary,
  FilterGroup,
  FilterCondition,
  toTrashedSlug,
  fromTrashedSlug,
} from '@beechcms/core'

type Entry = Record<string, any>

function matchesCondition(val: any, cond: FilterCondition): boolean {
  switch (cond.op) {
    case 'eq': return val === cond.value
    case 'neq': return val !== cond.value
    case 'gt': return val > (cond.value as number)
    case 'gte': return val >= (cond.value as number)
    case 'lt': return val < (cond.value as number)
    case 'lte': return val <= (cond.value as number)
    case 'contains': return typeof val === 'string' && val.includes(String(cond.value))
    case 'not_contains': return typeof val === 'string' && !val.includes(String(cond.value))
    case 'starts_with': return typeof val === 'string' && val.startsWith(String(cond.value))
    case 'ends_with': return typeof val === 'string' && val.endsWith(String(cond.value))
    case 'is_empty': return val === null || val === undefined || val === ''
    case 'is_not_empty': return val !== null && val !== undefined && val !== ''
    case 'in': return Array.isArray(cond.value) && (cond.value as any[]).includes(val)
    case 'not_in': return Array.isArray(cond.value) && !(cond.value as any[]).includes(val)
    case 'has_tag': return Array.isArray(val) && val.includes(cond.value)
    case 'has_any_tag': return Array.isArray(val) && Array.isArray(cond.value) && (cond.value as any[]).some((t) => val.includes(t))
    case 'has_all_tags': return Array.isArray(val) && Array.isArray(cond.value) && (cond.value as any[]).every((t) => val.includes(t))
    default: return true
  }
}

function matchesFilterGroup(entry: Entry, filter: FilterGroup): boolean {
  const val = Object.hasOwn(entry, filter.column) ? entry[filter.column] : undefined
  return filter.conditions.every((cond) => matchesCondition(val, cond))
}

export class StaticContentRepository implements ContentRepository {
  private readonly tables = new Map<string, Entry[]>()
  private readonly drafts = new Map<string, Map<string, Entry>>()

  constructor(seeds: Seed[]) {
    for (const seed of seeds) {
      this.tables.set(seed.slug, [])
      if (seed.allowDrafts) {
        this.drafts.set(seed.slug, new Map())
      }
    }
  }

  load(seedSlug: string, entries: Entry[]): void {
    this.tables.set(seedSlug, [...entries])
  }

  private getTable(slug: string): Entry[] {
    if (!this.tables.has(slug)) {
      throw new RepositoryError(`Seed "${slug}" not registered in StaticContentRepository`)
    }
    return this.tables.get(slug)!
  }

  async findMany(seed: Seed, options: SelectOptions): Promise<{ items: Entry[]; total: number }> {
    let items = [...this.getTable(seed.slug)]

    if (options.status) {
      items = items.filter((e) => e.status === options.status)
    }

    if (options.filters && options.filters.length > 0) {
      const isOr = options.filterLogic === 'OR'
      items = items.filter((e) => {
        if (isOr) {
          return options.filters!.some((filter) => matchesFilterGroup(e, filter))
        }
        return options.filters!.every((filter) => matchesFilterGroup(e, filter))
      })
    }

    if (options.search) {
      const q = options.search.toLowerCase()
      items = items.filter((e) =>
        seed.branches.some((b) => {
          const val = Object.hasOwn(e, b.alias) ? e[b.alias] : undefined
          return typeof val === 'string' && val.toLowerCase().includes(q)
        })
      )
    }

    if (options.orderBy) {
      const { column, dir } = options.orderBy
      items.sort((a, b) => {
        const av = Object.hasOwn(a, column) ? a[column] : undefined
        const bv = Object.hasOwn(b, column) ? b[column] : undefined
        if (av === bv) return 0
        const cmp = av < bv ? -1 : 1
        return dir === 'ASC' ? cmp : -cmp
      })
    }

    const total = items.length

    if (options.pagination) {
      const { limit, offset } = options.pagination
      items = items.slice(offset, offset + limit)
    }

    return { items, total }
  }

  async findById(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<Entry> {
    const trashed = options?.trashed ?? 'active'
    const entry = this.getTable(seed.slug).find((e) => e.id === id && this.matchesTrashed(e, trashed))
    if (!entry) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
    return { ...entry }
  }

  async exists(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<boolean> {
    const trashed = options?.trashed ?? 'active'
    return this.getTable(seed.slug).some((e) => e.id === id && this.matchesTrashed(e, trashed))
  }

  private matchesTrashed(entry: Entry, mode: TrashedMode): boolean {
    if (mode === 'any') return true
    return mode === 'trashed' ? entry.deleted_at != null : entry.deleted_at == null
  }

  async findBySlug(seed: Seed, slug: string): Promise<Entry> {
    const entry = this.getTable(seed.slug).find((e) => e.slug === slug)
    if (!entry) throw new EntryNotFoundError(`Entry with slug "${slug}" not found in ${seed.slug}`)
    return { ...entry }
  }

  async findParentIdsByRelation(
    seed: Seed,
    branchAlias: string,
    targetIds: string[],
    limit: number,
  ): Promise<string[]> {
    if (targetIds.length === 0 || limit <= 0) return []
    const wanted = new Set(targetIds)
    const parents: string[] = []
    for (const entry of this.getTable(seed.slug)) {
      const value = Object.hasOwn(entry, branchAlias) ? entry[branchAlias] : undefined
      if (!Array.isArray(value)) continue
      if (value.some((v) => typeof v === 'string' && wanted.has(v))) {
        parents.push(entry.id as string)
        if (parents.length >= limit) break
      }
    }
    return parents
  }

  async getFacets(seed: Seed): Promise<{ statuses: Record<string, number>; tagsByColumn: Record<string, string[]> }> {
    const items = this.getTable(seed.slug)

    const statuses: Record<string, number> = {}
    for (const e of items) {
      statuses[e.status] = (statuses[e.status] || 0) + 1
    }

    const tagsByColumn: Record<string, string[]> = {}
    for (const branch of seed.branches.filter((b) => b.type === 'tags')) {
      const tags = new Set<string>()
      for (const e of items) {
        const val = e[branch.alias]
        if (Array.isArray(val)) val.forEach((t) => tags.add(t))
      }
      tagsByColumn[branch.alias] = [...tags]
    }

    return { statuses, tagsByColumn }
  }

  async existsSlug(seed: Seed, slug: string, excludeId?: string): Promise<boolean> {
    return this.getTable(seed.slug).some((e) => e.slug === slug && e.id !== excludeId)
  }

  async create(seed: Seed, id: string, slug: string, status: string, data: Record<string, any>, _options?: RepositoryOptions): Promise<void> {
    if (await this.existsSlug(seed, slug)) {
      throw new SlugConflictError(`Slug "${slug}" already exists for ${seed.slug}`)
    }
    const now = Math.floor(Date.now() / 1000)
    this.getTable(seed.slug).push({ id, slug, status, created_at: now, updated_at: now, ...data })
  }

  async update(seed: Seed, id: string, data: Record<string, any>, status?: string, _options?: RepositoryOptions): Promise<void> {
    const table = this.getTable(seed.slug)
    const idx = table.findIndex((e) => e.id === id)
    if (idx === -1) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
    table[idx] = {
      ...table[idx],
      ...data,
      ...(status ? { status } : {}),
      updated_at: Math.floor(Date.now() / 1000),
    }
  }

  async softDelete(seed: Seed, id: string, _options?: RepositoryOptions): Promise<{ row: Entry }> {
    const table = this.getTable(seed.slug)
    const idx = table.findIndex((e) => e.id === id && e.deleted_at == null)
    if (idx === -1) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
    const deletedAtMs = Date.now()
    const row = { ...table[idx] }
    table[idx] = {
      ...table[idx],
      deleted_at: Math.floor(deletedAtMs / 1000),
      slug: toTrashedSlug(table[idx].slug as string, deletedAtMs),
    }
    return { row }
  }

  async restore(seed: Seed, id: string, _options?: RepositoryOptions): Promise<{ row: Entry }> {
    const table = this.getTable(seed.slug)
    const idx = table.findIndex((e) => e.id === id && e.deleted_at != null)
    if (idx === -1) throw new EntryNotFoundError(`Trashed entry ${id} not found in ${seed.slug}`)

    const originalSlug = fromTrashedSlug(table[idx].slug as string)
    let slug = originalSlug
    if (table.some((e) => e.id !== id && e.slug === slug && e.deleted_at == null)) {
      slug = `${originalSlug}-restored-${id.slice(0, 8)}`
    }
    table[idx] = { ...table[idx], deleted_at: null, slug, updated_at: Math.floor(Date.now() / 1000) }
    return { row: { ...table[idx] } }
  }

  async purge(seed: Seed, id: string, options?: PurgeOptions): Promise<PurgeResult> {
    const table = this.getTable(seed.slug)
    const mode = options?.trashed ?? 'trashed'
    const idx = table.findIndex((e) => e.id === id && this.matchesTrashed(e, mode))
    if (idx === -1) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
    const [row] = table.splice(idx, 1)
    return { row, ledgerWritten: false }
  }

  async bulkRestore(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<BulkDeleteResult> {
    const succeeded: string[] = []
    const failed: Array<{ id: string; reason: string }> = []
    for (const id of ids) {
      try {
        await this.restore(seed, id, options)
        succeeded.push(id)
      } catch (error) {
        failed.push({ id, reason: error instanceof EntryNotFoundError ? 'not-found' : String((error as Error).message) })
      }
    }
    return { succeeded, failed }
  }

  async bulkPurge(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<BulkDeleteResult & { rows: Entry[] }> {
    const succeeded: string[] = []
    const failed: Array<{ id: string; reason: string }> = []
    const rows: Entry[] = []
    for (const id of ids) {
      try {
        const { row } = await this.purge(seed, id, options)
        succeeded.push(id)
        rows.push(row)
      } catch (error) {
        failed.push({ id, reason: error instanceof EntryNotFoundError ? 'not-found' : String((error as Error).message) })
      }
    }
    return { succeeded, failed, rows }
  }

  async findExpiredByRetention(seed: Seed, retentionDays: number, now: number, limit: number): Promise<string[]> {
    if (retentionDays <= 0 || limit <= 0) return []
    const cutoff = now - retentionDays * 86400
    return this.getTable(seed.slug)
      .filter((e) => e.deleted_at != null && e.deleted_at <= cutoff)
      .slice(0, limit)
      .map((e) => e.id as string)
  }

  async mutateField(
    seed: Seed,
    id: string,
    fieldName: string,
    operation: { type: 'increment' | 'decrement'; value: number },
    options?: { min?: number; max?: number }
  ): Promise<{ newValue: number }> {
    const branch = seed.branches.find((b) => b.alias === fieldName)
    if (!branch || branch.type !== 'number') {
      throw new RepositoryError(`mutateField: '${fieldName}' non e un campo numerico di ${seed.slug}`)
    }

    const table = this.getTable(seed.slug)
    const idx = table.findIndex((e) => e.id === id)
    if (idx === -1) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)

    const delta = operation.type === 'increment' ? operation.value : -operation.value
    const current = Number(table[idx][fieldName] ?? 0)
    const newValue = current + delta

    if (options?.min !== undefined && newValue < options.min) {
      throw new RepositoryError(`Operazione atomica fallita: record non trovato o limite superato per ${fieldName}`)
    }
    if (options?.max !== undefined && newValue > options.max) {
      throw new RepositoryError(`Operazione atomica fallita: record non trovato o limite superato per ${fieldName}`)
    }

    table[idx] = { ...table[idx], [fieldName]: newValue, updated_at: Math.floor(Date.now() / 1000) }
    return { newValue }
  }

  async updateWithKanbanPosition(
    seed: Seed,
    id: string,
    patch: Record<string, unknown> | null,
    _position: string,
    _axisBranchId: string,
    _ctx: { actor: string; ifMatch?: number },
  ): Promise<{ success: boolean }> {
    if (patch) await this.update(seed, id, patch as Record<string, any>)
    return { success: true }
  }

  async runBatch(operations: BatchWrite[]): Promise<void> {
    for (const op of operations) {
      if (op.kind === 'create') {
        await this.create(op.seed, op.id, op.slug, op.status, op.data)
      } else if (op.kind === 'update') {
        await this.update(op.seed, op.id, op.data, op.status)
      } else if (op.kind === 'mutateField') {
        await this.mutateField(op.seed, op.id, op.fieldName, op.operation, op.options)
      }
    }
  }

  async saveDraft(seed: Seed, entryId: string, data: Record<string, any>, options?: SaveDraftOptions): Promise<number> {
    if (!seed.allowDrafts) throw new RepositoryError(`Drafts not allowed for ${seed.slug}`)
    const draftMap = this.drafts.get(seed.slug)!
    const existing = draftMap.get(entryId)
    const isRefused = options?.onlyIfAbsent
      ? existing !== undefined
      : options?.ifMatch !== undefined && existing?.updated_at !== options.ifMatch
    if (isRefused) {
      throw new DraftSaveConflictError({
        seedSlug: seed.slug,
        entryId,
        expectedUpdatedAt: options?.onlyIfAbsent ? null : options?.ifMatch ?? null,
        actualUpdatedAt: existing?.updated_at ?? null,
      })
    }
    const version = Math.max(Math.floor(Date.now() / 1000), (existing?.updated_at ?? 0) + 1)
    draftMap.set(entryId, { ...data, updated_at: version })
    return version
  }

  async getDraft(seed: Seed, entryId: string): Promise<Entry | null> {
    if (!seed.allowDrafts) return null
    return this.drafts.get(seed.slug)?.get(entryId) ?? null
  }

  async getVersionedDraft(seed: Seed, entryId: string): Promise<VersionedDraft | null> {
    const draft = await this.getDraft(seed, entryId)
    return draft ? { data: draft, updatedAt: draft.updated_at } : null
  }

  async hasDraft(seed: Seed, entryId: string): Promise<boolean> {
    if (!seed.allowDrafts) return false
    return this.drafts.get(seed.slug)?.has(entryId) ?? false
  }

  async getEntryVersion(seed: Seed, id: string): Promise<number | null> {
    return this.getTable(seed.slug).find((entry) => entry.id === id)?.updated_at ?? null
  }

  async getPublishVersion(seed: Seed, entryId: string): Promise<number | null> {
    return (await this.getVersionedDraft(seed, entryId))?.updatedAt ?? this.getEntryVersion(seed, entryId)
  }

  async publishDraft(seed: Seed, entryId: string, options?: PublishDraftOptions): Promise<void> {
    if (!seed.allowDrafts) return
    const draftMap = this.drafts.get(seed.slug)!
    const draft = draftMap.get(entryId)
    if (!draft) throw new EntryNotFoundError(`No draft found for ${entryId} in ${seed.slug}`)
    await options?.check?.(draft)
    await this.update(seed, entryId, draft)
    draftMap.delete(entryId)
  }

  async deleteDraft(seed: Seed, entryId: string): Promise<boolean> {
    if (!seed.allowDrafts) return false
    return this.drafts.get(seed.slug)?.delete(entryId) ?? false
  }

  async bulkUpdate(
    seed: Seed,
    ids: string[],
    fields: Record<string, BulkFieldUpdate>,
  ): Promise<{ updated: number; failed: Array<{ id: string; reason: string }> }> {
    const table = this.tables.get(seed.slug)
    if (!table) return { updated: 0, failed: ids.map((id) => ({ id, reason: 'seed-not-found' })) }

    let updated = 0
    const failed: Array<{ id: string; reason: string }> = []

    for (const id of ids) {
      const idx = table.findIndex((e) => e.id === id)
      if (idx === -1) { failed.push({ id, reason: 'not-found' }); continue }

      const patch: Record<string, unknown> = {}
      for (const [alias, update] of Object.entries(fields)) {
        if (update.kind === 'set') {
          patch[alias] = update.value
        } else if (update.kind === 'array_replace') {
          patch[alias] = update.value
        } else if (update.kind === 'array_add') {
          const existing = (table[idx][alias] as string[]) ?? []
          patch[alias] = [...new Set([...existing, ...update.value])]
        } else if (update.kind === 'array_remove') {
          const existing = (table[idx][alias] as string[]) ?? []
          patch[alias] = existing.filter((v) => !update.value.includes(v))
        }
      }
      table[idx] = { ...table[idx], ...patch, updated_at: Math.floor(Date.now() / 1000) }
      updated++
    }

    return { updated, failed }
  }

  async findPendingDrafts(seeds: Seed[]): Promise<DraftSummary[]> {
    const list: DraftSummary[] = []
    for (const seed of seeds) {
      const draftMap = this.drafts.get(seed.slug)
      if (!draftMap) continue
      
      const seedLabel = seed.labelPlural ?? seed.label
      const titleCol = seed.displayNameAlias
      const liveEntries = this.tables.get(seed.slug) ?? []

      for (const [entryId, draft] of draftMap.entries()) {
        const liveEntry = liveEntries.find(e => e.id === entryId)
        const title = draft[titleCol] ?? liveEntry?.[titleCol] ?? entryId
        
        list.push({
          id: entryId,
          seedSlug: seed.slug,
          seedLabel,
          title: title != null && String(title).trim() ? String(title) : entryId,
          updatedAt: draft.updated_at ?? Math.floor(Date.now() / 1000),
          hasPendingChanges: true,
          lastModifiedBy: {
            name: 'Mock Admin',
            email: 'admin@example.com',
          },
        })
      }
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt)
  }
}
