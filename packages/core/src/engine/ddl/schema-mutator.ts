// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { RetypeBlockerQuery } from './ddl.js'
import type { PhysicalForeignKey } from './relation-cleanup.js'

/** Entries whose value stops a retype. */
export interface RetypeBlockers extends Pick<RetypeBlockerQuery, 'reason' | 'table'> {
  /** The first entry ids. */
  ids: string[]
  /** How many entries there are in all. */
  total: number
}

/** Executes additive schema DDL against the live database and introspects columns.
 *  Implemented by D1SchemaMutator in apps/api/src/shared/schema-mutator.d1.ts.
 *  This is the ONLY sanctioned channel for runtime DDL — handlers never touch env.DB. */
export interface ISchemaMutator {
  /** Column names currently on a table, or null if the table does not exist. */
  getColumns(table: string): Promise<Set<string> | null>
  /** Indexes created on a table with `CREATE INDEX`, each with the columns it covers in index order. */
  getIndexes(table: string): Promise<{ name: string; columns: string[] }[]>
  /** Triggers of a table, with the statement that created each one. */
  getTriggers(table: string): Promise<{ name: string; sql: string }[]>
  /** Foreign keys of every content and junction table. */
  getForeignKeys(): Promise<PhysicalForeignKey[]>
  /** Columns of a table declared `NOT NULL`; empty when the table does not exist. */
  getNotNullColumns(table: string): Promise<Set<string>>
  /** Runs the given DDL statements in order as a single D1 batch.
   *  No statement may lose data (CREATE … IF NOT EXISTS / ALTER … ADD COLUMN / CREATE INDEX IF NOT EXISTS,
   *  and the drop, rename or backfill of an object derived from the definition). Throws on the first failing
   *  statement. */
  execDdl(statements: string[]): Promise<void>

  // --- destructive (sprint 06 — Danger Zone) -------------------------------
  // These methods emit IRREVERSIBLE, data-destroying SQL. They are deliberately
  // separate from execDdl so destructive statements can never be smuggled
  // through the additive path, and so reviewers can grep for the call sites.
  // Each validates table/column identifiers (`^[A-Za-z0-9_]+$`) before
  // interpolation — these names cannot be parameterized in DDL.

  /** `DROP TABLE IF EXISTS {table}`. */
  dropTable(table: string): Promise<void>
  /** `ALTER TABLE {table} DROP COLUMN {column}`. */
  dropColumn(table: string, column: string): Promise<void>
  /** `ALTER TABLE {table} RENAME COLUMN {from} TO {to}`. */
  renameColumn(table: string, from: string, to: string): Promise<void>
  /** Runs a multi-statement destructive batch atomically (FTS rebuild,
   *  type-change column rebuild, full type drop). The caller assembles the
   *  statements; the impl validates identifiers and runs them as one D1 batch. */
  execDestructive(statements: string[]): Promise<void>

  /** Runs read-only `SELECT COUNT(*) AS count` statements as one batch and returns the summed count.
   *  Used to pre-check stored data before a constraint is built over it. */
  sumCounts(statements: string[]): Promise<number>

  /** Runs the read-only queries of a retype pre-check as one batch: for each, the entries that stop it. */
  findRetypeBlockers(queries: RetypeBlockerQuery[]): Promise<RetypeBlockers[]>

  /** Reads all rows from a table for the specified columns only.
   *  Used before DROP TABLE to collect R2 keys for media cleanup.
   *  All identifiers are validated against `^[A-Za-z0-9_]+$`. */
  fetchRows(table: string, columns: string[]): Promise<Record<string, unknown>[]>
}
