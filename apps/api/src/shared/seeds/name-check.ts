// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  findPhysicalCollisions,
  findTableCollisions,
  generateDuplicateSlugCount,
  slugIndexName,
  tableName,
  type ISchemaMutator,
  type ISeedRepository,
  type Seed,
  type SeedPhysicalState,
} from '@beechcms/core'

/** How many slugs an error names before it stops. */
const LISTED_SLUGS = 20

/**
 * Names `candidate` cannot use although it is valid next to every active seed: a deactivated seed keeps its
 * tables until it is purged, and the database may hold a table no definition mentions.
 *
 * @param state - What the database holds for the candidate. Left out for a change that only frees names.
 */
export async function findNameCollisions(
  repository: Pick<ISeedRepository, 'listAll'>,
  candidate: Seed,
  state?: SeedPhysicalState,
): Promise<string[]> {
  const inactive = (await repository.listAll())
    .filter(record => record.status === 'deleted' && record.slug !== candidate.slug)
    .map(record => record.definition)
  const messages = findTableCollisions([...inactive, candidate]).get(candidate.slug) ?? []
  return messages.length === 0 && state ? findPhysicalCollisions(candidate, state) : messages
}

/**
 * Slugs held by more than one active entry, when the index that forbids them is missing and is about to be
 * created. An earlier version could skip that index without a word.
 */
export async function findDuplicateSlugs(schemaMutator: ISchemaMutator, candidate: Seed, state: SeedPhysicalState): Promise<string[]> {
  const table = tableName(candidate)
  // A table from before the trash existed has no `deleted_at`, and a UNIQUE constraint on its slugs.
  if (!state.tables.get(table)?.has('deleted_at')) return []
  if (state.indexes.some(index => index.name === slugIndexName(candidate.slug))) return []
  if ((await schemaMutator.sumCounts([generateDuplicateSlugCount(candidate)])) === 0) return []

  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const row of await schemaMutator.fetchRows(table, ['slug', 'deleted_at'])) {
    if (row.deleted_at !== null) continue
    const slug = String(row.slug)
    if (seen.has(slug)) duplicates.add(slug)
    seen.add(slug)
  }
  return [...duplicates]
}

export function duplicateSlugsMessage(slugs: string[]): string {
  const listed = slugs.slice(0, LISTED_SLUGS).map(slug => `'${slug}'`).join(', ')
  const rest = slugs.length > LISTED_SLUGS ? ` and ${slugs.length - LISTED_SLUGS} more` : ''
  return `More than one active entry uses the same slug: ${listed}${rest}. Change or trash the extra entries, then save again.`
}

/** Problem body for a save that would restore the uniqueness of slugs over entries that share one. */
export function duplicateSlugsProblem(slugs: string[]) {
  const message = duplicateSlugsMessage(slugs)
  return {
    type: 'unique-violates-existing-data',
    title: 'Unique constraint violated by existing data',
    status: 422 as const,
    detail: message,
    errors: [{ field: 'slug', expected: 'unique', received: 'duplicate', message }],
  }
}
