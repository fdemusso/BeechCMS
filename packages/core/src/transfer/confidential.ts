// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { resolveClassification, resolvePolicies } from '../engine/privacy/policies.js'
import type { Branch, Seed } from '../engine/types.js'
import type { TransferRecord } from './transfer.types.js'

/**
 * Marks a column (CSV) or key (NDJSON) that carries a confidential field in clear.
 * A branch alias never holds `:`, so the marked name cannot collide with a field.
 */
export const CONFIDENTIAL_COLUMN_PREFIX = 'confidential:'

export interface ExportProjectionOptions {
  /** Carry the confidential fields, decrypted, under {@link CONFIDENTIAL_COLUMN_PREFIX}. Off by default. */
  includeConfidential?: boolean
}

/**
 * The name a file gives the branch, or null when the file leaves it out. A restricted, masked or hidden
 * field is never exported; a confidential one only when asked for.
 */
export function exportFieldName(branch: Branch, options: ExportProjectionOptions = {}): string | null {
  const { privacy, visibility } = resolvePolicies(branch)
  if (privacy === 'hash' || visibility !== 'full') return null
  if (privacy !== 'encrypt') return branch.alias
  return options.includeConfidential ? `${CONFIDENTIAL_COLUMN_PREFIX}${branch.alias}` : null
}

/** Aliases an export carries only when asked to include confidential fields. */
export function confidentialExportAliases(seed: Seed): string[] {
  return seed.branches
    .filter((branch) => exportFieldName(branch) === null && exportFieldName(branch, { includeConfidential: true }) !== null)
    .map((branch) => branch.alias)
}

/** `record` as a file carries it: fields under their file name, the ones left out dropped. */
export function toExportRecord(seed: Seed, record: TransferRecord, options: ExportProjectionOptions = {}): TransferRecord {
  const branches = new Map(seed.branches.map((branch) => [branch.alias, branch]))
  const result: TransferRecord = {}
  for (const [key, value] of Object.entries(record)) {
    const branch = branches.get(key)
    const name = branch ? exportFieldName(branch, options) : key
    if (name !== null) result[name] = value
  }
  return result
}

export interface ConfidentialKeyProblem {
  code: 'confidential_prefix_not_allowed' | 'duplicate_column'
  field: string
  message: string
}

/**
 * Why an import cannot take the column or key names of a file, or null when it can. The prefix is only
 * accepted on a field the schema protects, and never next to the unprefixed name of the same field.
 */
export function findConfidentialKeyProblem(seed: Seed, keys: readonly string[]): ConfidentialKeyProblem | null {
  const present = new Set(keys)
  for (const key of keys) {
    if (!key.startsWith(CONFIDENTIAL_COLUMN_PREFIX)) continue
    const field = key.slice(CONFIDENTIAL_COLUMN_PREFIX.length)
    const branch = seed.branches.find((candidate) => candidate.alias === field)
    if (!branch || resolveClassification(branch).storage === 'plain') {
      return { code: 'confidential_prefix_not_allowed', field, message: `"${key}" does not name a protected field` }
    }
    if (present.has(field)) {
      return { code: 'duplicate_column', field, message: `"${field}" appears both with and without "${CONFIDENTIAL_COLUMN_PREFIX}"` }
    }
  }
  return null
}

/** `record` under field aliases. What gets protected is the schema's decision, not the file's. */
export function stripConfidentialPrefix(record: TransferRecord): TransferRecord {
  const result: TransferRecord = Object.create(null)
  for (const [key, value] of Object.entries(record)) {
    result[key.startsWith(CONFIDENTIAL_COLUMN_PREFIX) ? key.slice(CONFIDENTIAL_COLUMN_PREFIX.length) : key] = value
  }
  return result
}
