// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isMultiRelation, junctionTableName, type Branch, type Seed } from '@beechcms/core'

/** Returns the seed's `relation` branches configured for multiple targets (array-valued, stored in junction tables). */
export function multiRelBranches(seed: Seed): Branch[] {
  return seed.branches.filter(isMultiRelation)
}

/** Returns the seed's `relation` branches configured for a single target (stored inline as a column). */
export function singleRelBranches(seed: Seed): Branch[] {
  return seed.branches.filter(b => b.type === 'relation' && !b.multiple)
}

/** Builds the junction table name for a draft multi-relation branch, e.g. `rel_posts_tags_drafts`. */
export function jDraftTable(seedSlug: string, branchAlias: string): string {
  return `${junctionTableName(seedSlug, branchAlias)}_drafts`
}

/** Aliases a draft explicitly wrote, as recorded in its `_touched_fields` column. */
export function parseTouchedFields(draftRow: Record<string, unknown>): Set<string> {
  let touchedFields: string[] = []
  if (typeof draftRow['_touched_fields'] === 'string') {
    try {
      touchedFields = JSON.parse(draftRow['_touched_fields'])
    } catch {
      // Unreadable: the draft falls back to its non-null columns.
    }
  }
  return new Set(touchedFields)
}

/**
 * The condition each statement of a version-checked batch carries besides the row write itself. A D1
 * batch does not abort when a statement changes no row, so without it a refused write would still
 * replace relations or move cards. It reads `updated_at`: the write that moves it runs last.
 */
export interface WriteGuard {
  sql: string
  bindings: unknown[]
}

/**
 * Moves a row's `updated_at`, the version `ifMatch` compares, strictly forward. Its parameter is the clock's
 * `nowSeconds()`, which counts whole seconds: on its own it can write the value already there, and a writer
 * still holding it would match again.
 */
export const BUMP_VERSION_SQL = 'updated_at = MAX(?, updated_at + 1)'

/** A caller-supplied timestamp (epoch seconds or date string) as epoch seconds, `fallback` when absent. */
export function toEpochSeconds(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback
  return typeof value === 'number' ? value : Math.floor(new Date(value as string).getTime() / 1000)
}
