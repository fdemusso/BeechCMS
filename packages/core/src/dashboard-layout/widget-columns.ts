// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { filterEntryForActor, resolveClassification, resolvePolicies } from '../engine/privacy/policies.js'
import type { ActorContext, Branch, BranchType, Seed } from '../engine/types.js'

/** What a widget does with a column: each role accepts a different kind of field. */
export type WidgetColumnRole = 'number' | 'date' | 'group' | 'match' | 'display' | 'sort'

/** Columns every content table carries, always readable. */
export const WIDGET_SYSTEM_COLUMNS: readonly string[] = ['id', 'slug', 'status', 'created_at', 'updated_at']

const SYSTEM_DATE_COLUMNS: ReadonlySet<string> = new Set(['created_at', 'updated_at'])
const UNGROUPABLE_TYPES: ReadonlySet<BranchType> = new Set(['richtext', 'json', 'repeater', 'group', 'file'])
const PROBE = {}

/** Reads as the detail route does: hidden and masked fields are not exposed. */
export function isWidgetColumnExposed(seed: Seed, alias: string, actor?: ActorContext): boolean {
  if (WIDGET_SYSTEM_COLUMNS.includes(alias)) return true
  if (!seed.branches.some((branch) => branch.alias === alias)) return false
  return filterEntryForActor({ [alias]: PROBE }, seed, actor)[alias] === PROBE
}

/** Encrypted and hashed values cannot be compared, grouped or summed in SQL. */
export const isWidgetColumnStoredPlain = (branch: Branch) => resolveClassification(branch).storage === 'plain'

export function isWidgetColumnUsable(seed: Seed, alias: string, role: WidgetColumnRole): boolean {
  if (!isWidgetColumnExposed(seed, alias)) return false

  if (WIDGET_SYSTEM_COLUMNS.includes(alias)) {
    if (role === 'date') return SYSTEM_DATE_COLUMNS.has(alias)
    return role === 'group' || role === 'match' || role === 'sort'
  }

  const branch = seed.branches.find((candidate) => candidate.alias === alias)!
  switch (role) {
    case 'number':
      return branch.type === 'number' && isWidgetColumnStoredPlain(branch)
    case 'date':
      return branch.type === 'date' && isWidgetColumnStoredPlain(branch)
    case 'group':
    case 'match':
      return !UNGROUPABLE_TYPES.has(branch.type) && isWidgetColumnStoredPlain(branch)
    case 'display':
      return true
    case 'sort':
      return Boolean(resolvePolicies(branch).sort)
  }
}

/** System columns first, then fields in seed order. */
export function usableWidgetColumns(seed: Seed, role: WidgetColumnRole): string[] {
  const aliases = new Set([...WIDGET_SYSTEM_COLUMNS, ...seed.branches.map((branch) => branch.alias)])
  return [...aliases].filter((alias) => isWidgetColumnUsable(seed, alias, role))
}
