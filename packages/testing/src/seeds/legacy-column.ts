// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Gives a column the definition an earlier version created it with, keeping its values.
 *
 * Every trigger of the table and every index of the column goes with it: save the seed afterwards to get them back.
 * @param definition What follows the column name, such as `TEXT NOT NULL DEFAULT ''`.
 */
export async function installLegacyColumn(db: D1Database, table: string, column: string, definition: string): Promise<void> {
  const { results } = await db.prepare(
    `SELECT type, name FROM sqlite_master WHERE tbl_name = ? AND sql IS NOT NULL
      AND (type = 'trigger' OR (type = 'index' AND name IN (
        SELECT list.name FROM pragma_index_list(?) AS list, pragma_index_info(list.name) AS info WHERE info.name = ?)))`,
  ).bind(table, table, column).all<{ type: string; name: string }>()

  await db.batch([
    ...results.map(({ type, name }) => `DROP ${type} "${name}"`),
    `ALTER TABLE ${table} RENAME COLUMN ${column} TO replaced_column`,
    `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`,
    `UPDATE ${table} SET ${column} = replaced_column WHERE replaced_column IS NOT NULL`,
    `ALTER TABLE ${table} DROP COLUMN replaced_column`,
  ].map(sql => db.prepare(sql)))
}
