[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / findConfidentialKeyProblem

# Function: findConfidentialKeyProblem()

> **findConfidentialKeyProblem**(`seed`, `keys`): [`ConfidentialKeyProblem`](../interfaces/ConfidentialKeyProblem.md) \| `null`

Why an import cannot take the column or key names of a file, or null when it can. The prefix is only
accepted on a field the schema protects, and never next to the unprefixed name of the same field.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

### keys

readonly `string`[]

## Returns

[`ConfidentialKeyProblem`](../interfaces/ConfidentialKeyProblem.md) \| `null`
