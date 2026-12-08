// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  MAX_ENTRY_TEMPLATES_PER_SEED,
  parseStoredEntryTemplateValues,
  type EntryTemplatePatch,
  type EntryTemplateRecord,
  type EntryTemplateWriteResult,
  type IClock,
  type IEntryTemplateRepository,
  type IIdGenerator,
  type NewEntryTemplate,
  type StoredEntryTemplateValues,
} from '@beechcms/core'

interface EntryTemplateRow {
  id: string
  seed_slug: string
  name: string
  field_values: string
  created_at: number
  updated_at: number
  updated_by: string
}

const COLUMNS = 'id, seed_slug, name, field_values, created_at, updated_at, updated_by'

/** A corrupt blob reads as an empty template instead of failing the whole list. */
function parseValues(raw: string): StoredEntryTemplateValues {
  try {
    return parseStoredEntryTemplateValues(JSON.parse(raw))
  } catch {
    return {}
  }
}

function toRecord(row: EntryTemplateRow): EntryTemplateRecord {
  return {
    id: row.id,
    seedSlug: row.seed_slug,
    name: row.name,
    values: parseValues(row.field_values),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }
}

function isNameClash(error: unknown): boolean {
  return error instanceof Error && error.message.includes('UNIQUE constraint failed')
}

export class D1EntryTemplateRepository implements IEntryTemplateRepository {
  constructor(
    private readonly db: D1Database,
    private readonly ids: IIdGenerator,
    private readonly clock: IClock,
  ) {}

  private nowSeconds(): number {
    return Math.floor(this.clock.now() / 1000)
  }

  async listBySeed(seedSlug: string): Promise<EntryTemplateRecord[]> {
    const rs = await this.db
      .prepare(`SELECT ${COLUMNS} FROM entry_templates WHERE seed_slug = ? ORDER BY created_at ASC, rowid ASC`)
      .bind(seedSlug)
      .all<EntryTemplateRow>()
    return (rs.results ?? []).map(toRecord)
  }

  async listAllStoredValues(): Promise<StoredEntryTemplateValues[]> {
    const rs = await this.db.prepare('SELECT field_values FROM entry_templates').all<{ field_values: string }>()
    return (rs.results ?? []).map(row => parseValues(row.field_values))
  }

  async get(seedSlug: string, id: string): Promise<EntryTemplateRecord | null> {
    const row = await this.db
      .prepare(`SELECT ${COLUMNS} FROM entry_templates WHERE seed_slug = ? AND id = ? LIMIT 1`)
      .bind(seedSlug, id)
      .first<EntryTemplateRow>()
    return row ? toRecord(row) : null
  }

  async create(input: NewEntryTemplate, updatedBy: string): Promise<EntryTemplateWriteResult> {
    const now = this.nowSeconds()
    // The COUNT guard sits in the INSERT itself: two concurrent 20th inserts must not both pass.
    try {
      const row = await this.db
        .prepare(`
          INSERT INTO entry_templates (id, seed_slug, name, field_values, created_at, updated_at, updated_by)
          SELECT ?, ?, ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM entry_templates WHERE seed_slug = ?) < ?
          RETURNING ${COLUMNS}`)
        .bind(this.ids.uuid(), input.seedSlug, input.name, JSON.stringify(input.values), now, now, updatedBy,
          input.seedSlug, MAX_ENTRY_TEMPLATES_PER_SEED)
        .first<EntryTemplateRow>()
      return row ? { ok: true, record: toRecord(row) } : { ok: false, reason: 'limit-reached' }
    } catch (error) {
      if (isNameClash(error)) return { ok: false, reason: 'name-taken' }
      throw error
    }
  }

  async update(
    seedSlug: string,
    id: string,
    patch: EntryTemplatePatch,
    updatedBy: string,
  ): Promise<EntryTemplateWriteResult> {
    // Field-level COALESCE instead of read-modify-write: a rename and a value save racing must both land.
    try {
      const row = await this.db
        .prepare(`
          UPDATE entry_templates
          SET name         = COALESCE(?, name),
              field_values = COALESCE(?, field_values),
              updated_at   = ?,
              updated_by   = ?
          WHERE seed_slug = ? AND id = ?
          RETURNING ${COLUMNS}`)
        .bind(
          patch.name ?? null,
          patch.values ? JSON.stringify(patch.values) : null,
          this.nowSeconds(),
          updatedBy,
          seedSlug,
          id,
        )
        .first<EntryTemplateRow>()
      return row ? { ok: true, record: toRecord(row) } : { ok: false, reason: 'not-found' }
    } catch (error) {
      if (isNameClash(error)) return { ok: false, reason: 'name-taken' }
      throw error
    }
  }

  async remove(seedSlug: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare('DELETE FROM entry_templates WHERE seed_slug = ? AND id = ?')
      .bind(seedSlug, id)
      .run()
    return result.meta.changes > 0
  }
}
