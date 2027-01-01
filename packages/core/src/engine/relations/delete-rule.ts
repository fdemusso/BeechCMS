// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * @module engine/relations/delete-rule
 * What happens to a relation when the entry it points to is deleted. The only place that resolves the
 * rule: DDL, audits, back-references and the dashboard all read it from here.
 */

import type { Branch } from '../types.js'

/** A referential action a relation may declare. */
export type DeleteRule = NonNullable<Branch['onDelete']>

type RelationRuleFields = Pick<Branch, 'multiple' | 'requiredOnCreate' | 'onDelete'>

/** A single relation that must hold a value, so deleting its target cannot empty it. */
export function isRequiredSingleRelation(branch: RelationRuleFields): boolean {
  return branch.multiple !== true && branch.requiredOnCreate === true
}

/**
 * The delete rule in force for a relation branch.
 *
 * - multiple: `CASCADE` unless declared, removing the link and never the entry;
 * - required single: `RESTRICT` unless declared, and never `SET NULL`, which it cannot satisfy;
 * - optional single: `SET NULL` unless declared.
 */
export function effectiveDeleteRule(branch: RelationRuleFields): DeleteRule {
  if (branch.multiple === true) return branch.onDelete ?? 'CASCADE'
  const declared = branch.onDelete ?? 'SET NULL'
  return declared === 'SET NULL' && isRequiredSingleRelation(branch) ? 'RESTRICT' : declared
}

/**
 * Whether a foreign key with the `physical` action gives the branch its delete rule.
 *
 * `SET NULL` under a required relation counts as `RESTRICT`: the API refuses the delete before it
 * reaches the database, so a table created with the old default needs no rebuild.
 */
export function satisfiesDeleteRule(branch: RelationRuleFields, physical: string): boolean {
  const rule = effectiveDeleteRule(branch)
  if (physical === rule) return true
  return rule === 'RESTRICT' && physical === 'SET NULL' && isRequiredSingleRelation(branch)
}
