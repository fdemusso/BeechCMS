[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / FilterableField

# Type Alias: FilterableField&lt;TRow&gt;

> **FilterableField**&lt;`TRow`&gt; = `unknown` *extends* `TRow` ? `string` : [`RowField`](RowField.md)&lt;`TRow`&gt; \| [`SystemField`](SystemField.md)

Field names `.where()` accepts: the keys of the row type plus the system columns. Any name when the row is
`unknown`, which is what a client created without a registry type returns.

## Type Parameters

### TRow

`TRow`
