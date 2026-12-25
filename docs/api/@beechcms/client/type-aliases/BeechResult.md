[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / BeechResult

# Type Alias: BeechResult&lt;T&gt;

> **BeechResult**&lt;`T`&gt; = \{ `data`: `T`; `error`: `null`; `headers?`: `Headers`; \} \| \{ `data`: `null`; `error`: [`BeechProblem`](../interfaces/BeechProblem.md); `headers?`: `Headers`; \}

Discriminated result returned by `first()`, `firstOrError()`, `create()` and `update()`: the value is at
`result.data`, errors at `result.error`. `list()` returns `BeechListResult`.

Network failures, HTTP errors (4xx/5xx), server validation errors, and schema drift resolve to
`{ data: null, error: BeechProblem }` without throwing.

Client-side programmer misuse fails fast instead of returning a `BeechResult`:
- Invalid client config (`createBeechBrowserClient` / `createBeechServerClient`) throws synchronously.
- Conflicting `.where()` operators on the same field throw `Error` synchronously.
- Unknown filter operators throw `TypeError` at serialization time (`buildSearchParams()` / `.build()`
  synchronously, or reject `.list()` / `.first()` before any HTTP request is sent).

## Type Parameters

### T

`T`
