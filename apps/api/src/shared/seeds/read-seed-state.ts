// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { seedTableNames, type ISchemaMutator, type Seed, type SeedPhysicalState } from '@beechcms/core'

/** Reads what the database holds for `seed`: the input of every DDL plan on a seed that already exists. */
export async function readSeedState(schemaMutator: ISchemaMutator, seed: Seed): Promise<SeedPhysicalState> {
  const tables = new Map<string, Set<string>>()
  const indexes: SeedPhysicalState['indexes'][number][] = []
  for (const table of seedTableNames(seed)) {
    const columns = await schemaMutator.getColumns(table)
    if (!columns) continue
    tables.set(table, columns)
    for (const index of await schemaMutator.getIndexes(table)) indexes.push({ ...index, table })
  }
  return { tables, indexes }
}
