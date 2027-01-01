[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / planExtendSeed

# Function: planExtendSeed()

> **planExtendSeed**(`seed`, `state`, `previous?`): [`ExtendPlan`](../interfaces/ExtendPlan.md)

Additive extension: given what the database holds for an existing content_\{slug\}
([SeedPhysicalState](../interfaces/SeedPhysicalState.md), read by the caller), return ONLY the statements
needed to add new branches — ADD COLUMN + indexes, plus junction tables for
new multi-relation branches. Never loses a value: a column is replaced only to lift a `NOT NULL` that an earlier
version gave it ([generateRelaxedColumns](generateRelaxedColumns.md)).

Write rules are replaced as a whole, so they follow a field that becomes required, optional or protected.

FTS: SQLite cannot ALTER an fts5 table's columns. When the indexed columns are not the searchable branches
any more (a field was added, made private, or had search turned off), or the triggers are not the ones this
version makes, ftsRebuildNeeded=true signals the caller to run [planFtsRebuild](planFtsRebuild.md) — no DROP is emitted here.

Unique indexes: pass `previous` (the stored definition) to drop the index of a branch that stopped being
unique. Dropping an index removes a constraint, never data.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

### previous?

[`Seed`](../interfaces/Seed.md) \| `null`

## Returns

[`ExtendPlan`](../interfaces/ExtendPlan.md)
