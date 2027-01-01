[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / findTableCollisions

# Function: findTableCollisions()

> **findTableCollisions**(`seeds`): `Map`&lt;`string`, `string`[]&gt;

Table names that more than one definition of `seeds` needs, or that the platform already uses, as messages
keyed by the slug of every seed involved. SQLite ignores the case of a name, and so does the comparison.

## Parameters

### seeds

readonly [`Seed`](../interfaces/Seed.md)[]

## Returns

`Map`&lt;`string`, `string`[]&gt;
