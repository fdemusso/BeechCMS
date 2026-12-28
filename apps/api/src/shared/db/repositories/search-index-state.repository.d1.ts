// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />

/** Compile progress of one seed's search index. */
export interface SearchIndexState {
  dirtyGeneration: number
  compiledGeneration: number
}

/** A stale seed claimed for a compile, with the generation its index already covers. */
export interface ClaimedSearchIndex {
  seedSlug: string
  compiledGeneration: number
}

/**
 * The `search_index_state` table: which seeds have vector writes missing from their R2 index, and who
 * is compiling them. Times are unix seconds supplied by the caller.
 */
export class D1SearchIndexStateRepository {
  constructor(private readonly db: D1Database) {}

  /**
   * Statements to commit with a vector write: bump the dirty generation, then take the claim if it is
   * free. The last one returns a `compiled_generation` row only to the writer that took it.
   */
  changeStatements(seedSlug: string, now: number, leaseUntil: number): D1PreparedStatement[] {
    return [
      this.db.prepare(
        `INSERT INTO search_index_state (seed_slug, dirty_generation) VALUES (?1, 1)
         ON CONFLICT(seed_slug) DO UPDATE SET dirty_generation = dirty_generation + 1`,
      ).bind(seedSlug),
      this.db.prepare(
        `UPDATE search_index_state SET claim_expires_at = ?3
         WHERE seed_slug = ?1 AND claim_expires_at <= ?2
         RETURNING compiled_generation`,
      ).bind(seedSlug, now, leaseUntil),
    ]
  }

  async find(seedSlug: string): Promise<SearchIndexState | null> {
    const row = await this.db
      .prepare('SELECT dirty_generation, compiled_generation FROM search_index_state WHERE seed_slug = ?')
      .bind(seedSlug)
      .first<{ dirty_generation: number; compiled_generation: number }>()
    return row ? { dirtyGeneration: row.dirty_generation, compiledGeneration: row.compiled_generation } : null
  }

  /**
   * Records `compiled` if the index still stands at `after`. The claim is kept, renewed, when newer
   * writes remain, and released otherwise; one statement, so no write can fall between the two.
   *
   * @returns `null` when another delivery already moved the index past `after`.
   */
  async complete(
    seedSlug: string,
    after: number,
    compiled: number,
    leaseUntil: number,
  ): Promise<{ stillDirty: boolean } | null> {
    const row = await this.db
      .prepare(
        `UPDATE search_index_state
         SET compiled_generation = ?3,
             claim_expires_at = CASE WHEN dirty_generation > ?3 THEN ?4 ELSE 0 END
         WHERE seed_slug = ?1 AND compiled_generation = ?2
         RETURNING dirty_generation > compiled_generation AS still_dirty`,
      )
      .bind(seedSlug, after, compiled, leaseUntil)
      .first<{ still_dirty: number }>()
    return row ? { stillDirty: row.still_dirty === 1 } : null
  }

  /** Claims every stale seed whose claim is free or expired. */
  async claimStale(now: number, leaseUntil: number): Promise<ClaimedSearchIndex[]> {
    const { results } = await this.db
      .prepare(
        `UPDATE search_index_state SET claim_expires_at = ?2
         WHERE dirty_generation > compiled_generation AND claim_expires_at <= ?1
         RETURNING seed_slug, compiled_generation`,
      )
      .bind(now, leaseUntil)
      .all<{ seed_slug: string; compiled_generation: number }>()
    return (results ?? []).map((row) => ({ seedSlug: row.seed_slug, compiledGeneration: row.compiled_generation }))
  }

  /** Frees the claim taken with `leaseUntil`; a claim taken since is left alone. */
  async release(seedSlug: string, leaseUntil: number): Promise<void> {
    await this.db
      .prepare('UPDATE search_index_state SET claim_expires_at = 0 WHERE seed_slug = ?1 AND claim_expires_at = ?2')
      .bind(seedSlug, leaseUntil)
      .run()
  }

  async forget(seedSlug: string): Promise<void> {
    await this.db.prepare('DELETE FROM search_index_state WHERE seed_slug = ?').bind(seedSlug).run()
  }
}
