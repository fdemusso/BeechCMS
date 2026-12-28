[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / typeCsvRecord

# Function: typeCsvRecord()

> **typeCsvRecord**(`seed`, `record`): [`TransferRecord`](../type-aliases/TransferRecord.md)

Gives the cells of a CSV record the type of their branch. A CSV cell is always text, and the
validator takes a number or a boolean only as such. A cell that is neither stays as written, for
the validator to refuse.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### record

[`TransferRecord`](../type-aliases/TransferRecord.md)

## Returns

[`TransferRecord`](../type-aliases/TransferRecord.md)
