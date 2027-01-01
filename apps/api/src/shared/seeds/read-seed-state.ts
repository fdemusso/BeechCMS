// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { seedTables, sortSeedTables, tableName, type ISchemaMutator, type Seed, type SeedPhysicalState } from '@beechcms/core'

/** The tables of `seed` that exist, apart from those that only share a name with them. */
export async function readSeedTables(
  reader: { getColumns(table: string): Promise<ReadonlySet<string> | null> },
  seed: Seed,
): Promise<Pick<SeedPhysicalState, 'tables' | 'foreignTables'>> {
  const columnsOf = new Map<string, ReadonlySet<string>>()
  for (const { name } of seedTables(seed)) {
    const columns = await reader.getColumns(name)
    if (columns) columnsOf.set(name, columns)
  }
  return sortSeedTables(seed, columnsOf)
}

/** Reads what the database holds for `seed`: the input of every DDL plan on a seed that already exists. */
export async function readSeedState(schemaMutator: Pick<ISchemaMutator, 'getColumns' | 'getIndexes' | 'getNotNullColumns' | 'getTriggers'>, seed: Seed): Promise<SeedPhysicalState> {
  const { tables, foreignTables } = await readSeedTables(schemaMutator, seed)
  const indexes: SeedPhysicalState['indexes'][number][] = []
  for (const table of tables.keys()) {
    for (const index of await schemaMutator.getIndexes(table)) indexes.push({ ...index, table })
  }
  return {
    tables,
    foreignTables,
    indexes,
    notNullColumns: await schemaMutator.getNotNullColumns(tableName(seed)),
    triggers: await schemaMutator.getTriggers(tableName(seed)),
  }
}
