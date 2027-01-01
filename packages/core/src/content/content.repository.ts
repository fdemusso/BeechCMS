// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { Seed, SelectOptions, TrashedMode } from '../engine/types.js'
import type { ValidationDetail } from '../engine/validation/index.js'

/**
 * One row of the cross-seed pending-drafts overview. Aggregates the minimum a
 * reviewer needs to triage a draft without opening it: which seed it belongs to,
 * a human title, when it was last touched, and who touched it.
 */
export interface DraftSummary {
  id: string
  seedSlug: string
  seedLabel: string
  title: string
  updatedAt: number
  lastModifiedBy: {
    name: string | null
    email: string
  }
  /** True when a saved draft waits on the entry; false for an entry that was simply never published. */
  hasPendingChanges: boolean
}

/**
 * Base Repository Error
 */
export class RepositoryError extends Error {
  constructor(message: string, public cause?: unknown) {
    super(message)
    this.name = 'RepositoryError'
  }
}

/**
 * Thrown when a stored column cannot be opened: returning the entry without it would pass off a lost value as an
 * empty one.
 */
export class UnreadableFieldError extends RepositoryError {
  constructor(readonly seed: string, readonly entryId: string, readonly alias: string, cause?: unknown) {
    super(`Unreadable column ${seed}.${alias} on entry ${entryId}`, cause)
    this.name = 'UnreadableFieldError'
  }
}

/**
 * Thrown when an entry is not found by ID or Slug
 */
export class EntryNotFoundError extends RepositoryError {
  constructor(message: string) {
    super(message)
    this.name = 'EntryNotFoundError'
  }
}

/** Rows of one relation that keep an entry from being erased; `field` is `<seed>.<branch alias>`. */
export interface EntryReference {
  field: string
  total: number
  /** How many of `total` are in the Trash, where the lists do not show them. */
  trashed: number
}

/**
 * Thrown by `purge` when a foreign key would refuse to erase the entry. Raised before anything is
 * written, the deletion ledger included. Mapped to 409 Conflict by the API.
 */
export class EntryReferencedError extends RepositoryError {
  constructor(message: string, readonly references: EntryReference[]) {
    super(message)
    this.name = 'EntryReferencedError'
  }
}

/**
 * Thrown when a slug already exists for a content type
 */
export class SlugConflictError extends RepositoryError {
  constructor(message: string) {
    super(message)
    this.name = 'SlugConflictError'
  }
}

/**
 * Thrown when a write would give a `policies.unique` field a value another active entry holds.
 */
export class UniqueConflictError extends RepositoryError {
  constructor(message: string, readonly field: string) {
    super(message)
    this.name = 'UniqueConflictError'
  }
}

/**
 * Thrown by publishDraft when a non-null relation value points to a missing
 * or trashed target row. Mapped to 422 Unprocessable Entity by the API problem-mapper.
 */
export class RelationTargetNotFoundError extends RepositoryError {
  readonly alias: string
  readonly targetSeed: string
  readonly value: string

  constructor(params: { alias: string; targetSeed: string; value: string }) {
    super(
      `Relation target not found: field '${params.alias}' references '${params.targetSeed}' id='${params.value}' which does not exist or is in the Trash`,
    )
    this.name = 'RelationTargetNotFoundError'
    this.alias = params.alias
    this.targetSeed = params.targetSeed
    this.value = params.value
  }
}

/**
 * Thrown by lifecycle `before*` hooks to signal a business validation failure.
 * Mapped to 422 Unprocessable Entity by the API problem-mapper.
 */
export class HookValidationError extends RepositoryError {
  readonly fields?: Array<{ field: string; message: string }>

  constructor(message: string, fields?: Array<{ field: string; message: string }>) {
    super(message)
    this.name = 'HookValidationError'
    this.fields = fields
  }
}

/**
 * Thrown while publishing a draft whose required fields are empty.
 * Mapped to 400 Bad Request, with one entry per field, by the API.
 */
export class DraftIncompleteError extends RepositoryError {
  constructor(readonly issues: readonly ValidationDetail[]) {
    super('The draft lacks required fields')
    this.name = 'DraftIncompleteError'
  }
}

/**
 * Thrown by `publishDraft` when the live entry was written after the draft captured its
 * `live_snapshot_at`. Publishing would overwrite that write, so the repository refuses and the
 * caller must discard the draft or re-create it from the current live version.
 * Mapped to 409 Conflict by the API problem-mapper.
 */
export class DraftConflictError extends RepositoryError {
  readonly seedSlug: string
  readonly entryId: string
  readonly snapshotAt: number | null
  readonly liveUpdatedAt: number

  constructor(params: {
    seedSlug: string
    entryId: string
    snapshotAt: number | null
    liveUpdatedAt: number
  }) {
    super(
      `Draft conflict: entry '${params.entryId}' in '${params.seedSlug}' was modified at ` +
        `${params.liveUpdatedAt}, after the draft snapshot ${params.snapshotAt}`,
    )
    this.name = 'DraftConflictError'
    this.seedSlug = params.seedSlug
    this.entryId = params.entryId
    this.snapshotAt = params.snapshotAt
    this.liveUpdatedAt = params.liveUpdatedAt
  }
}

/**
 * Thrown by `update` when the caller supplied `options.ifMatch` and the live row's
 * `updated_at` no longer matches it — another writer committed in between.
 * Mapped to 409 Conflict by the API problem-mapper.
 */
export class EntryConflictError extends RepositoryError {
  readonly seedSlug: string
  readonly entryId: string
  readonly expectedUpdatedAt: number
  readonly actualUpdatedAt: number

  constructor(params: {
    seedSlug: string
    entryId: string
    expectedUpdatedAt: number
    actualUpdatedAt: number
  }) {
    super(
      `Entry conflict: entry '${params.entryId}' in '${params.seedSlug}' was modified at ` +
        `${params.actualUpdatedAt}, expected ${params.expectedUpdatedAt}`,
    )
    this.name = 'EntryConflictError'
    this.seedSlug = params.seedSlug
    this.entryId = params.entryId
    this.expectedUpdatedAt = params.expectedUpdatedAt
    this.actualUpdatedAt = params.actualUpdatedAt
  }
}

/**
 * Thrown by `saveDraft` when a {@link SaveDraftOptions} condition does not hold: another writer
 * saved, published or discarded the draft in between, and blindly merging on top of it would
 * silently drop that writer's fields.
 * Mapped to 409 Conflict by the API problem-mapper.
 */
export class DraftSaveConflictError extends RepositoryError {
  readonly seedSlug: string
  readonly entryId: string
  /** `null`: the caller expected no pending draft. */
  readonly expectedUpdatedAt: number | null
  /** `null`: there is no pending draft. */
  readonly actualUpdatedAt: number | null

  constructor(params: {
    seedSlug: string
    entryId: string
    expectedUpdatedAt: number | null
    actualUpdatedAt: number | null
  }) {
    super(
      `Draft save conflict: draft for entry '${params.entryId}' in '${params.seedSlug}' is at version ` +
        `${params.actualUpdatedAt ?? 'none'}, expected ${params.expectedUpdatedAt ?? 'none'}`,
    )
    this.name = 'DraftSaveConflictError'
    this.seedSlug = params.seedSlug
    this.entryId = params.entryId
    this.expectedUpdatedAt = params.expectedUpdatedAt
    this.actualUpdatedAt = params.actualUpdatedAt
  }
}

export type BulkFieldUpdate =
  | { kind: 'set'; value: unknown }
  | { kind: 'array_replace'; value: string[] }
  | { kind: 'array_add'; value: string[] }
  | { kind: 'array_remove'; value: string[] }

/**
 * Options passed to write operations. Currently carries the acting user
 * (extracted from the JWT) so lifecycle hooks can attribute changes.
 */
export interface RepositoryOptions {
  actor?: { id: string; email?: string }
  /**
   * Optimistic concurrency guard for `update`: the `updated_at` the caller last read.
   * When set, the write only applies if the live row's `updated_at` still matches;
   * otherwise `update` throws {@link EntryConflictError}.
   */
  ifMatch?: number
}

/** Options of `saveDraft`. `ifMatch` is the draft's version: it does not hold when there is no pending draft. */
export interface SaveDraftOptions extends RepositoryOptions {
  /** Writes only when the entry has no pending draft. Takes precedence over `ifMatch`. */
  onlyIfAbsent?: boolean
}

/** A pending draft and the version it was read at. */
export interface VersionedDraft {
  data: Record<string, any>
  /** Strictly increases with every save of the draft. */
  updatedAt: number
}

/** Options for `purge`. */
export interface PurgeOptions extends RepositoryOptions {
  /** The `updated_at` the caller last read; `purge` throws {@link EntryConflictError} when the entry moved past it, restored included. */
  ifMatch?: number
  /**
   * Which rows the purge may erase. Default `'trashed'`: an ordinary purge only ever erases an entry
   * already in the Trash. `'any'` is reserved for ledger reconciliation, which must re-erase a row a
   * database restore resurrected as live.
   */
  trashed?: Exclude<TrashedMode, 'active'>
}

/**
 * Declarative multi-write operation translated into a single `db.batch` call.
 * Used for coordinated writes across one or more seeds when D1's lack of
 * interactive transactions makes a callback-based API impossible.
 *
 * NOTE: document-level lifecycle hooks do NOT run for operations inside a
 * `runBatch` call — they would be non-atomic side-effects.
 */
export type BatchWrite =
  | { kind: 'create'; seed: Seed; id: string; slug: string; status: string; data: Record<string, any> }
  | { kind: 'update'; seed: Seed; id: string; data: Record<string, any>; status?: string }
  | { kind: 'mutateField'; seed: Seed; id: string; fieldName: string; operation: { type: 'increment' | 'decrement'; value: number }; options?: { min?: number; max?: number } }

/** Everything a purge caller needs to finish cleanup outside the database. */
export interface PurgeResult {
  /** The row as it existed immediately before erasure — the source of the R2 media keys. */
  row: Record<string, any>
  /** True when a ledger event was appended. False only when the repository has no ledger configured. */
  ledgerWritten: boolean
}

/** Per-id outcome of a bulk trash operation, mirroring `bulkUpdate`'s shape. */
export interface BulkDeleteResult {
  succeeded: string[]
  /** `references` is set when `bulkPurge` refused an id because other entries still point to it. */
  failed: Array<{ id: string; reason: string; references?: EntryReference[] }>
}

/** Options of `publishDraft`. */
export interface PublishDraftOptions {
  /**
   * The version the caller last read, as {@link ContentRepository.getPublishVersion} returns it. When it is no longer
   * current, `publishDraft` throws {@link DraftSaveConflictError} (a draft is pending) or {@link EntryConflictError}.
   */
  ifMatch?: number
  /**
   * Judges the drafted values the repository read and is about to publish; `null` when the entry itself is the
   * draft. A rejection, usually a {@link DraftIncompleteError}, leaves the draft and the live entry untouched.
   */
  check?: (draft: Record<string, unknown> | null) => Promise<void>
}

/**
 * Interface defining the standard operations for content persistence.
 * This is platform-agnostic and should be implemented for specific databases (e.g., D1).
 */
export interface ContentRepository {
  /**
   * Retrieves a paginated and filtered list of entries.
   */
  findMany(seed: Seed, options: SelectOptions): Promise<{ items: Record<string, any>[], total: number }>

  /**
   * Finds a single entry by its unique ID.
   * Trashed rows are invisible unless `options.trashed` says otherwise.
   * Throws EntryNotFoundError if not found.
   */
  findById(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<Record<string, any>>

  /**
   * Cheap existence probe by id: no row is loaded or decrypted.
   * Same `trashed` visibility as {@link ContentRepository.findById}.
   */
  exists(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<boolean>

  /**
   * Finds a single entry by its unique slug.
   * Throws EntryNotFoundError if not found.
   */
  findBySlug(seed: Seed, slug: string): Promise<Record<string, any>>

  /**
   * Resolves the parent entry ids that reference any of `targetIds` through a MULTI relation
   * branch (junction table). Single-value relations need no lookup — their target id lives in a
   * column on the parent row and is filterable directly.
   *
   * Returns at most `limit` distinct parent ids, in no guaranteed order. Callers that must
   * distinguish "complete" from "truncated" pass `limit = cap + 1` and compare the length.
   *
   * @throws RepositoryError if `branchAlias` is not a `multiple: true` relation branch of `seed`.
   */
  findParentIdsByRelation(
    seed: Seed,
    branchAlias: string,
    targetIds: string[],
    limit: number,
  ): Promise<string[]>

  /**
   * Computes facets (status counts and distinct tags) for a content type.
   */
  getFacets(seed: Seed): Promise<{
    statuses: Record<string, number>
    tagsByColumn: Record<string, string[]>
  }>

  /**
   * Creates a new content entry in the live table.
   * Throws SlugConflictError if the slug is already taken.
   */
  create(seed: Seed, id: string, slug: string, status: string, data: Record<string, any>, options?: RepositoryOptions): Promise<void>

  /**
   * Partially updates an existing entry in the live table.
   * Throws EntryNotFoundError if the ID does not exist.
   * Throws EntryConflictError if `options.ifMatch` is set and no longer matches the live row's `updated_at`.
   */
  update(seed: Seed, id: string, data: Record<string, any>, status?: string, options?: RepositoryOptions): Promise<void>

  /**
   * Atomically increments/decrements a numeric field with optional min/max guards.
   * Bypasses document-level lifecycle hooks — it's a single UPDATE statement,
   * used to prevent race conditions on counters (stock, balances).
   * Throws RepositoryError if `fieldName` is not a numeric branch of `seed`, or
   * if the guard conditions fail / the row does not exist.
   */
  mutateField(
    seed: Seed,
    id: string,
    fieldName: string,
    operation: { type: 'increment' | 'decrement'; value: number },
    options?: { min?: number; max?: number },
  ): Promise<{ newValue: number }>

  /**
   * Atomically applies an axis-value patch AND a kanban_positions upsert in one DB batch (KB-S04e).
   * `patch` is null for same-column reorders (position only).
   *
   * @param ctx.ifMatch Optimistic concurrency guard for the axis-value patch: the `updated_at`
   *   the caller last read. When set and `patch` is non-null, the write only applies if the live
   *   row's `updated_at` still matches; otherwise throws {@link EntryConflictError}. Ignored when
   *   `patch` is null, since a position-only reorder does not read-modify-write column data.
   * @throws EntryConflictError if `ctx.ifMatch` is set, `patch` is non-null, and the live row's
   *   `updated_at` no longer matches it.
   */
  updateWithKanbanPosition(
    seed: Seed,
    id: string,
    patch: Record<string, unknown> | null,
    position: string,
    axisBranchId: string,
    ctx: { actor: string; ifMatch?: number },
  ): Promise<{ success: boolean }>

  /**
   * Executes a list of write operations atomically via a single `db.batch`.
   * Document-level lifecycle hooks do NOT run for operations inside this call.
   */
  runBatch(operations: BatchWrite[]): Promise<void>

  /**
   * Saves or updates a pending draft in the mirror table and returns the version it now has.
   * Throws DraftSaveConflictError, writing nothing, when a condition of `options` does not hold.
   */
  saveDraft(seed: Seed, entryId: string, data: Record<string, any>, options?: SaveDraftOptions): Promise<number>

  /**
   * Retrieves the pending draft for a given entry.
   * Returns null if no draft exists.
   */
  getDraft(seed: Seed, entryId: string): Promise<Record<string, any> | null>

  /**
   * `getDraft` with the version of the row the data came from, for callers that save on top of it.
   * Returns null if no draft exists (or drafts are disallowed for the seed).
   */
  getVersionedDraft(seed: Seed, entryId: string): Promise<VersionedDraft | null>

  /**
   * Atomic promotion of a draft to the live table.
   * Must use a transaction (db.batch) to update live and delete draft.
   * Must call `options.check` with the values it is about to publish, before writing anything.
   * @throws DraftSaveConflictError if the draft was saved, started or discarded since it was read.
   * @throws EntryConflictError if the entry itself is the draft and was written since it was read.
   */
  publishDraft(seed: Seed, entryId: string, options?: PublishDraftOptions): Promise<void>

  /** `updated_at` of an entry, in the Trash or not. Null when it does not exist. */
  getEntryVersion(seed: Seed, id: string): Promise<number | null>

  /**
   * The version `publishDraft` checks: `updated_at` of the pending draft, else of the entry. Starting a draft always
   * changes it. Null when the entry does not exist.
   */
  getPublishVersion(seed: Seed, entryId: string): Promise<number | null>

  /**
   * Discards the pending draft. Never touches the live entry.
   * @returns `false` when the entry has no pending draft.
   */
  deleteDraft(seed: Seed, entryId: string): Promise<boolean>

  /**
   * Checks if a slug is already taken by another entry.
   */
  existsSlug(seed: Seed, slug: string, excludeId?: string): Promise<boolean>

  /**
   * Checks if an entry has a pending draft.
   */
  hasDraft(seed: Seed, entryId: string): Promise<boolean>

  /**
   * Aggregates pending drafts across every draft-enabled seed in a single round-trip.
   * Exists so the unified /drafts view never issues one query per seed.
   * @param seeds The draft-enabled seeds to scan (caller passes seedRegistry.draftEnabled()).
   * @returns Drafts newest-first; empty array when no seeds or no drafts.
   */
  findPendingDrafts(seeds: Seed[]): Promise<DraftSummary[]>

  /**
   * Apply the same field update to many entries. Returns per-id outcome.
   * Caller is responsible for validation; this method assumes the payload is
   * already shape-checked against the seed.
   */
  bulkUpdate(
    seed: Seed,
    ids: string[],
    fields: Record<string, BulkFieldUpdate>,
  ): Promise<{ updated: number; failed: Array<{ id: string; reason: string }> }>

  /**
   * Reversible delete: stamps `deleted_at` and returns the row as it was.
   * Stamps `deleted_at` from the repository's `IClock` and renames the slug with `toTrashedSlug`.
   * Runs `beforeDelete`/`afterDelete`.
   * Leaves junction rows, `_drafts` rows and R2 media untouched — a trashed entry must be
   * restorable whole.
   * @throws EntryNotFoundError if no live row with `id` exists.
   */
  softDelete(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }>

  /**
   * Clears `deleted_at` and restores `fromTrashedSlug(slug)`. When that slug was taken by a live
   * entry in the meantime the UNIQUE constraint rejects the update; the implementation catches it
   * and falls back to `<original>-restored-<id8>` rather than failing the operation (feature brief §4).
   * @returns The restored row, carrying the slug it actually ended up with.
   * @throws EntryNotFoundError if no TRASHED row with `id` exists.
   */
  restore(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }>

  /**
   * Irreversible erasure: runs `beforeDelete`, reads the row, deletes it (junction and
   * `_drafts` rows follow via ON DELETE CASCADE), appends the ledger event, runs `afterDelete`.
   * Only erases a trashed row unless `PurgeOptions.trashed` is `'any'`.
   * R2 media deletion is NOT performed here — the caller owns it (VSA: no external I/O in the
   * repository beyond the ledger port).
   * @throws EntryNotFoundError if no row matching the `PurgeOptions.trashed` mode with `id` exists.
   * @throws EntryConflictError if `options.ifMatch` is set and is not the entry's `updated_at`.
   * @throws EntryReferencedError if the schema would refuse the delete because of rows that point
   * to the entry, trashed ones included.
   */
  purge(seed: Seed, id: string, options?: PurgeOptions): Promise<PurgeResult>

  /** `restore` applied per id. Never partially fails the batch: each id reports its own outcome. */
  bulkRestore(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<BulkDeleteResult>

  /**
   * `purge` applied per id. Returns the purged rows so the caller can collect R2 media keys.
   */
  bulkPurge(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<
    BulkDeleteResult & { rows: Record<string, any>[] }
  >

  /**
   * Pure query, no side effects: ids of trashed entries whose retention window has elapsed
   * (`deleted_at + retentionDays * 86400 <= now`), oldest deletion first, at most `limit`.
   * Entries `purge` would refuse with `EntryReferencedError` are left out, so they use up no limit.
   * `retentionDays` is the EFFECTIVE value (`resolveRetentionDays`); `0` = never purge → [] without querying.
   * `now` is unix seconds supplied by the caller's `IClock`; never read the clock here.
   */
  findExpiredByRetention(seed: Seed, retentionDays: number, now: number, limit: number): Promise<string[]>
}

