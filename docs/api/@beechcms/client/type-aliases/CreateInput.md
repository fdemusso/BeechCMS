[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / CreateInput

# Type Alias: CreateInput&lt;TRow&gt;

> **CreateInput**&lt;`TRow`&gt; = `string` *extends* keyof `TRow` ? `Partial`&lt;`TRow`&gt; : `"_input"` *extends* keyof `TRow` ? `NonNullable`&lt;`TRow`\[`"_input"` & keyof `TRow`\]&gt; *extends* `object` ? `TCreate` : `Partial`&lt;`TRow`&gt; : `Partial`&lt;`TRow`&gt;

What `create()` takes: the create input of a generated row type, else any part of the row.

## Type Parameters

### TRow

`TRow`
