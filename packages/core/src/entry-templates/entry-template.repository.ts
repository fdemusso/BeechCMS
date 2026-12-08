// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { EntryTemplateRecord, StoredEntryTemplateValues } from './entry-template.js'

export interface NewEntryTemplate {
  seedSlug: string
  name: string
  /** Already sealed and keyed by br_XX. */
  values: StoredEntryTemplateValues
}

export interface EntryTemplatePatch {
  /** undefined → keep. */
  name?: string
  /** undefined → keep; otherwise replaces the whole blob. */
  values?: StoredEntryTemplateValues
}

export type EntryTemplateWriteResult =
  | { ok: true; record: EntryTemplateRecord }
  | { ok: false; reason: 'name-taken' | 'limit-reached' | 'not-found' }

/**
 * Persistence for shared, per-seed entry templates (`entry_templates`). Every write is one statement, so each
 * method is atomic. Implementations own id minting and timestamps (IIdGenerator / IClock injected).
 */
export interface IEntryTemplateRepository {
  /** Creation order (created_at, then insertion order). */
  listBySeed(seedSlug: string): Promise<EntryTemplateRecord[]>
  get(seedSlug: string, id: string): Promise<EntryTemplateRecord | null>
  /** 'limit-reached' at MAX_ENTRY_TEMPLATES_PER_SEED; 'name-taken' on a case-insensitive name clash in the seed. */
  create(input: NewEntryTemplate, updatedBy: string): Promise<EntryTemplateWriteResult>
  /** 'not-found' when (seedSlug, id) does not exist; 'name-taken' on a rename clash. */
  update(seedSlug: string, id: string, patch: EntryTemplatePatch, updatedBy: string): Promise<EntryTemplateWriteResult>
  /** true when a row was deleted. Hard delete (brief rule 13). */
  remove(seedSlug: string, id: string): Promise<boolean>
  /**
   * The stored values of every template of every seed, including seeds that are soft-deleted (their templates are
   * restorable with them). Used by media reference checks; order is unspecified.
   */
  listAllStoredValues(): Promise<StoredEntryTemplateValues[]>
}
