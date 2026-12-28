[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / slugSourceBranches

# Function: slugSourceBranches()

> **slugSourceBranches**(`seed`): [`Branch`](../interfaces/Branch.md)[]

The branches whose value may name an entry's slug, best first: the display name, then `title`, then `name`.
A slug is stored in clear and returned with every response, so only a public, fully visible branch qualifies.

## Parameters

### seed

`SlugSeed`

## Returns

[`Branch`](../interfaces/Branch.md)[]
