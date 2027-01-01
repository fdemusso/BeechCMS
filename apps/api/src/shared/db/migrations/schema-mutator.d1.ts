// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { ISchemaMutator, PhysicalForeignKey, RetypeBlockerQuery, RetypeBlockers } from '@beechcms/core'

export class D1SchemaMutator implements ISchemaMutator {
  constructor(private readonly db: D1Database) {}

  async getColumns(table: string): Promise<Set<string> | null> {
    // PRAGMA table_info returns rows {cid,name,type,notnull,dflt_value,pk}.
    // Table name cannot be parameterized in PRAGMA — validate it is a safe identifier.
    if (!/^[A-Za-z0-9_]+$/.test(table)) throw new Error(`Unsafe table name: ${table}`)
    const rs = await this.db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    const rows = rs.results ?? []
    if (rows.length === 0) return null // table absent
    return new Set(rows.map(r => r.name))
  }

  async getIndexes(table: string): Promise<{ name: string; columns: string[] }[]> {
    D1SchemaMutator.assertIdentifier(table)
    const list = await this.db.prepare(`PRAGMA index_list(${table})`).all<{ name: string; origin: string }>()
    const indexes: { name: string; columns: string[] }[] = []
    // 'c' is CREATE INDEX: the indexes behind a PRIMARY KEY or UNIQUE constraint cannot be dropped.
    for (const { name } of (list.results ?? []).filter(row => row.origin === 'c')) {
      // An index name is not a plain identifier (`uq_{slug}:{alias}`), so it is quoted rather than rejected.
      const info = await this.db.prepare(`PRAGMA index_info("${name.replaceAll('"', '""')}")`).all<{ name: string | null }>()
      indexes.push({ name, columns: (info.results ?? []).flatMap(column => column.name ?? []) })
    }
    return indexes
  }

  async getTriggers(table: string): Promise<{ name: string; sql: string }[]> {
    const { results } = await this.db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?`)
      .bind(table).all<{ name: string; sql: string }>()
    return results ?? []
  }

  async getForeignKeys(): Promise<PhysicalForeignKey[]> {
    // The documented PRAGMA in one batch: D1 does not document its table-valued form.
    const { results } = await this.db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'table'`)
      .all<{ name: string; sql: string | null }>()
    const names = new Set((results ?? []).map(row => row.name))
    // Only tables that declare a reference are read, which also keeps the PRAGMA away from D1's own tables.
    const tables = (results ?? [])
      .filter(row => /^(content|rel)_[A-Za-z0-9_]+$/.test(row.name) && row.sql?.includes('REFERENCES'))
      .map(row => row.name)
    if (tables.length === 0) return []
    const pragmas = await this.db.batch<{ from: string; table: string }>(
      tables.map(table => this.db.prepare(`PRAGMA foreign_key_list(${table})`)),
    )
    return tables.flatMap((table, index) => (pragmas[index]?.results ?? []).map(key => ({
      table,
      column: key.from,
      referencedTable: key.table,
      referencedTableExists: names.has(key.table),
    })))
  }

  async getNotNullColumns(table: string): Promise<Set<string>> {
    D1SchemaMutator.assertIdentifier(table)
    const rs = await this.db.prepare(`PRAGMA table_info(${table})`).all<{ name: string; notnull: number }>()
    return new Set((rs.results ?? []).filter(row => row.notnull === 1).map(row => row.name))
  }

  async execDdl(statements: string[]): Promise<void> {
    if (statements.length === 0) return
    // D1 batch is atomic per call; if one statement fails, the rest roll back.
    await this.db.batch(statements.map(s => this.db.prepare(s)))
  }

  // --- destructive (sprint 06 — Danger Zone) -------------------------------
  // These emit IRREVERSIBLE SQL. Identifiers cannot be parameterized in DDL, so
  // every table/column name is validated against the same `^[A-Za-z0-9_]+$`
  // guard getColumns already applies before interpolation.

  private static assertIdentifier(name: string): void {
    if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Unsafe identifier: ${name}`)
  }

  async dropTable(table: string): Promise<void> {
    D1SchemaMutator.assertIdentifier(table)
    await this.db.prepare(`DROP TABLE IF EXISTS ${table}`).run()
  }

  async dropColumn(table: string, column: string): Promise<void> {
    D1SchemaMutator.assertIdentifier(table)
    D1SchemaMutator.assertIdentifier(column)
    await this.db.prepare(`ALTER TABLE ${table} DROP COLUMN ${column}`).run()
  }

  async renameColumn(table: string, from: string, to: string): Promise<void> {
    D1SchemaMutator.assertIdentifier(table)
    D1SchemaMutator.assertIdentifier(from)
    D1SchemaMutator.assertIdentifier(to)
    await this.db.prepare(`ALTER TABLE ${table} RENAME COLUMN ${from} TO ${to}`).run()
  }

  async execDestructive(statements: string[]): Promise<void> {
    if (statements.length === 0) return
    // The statements come from the core destructive generators
    // (generateDropTable / generateRetypeColumn / planFtsRebuild), which only
    // interpolate slugs/aliases already validated by the seed registry
    // (`^[a-z0-9_]+$`). FTS trigger bodies legitimately contain internal
    // semicolons (BEGIN … ; END), so we do not split or reject on `;`.
    // D1 batch is atomic per call; if one statement fails, the rest roll back.
    await this.db.batch(statements.map(s => this.db.prepare(s)))
  }

  async sumCounts(statements: string[]): Promise<number> {
    if (statements.length === 0) return 0
    const results = await this.db.batch<{ count: number }>(statements.map(s => this.db.prepare(s)))
    return results.reduce((total, rs) => total + (rs.results?.[0]?.count ?? 0), 0)
  }

  async findRetypeBlockers(queries: RetypeBlockerQuery[]): Promise<RetypeBlockers[]> {
    if (queries.length === 0) return []
    const results = await this.db.batch<{ id: string; total: number }>(queries.map(query => this.db.prepare(query.sql)))
    return queries.flatMap(({ reason, table }, i) => {
      const rows = results[i]?.results ?? []
      return rows.length > 0 ? [{ reason, table, ids: rows.map(row => row.id), total: rows[0]!.total }] : []
    })
  }

  async fetchRows(table: string, columns: string[]): Promise<Record<string, unknown>[]> {
    D1SchemaMutator.assertIdentifier(table)
    for (const col of columns) D1SchemaMutator.assertIdentifier(col)
    const colList = columns.join(', ')
    const rs = await this.db.prepare(`SELECT ${colList} FROM ${table}`).all<Record<string, unknown>>()
    return rs.results ?? []
  }
}
