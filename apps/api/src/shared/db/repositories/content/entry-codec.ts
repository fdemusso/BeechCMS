// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  PrivacyNotConfiguredError,
  UnreadableFieldError,
  deserializeFromDb,
  hasBlindIndex,
  isMultiRelation,
  resolveClassification,
  serializeForDb,
  type Branch,
  type IPrivacyService,
  type Seed,
  type SelectOptions,
} from '@beechcms/core'

/** A table column and the value a write stores in it. */
export interface ColumnWrite {
  column: string
  value: string | number | null
}

/**
 * A decrypted value in the type its column would have held unencrypted. A ciphertext only holds text,
 * while a number, a date (epoch seconds) and a boolean (0/1) are stored as numbers.
 */
function storedType(branch: Branch, plaintext: string): string | number {
  const isNumeric = branch.type === 'number' || branch.type === 'date' || branch.type === 'boolean'
  return isNumeric && plaintext !== '' && Number.isFinite(Number(plaintext)) ? Number(plaintext) : plaintext
}

/**
 * The blind index a write of `value` would have stored: the hash of its stored serialization
 * (epoch seconds for a date, 0/1 for a boolean), not of the text the filter carries.
 */
function blindIndexOf(branch: Branch, value: unknown, privacyService: IPrivacyService): Promise<string> {
  // A filter may carry a number as text; a stored number never does.
  const isNumericText =
    branch.type === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
  const typed = isNumericText ? Number(value) : value
  // A value the field cannot serialize is hashed as written, so it matches nothing rather than everything.
  return privacyService.hash(String(serializeForDb(branch, typed) ?? typed))
}

/** Translates entry values to and from their stored form, encrypting and hashing the fields that require it. */
export class EntryCodec {
  constructor(private readonly privacyService: IPrivacyService) {}

  /** The query with its filters on encrypted fields turned into blind index lookups. */
  async withBlindIndexFilters(seed: Seed, options: SelectOptions): Promise<SelectOptions> {
    if (!options.filters || options.filters.length === 0) return options

    const newFilters = await Promise.all(
      options.filters.map(async (group) => {
        const branch = seed.branches.find((b) => b.alias === group.column)
        if (!branch) return group

        const resolved = resolveClassification(branch)
        if (resolved.storage !== 'encrypt') return group

        const newConditions = await Promise.all(
          group.conditions.map(async (cond) => {
            const { op, value } = cond
            if (op === 'eq' || op === 'neq') {
              if (value === null || value === undefined) return cond
              return { ...cond, value: await blindIndexOf(branch, value, this.privacyService) }
            }
            if (op === 'in' || op === 'not_in') {
              if (!Array.isArray(value)) return cond
              const hashedArr = await Promise.all(
                value.map(async (v) => (v === null || v === undefined ? null : await blindIndexOf(branch, v, this.privacyService)))
              )
              return { ...cond, value: hashedArr as string[] }
            }
            return cond
          })
        )

        return { ...group, conditions: newConditions }
      })
    )

    return { ...options, filters: newFilters }
  }

  /**
   * The stored form of a caller's value. An encrypted field is always encrypted here, whatever the
   * input looks like: a path that moves already stored values copies the columns instead of calling this.
   */
  private async serializeAndProtect(
    branch: Branch,
    value: unknown
  ): Promise<{ value: string | number | null; bidx?: string }> {
    const serialized = serializeForDb(branch, value)
    if (serialized === null || serialized === undefined) {
      return { value: serialized }
    }

    const resolved = resolveClassification(branch)
    if (resolved.storage === 'encrypt') {
      const ciphertext = await this.privacyService.encrypt(String(serialized))
      const bidx = await this.privacyService.hash(String(serialized))
      return { value: ciphertext, bidx }
    }
    if (resolved.storage === 'hash') {
      const hashed = await this.privacyService.hash(String(serialized))
      return { value: hashed }
    }
    return { value: serialized }
  }

  /** The columns that store one field's value: its own, and its blind index when it has one. */
  async protectedColumns(branch: Branch, value: unknown): Promise<ColumnWrite[]> {
    const stored = await this.serializeAndProtect(branch, value)
    const columns: ColumnWrite[] = [{ column: branch.alias, value: stored.value }]
    // A cleared value has no index: leaving the old one would keep matching, and reserving, it.
    if (hasBlindIndex(branch)) columns.push({ column: `${branch.alias}_bidx`, value: stored.bidx ?? null })
    return columns
  }

  /** The columns of every branch present in `data`, in seed order. Multi-relations are left out: they have no column. */
  async presentColumns(seed: Seed, data: Record<string, unknown>): Promise<ColumnWrite[]> {
    const columns = await Promise.all(
      seed.branches
        .filter(branch => !isMultiRelation(branch) && Object.hasOwn(data, branch.alias))
        .map(branch => this.protectedColumns(branch, data[branch.alias])),
    )
    return columns.flat()
  }

  /** Decrypts a stored column value when its branch is encrypted, then deserializes it. */
  private async readColumn(branch: Branch, stored: unknown): Promise<unknown> {
    if (
      typeof stored === 'string' &&
      stored !== '' &&
      resolveClassification(branch).storage === 'encrypt'
    ) {
      return deserializeFromDb(branch, storedType(branch, await this.privacyService.decrypt(stored)))
    }
    return deserializeFromDb(branch, stored)
  }

  /** {@link readColumn} for one field of an entry, naming both when its stored value cannot be opened. */
  async readField(seed: Seed, entryId: string, branch: Branch, stored: unknown): Promise<unknown> {
    try {
      return await this.readColumn(branch, stored)
    } catch (error) {
      // A missing key is a setup fault, not a fault of this value.
      if (error instanceof PrivacyNotConfiguredError) throw error
      throw new UnreadableFieldError(seed.slug, entryId, branch.alias, error)
    }
  }

  /**
   * Deserializes a DB row using the Seed's branch definitions.
   * Skips multi-relation branches — their values come from junction tables.
   *
   * @param options.tolerateUnreadable A column that cannot be decrypted reads as null instead of
   *   failing the row. Only for deletions: removing an entry must not depend on reading it.
   */
  async rowToData(
    seed: Seed,
    row: Record<string, any>,
    options?: { tolerateUnreadable?: boolean },
  ): Promise<Record<string, any>> {
    const data: Record<string, any> = {
      id: row.id,
      slug: row.slug,
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }

    // Active-path rows always carry deleted_at NULL, so this stays invisible to every
    // public/active payload; only a row read via trashed: 'trashed' | 'all' gets the key.
    if (row.deleted_at != null) {
      data.deleted_at = row.deleted_at
    }

    const branchEntries = await Promise.all(
      seed.branches.map(async (branch) => {
        if (isMultiRelation(branch) || !Object.hasOwn(row, branch.alias)) return null
        const read = this.readField(seed, row.id, branch, row[branch.alias])
        if (!options?.tolerateUnreadable) return { alias: branch.alias, val: await read }
        return {
          alias: branch.alias,
          val: await read.catch(() => {
            console.warn(`Unreadable column ${seed.slug}.${branch.alias} on entry ${row.id}`)
            return null
          }),
        }
      })
    )

    for (const entry of branchEntries) {
      if (entry) {
        data[entry.alias] = entry.val
      }
    }

    if (row.position !== undefined) data.position = row.position

    return data
  }
}
