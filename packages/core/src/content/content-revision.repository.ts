// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Read side and installer of the content revisions that key the public read cache.
 * The revisions themselves are written by database triggers (see `generateRevisionTriggers`), never by
 * application code, so a write path cannot forget to bump one.
 */
export interface IContentRevisionRepository {
  /**
   * Revision of each scope that has one. A scope that was never written is absent from the map
   * (read it as 0). One round trip, whatever the number of scopes.
   */
  read(scopes: readonly string[]): Promise<ReadonlyMap<string, number>>

  /**
   * Runs the idempotent trigger DDL and records `sentinelScope` in the same atomic batch, so the sentinel
   * is visible only once every trigger it stands for exists.
   */
  install(statements: readonly string[], sentinelScope: string): Promise<void>
}
