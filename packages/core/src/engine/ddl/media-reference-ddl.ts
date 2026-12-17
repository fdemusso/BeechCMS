// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../types.js'
import { tableName } from './ddl.js'

/** One row per (file, entry) while a public field of that live entry references the file. */
export const MEDIA_PUBLIC_REFERENCES_TABLE = 'media_public_references'
/** Entries written since their references were last computed; `seq` grows on every write. */
export const MEDIA_REFERENCE_DIRTY_TABLE = 'media_reference_dirty'
/** Per seed, the publication signature its references were computed with (see `mediaPublicationSignature`). */
export const MEDIA_REFERENCE_SCOPES_TABLE = 'media_reference_scopes'

/** Bumped whenever the shape of the generated triggers changes, so every database reinstalls them. */
export const MEDIA_REFERENCE_TRIGGERS_VERSION = 1

/** Scope of the references held by the entries of a seed. */
export function mediaReferenceScope(slug: string): string {
  return `seed:${slug}`
}

/** The seed slug of a scope built by {@link mediaReferenceScope}, or `null` for any other scope. */
export function seedSlugOfMediaReferenceScope(scope: string): string | null {
  return scope.startsWith('seed:') ? scope.slice('seed:'.length) : null
}

/**
 * Marker row (in the scopes table) written once the triggers of a given schema are installed, so the installer
 * learns "already installed" in the query it already runs.
 */
export function mediaReferenceTriggerSentinel(schemaFingerprint: string): string {
  return `@triggers:v${MEDIA_REFERENCE_TRIGGERS_VERSION}:${schemaFingerprint}`
}

/**
 * The three index tables. Idempotent and emitted by the seed plans as well as by migration 0053, so a database
 * built from `planCreateSeed` alone (CLI, tests) never holds triggers that name a missing table.
 */
export function generateMediaReferenceTables(): string[] {
  return [
    [
      `CREATE TABLE IF NOT EXISTS ${MEDIA_PUBLIC_REFERENCES_TABLE} (`,
      `  object_key TEXT NOT NULL,`,
      `  scope      TEXT NOT NULL,`,
      `  entry_id   TEXT NOT NULL,`,
      `  PRIMARY KEY (scope, entry_id, object_key)`,
      `) WITHOUT ROWID;`,
    ].join('\n'),
    `CREATE INDEX IF NOT EXISTS idx_media_public_references_key ON ${MEDIA_PUBLIC_REFERENCES_TABLE}(object_key);`,
    [
      `CREATE TABLE IF NOT EXISTS ${MEDIA_REFERENCE_DIRTY_TABLE} (`,
      `  scope    TEXT    NOT NULL,`,
      `  entry_id TEXT    NOT NULL,`,
      `  seq      INTEGER NOT NULL,`,
      `  PRIMARY KEY (scope, entry_id)`,
      `) WITHOUT ROWID;`,
    ].join('\n'),
    [
      `CREATE TABLE IF NOT EXISTS ${MEDIA_REFERENCE_SCOPES_TABLE} (`,
      `  scope     TEXT NOT NULL PRIMARY KEY,`,
      `  signature TEXT NOT NULL`,
      `) WITHOUT ROWID;`,
    ].join('\n'),
  ]
}

const EVENTS = ['insert', 'update', 'delete'] as const

/**
 * Triggers that mark an entry of `seed` for a recompute of its public references on every write to the live
 * table: insert, update (soft delete, restore and draft publish included) and delete. Draft mirror tables are
 * left out on purpose: a draft never makes a file public. Marking in the database, not in application code,
 * means no write path can forget it. Idempotent (`IF NOT EXISTS`); call it after the content table exists.
 */
export function generateMediaReferenceTriggers(seed: Seed): string[] {
  const table = tableName(seed)
  const scope = mediaReferenceScope(seed.slug)
  return EVENTS.map((event) => {
    const row = event === 'delete' ? 'OLD' : 'NEW'
    return [
      `CREATE TRIGGER IF NOT EXISTS mref_${table}_${event}`,
      `AFTER ${event.toUpperCase()} ON ${table} BEGIN`,
      `  INSERT INTO ${MEDIA_REFERENCE_DIRTY_TABLE}(scope, entry_id, seq) VALUES ('${scope}', ${row}.id, 1)`,
      `  ON CONFLICT(scope, entry_id) DO UPDATE SET seq = seq + 1;`,
      `END;`,
    ].join('\n')
  })
}
