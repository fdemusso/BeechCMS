// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MIGRATIONS_DIR = join(import.meta.dirname, '../../../../migrations')
const MIGRATION = '0060_manage_automations_permission.sql'

describe('0060_manage_automations_permission', () => {
  it('grants the permission only to roles with every content permission, and keeps the access of existing automations', () => {
    const db = new DatabaseSync(':memory:')
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => /^\d{4}_.+\.sql$/.test(file) && file < MIGRATION).sort()
    for (const file of files) db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'))
    db.exec(`
      INSERT INTO roles (id, name) VALUES ('full', 'Full editor'), ('partial', 'Partial editor');
      INSERT INTO role_permissions (role_id, permission) VALUES
        ('full', 'content:read'), ('full', 'content:create'), ('full', 'content:update'), ('full', 'content:delete'),
        ('partial', 'content:read'), ('partial', 'content:update');
      INSERT INTO automations (id, seed_slug, name, enabled, triggers, actions, created_at, updated_at)
      VALUES ('old', 'posts', 'old', 1, '[]', '[]', 0, 0);
    `)

    db.exec(readFileSync(join(MIGRATIONS_DIR, MIGRATION), 'utf8'))

    const holders = db.prepare(`SELECT r.name FROM role_permissions p JOIN roles r ON r.id = p.role_id
      WHERE p.permission = 'manage_automations' ORDER BY r.name`).all().map((row) => row.name)
    expect(holders).toEqual(['Full editor', 'SuperAdmin'])
    expect(db.prepare("SELECT concealed_access FROM automations WHERE id = 'old'").get()?.concealed_access).toBe(1)
    db.close()
  })
})
