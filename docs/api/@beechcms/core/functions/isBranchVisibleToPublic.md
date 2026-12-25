[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / isBranchVisibleToPublic

# Function: isBranchVisibleToPublic()

> **isBranchVisibleToPublic**(`branch`): `boolean`

True when a public (anonymous) caller receives the branch's value, in clear or masked. The single rule behind
[filterEntryForActor](filterEntryForActor.md) for a public actor and behind which stored files are public (`media-access.ts`).

## Parameters

### branch

[`Branch`](../interfaces/Branch.md)

## Returns

`boolean`
