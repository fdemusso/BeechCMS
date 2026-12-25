[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IContentRevisionRepository

# Interface: IContentRevisionRepository

Read side and installer of the content revisions that key the public read cache.
The revisions themselves are written by database triggers (see `generateRevisionTriggers`), never by
application code, so a write path cannot forget to bump one.

## Methods

### install()

> **install**(`statements`, `sentinelScope`): `Promise`&lt;`void`&gt;

Runs the idempotent trigger DDL and records `sentinelScope` in the same atomic batch, so the sentinel
is visible only once every trigger it stands for exists.

#### Parameters

##### statements

readonly `string`[]

##### sentinelScope

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### read()

> **read**(`scopes`): `Promise`&lt;`ReadonlyMap`&lt;`string`, `number`&gt;&gt;

Revision of each scope that has one. A scope that was never written is absent from the map
(read it as 0). One round trip, whatever the number of scopes.

#### Parameters

##### scopes

readonly `string`[]

#### Returns

`Promise`&lt;`ReadonlyMap`&lt;`string`, `number`&gt;&gt;
