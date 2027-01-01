// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * @module shared/db/repositories/d1-search.query
 * Pure SQL query builder utilities for SQLite/D1 FTS5 full-text search.
 */

import type { Seed, SearchResultRow } from '@beechcms/core'
import { indexableSearchBranches, activeCondition } from '@beechcms/core'
import { SEARCH_LIMITS } from '../../../features/search/constants'
import { unionAll } from '../union-all'

/**
 * Raw database row returned by the UNION ALL FTS query.
 * Field names use snake_case to match SQLite column aliases verbatim.
 */
export interface FtsRow {
  entry_id:    string
  schema_slug: string
  slug:        string | null
  status:      string
  updated_at:  number
  title:       string | null
  excerpt:     string
  rank:        number
}

/**
 * Validated query parameters passed to {@link buildFtsQuery}.
 */
export interface FtsQueryParams {
  queryText:    string
  schemaSlug:   string | null
  statusFilter: string | null
  pageSize:     number
  cursor:       string | null
}

/**
 * Result of {@link buildFtsQuery}: parameterised SQL for both the
 * paginated data fetch and the total-count query.
 */
export interface FtsQueryResult {
  sql:        string
  binds:      unknown[]
  countSql:   string
  countBinds: unknown[]
}

/**
 * Decodes a pagination cursor (`${rank}:${entryId}`).
 */
function decodeCursor(cursor: string): { rank: number; entryId: string } | null {
  try {
    const decoded = atob(cursor)
    const separatorIndex = decoded.indexOf(':')
    if (separatorIndex === -1) return null
    const rank = Number.parseFloat(decoded.slice(0, separatorIndex))
    if (Number.isNaN(rank)) return null
    return {
      rank,
      entryId: decoded.slice(separatorIndex + 1),
    }
  } catch {
    return null
  }
}

/**
 * Returns `true` when the seed has at least one text or richtext branch
 * that is indexable for search (search !== false and public !== false).
 */
function isSeedFullTextSearchable(seed: Seed): boolean {
  return indexableSearchBranches(seed).length > 0
}

/**
 * Builds a SQLite FTS5 MATCH expression from a raw user query string.
 */
function buildFtsMatchExpression(rawQuery: string): string {
  const sanitisedQuery = rawQuery.replace(/["*^()]/g, ' ').trim()
  const terms = sanitisedQuery.split(/\s+/).filter((term) => term.length >= SEARCH_LIMITS.FTS_TERM_MIN_LENGTH)

  if (terms.length === 0) {
    throw new Error('EMPTY_QUERY')
  }

  return terms
    .map((term) => {
      if (/^\d+$/.test(term)) {
        // Numeric terms: quote verbatim to avoid FTS5 operator mis-parsing
        return `"${term}"`
      }

      return `"${term}"*`
    })
    .join(' ')
}

/**
 * Builds a UNION ALL query across all per-seed FTS tables that satisfy
 * {@link isSeedFullTextSearchable}. The sub-selects share numbered parameters: D1 allows 100 per
 * statement, and one set per seed would run out of them.
 */
export function buildFtsQuery(params: FtsQueryParams, seeds: Seed[]): FtsQueryResult {
  const { queryText, schemaSlug, statusFilter, pageSize, cursor } = params

  const matchExpression = buildFtsMatchExpression(queryText)

  const searchableSeeds = seeds.filter(
    (seed) =>
      isSeedFullTextSearchable(seed) &&
      (schemaSlug === null || seed.slug === schemaSlug),
  )

  if (searchableSeeds.length === 0) {
    return {
      sql:        "SELECT NULL as entry_id, NULL as schema_slug, NULL as slug, NULL as status, NULL as updated_at, NULL as title, '' as excerpt, 0 as rank WHERE 1=0",
      binds:      [],
      countSql:   'SELECT 0 as total',
      countBinds: [],
    }
  }

  const decodedCursor = cursor ? decodeCursor(cursor) : null

  const perSeedQueryParts: string[] = []
  const perSeedCountParts: string[] = []

  // Both statements start with these, so a number means the same value in either.
  const countBinds: unknown[] = [matchExpression]
  const statusParam = statusFilter ? `?${countBinds.push(statusFilter)}` : null

  const queryBinds: unknown[] = [...countBinds]
  const cursorParams = decodedCursor
    ? { rank: `?${queryBinds.push(decodedCursor.rank)}`, entryId: `?${queryBinds.push(decodedCursor.entryId)}` }
    : null
  // One extra row detects whether a next page exists (has-more sentinel).
  const limitParam = `?${queryBinds.push(pageSize + 1)}`

  for (const seed of searchableSeeds) {
    const ftsTable     = `fts_${seed.slug}`
    const contentTable = `content_${seed.slug}`
    const titleColumn  = seed.displayNameAlias

    // ── Main query sub-select ─────────────────────────────────────────────
    const countConditions: string[] = [`${ftsTable} MATCH ?1`]

    const activeCond = activeCondition(seed, 'active', 'ce')
    if (activeCond) {
      countConditions.push(activeCond)
    }

    if (statusParam) {
      countConditions.push(`ce.status = ${statusParam}`)
    }

    const whereConditions = [...countConditions]
    if (cursorParams) {
      // Keyset pagination: advance past the last row of the previous page.
      // bm25() values are negative: a higher score has a more-negative value.
      whereConditions.push(
        `(bm25(${ftsTable}) > ${cursorParams.rank} OR (bm25(${ftsTable}) = ${cursorParams.rank} AND f.entry_id > ${cursorParams.entryId}))`,
      )
    }

    perSeedQueryParts.push(
      `SELECT f.entry_id, '${seed.slug}' AS schema_slug, ce.slug, ce.status, ce.updated_at,` +
      ` ce.${titleColumn} AS title,` +
      ` snippet(${ftsTable}, -1, '<mark>', '</mark>', '…', 16) AS excerpt,` +
      ` bm25(${ftsTable}) AS rank` +
      ` FROM ${ftsTable} f JOIN ${contentTable} ce ON ce.id = f.entry_id` +
      ` WHERE ${whereConditions.join(' AND ')}`,
    )

    // ── Count sub-select (no cursor, no LIMIT) ────────────────────────────
    perSeedCountParts.push(
      `SELECT COUNT(*) as c FROM ${ftsTable} f JOIN ${contentTable} ce ON ce.id = f.entry_id` +
      ` WHERE ${countConditions.join(' AND ')}`,
    )
  }

  const sql = `SELECT * FROM (${unionAll(perSeedQueryParts)}) ORDER BY rank, entry_id LIMIT ${limitParam}`
  const countSql = `SELECT SUM(c) as total FROM (${unionAll(perSeedCountParts)})`

  return { sql, binds: queryBinds, countSql, countBinds }
}

/**
 * Maps raw FtsRow database representation to core SearchResultRow.
 */
export function mapFtsRowToResultRow(row: FtsRow): SearchResultRow {
  return {
    entryId: row.entry_id,
    schemaSlug: row.schema_slug,
    slug: row.slug,
    status: row.status,
    updatedAt: row.updated_at,
    title: row.title,
    excerpt: row.excerpt,
    rank: row.rank,
  }
}

