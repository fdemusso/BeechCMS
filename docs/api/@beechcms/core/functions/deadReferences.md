[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / deadReferences

# Function: deadReferences()

> **deadReferences**(`keys`, `seeds`): [`PhysicalForeignKey`](../interfaces/PhysicalForeignKey.md)[]

Foreign keys that point at a content table which no longer exists. Every write to their table fails with
`no such table`. Nothing of value is behind them: dropping the parent or target table already deleted the
junction rows (or set the columns to NULL) through the key's `ON DELETE` rule.

Keys of a field that a definition in `seeds` still declares are left alone, so a table never loses a column
its definition names.

## Parameters

### keys

readonly [`PhysicalForeignKey`](../interfaces/PhysicalForeignKey.md)[]

### seeds

readonly [`Seed`](../interfaces/Seed.md)[]

## Returns

[`PhysicalForeignKey`](../interfaces/PhysicalForeignKey.md)[]
