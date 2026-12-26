// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Automation, Permission, Seed } from '@beechcms/core'
import { isConcealedBranch } from '../../../shared/policies/query-policies'
import { parseTemplateKey } from '../../../shared/template-grammar/template-grammar'
import { collectTemplateKeys } from '../evaluator/seed-lookup'

type AutomationRule = Pick<Automation, 'seed_slug' | 'trigger_conditions' | 'actions'>

/** The aliases, columns and variable names a key mentions. */
function identifiersIn(key: string): string[] {
  return key.match(/\w+/g) ?? []
}

/**
 * Names the automation may read, per content type. Every identifier of a template key counts, literals included:
 * a name that is not a field of that type matches nothing, and a field is never missed.
 */
function collectReads(rule: AutomationRule): Map<string, Set<string>> {
  const reads = new Map<string, Set<string>>([[rule.seed_slug, new Set()]])
  const add = (slug: string, names: readonly string[]) => {
    const known = reads.get(slug) ?? new Set()
    for (const name of names) known.add(name)
    reads.set(slug, known)
  }

  const variableSeeds = new Map<string, Set<string>>()
  for (const action of rule.actions) {
    if (action.type === 'set_variable') {
      const slug = action.seed_slug ?? rule.seed_slug
      add(slug, [action.column, action.order_by, ...(action.filters ?? []).map((filter) => filter.field)].filter((name) => name !== undefined))
      variableSeeds.set(action.name, (variableSeeds.get(action.name) ?? new Set()).add(slug))
    }
    // A source is the alias of the triggering entry, or a literal that matches no alias.
    if (action.type === 'create_entry') add(rule.seed_slug, Object.values(action.field_map))
  }

  for (const key of collectTemplateKeys(rule)) {
    const parsed = parseTemplateKey(key)
    if (!parsed) continue
    const names = identifiersIn(key)
    if (parsed.kind === 'scoped' && parsed.scope !== 'this' && parsed.scope !== 'batch') {
      add(parsed.scope, names)
      continue
    }
    // A variable that is not set yet falls through to the triggering entry, so both are read.
    for (const slug of variableSeeds.get(names[0]) ?? []) add(slug, names)
    add(rule.seed_slug, names)
  }
  return reads
}

/** `<seed>.<field>` of every hidden or masked field the automation reads. */
export function findConcealedReads(rule: AutomationRule, getSeed: (slug: string) => Seed | null): string[] {
  return [...collectReads(rule)].flatMap(([slug, names]) =>
    (getSeed(slug)?.branches ?? [])
      .filter((branch) => names.has(branch.alias) && isConcealedBranch(branch))
      .map((branch) => `${slug}.${branch.alias}`))
}

export interface RequiredGrant {
  permission: Permission
  seedSlug: string
}

/** What a person would need to do by hand what the automation does. */
export function requiredGrants(rule: AutomationRule): RequiredGrant[] {
  const grants: RequiredGrant[] = [...collectReads(rule).keys()].map((seedSlug) => ({ permission: 'content:read', seedSlug }))
  for (const action of rule.actions) {
    if (action.type === 'edit_field') grants.push({ permission: 'content:update', seedSlug: rule.seed_slug })
    if (action.type === 'create_entry') grants.push({ permission: 'content:create', seedSlug: action.seed_slug })
  }
  return grants
}

/**
 * True when the automation may run. Checked at every run, because a field can become hidden after the automation
 * was saved by someone who may not read hidden fields.
 */
export function mayRun(automation: Automation, getSeed: (slug: string) => Seed | null): boolean {
  if (automation.concealed_access) return true
  const concealed = findConcealedReads(automation, getSeed)
  if (concealed.length === 0) return true
  console.error('[automations] skipped: it reads hidden or masked fields and was saved without the right to', {
    automationId: automation.id,
    fields: concealed,
  })
  return false
}
