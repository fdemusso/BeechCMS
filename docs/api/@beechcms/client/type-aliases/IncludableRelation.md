[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / IncludableRelation

# Type Alias: IncludableRelation&lt;TRow&gt;

> **IncludableRelation**&lt;`TRow`&gt; = `string` *extends* keyof `TRow` ? `string` : `"_includes"` *extends* keyof `TRow` ? `Extract`&lt;keyof `NonNullable`&lt;`TRow`\[`"_includes"` & keyof `TRow`\]&gt;, `string`&gt; : `string`

Relation names `.include()` accepts: those listed by a generated row type. Any name when the row is untyped
or hand-written.

## Type Parameters

### TRow

`TRow`
