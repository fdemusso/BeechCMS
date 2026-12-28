// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * What changing the classification of a field means for the values already stored. A column is addressed by
 * its alias, so that is what a field of the new definition is matched on.
 */

import type { Branch, Seed } from '../types.js'
import { hasBlindIndex } from '../ddl/ddl.js'
import { resolveClassification } from './policies.js'

/** A relation column holds a foreign key: nothing is ever sealed in it. */
const storageOf = (branch: Branch) => (branch.type === 'relation' ? 'plain' : resolveClassification(branch).storage)

/**
 * Changes that would leave stored values unreadable, one message per field: a digest cannot be turned back,
 * and ciphertext in a field declared plain would be served as it is. Empty when the change can be applied.
 */
export function privacyDowngradeMessages(previous: Seed, next: Seed): string[] {
  const before = new Map(previous.branches.map(branch => [branch.alias, branch]))
  return next.branches.flatMap(branch => {
    const old = before.get(branch.alias)
    if (!old || branch.type === 'relation') return []
    const was = storageOf(old)
    const now = storageOf(branch)
    if (was === 'hash' && now !== 'hash') {
      return [`branch '${branch.alias}' is hashed and its values cannot be read back: keep it 'restricted', or drop it and add it again`]
    }
    if (was === 'encrypt' && now === 'plain') {
      return [`branch '${branch.alias}' is encrypted and cannot be stored in clear: keep it 'confidential', or drop it and add it again`]
    }
    return []
  })
}

/**
 * Whether rows already stored have to be encrypted, hashed or indexed to match `next`.
 *
 * @param previous - The stored definition, if the seed has one.
 * @param next - The definition being applied.
 * @param columns - The columns the content table had before the change. A field without one holds no value.
 */
export function needsPrivacyRepair(previous: Seed | null | undefined, next: Seed, columns: ReadonlySet<string>): boolean {
  const before = new Map(previous?.branches.map(branch => [branch.alias, branch]))
  return next.branches.some(branch => {
    if (!columns.has(branch.alias) || storageOf(branch) === 'plain') return false
    const old = before.get(branch.alias)
    if (!old) return true
    return storageOf(old) !== storageOf(branch) || (hasBlindIndex(branch) && !hasBlindIndex(old))
  })
}
