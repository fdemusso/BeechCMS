[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / ReferenceColumnState

# Interface: ReferenceColumnState

What the database holds around a set of foreign keys whose columns are about to be dropped.

## Properties

### indexes

> **indexes**: readonly [`PhysicalIndex`](PhysicalIndex.md)[]

***

### rules

> **rules**: `ReadonlyMap`&lt;`string`, readonly [`WriteRule`](WriteRule.md)[]&gt;

Write rules of those tables. A required relation is named in them until its definition is saved without it.

***

### tables

> **tables**: `ReadonlyMap`&lt;`string`, `ReadonlySet`&lt;`string`&gt;&gt;

Column names of the referencing content tables and of their drafts tables, keyed by table name.
