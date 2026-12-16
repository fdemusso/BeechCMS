[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / BeechListResult

# Type Alias: BeechListResult&lt;TRow&gt;

> **BeechListResult**&lt;`TRow`&gt; = \{ `data`: `TRow`[]; `error`: `null`; `headers?`: `Headers`; `meta`: [`ListMeta`](../interfaces/ListMeta.md); \} \| \{ `data`: `null`; `error`: [`BeechProblem`](../interfaces/BeechProblem.md); `headers?`: `Headers`; `meta`: `null`; \}

Discriminated result returned by `list()`: the rows are at `result.data` and the pagination metadata at
`result.meta`. Both are `null` when `result.error` is set.

## Type Parameters

### TRow

`TRow`
