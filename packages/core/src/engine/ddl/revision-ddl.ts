// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../types.js'
import { isMultiRelation, junctionTableName, tableName } from './ddl.js'

/** One row per scope; `revision` only ever grows, so a recreated seed can never reuse an old cache key. */
export const CONTENT_REVISION_TABLE = 'content_revisions'

/**
 * The revisions table. Idempotent and emitted by the seed plans as well as by migration 0050, so a database
 * built from `planCreateSeed` alone (CLI, tests) never holds triggers that name a missing table.
 */
export function generateRevisionTable(): string {
  return [
    `CREATE TABLE IF NOT EXISTS ${CONTENT_REVISION_TABLE} (`,
    `  scope    TEXT    NOT NULL PRIMARY KEY,`,
    `  revision INTEGER NOT NULL`,
    `) WITHOUT ROWID;`,
  ].join('\n')
}

/** Scope of the site settings (the language configuration changes a localized response). */
export const SITE_SETTINGS_SCOPE = 'site-settings'

/** Bumped whenever the shape of the generated triggers changes, so every database reinstalls them. */
export const REVISION_TRIGGERS_VERSION = 1

const EVENTS = ['insert', 'update', 'delete'] as const
type RevisionEvent = (typeof EVENTS)[number]

/** Scope that a write to `content_{slug}` (or to one of its junction tables) bumps. */
export function seedRevisionScope(slug: string): string {
  return `seed:${slug}`
}

/**
 * Marker row written once the triggers of a given schema are installed. It lives in the same table
 * as the revisions, so the reader learns "triggers installed" in the query it already runs.
 */
export function revisionTriggerSentinelScope(schemaFingerprint: string): string {
  return `@triggers:v${REVISION_TRIGGERS_VERSION}:${schemaFingerprint}`
}

/** The statement every revision trigger runs: create the scope's row at 1 or add 1 to it. */
export function generateRevisionBump(scope: string): string {
  return `INSERT INTO ${CONTENT_REVISION_TABLE}(scope, revision) VALUES ('${scope}', 1) ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;`
}

function triggerName(table: string, event: RevisionEvent): string {
  return `rev_${table}_${event}`
}

function triggersOn(table: string, scope: string): string[] {
  const bump = generateRevisionBump(scope)
  return EVENTS.map((event) =>
    [
      `CREATE TRIGGER IF NOT EXISTS ${triggerName(table, event)}`,
      `AFTER ${event.toUpperCase()} ON ${table} BEGIN`,
      `  ${bump}`,
      `END;`,
    ].join('\n'),
  )
}

function multiRelationTables(seed: Seed): string[] {
  return seed.branches
    .filter(isMultiRelation)
    .map((branch) => junctionTableName(seed.slug, branch.alias))
}

/**
 * Triggers that bump the seed's revision on every write that can change a public read: the content
 * table (insert, update — soft delete, restore, draft publish and counters included — and delete) and
 * each multi-relation junction table, whose rows belong to the parent seed. Draft mirror tables are
 * left out on purpose: a draft never reaches a public read.
 *
 * Idempotent (`IF NOT EXISTS`). Call it after the tables it names exist.
 */
export function generateRevisionTriggers(seed: Seed): string[] {
  const scope = seedRevisionScope(seed.slug)
  return [tableName(seed), ...multiRelationTables(seed)].flatMap((table) => triggersOn(table, scope))
}

function triggerDropsOn(table: string): string[] {
  return EVENTS.map((event) => `DROP TRIGGER IF EXISTS ${triggerName(table, event)};`)
}

/** `DROP TRIGGER` for the revision triggers of one junction table. */
export function generateJunctionRevisionTriggerDrops(junctionTable: string): string[] {
  return triggerDropsOn(junctionTable)
}

/** `DROP TRIGGER` for everything {@link generateRevisionTriggers} creates. */
export function generateRevisionTriggerDrops(seed: Seed): string[] {
  return [tableName(seed), ...multiRelationTables(seed)].flatMap(triggerDropsOn)
}
