[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / satisfiesDeleteRule

# Function: satisfiesDeleteRule()

> **satisfiesDeleteRule**(`branch`, `physical`): `boolean`

Whether a foreign key with the `physical` action gives the branch its delete rule.

`SET NULL` under a required relation counts as `RESTRICT`: the API refuses the delete before it
reaches the database, so a table created with the old default needs no rebuild.

## Parameters

### branch

`RelationRuleFields`

### physical

`string`

## Returns

`boolean`
