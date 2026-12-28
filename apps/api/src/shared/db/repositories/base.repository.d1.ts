// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { RepositoryError, SlugConflictError, UniqueConflictError, UnreadableFieldError } from '@beechcms/core'

/**
 * Base class for D1-backed repositories.
 * Handles the D1 instance and provides common database utilities and error mapping.
 */
export abstract class BaseD1Repository {
  constructor(protected readonly database: D1Database) {}

  /**
   * Utility method to extract a table name for a given seed.
   */
  protected getTableName(slug: string, isDraft = false): string {
    return isDraft ? `content_${slug}_drafts` : `content_${slug}`
  }

  /**
   * Helper to map generic D1 errors to Beech RepositoryErrors.
   * This centralizes error handling for all D1 repositories.
   */
  protected mapError(error: unknown, context: string): RepositoryError {
    // Already names the entry and field: wrapping it would lose both.
    if (error instanceof UnreadableFieldError) return error
    const message = (error as { message?: string } | null | undefined)?.message || 'Unknown database error'
    if (message.includes('UNIQUE constraint failed')) {
      // SQLite names the columns, never the index: `UNIQUE constraint failed: content_parts.sku`.
      const column = /UNIQUE constraint failed: content_\w+?\.(\w+)/.exec(message)?.[1]
      if (column && column !== 'slug') {
        return new UniqueConflictError(`${context}: ${message}`, column.replace(/_bidx$/, ''))
      }
      if (message.includes('slug')) return new SlugConflictError(`${context}: ${message}`)
    }
    return new RepositoryError(`${context}: ${message}`, error)
  }
}
