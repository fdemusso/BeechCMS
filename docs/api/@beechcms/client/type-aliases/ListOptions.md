[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / ListOptions

# Type Alias: ListOptions

> **ListOptions** = [`RequestOptions`](../interfaces/RequestOptions.md) & `object`

`list()` options. `validate` was removed: it never validated the response, and the `RequestOptions` index
signature would accept it silently, so it is typed `never` to make passing it a compile error.

## Type Declaration

### validate?

> `optional` **validate?**: `never`
