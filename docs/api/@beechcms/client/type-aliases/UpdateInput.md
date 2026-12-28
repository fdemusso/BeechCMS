[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / UpdateInput

# Type Alias: UpdateInput&lt;TRow&gt;

> **UpdateInput**&lt;`TRow`&gt; = `string` *extends* keyof `TRow` ? `Partial`&lt;`TRow`&gt; : `"_input"` *extends* keyof `TRow` ? `NonNullable`&lt;`TRow`\[`"_input"` & keyof `TRow`\]&gt; *extends* `object` ? `TUpdate` : `Partial`&lt;`TRow`&gt; : `Partial`&lt;`TRow`&gt;

What `update()` takes: the update input of a generated row type, else any part of the row.

## Type Parameters

### TRow

`TRow`
