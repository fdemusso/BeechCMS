// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * State and table access of the privacy repair job: it brings rows already stored in line with the privacy
 * classification their field declares now.
 */

/** Steps of a repair. Drafts come before live rows: a publish copies draft values onto the live entry. */
export type PrivacyRepairPhase = 'ddl' | 'drafts' | 'live' | 'fts' | 'done' | 'failed'

/** Why a repair stopped. A code, never an error message: messages can quote values. */
export type PrivacyRepairFailure = 'wrong_key' | 'not_configured' | 'seed_not_found' | 'step_failed'

/**
 * What a repair found and could not, or must not, change by itself.
 *
 * - `unreadable`: a `v1:` value the key cannot decrypt, left as it is.
 * - `collision`: a `unique` value another entry holds. Encrypted fields are sealed without a lookup index;
 *   hashed fields are left as they are.
 * - `skipped`: written by someone else while the repair was running.
 * - `already_hashed`: 64 hex characters in a hashed field, taken to be a digest.
 * - `slug_exposure`: the slug contains the value of a protected field.
 * - `masked_value`: a masked field holds the mask itself.
 */
export type PrivacyRepairIssueKind =
  | 'unreadable'
  | 'collision'
  | 'skipped'
  | 'already_hashed'
  | 'slug_exposure'
  | 'masked_value'

/** One finding. Ids and aliases only: a report never carries a value. */
export interface PrivacyRepairRef {
  id: string
  alias: string
  table: 'live' | 'drafts'
}

/** Values rewritten in one field, or that a dry run would rewrite. */
export interface PrivacyRepairFieldCounts {
  encrypted: number
  hashed: number
  /** Lookup indexes computed. */
  indexed: number
  /** Lookup indexes removed. */
  unindexed: number
}

export interface PrivacyRepairReport {
  fields: Record<string, PrivacyRepairFieldCounts>
  /** `entries` is capped; `count` keeps counting. */
  issues: Partial<Record<PrivacyRepairIssueKind, { count: number; entries: PrivacyRepairRef[] }>>
  /** `table.column` of every value `CHECK` that had to be removed. */
  rebuiltColumns: string[]
  /** Activity log titles replaced with the entry id, or that a dry run would replace. */
  redactedLogTitles?: number
}

export interface PrivacyRepairJob {
  id: string
  slug: string
  phase: PrivacyRepairPhase
  dryRun: boolean
  /** Id of the last entry processed in the current phase. */
  cursor: string
  attempts: number
  scannedCount: number
  updatedCount: number
  report: PrivacyRepairReport
  error: PrivacyRepairFailure | null
  requestedBy: string | null
  createdAt: number
  updatedAt: number
}

export interface PrivacyRepairProgress {
  phase: PrivacyRepairPhase
  cursor: string
  scannedCount: number
  updatedCount: number
  report: PrivacyRepairReport
  error?: PrivacyRepairFailure
}

export interface PrivacyRepairRequest {
  id: string
  slug: string
  requestedBy: string | null
  now: number
}

export interface IPrivacyRepairRepository {
  /** Creates a job. Throws while the seed already has an active one. */
  request(input: PrivacyRepairRequest & { dryRun: boolean }): Promise<void>
  /**
   * Creates a job, or sends the active one back to the start: the definition changed, so rows it already
   * passed need another look. Returns the job id.
   */
  restart(input: PrivacyRepairRequest): Promise<string>
  get(id: string): Promise<PrivacyRepairJob | null>
  getLatestBySlug(slug: string): Promise<PrivacyRepairJob | null>
  getActiveBySlug(slug: string): Promise<PrivacyRepairJob | null>
  listPendingIds(limit: number): Promise<string[]>
  /** Takes the job for `leaseSeconds`; null while someone else holds it or once it is over. */
  claim(id: string, token: string, now: number, leaseSeconds: number): Promise<PrivacyRepairJob | null>
  release(id: string, token: string): Promise<void>
  /** Saves nothing if the lease was taken away meanwhile. */
  saveProgress(id: string, token: string, progress: PrivacyRepairProgress, now: number): Promise<void>
  /** Counts a failed step; the job fails for good at `maxAttempts` in a row. */
  recordFailure(id: string, token: string, maxAttempts: number, now: number): Promise<void>

  getColumns(table: string): Promise<Set<string> | null>
  /** Stored text values of a column that look like ciphertext. */
  sampleSealed(table: string, column: string, limit: number): Promise<string[]>
  /**
   * The next rows by `keyColumn`, after `after`. `slugTable` adds the slug of the live entry to rows of a
   * table that has none.
   */
  readRows(input: {
    table: string
    keyColumn: string
    columns: string[]
    after: string
    limit: number
    slugTable?: string
  }): Promise<Array<Record<string, unknown>>>
  /**
   * Writes `next` only while every column of `expected` still holds that stored value. Never touches
   * `updated_at`. Throws `UniqueConflictError` when a unique index refuses the value.
   */
  replaceValues(input: {
    table: string
    keyColumn: string
    key: string
    expected: Record<string, unknown>
    next: Record<string, unknown>
  }): Promise<'updated' | 'stale'>
  /**
   * Replaces the title of the activity log rows about the entries of a seed with the entry id, and returns how
   * many it replaced. `table` is the content table of the seed. No row is deleted. A dry run only counts.
   */
  redactLogTitles(input: { slug: string; table: string; dryRun: boolean }): Promise<number>
  /** Whether the column carries the `CHECK (… IN (0, 1))` of a boolean stored in clear. */
  hasBooleanCheck(table: string, column: string): Promise<boolean>
  /** Replaces the column with one without constraints, keeping its values, indexes and triggers. */
  dropColumnConstraints(table: string, column: string, sqlType: 'TEXT' | 'REAL' | 'INTEGER'): Promise<void>
}
