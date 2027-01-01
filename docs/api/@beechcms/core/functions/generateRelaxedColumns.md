[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateRelaxedColumns

# Function: generateRelaxedColumns()

> **generateRelaxedColumns**(`seed`, `state`, `previous?`): `object`

Frees the columns an earlier version created `NOT NULL` once their field is not required, or not defined, any
more: a create that leaves the value out would fail. Every stored value is copied as it is.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

The seed definition being applied.

### state

[`SeedPhysicalState`](../interfaces/SeedPhysicalState.md)

What the database holds for the seed.

### previous?

[`Seed`](../interfaces/Seed.md) \| `null`

The stored definition, which still tells the type of a field being removed.

## Returns

`object`

The statements, and whether they removed the full-text table. The indexes have to be created again.

### droppedFts

> **droppedFts**: `boolean`

### statements

> **statements**: `string`[]
