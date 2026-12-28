[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / FluentQuery

# Interface: FluentQuery&lt;TRow&gt;

## Type Parameters

### TRow

`TRow`

## Methods

### first()

> **first**(`options?`): `Promise`&lt;[`BeechResult`](../type-aliases/BeechResult.md)&lt;`TRow` \| `null`&gt;&gt;

First matching row, or `data: null` with `error: null` when nothing matches.

#### Parameters

##### options?

[`RequestOptions`](RequestOptions.md)

#### Returns

`Promise`&lt;[`BeechResult`](../type-aliases/BeechResult.md)&lt;`TRow` \| `null`&gt;&gt;

***

### firstOrError()

> **firstOrError**(`options?`): `Promise`&lt;[`BeechResult`](../type-aliases/BeechResult.md)&lt;`TRow`&gt;&gt;

Like `first()`, but an empty match is a 404 `not_found` problem in `error` (raised by the client, no request fails).

#### Parameters

##### options?

[`RequestOptions`](RequestOptions.md)

#### Returns

`Promise`&lt;[`BeechResult`](../type-aliases/BeechResult.md)&lt;`TRow`&gt;&gt;

***

### include()

> **include**(`relations`): `this`

#### Parameters

##### relations

[`IncludableRelation`](../type-aliases/IncludableRelation.md)&lt;`TRow`&gt;[]

#### Returns

`this`

***

### lang()

> **lang**(`code`): `this`

Requests one language: localized fields come back as plain values in that language, and filters and
sort compare in it. An unregistered code falls back to the project default; a malformed one is a 400.

#### Parameters

##### code

`string`

#### Returns

`this`

***

### latest()

> **latest**(`count`): `this`

Asks for the `count` most recently created entries (at most 100). The server then ignores
`orderBy()`, `limit()` and `page()`.

#### Parameters

##### count

`number`

#### Returns

`this`

***

### limit()

> **limit**(`count`): `this`

Page size. A value above 100 is capped to 100, the Public API maximum: use `listAll()` to read more.

#### Parameters

##### count

`number`

#### Returns

`this`

***

### list()

> **list**(`options?`): `Promise`&lt;[`BeechListResult`](../type-aliases/BeechListResult.md)&lt;`TRow`&gt;&gt;

#### Parameters

##### options?

[`ListOptions`](../type-aliases/ListOptions.md)

#### Returns

`Promise`&lt;[`BeechListResult`](../type-aliases/BeechListResult.md)&lt;`TRow`&gt;&gt;

***

### listAll()

> **listAll**(`options?`): `Promise`&lt;[`BeechListResult`](../type-aliases/BeechListResult.md)&lt;`TRow`&gt;&gt;

Every matching row, read in pages of 100, one request at a time. Ignores `limit()` and `page()`; after
`latest()` it is the same single request as `list()`. A failed page returns its error and no rows.
Pages are offsets: an entry created or deleted while reading can be repeated or skipped.

#### Parameters

##### options?

[`ListOptions`](../type-aliases/ListOptions.md)

#### Returns

`Promise`&lt;[`BeechListResult`](../type-aliases/BeechListResult.md)&lt;`TRow`&gt;&gt;

***

### logic()

> **logic**(`operator`): `this`

Combines every `where()`/`whereRelation()` condition with AND (default) or OR.

#### Parameters

##### operator

`"AND"` \| `"OR"`

#### Returns

`this`

***

### orderBy()

> **orderBy**(`field`, `direction?`): `this`

Sorts on one column. The Public API honours a single sort key; a later call replaces the earlier one.

#### Parameters

##### field

`Exclude`&lt;`Extract`&lt;keyof `TRow`, `string`&gt;&gt;

##### direction?

`"asc"` \| `"desc"`

#### Returns

`this`

***

### page()

> **page**(`number`): `this`

1-based page number.

#### Parameters

##### number

`number`

#### Returns

`this`

***

### search()

> **search**(`term`): `this`

Full-text keyword search across the seed's searchable branches.

#### Parameters

##### term

`string`

#### Returns

`this`

***

### select()

> **select**(`fields`): `this`

#### Parameters

##### fields

`Exclude`&lt;`Extract`&lt;keyof `TRow`, `string`&gt;, `TypeOnlyKey`&gt;[]

#### Returns

`this`

***

### where()

> **where**&lt;`TFilter`&gt;(`filter`): `this`

Merges field filters per operator across chained calls.
Throws `Error` synchronously when two calls pass different values for the same operator on the same field.
Unknown filter operators throw `TypeError` at query serialization time (`.build()`, `.list()`, `.first()`).

#### Type Parameters

##### TFilter

`TFilter` *extends* `Record`&lt;`string`, [`FieldFilter`](../type-aliases/FieldFilter.md)&gt;

#### Parameters

##### filter

[`WhereArgument`](../type-aliases/WhereArgument.md)&lt;`TRow`, `TFilter`&gt;

#### Returns

`this`

***

### whereRelation()

> **whereRelation**(`alias`, `subquery`): `this`

Filters the collection through a declared relation: keeps entries whose `alias` relation
points at any entry of the target seed matching `subquery`. Depth 1; the server refuses a
relation that `?include=` could not traverse, and refuses an over-broad subquery with 400.

#### Parameters

##### alias

`Exclude`&lt;`Extract`&lt;keyof `TRow`, `string`&gt;&gt;

##### subquery

[`RelationSubquery`](RelationSubquery.md)

#### Returns

`this`
