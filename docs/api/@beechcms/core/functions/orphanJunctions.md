[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / orphanJunctions

# Function: orphanJunctions()

> **orphanJunctions**(`slug`, `definedAliases`, `keys`): `Map`&lt;`string`, `string`[]&gt;

Junction tables of `slug` whose field is not in the definition, keyed by field alias.

## Parameters

### slug

`string`

The seed that owns the junctions.

### definedAliases

`ReadonlySet`&lt;`string`&gt;

Aliases of the seed's multi-relation fields.

### keys

readonly [`PhysicalForeignKey`](../interfaces/PhysicalForeignKey.md)[]

Foreign keys of the database.

## Returns

`Map`&lt;`string`, `string`[]&gt;
