// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { resolvePolicies } from '../engine/privacy/policies.js'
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
