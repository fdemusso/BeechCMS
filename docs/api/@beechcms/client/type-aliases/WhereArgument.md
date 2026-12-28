[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / WhereArgument

# Type Alias: WhereArgument&lt;TRow, TFilter&gt;

> **WhereArgument**&lt;`TRow`, `TFilter`&gt; = `TFilter` & `NoInfer`&lt;[`WhereFilter`](WhereFilter.md)&lt;`TRow`&gt; & (`string` *extends* keyof `TFilter` ? `unknown` : `Record`&lt;`Exclude`&lt;keyof `TFilter`, [`FilterableField`](FilterableField.md)&lt;`TRow`&gt;&gt;, `never`&gt;)&gt;

What `.where()` takes: the caller's filter, refused when it names a field the row does not have. A filter typed
`Record<string, FieldFilter>` passes, since its keys are not known at compile time. `NoInfer` leaves `TFilter`
to be inferred from the argument alone. A plain `WhereFilter<TRow>` parameter would also accept `undefined`,
which the server drops, widening the result.

## Type Parameters

### TRow

`TRow`

### TFilter

`TFilter`
