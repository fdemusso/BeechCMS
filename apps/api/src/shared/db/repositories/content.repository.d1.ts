// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  SystemClock,
  UnconfiguredPrivacyService,
  type BatchWrite,
  type BeechHooks,
  type BulkDeleteResult,
  type BulkFieldUpdate,
  type ContentRepository,
  type DraftSummary,
  type IClock,
  type IDeletionLedger,
  type IPrivacyService,
  type IQueueService,
  type PublishDraftOptions,
  type PurgeOptions,
  type PurgeResult,
  type RepositoryOptions,
  type SaveDraftOptions,
  type Seed,
  type SelectOptions,
  type TrashedMode,
  type VersionedDraft,
} from '@beechcms/core'
import { ContentDrafts } from './content/content-drafts.d1'
import type { ContentLifecycle } from './content/content-lifecycle'
import { ContentReads } from './content/content-reads.d1'
import { ContentTrash } from './content/content-trash.d1'
import { ContentWrites } from './content/content-writes.d1'
import { DraftPublisher } from './content/draft-publisher.d1'
import { EntryCodec } from './content/entry-codec'
import { EntryStatements } from './content/entry-statements.d1'

/**
 * D1 (Cloudflare SQLite) implementation of {@link ContentRepository}.
 *
 * Persists each seed's entries in a dedicated `content_{slug}` table, with multi-relation
 * branches stored in separate junction tables (`rel_{slug}_{alias}`) rather than as columns,
 * since D1/SQLite has no native array column type. Draft data mirrors this shape in
 * `content_{slug}_drafts` and `rel_{slug}_{alias}_drafts` tables.
 *
 * Lifecycle hooks ({@link BeechHooks}) fire around create/update/delete: `before*` hooks run
 * before the write and may transform the payload or abort by throwing; `after*` hooks run
 * once the write has already committed and therefore cannot roll back the mutation.
 *
 * This class only wires the parts in `./content/` and delegates to them. Each part documents its methods:
 * {@link ContentReads}, {@link ContentWrites}, {@link ContentTrash}, {@link ContentDrafts}, {@link DraftPublisher}.
 */
export class D1ContentRepository implements ContentRepository {
  private readonly reads: ContentReads
  private readonly writes: ContentWrites
  private readonly trash: ContentTrash
  private readonly drafts: ContentDrafts
  private readonly publisher: DraftPublisher

  constructor(
    database: D1Database,
    hooks?: BeechHooks,
    privacyService: IPrivacyService = new UnconfiguredPrivacyService(),
    private queue?: IQueueService,
    deletionLedger?: IDeletionLedger,
    clock: IClock = SystemClock,
  ) {
    const lifecycle: ContentLifecycle = {
      hooks,
      // Read at call time: `setQueue` may replace the queue after construction.
      contextFor: (seed, actor) => ({ seed, repository: this, actor, db: database, queue: this.queue }),
    }
    const codec = new EntryCodec(privacyService)
    const statements = new EntryStatements(database, codec, clock)
    this.reads = new ContentReads(database, codec)
    this.writes = new ContentWrites(database, this.reads, statements, lifecycle, clock)
    this.trash = new ContentTrash(database, codec, this.reads, lifecycle, clock, deletionLedger)
    this.drafts = new ContentDrafts(database, codec, this.reads, statements, clock)
    this.publisher = new DraftPublisher(database, this.reads, this.drafts, statements, clock)
  }

  setQueue(queue: IQueueService): void {
    this.queue = queue
  }

  // ── Reads ───────────────────────────────────────────────────────────────────

  findMany(seed: Seed, options: SelectOptions): Promise<{ items: Record<string, any>[]; total: number }> {
    return this.reads.findMany(seed, options)
  }

  findById(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<Record<string, any>> {
    return this.reads.findById(seed, id, options)
  }

  exists(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<boolean> {
    return this.reads.exists(seed, id, options)
  }

  findBySlug(seed: Seed, slug: string): Promise<Record<string, any>> {
    return this.reads.findBySlug(seed, slug)
  }

  findParentIdsByRelation(seed: Seed, branchAlias: string, targetIds: string[], limit: number): Promise<string[]> {
    return this.reads.findParentIdsByRelation(seed, branchAlias, targetIds, limit)
  }

  getFacets(seed: Seed): Promise<{ statuses: Record<string, number>; tagsByColumn: Record<string, string[]> }> {
    return this.reads.getFacets(seed)
  }

  existsSlug(seed: Seed, slug: string, excludeId?: string): Promise<boolean> {
    return this.reads.existsSlug(seed, slug, excludeId)
  }

  getEntryVersion(seed: Seed, id: string): Promise<number | null> {
    return this.reads.getEntryVersion(seed, id)
  }

  // ── Writes ──────────────────────────────────────────────────────────────────

  create(
    seed: Seed,
    id: string,
    slug: string,
    status: string,
    data: Record<string, any>,
    options?: RepositoryOptions,
  ): Promise<void> {
    return this.writes.create(seed, id, slug, status, data, options)
  }

  update(
    seed: Seed,
    id: string,
    data: Record<string, any>,
    status?: string,
    options?: RepositoryOptions,
  ): Promise<void> {
    return this.writes.update(seed, id, data, status, options)
  }

  bulkUpdate(
    seed: Seed,
    ids: string[],
    fields: Record<string, BulkFieldUpdate>,
  ): Promise<{ updated: number; failed: Array<{ id: string; reason: string }> }> {
    return this.writes.bulkUpdate(seed, ids, fields)
  }

  mutateField(
    seed: Seed,
    id: string,
    fieldName: string,
    operation: { type: 'increment' | 'decrement'; value: number },
    options?: { min?: number; max?: number },
  ): Promise<{ newValue: number }> {
    return this.writes.mutateField(seed, id, fieldName, operation, options)
  }

  runBatch(operations: BatchWrite[]): Promise<void> {
    return this.writes.runBatch(operations)
  }

  updateWithKanbanPosition(
    seed: Seed,
    id: string,
    patch: Record<string, unknown> | null,
    position: string,
    axisBranchId: string,
    ctx: { actor: string; ifMatch?: number },
  ): Promise<{ success: boolean }> {
    return this.writes.updateWithKanbanPosition(seed, id, patch, position, axisBranchId, ctx)
  }

  // ── Trash ───────────────────────────────────────────────────────────────────

  softDelete(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }> {
    return this.trash.softDelete(seed, id, options)
  }

  restore(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }> {
    return this.trash.restore(seed, id, options)
  }

  purge(seed: Seed, id: string, options?: PurgeOptions): Promise<PurgeResult> {
    return this.trash.purge(seed, id, options)
  }

  bulkRestore(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<BulkDeleteResult> {
    return this.trash.bulkRestore(seed, ids, options)
  }

  bulkPurge(
    seed: Seed,
    ids: string[],
    options?: RepositoryOptions,
  ): Promise<BulkDeleteResult & { rows: Record<string, any>[] }> {
    return this.trash.bulkPurge(seed, ids, options)
  }

  findExpiredByRetention(seed: Seed, retentionDays: number, now: number, limit: number): Promise<string[]> {
    return this.trash.findExpiredByRetention(seed, retentionDays, now, limit)
  }

  // ── Drafts ──────────────────────────────────────────────────────────────────

  saveDraft(seed: Seed, entryId: string, data: Record<string, any>, options?: SaveDraftOptions): Promise<number> {
    return this.drafts.saveDraft(seed, entryId, data, options)
  }

  getDraft(seed: Seed, entryId: string): Promise<Record<string, any> | null> {
    return this.drafts.getDraft(seed, entryId)
  }

  getVersionedDraft(seed: Seed, entryId: string): Promise<VersionedDraft | null> {
    return this.drafts.getVersionedDraft(seed, entryId)
  }

  getPublishVersion(seed: Seed, entryId: string): Promise<number | null> {
    return this.drafts.getPublishVersion(seed, entryId)
  }

  hasDraft(seed: Seed, entryId: string): Promise<boolean> {
    return this.drafts.hasDraft(seed, entryId)
  }

  deleteDraft(seed: Seed, entryId: string): Promise<boolean> {
    return this.drafts.deleteDraft(seed, entryId)
  }

  findPendingDrafts(seeds: Seed[]): Promise<DraftSummary[]> {
    return this.drafts.findPendingDrafts(seeds)
  }

  publishDraft(seed: Seed, entryId: string, options?: PublishDraftOptions): Promise<void> {
    return this.publisher.publishDraft(seed, entryId, options)
  }
}
