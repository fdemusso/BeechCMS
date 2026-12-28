[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / ListQuery

# Interface: ListQuery&lt;TRow&gt;

## Type Parameters

### TRow

`TRow`

## Properties

### fields?

> `optional` **fields?**: `Exclude`&lt;`Extract`&lt;keyof `TRow`, `string`&gt;, `TypeOnlyKey`&gt;[]

***

### filter?

> `optional` **filter?**: `{ [K in string]?: FieldFilter }` & `Record`&lt;`string`, [`FieldFilter`](../type-aliases/FieldFilter.md)&gt;

***

### include?

> `optional` **include?**: `string`[]

***

### lang?

> `optional` **lang?**: `string`

Response language (`?lang`). The API falls back to Accept-Language, then the project default.

***

### latest?

> `optional` **latest?**: `number`

***

### limit?

> `optional` **limit?**: `number`

***

### logic?

> `optional` **logic?**: `"AND"` \| `"OR"`

***

### page?

> `optional` **page?**: `number`

***

### relationFilters?

> `optional` **relationFilters?**: `Record`&lt;`string`, [`RelationSubquery`](RelationSubquery.md)&gt;

Relation alias → subquery. Encoded into the `filter` parameter as a nested `in` value.

***

### search?

> `optional` **search?**: `string`

***

### sort?

> `optional` **sort?**: `Partial`&lt;`Record`&lt;`Exclude`&lt;`Extract`&lt;keyof `TRow`, `string`&gt;, `TypeOnlyKey`&gt;, `"asc"` \| `"desc"`&gt;&gt;
