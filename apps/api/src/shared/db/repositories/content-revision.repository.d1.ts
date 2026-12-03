// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { CONTENT_REVISION_TABLE, type IContentRevisionRepository } from '@beechcms/core'

export class D1ContentRevisionRepository implements IContentRevisionRepository {
  constructor(private readonly db: D1Database) {}

  async read(scopes: readonly string[]): Promise<ReadonlyMap<string, number>> {
    if (scopes.length === 0) return new Map()
    const placeholders = scopes.map(() => '?').join(', ')
    const { results } = await this.db
      .prepare(`SELECT scope, revision FROM ${CONTENT_REVISION_TABLE} WHERE scope IN (${placeholders})`)
      .bind(...scopes)
      .all<{ scope: string; revision: number }>()
    return new Map((results ?? []).map((row) => [row.scope, row.revision]))
  }

  async install(statements: readonly string[], sentinelScope: string): Promise<void> {
    // D1 batches are atomic: the sentinel never exists without the triggers before it.
    await this.db.batch([
      ...statements.map((statement) => this.db.prepare(statement)),
      this.db
        .prepare(`INSERT INTO ${CONTENT_REVISION_TABLE}(scope, revision) VALUES (?, 1) ON CONFLICT(scope) DO NOTHING`)
        .bind(sentinelScope),
    ])
  }
}

const perBinding = new WeakMap<D1Database, D1ContentRevisionRepository>()

/**
 * One repository per D1 binding. The public read cache remembers the last revision it saw per repository
 * instance (stale-if-error), so an instance built per request would remember nothing.
 */
export function contentRevisionRepositoryFor(db: D1Database): D1ContentRevisionRepository {
  // An app built without a DB binding (a unit-tier app with every repository replaced) has nothing to key on.
  if (typeof db !== 'object' || db === null) return new D1ContentRevisionRepository(db)
  let repository = perBinding.get(db)
  if (!repository) {
    repository = new D1ContentRevisionRepository(db)
    perBinding.set(db, repository)
  }
  return repository
}
