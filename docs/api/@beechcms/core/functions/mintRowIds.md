[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / mintRowIds

# Function: mintRowIds()

> **mintRowIds**(`rows`, `idGenerator`): `unknown`[]

`rows` with a generated `_id` on every object row that has none.

## Parameters

### rows

readonly `unknown`[]

The validated rows; not mutated.

### idGenerator

[`IIdGenerator`](../interfaces/IIdGenerator.md)

Source of the new ids.

## Returns

`unknown`[]

The rows, with non-object elements passed through unchanged.
