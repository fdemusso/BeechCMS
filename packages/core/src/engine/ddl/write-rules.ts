// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * The rules a field puts on the values its column takes, enforced by triggers and not by `NOT NULL` or `CHECK`:
 * D1 can neither add nor remove a constraint of a column that exists, and dropping a table to rebuild it would
 * cascade into the rows that reference it. A trigger is replaced at will, so a table follows its definition
 * whether it was created with the field or received it later.
 *
 * Only writes are checked. A stored value that breaks a rule newer than itself stays as it is, and the entry can
 * still be edited; it cannot be replaced by another value that breaks the rule.
 */

import type { Branch, Seed } from '../types.js'
import { resolveClassification } from '../privacy/policies.js'
import { draftTableName, isMultiRelation, tableName } from './ddl.js'
import type { SeedPhysicalState } from './physical-state.js'

const EVENTS = ['insert', 'update'] as const
type WriteEvent = (typeof EVENTS)[number]

/** SQL condition that a written value must not meet, by the name SQLite gives the constraint the rule stands for. */
const VIOLATIONS = { 'NOT NULL': 'IS NULL', CHECK: 'NOT IN (0, 1)' } as const

export interface WriteRule {
  column: string
  constraint: keyof typeof VIOLATIONS
}

const triggerName = (table: string, event: WriteEvent): string => `rule_${table}_${event}`

/** Sealed values are stored as text, so a protected boolean has no range to respect. */
function rangeRules(branch: Branch): WriteRule[] {
  if (branch.type !== 'boolean' || resolveClassification(branch).storage !== 'plain') return []
  return [{ column: branch.alias, constraint: 'CHECK' }]
}

function requiredRules(branch: Branch): WriteRule[] {
  if (!branch.requiredOnCreate) return []
  return [{ column: branch.alias, constraint: 'NOT NULL' }]
}

const columnBranches = (seed: Seed): Branch[] => seed.branches.filter(branch => !isMultiRelation(branch))

function triggersOn(table: string, rules: WriteRule[]): string[] {
  if (rules.length === 0) return []
  const columns = [...new Set(rules.map(rule => rule.column))]
  return EVENTS.map(event => [
    `CREATE TRIGGER IF NOT EXISTS ${triggerName(table, event)}`,
    event === 'insert' ? `BEFORE INSERT ON ${table} BEGIN` : `BEFORE UPDATE OF ${columns.join(', ')} ON ${table} BEGIN`,
    ...rules.map(({ column, constraint }) => {
      const unchanged = event === 'update' ? ` AND NEW.${column} IS NOT OLD.${column}` : ''
      return `  SELECT RAISE(ABORT, '${constraint} constraint failed: ${table}.${column}') WHERE NEW.${column} ${VIOLATIONS[constraint]}${unchanged};`
    }),
    `END;`,
  ].join('\n'))
}

const dropTriggersOn = (table: string): string[] =>
  EVENTS.map(event => `DROP TRIGGER IF EXISTS ${triggerName(table, event)};`)

const contentRules = (seed: Seed): string[] =>
  triggersOn(tableName(seed), columnBranches(seed).flatMap(branch => [...requiredRules(branch), ...rangeRules(branch)]))

/** `DROP TRIGGER` for everything {@link generateWriteRules} creates. SQLite refuses to drop a column they name. */
export function generateWriteRuleDrops(seed: Seed, state: Pick<SeedPhysicalState, 'foreignTables'>): string[] {
  return [tableName(seed), draftTableName(seed)].filter(table => !state.foreignTables.has(table)).flatMap(dropTriggersOn)
}

/**
 * The triggers that hold the tables of `seed` to its definition. A draft may be incomplete, so its table takes
 * the value ranges and not the required fields. Run {@link generateWriteRuleDrops} first on a seed that exists.
 *
 * @param state What the database holds for the seed: a draft table that belongs to another seed takes no rule.
 */
export function generateWriteRules(seed: Seed, state?: Pick<SeedPhysicalState, 'foreignTables'>): string[] {
  const ownsDrafts = seed.allowDrafts && !state?.foreignTables.has(draftTableName(seed))
  return [
    ...contentRules(seed),
    ...(ownsDrafts ? triggersOn(draftTableName(seed), columnBranches(seed).flatMap(rangeRules)) : []),
  ]
}

/** The rules the database holds for `table`, read back from its triggers. */
export function storedWriteRules(table: string, triggers: readonly { name: string; sql: string }[]): WriteRule[] {
  const sql = triggers.find(trigger => trigger.name === triggerName(table, 'update'))?.sql ?? ''
  return [...sql.matchAll(/'(NOT NULL|CHECK) constraint failed: \w+\.(\w+)'/g)]
    .map(match => ({ column: match[2]!, constraint: match[1] as WriteRule['constraint'] }))
}

/** Takes `columns` out of the rules of `table`, whose stored rules are `rules`. SQLite refuses to drop a column they name. */
export function generateRuleRemoval(table: string, rules: readonly WriteRule[], columns: ReadonlySet<string>): string[] {
  const kept = rules.filter(rule => !columns.has(rule.column))
  return kept.length === rules.length ? [] : [...dropTriggersOn(table), ...triggersOn(table, kept)]
}

/**
 * Replaces the rules of the content table alone, for a migration that adds columns to it and not to the draft
 * table: a rule on a column the table does not have makes every write fail.
 */
export function generateContentWriteRuleUpdate(seed: Seed): string[] {
  return [...dropTriggersOn(tableName(seed)), ...contentRules(seed)]
}
