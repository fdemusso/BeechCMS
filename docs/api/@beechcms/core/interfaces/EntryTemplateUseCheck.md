[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / EntryTemplateUseCheck

# Interface: EntryTemplateUseCheck

Values of a template checked against the seed's current field types.

## Properties

### issues

> **issues**: [`ValidationDetail`](ValidationDetail.md)[]

The engine's validation details for every value left out; `field` is the engine's path (`count`, `summary.en`).

***

### values

> **values**: `Record`&lt;`string`, `unknown`&gt;

Alias-keyed values that still fit their field, unchanged (the opened shape, not the sanitized output).
