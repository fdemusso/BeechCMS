[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / SeedPhysicalState

# Interface: SeedPhysicalState

What the database really holds for one seed. A definition says what should exist; a schema change that trusts it
breaks on a database that drifted from it. The caller reads the state, the DDL planners only look at it.

## Properties

### foreignTables

> **foreignTables**: `ReadonlySet`&lt;`string`&gt;

Tables that have the name of one of the seed's tables and belong to something else. Never to be touched.

***

### indexes

> **indexes**: readonly [`PhysicalIndex`](PhysicalIndex.md)[]

Indexes created on those tables; the ones SQLite makes for a primary key are left out.

***

### notNullColumns

> **notNullColumns**: `ReadonlySet`&lt;`string`&gt;

Columns of the content table declared `NOT NULL`. Only the system ones are, unless an earlier version made the table.

***

### tables

> **tables**: `ReadonlyMap`&lt;`string`, `ReadonlySet`&lt;`string`&gt;&gt;

Column names of every table of the seed that exists, keyed by table name (see [seedTables](../functions/seedTables.md)),
in the order the database lists them. A table that only shares the name is in `foreignTables` instead.

***

### triggers

> **triggers**: readonly `object`[]

Triggers of the content table, each with its statement as SQLite stores it.
