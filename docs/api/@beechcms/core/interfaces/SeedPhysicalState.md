[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / SeedPhysicalState

# Interface: SeedPhysicalState

What the database really holds for one seed. A definition says what should exist; a schema change that trusts it
breaks on a database that drifted from it. The caller reads the state, the DDL planners only look at it.

## Properties

### indexes

> **indexes**: readonly [`PhysicalIndex`](PhysicalIndex.md)[]

Indexes created on those tables; the ones SQLite makes for a primary key are left out.

***

### tables

> **tables**: `ReadonlyMap`&lt;`string`, `ReadonlySet`&lt;`string`&gt;&gt;

Column names of every table of the seed that exists, keyed by table name (see [seedTableNames](../functions/seedTableNames.md)),
in the order the database lists them.
