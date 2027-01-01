// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Table names are built by concatenation (`content_{slug}_drafts`, `rel_{slug}_{alias}`), so two definitions can
 * ask for the same one. `CREATE TABLE IF NOT EXISTS` would then hand the second seed the table of the first.
 * Index names need no check: their separator cannot occur in a slug or an alias.
 */

import type { Seed } from '../types.js'
import { isMultiRelation, tableName } from './ddl.js'
import { seedTables, type SeedPhysicalState, type SeedTable } from './physical-state.js'

/** Tables of the platform that are named like a content table. */
const PLATFORM_TABLES = ['content_event_log', 'content_revisions']

/** The tables FTS5 keeps next to `fts_{slug}`. */
const FTS_SHADOW_SUFFIXES = ['data', 'idx', 'content', 'docsize', 'config']

interface TableClaim {
  slug: string
  purpose: string
}

function purposeOf(slug: string, { kind, alias }: SeedTable): string {
  switch (kind) {
    case 'content': return `the entries of '${slug}'`
    case 'drafts': return `the drafts of '${slug}'`
    case 'search': return `the search index of '${slug}'`
    case 'junction': return `the relation '${slug}.${alias}'`
    case 'junctionDrafts': return `the drafts of the relation '${slug}.${alias}'`
  }
}

/** Name and purpose of every table the definition asks for, those SQLite creates for the search index included. */
function claimedTables(seed: Seed): { name: string; purpose: string }[] {
  return seedTables(seed).filter(table => table.needed).flatMap(table => {
    const purpose = purposeOf(seed.slug, table)
    const shadows = table.kind === 'search' ? FTS_SHADOW_SUFFIXES.map(suffix => `${table.name}_${suffix}`) : []
    return [table.name, ...shadows].map(name => ({ name, purpose }))
  })
}

/**
 * Table names that more than one definition of `seeds` needs, or that the platform already uses, as messages
 * keyed by the slug of every seed involved. SQLite ignores the case of a name, and so does the comparison.
 */
export function findTableCollisions(seeds: readonly Seed[]): Map<string, string[]> {
  const claims = new Map<string, TableClaim[]>()
  // Two definitions with one slug are the same seed given twice, which is reported on its own.
  for (const seed of new Map(seeds.map(seed => [seed.slug, seed])).values()) {
    for (const { name, purpose } of claimedTables(seed)) {
      const key = name.toLowerCase()
      claims.set(key, [...(claims.get(key) ?? []), { slug: seed.slug, purpose }])
    }
  }

  const messages = new Map<string, string[]>()
  const report = (slug: string, message: string) => messages.set(slug, [...(messages.get(slug) ?? []), message])
  for (const [name, holders] of claims) {
    if (PLATFORM_TABLES.includes(name)) {
      for (const { slug } of holders) report(slug, `slug '${slug}' is reserved: the platform uses the table '${name}'.`)
    } else if (holders.length > 1) {
      const message =
        `Table name collision: '${name}' would hold ${holders.map(h => h.purpose).join(' and ')}. ` +
        `Choose another slug or alias for one of them, or turn off the drafts or the search that needs the table.`
      for (const slug of new Set(holders.map(h => h.slug))) report(slug, message)
    }
  }
  return messages
}

/**
 * Names the definition needs that the database already uses for something else: a table left by another seed, or a
 * column of a removed field whose alias differs only in case. No definition shows either.
 */
export function findPhysicalCollisions(seed: Seed, state: SeedPhysicalState): string[] {
  const tables = seedTables(seed)
    .filter(table => table.needed && !state.tables.has(table.name) && state.foreignTables.has(table.name))
    .map(table =>
      `Table name collision: '${table.name}' is needed for ${purposeOf(seed.slug, table)}, but the database uses it ` +
      `for something else. Choose another slug or alias.`)

  const columns = state.tables.get(tableName(seed)) ?? new Set<string>()
  const present = new Map([...columns].map(column => [column.toLowerCase(), column]))
  const fields = seed.branches.filter(branch => !isMultiRelation(branch) && !columns.has(branch.alias)).flatMap(({ alias }) => {
    const existing = present.get(alias.toLowerCase())
    return existing
      ? [`branch '${alias}': the table still has the column '${existing}' of a removed field, and SQLite ignores case. ` +
         `Use the alias '${existing}', or drop that column first.`]
      : []
  })
  return [...tables, ...fields]
}
