[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / publicMediaBranches

# Function: publicMediaBranches()

> **publicMediaBranches**(`seed`): [`Branch`](../interfaces/Branch.md)[]

The branches of `seed` whose media URLs an anonymous caller of the public API receives. Empty when the seed is
not publicly readable. A masked branch is left out: its value reaches the public as a mask, never as a URL.

## Parameters

### seed

[`Seed`](../interfaces/Seed.md)

## Returns

[`Branch`](../interfaces/Branch.md)[]
