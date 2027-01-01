[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / ISchemaMutator

# Interface: ISchemaMutator

Executes additive schema DDL against the live database and introspects columns.
 Implemented by D1SchemaMutator in apps/api/src/shared/schema-mutator.d1.ts.
 This is the ONLY sanctioned channel for runtime DDL — handlers never touch env.DB.

## Methods

### dropColumn()

> **dropColumn**(`table`, `column`): `Promise`&lt;`void`&gt;

`ALTER TABLE {table} DROP COLUMN {column}`.

#### Parameters

##### table

`string`

##### column

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### dropTable()

> **dropTable**(`table`): `Promise`&lt;`void`&gt;

`DROP TABLE IF EXISTS {table}`.

#### Parameters

##### table

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### execDdl()

> **execDdl**(`statements`): `Promise`&lt;`void`&gt;

Runs the given DDL statements in order as a single D1 batch.
 No statement may lose data (CREATE … IF NOT EXISTS / ALTER … ADD COLUMN / CREATE INDEX IF NOT EXISTS,
 and the drop, rename or backfill of an object derived from the definition). Throws on the first failing
 statement.

#### Parameters

##### statements

`string`[]

#### Returns

`Promise`&lt;`void`&gt;

***

### execDestructive()

> **execDestructive**(`statements`): `Promise`&lt;`void`&gt;

Runs a multi-statement destructive batch atomically (FTS rebuild,
 type-change column rebuild, full type drop). The caller assembles the
 statements; the impl validates identifiers and runs them as one D1 batch.

#### Parameters

##### statements

`string`[]

#### Returns

`Promise`&lt;`void`&gt;

***

### fetchRows()

> **fetchRows**(`table`, `columns`): `Promise`&lt;`Record`&lt;`string`, `unknown`&gt;[]&gt;

Reads all rows from a table for the specified columns only.
 Used before DROP TABLE to collect R2 keys for media cleanup.
 All identifiers are validated against `^[A-Za-z0-9_]+$`.

#### Parameters

##### table

`string`

##### columns

`string`[]

#### Returns

`Promise`&lt;`Record`&lt;`string`, `unknown`&gt;[]&gt;

***

### findRetypeBlockers()

> **findRetypeBlockers**(`queries`): `Promise`&lt;[`RetypeBlockers`](RetypeBlockers.md)[]&gt;

Runs the read-only queries of a retype pre-check as one batch: for each, the entries that stop it.

#### Parameters

##### queries

[`RetypeBlockerQuery`](RetypeBlockerQuery.md)[]

#### Returns

`Promise`&lt;[`RetypeBlockers`](RetypeBlockers.md)[]&gt;

***

### getColumns()

> **getColumns**(`table`): `Promise`&lt;`Set`&lt;`string`&gt; \| `null`&gt;

Column names currently on a table, or null if the table does not exist.

#### Parameters

##### table

`string`

#### Returns

`Promise`&lt;`Set`&lt;`string`&gt; \| `null`&gt;

***

### getForeignKeys()

> **getForeignKeys**(): `Promise`&lt;[`PhysicalForeignKey`](PhysicalForeignKey.md)[]&gt;

Foreign keys of every content and junction table.

#### Returns

`Promise`&lt;[`PhysicalForeignKey`](PhysicalForeignKey.md)[]&gt;

***

### getIndexes()

> **getIndexes**(`table`): `Promise`&lt;`object`[]&gt;

Indexes created on a table with `CREATE INDEX`, each with the columns it covers in index order.

#### Parameters

##### table

`string`

#### Returns

`Promise`&lt;`object`[]&gt;

***

### getNotNullColumns()

> **getNotNullColumns**(`table`): `Promise`&lt;`Set`&lt;`string`&gt;&gt;

Columns of a table declared `NOT NULL`; empty when the table does not exist.

#### Parameters

##### table

`string`

#### Returns

`Promise`&lt;`Set`&lt;`string`&gt;&gt;

***

### getTriggers()

> **getTriggers**(`table`): `Promise`&lt;`object`[]&gt;

Triggers of a table, with the statement that created each one.

#### Parameters

##### table

`string`

#### Returns

`Promise`&lt;`object`[]&gt;

***

### renameColumn()

> **renameColumn**(`table`, `from`, `to`): `Promise`&lt;`void`&gt;

`ALTER TABLE {table} RENAME COLUMN {from} TO {to}`.

#### Parameters

##### table

`string`

##### from

`string`

##### to

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### sumCounts()

> **sumCounts**(`statements`): `Promise`&lt;`number`&gt;

Runs read-only `SELECT COUNT(*) AS count` statements as one batch and returns the summed count.
 Used to pre-check stored data before a constraint is built over it.

#### Parameters

##### statements

`string`[]

#### Returns

`Promise`&lt;`number`&gt;
