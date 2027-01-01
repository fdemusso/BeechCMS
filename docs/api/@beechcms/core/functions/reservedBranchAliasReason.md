[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / reservedBranchAliasReason

# Function: reservedBranchAliasReason()

> **reservedBranchAliasReason**(`alias`): `string` \| `null`

Reason a branch alias is reserved, or `null` when free to use.
Single source for seed validation and the branch rename route. Names that are taken only in some seeds are
[branchColumnConflict](branchColumnConflict.md)'s job. SQLite ignores the case of a column name, and so does this check.

## Parameters

### alias

`string`

## Returns

`string` \| `null`
