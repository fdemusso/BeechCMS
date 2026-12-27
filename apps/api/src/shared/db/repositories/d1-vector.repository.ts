// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { Seed, IVectorRepository } from '@beechcms/core'
import { vectorTableName, tableName, resolvePolicies, generateVectorTable } from '@beechcms/core'

function isNoSuchTableError(err: unknown): boolean {
  if (!err) return false
  const msg = err instanceof Error ? err.message : String(err)
  if (msg.includes('no such table')) return true
  if (err && typeof err === 'object' && 'cause' in err && err.cause) {
    const causeMsg = (err as { cause: unknown }).cause instanceof Error
      ? (err as { cause: Error }).cause.message
      : String((err as { cause: unknown }).cause)
    if (causeMsg.includes('no such table')) return true
  }
  return false
}

export class D1VectorRepository implements IVectorRepository {
  constructor(private readonly db: D1Database) {}

  saveVector(seed: Seed, entryId: string, vector: Float32Array): Promise<void>
  /**
   * @param companions - Statements committed in the same transaction as the vector write.
   * @returns The results of the companion statements.
   */
  saveVector(
    seed: Seed,
    entryId: string,
    vector: Float32Array,
    companions: readonly D1PreparedStatement[],
  ): Promise<D1Result[]>
  async saveVector(
    seed: Seed,
    entryId: string,
    vector: Float32Array,
    companions: readonly D1PreparedStatement[] = [],
  ): Promise<D1Result[] | void> {
    const blob = new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength)
    // Built per attempt: preparing against a missing table already fails.
    const write = async (): Promise<D1Result[]> => {
      const upsert = this.db
        .prepare(
          `INSERT INTO ${vectorTableName(seed)} (entry_id, vector) VALUES (?, ?) ON CONFLICT(entry_id) DO UPDATE SET vector = ?`,
        )
        .bind(entryId, blob, blob)
      const [, ...companionResults] = await this.db.batch([upsert, ...companions])
      return companionResults
    }
    try {
      return await write()
    } catch (err: unknown) {
      if (isNoSuchTableError(err)) {
        const ddl = generateVectorTable(seed)
        if (ddl) {
          // `exec` runs one statement per line.
          await this.db.exec(ddl.replace(/\s*\n\s*/g, ' '))
          return await write()
        }
      }
      throw err
    }
  }

  deleteVector(seed: Seed, entryId: string): Promise<void>
  /**
   * @param companions - Statements committed in the same transaction as the delete. They run even
   * when the seed has no vector table yet.
   * @returns The results of the companion statements.
   */
  deleteVector(seed: Seed, entryId: string, companions: readonly D1PreparedStatement[]): Promise<D1Result[]>
  async deleteVector(
    seed: Seed,
    entryId: string,
    companions: readonly D1PreparedStatement[] = [],
  ): Promise<D1Result[] | void> {
    try {
      const remove = this.db.prepare(`DELETE FROM ${vectorTableName(seed)} WHERE entry_id = ?`).bind(entryId)
      const [, ...companionResults] = await this.db.batch([remove, ...companions])
      return companionResults
    } catch (err: unknown) {
      if (isNoSuchTableError(err)) {
        return companions.length > 0 ? await this.db.batch([...companions]) : []
      }
      throw err
    }
  }

  async getAllVectors(seed: Seed): Promise<StoredVector[]> {
    try {
      const { sql } = this.selectVectors(seed)
      const { results } = await this.db.prepare(sql).all<VectorRow>()
      return (results ?? []).map(decodeVectorRow)
    } catch (err: unknown) {
      if (isNoSuchTableError(err)) {
        return []
      }
      throw err
    }
  }

  /**
   * Keyset page ordered by `entry_id`, so a caller bounds how many BLOBs one query materialises.
   * Pass the last returned `entryId` as `afterEntryId` to fetch the next page.
   */
  async getVectorPage(seed: Seed, afterEntryId: string | null, limit: number): Promise<StoredVector[]> {
    try {
      const { sql, keyColumn } = this.selectVectors(seed)
      const { results } = await this.db
        .prepare(`${sql} WHERE ${keyColumn} > ? ORDER BY ${keyColumn} LIMIT ?`)
        .bind(afterEntryId ?? '', limit)
        .all<VectorRow>()
      return (results ?? []).map(decodeVectorRow)
    } catch (err: unknown) {
      if (isNoSuchTableError(err)) {
        return []
      }
      throw err
    }
  }

  async countVectors(seed: Seed): Promise<number> {
    try {
      const row = await this.db
        .prepare(`SELECT COUNT(*) AS n FROM ${vectorTableName(seed)}`)
        .first<{ n: number }>()
      return row?.n ?? 0
    } catch (err: unknown) {
      if (isNoSuchTableError(err)) {
        return 0
      }
      throw err
    }
  }

  private selectVectors(seed: Seed): { sql: string; keyColumn: string } {
    const vTable = vectorTableName(seed)
    const cTable = tableName(seed)
    // The title lands in the publicly served manifest: only a publicly visible display-name branch may feed it.
    const titleBranch = seed.branches.find((b) => b.alias === seed.displayNameAlias)
    const policies = titleBranch ? resolvePolicies(titleBranch) : null
    const titleColumn = policies?.public && policies.visibility === 'full' ? seed.displayNameAlias : null
    return titleColumn
      ? {
          sql: `SELECT v.entry_id, v.vector, c.${titleColumn} AS title FROM ${vTable} v LEFT JOIN ${cTable} c ON c.id = v.entry_id`,
          keyColumn: 'v.entry_id',
        }
      : { sql: `SELECT entry_id, vector, NULL AS title FROM ${vTable}`, keyColumn: 'entry_id' }
  }
}

interface VectorRow {
  entry_id: string
  vector: ArrayBuffer | ArrayBufferView | number[]
  title: string | null
}

export interface StoredVector {
  entryId: string
  vector: Float32Array
  title: string
}

function decodeVectorRow(row: VectorRow): StoredVector {
  let float32: Float32Array
  if (row.vector instanceof ArrayBuffer) {
    float32 = new Float32Array(row.vector)
  } else if (ArrayBuffer.isView(row.vector)) {
    float32 = new Float32Array(
      row.vector.buffer,
      row.vector.byteOffset,
      row.vector.byteLength / Float32Array.BYTES_PER_ELEMENT,
    )
  } else if (Array.isArray(row.vector)) {
    const u8 = new Uint8Array(row.vector)
    float32 = new Float32Array(
      u8.buffer,
      u8.byteOffset,
      u8.byteLength / Float32Array.BYTES_PER_ELEMENT,
    )
  } else {
    float32 = new Float32Array(0)
  }

  return { entryId: row.entry_id, vector: float32, title: row.title ?? '' }
}
