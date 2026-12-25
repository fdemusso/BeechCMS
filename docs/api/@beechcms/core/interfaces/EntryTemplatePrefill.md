[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / EntryTemplatePrefill

# Interface: EntryTemplatePrefill

The answer of `GET /api/content/:slug/entry-templates/:templateId/prefill`.

## Properties

### allValuesDiscarded

> **allValuesDiscarded**: `boolean`

The template stored at least one value and none survived (deleted fields, incompatible values).

***

### issues

> **issues**: [`ValidationDetail`](ValidationDetail.md)[]

***

### values

> **values**: `Record`&lt;`string`, `unknown`&gt;
