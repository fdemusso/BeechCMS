// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { planCreateSeed, GLOBAL_SCOPE, SUPER_ADMIN_ROLE_NAME, type Seed } from '@beechcms/core'
import type { TestHarness } from '../harness'
import { CANONICAL_SEEDS } from './canonical.seeds'
import { CANONICAL_ENTRIES, CANONICAL_USERS, UUID_V4_PATTERN, type CanonicalEntry, type CanonicalUser } from './canonical.data'

const UPSERT_SEED_SQL = `
  INSERT INTO seeds (slug, definition, status, source, created_at, updated_at)
  VALUES (?, ?, 'active', 'code', ?, ?)
  ON CONFLICT(slug) DO UPDATE SET
    definition = excluded.definition,
    status     = 'active',
    updated_at = excluded.updated_at
`

/** Runs `sql` on `table`, doing nothing when the seed never had that table. */
async function runIfTableExists(db: D1Database, table: string, sql: string): Promise<void> {
  try {
    await db.prepare(sql).run()
  } catch (error) {
    // Only this table may be missing. One that a foreign key or a trigger names is reported under
    // another name, and is a failure like any other.
    if (!new RegExp(`no such table: ${table}\\b`).test(String(error))) throw error
  }
}

/**
 * Removes the links a `RESTRICT` rule would hold against any deletion order: a multi-relation to its
 * own seed, and an optional relation closing a loop (a tree of folders is the common case).
 */
async function unlinkRestrictedCycles(db: D1Database, seeds: readonly Seed[]): Promise<void> {
  const slugs = new Set(seeds.map((seed) => seed.slug))

  for (const seed of seeds) {
    for (const branch of seed.branches) {
      if (branch.type !== 'relation' || branch.onDelete !== 'RESTRICT' || !branch.targetSeed || !slugs.has(branch.targetSeed)) continue

      if (branch.multiple) {
        const junction = `rel_${seed.slug}_${branch.alias}`
        await runIfTableExists(db, junction, `DELETE FROM ${junction}`)
      } else if (!branch.requiredOnCreate) {
        const table = `content_${seed.slug}`
        await runIfTableExists(db, table, `UPDATE ${table} SET ${branch.alias} = NULL`)
      }
    }
  }
}

/**
 * Clears content rows left behind by a prior test. `@cloudflare/vitest-plugin`'s
 * pool architecture (checked on 1.10.2) isolates D1 storage per test *file*, not per test — with no
 * config knob to change that — so two tests that both seed the same canonical slug in the
 * same file collide on `content_{slug}.slug`'s UNIQUE constraint. Physical table names
 * (`content_{slug}`, `content_{slug}_drafts`) are the documented convention (see
 * `_config/database_workflow.md`), not a hand-invented schema detail.
 *
 * A table that another one still references is retried once that one is empty, so the order of
 * `seeds` does not matter.
 *
 * @throws {Error} When rows cannot be deleted, as when a seed outside `seeds` references them.
 */
export async function resetContentTables(db: D1Database, seeds: readonly Seed[]): Promise<void> {
  await unlinkRestrictedCycles(db, seeds)
  let pending = seeds.flatMap((seed) => [`content_${seed.slug}_drafts`, `content_${seed.slug}`])

  while (pending.length > 0) {
    const blocked: string[] = []
    let failure: unknown

    for (const table of pending) {
      try {
        await runIfTableExists(db, table, `DELETE FROM ${table}`)
      } catch (error) {
        blocked.push(table)
        failure = error
      }
    }

    if (blocked.length === pending.length) {
      throw new Error(`resetContentTables: cannot clear ${blocked.join(', ')}: ${String(failure)}`, { cause: failure })
    }
    pending = blocked
  }
}

/**
 * Clears dashboard view instances. D1 is isolated per test *file* (see resetContentTables), and
 * GET /api/content/:slug/views bootstraps rows on first read, so a prior test's rows would
 * otherwise change what the next test's first read returns.
 */
export async function resetSeedViews(db: D1Database): Promise<void> {
  try {
    await db.prepare('DELETE FROM seed_views').run()
  } catch {
    // Database migrated before 0033 (no seed_views table) — nothing to clear.
  }
}

/** Clears entry templates; D1 is isolated per test file, not per test. */
export async function resetEntryTemplates(db: D1Database): Promise<void> {
  try {
    await db.prepare('DELETE FROM entry_templates').run()
  } catch {
    // Database migrated before 0051 (no entry_templates table): nothing to clear.
  }
}

/**
 * Registers seeds in the `seeds` table (so seedRegistryMiddleware hydrates them from D1)
 * and materializes their physical storage via the engine's DDL planner.
 */
export async function provisionSeeds(
  db: D1Database,
  seeds: readonly Seed[] = CANONICAL_SEEDS,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<void> {
  for (const seed of seeds) {
    for (const statement of planCreateSeed(seed)) {
      await db.exec(statement.replace(/\n/g, ' '))
    }
    await db.prepare(UPSERT_SEED_SQL)
      .bind(seed.slug, JSON.stringify(seed), nowSeconds, nowSeconds)
      .run()
  }
}

/**
 * Inserts canonical users and grants SuperAdmin at global scope. Mirrors
 * `apps/api/test/helpers/seed-fixtures.ts`: role ids are minted per-database by
 * 0000_v040_base.sql, so they are resolved by name, never hardcoded.
 */
export async function seedUsers(
  db: D1Database,
  users: readonly CanonicalUser[] = Object.values(CANONICAL_USERS),
): Promise<void> {
  for (const user of users) {
    await db.prepare(
      'INSERT OR IGNORE INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)',
    ).bind(user.id, user.email, user.passwordHash, user.name).run()

    if (!user.grantSuperAdmin) continue

    await db.prepare(
      `INSERT OR IGNORE INTO user_role_assignments (id, user_id, role_id, scope)
       SELECT ?, ?, r.id, ? FROM roles r WHERE r.name = ?`,
    ).bind(`ura_${user.id}`, user.id, GLOBAL_SCOPE, SUPER_ADMIN_ROLE_NAME).run()
  }
}

export interface SeededCanonicalEntry extends CanonicalEntry {
  readonly id: string
}

/**
 * Inserts canonical entries through the real `POST /api/content/:slug` route (as
 * the admin client), so the Botanical Engine's `apiToDb` path is exercised on the
 * way in. Entry ids are never client-supplied — production mints them server-side —
 * so each minted id is verified against {@link UUID_V4_PATTERN} here.
 */
export async function seedCanonicalEntries(
  harness: TestHarness,
  entries: readonly CanonicalEntry[] = CANONICAL_ENTRIES,
): Promise<SeededCanonicalEntry[]> {
  const admin = await harness.asUser('admin')
  const seeded: SeededCanonicalEntry[] = []

  for (const entry of entries) {
    const response = await admin.post(`/api/content/${entry.seedSlug}`, entry.data)
    if (response.status !== 201) {
      throw new Error(`seedCanonicalEntries: POST /api/content/${entry.seedSlug} returned ${response.status}`)
    }
    const { id } = await response.json<{ id: string }>()
    if (!UUID_V4_PATTERN.test(id)) {
      throw new Error(`seedCanonicalEntries: minted id "${id}" is not UUIDv4`)
    }
    seeded.push({ ...entry, id })
  }

  return seeded
}

let customRoleCounter = 0

/**
 * Creates a non-system role holding exactly `permissions` and assigns it to `userId` at `scope`.
 * Returns the role id. Custom roles outlive a test, so a suite deletes `roles WHERE is_system = 0` in beforeEach.
 */
export async function grantCustomRole(
  db: D1Database,
  userId: string,
  permissions: readonly string[],
  scope = '*',
): Promise<string> {
  customRoleCounter += 1
  const roleId = `custom-role-${customRoleCounter}`
  await db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(roleId, `Custom role ${customRoleCounter}`).run()
  for (const permission of permissions) {
    await db.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind(roleId, permission).run()
  }
  await db
    .prepare('INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES (?, ?, ?, ?)')
    .bind(`custom-ura-${customRoleCounter}`, userId, roleId, scope)
    .run()
  return roleId
}
