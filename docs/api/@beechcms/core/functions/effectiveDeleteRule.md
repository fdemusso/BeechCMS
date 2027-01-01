[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / effectiveDeleteRule

# Function: effectiveDeleteRule()

> **effectiveDeleteRule**(`branch`): [`DeleteRule`](../type-aliases/DeleteRule.md)

The delete rule in force for a relation branch.

- multiple: `CASCADE` unless declared, removing the link and never the entry;
- required single: `RESTRICT` unless declared, and never `SET NULL`, which it cannot satisfy;
- optional single: `SET NULL` unless declared.

## Parameters

### branch

`RelationRuleFields`

## Returns

[`DeleteRule`](../type-aliases/DeleteRule.md)
