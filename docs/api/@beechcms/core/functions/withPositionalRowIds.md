[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / withPositionalRowIds

# Function: withPositionalRowIds()

> **withPositionalRowIds**(`rows`): `unknown`[]

`rows` with an `_id` on every object row. A row stored without one gets an id derived from its position,
so the same stored content always reads the same ids.

## Parameters

### rows

readonly `unknown`[]

The stored rows; not mutated.

## Returns

`unknown`[]

The rows, with non-object elements passed through unchanged.
