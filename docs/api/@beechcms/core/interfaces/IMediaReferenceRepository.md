[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMediaReferenceRepository

# Interface: IMediaReferenceRepository

The index of public media references: which stored files a public field of a live entry references, so the
media route can tell a public file from a private one with one indexed read. Writes mark entries through
database triggers; the index service recomputes the marked entries.

## Methods

### commit()

> **commit**(`updates`): `Promise`&lt;`number`&gt;

Replaces the references of each updated entry and clears its mark, atomically. An update whose entry was
written again meanwhile (`seq` moved), or whose scope signature changed, is left for the next recompute.
Returns how many marks were cleared.

#### Parameters

##### updates

readonly [`MediaReferenceUpdate`](MediaReferenceUpdate.md)[]

#### Returns

`Promise`&lt;`number`&gt;

***

### findPrivateFile()

> **findPrivateFile**(): `Promise`&lt;\{ `key`: `string`; `mimeType`: `string`; \} \| `null`&gt;

One registered file no public field references (the newest), or `null` when every registered file is public
or none is registered. The media route answers such a file only to a signed URL.

#### Returns

`Promise`&lt;\{ `key`: `string`; `mimeType`: `string`; \} \| `null`&gt;

***

### isPublic()

> **isPublic**(`key`): `Promise`&lt;`boolean`&gt;

True while at least one public reference to `key` exists.

#### Parameters

##### key

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### pending()

> **pending**(`limit`): `Promise`&lt;[`PendingMediaReference`](PendingMediaReference.md)[]&gt;

Up to `limit` marked entries, taken only from scopes that have a stored signature.

#### Parameters

##### limit

`number`

#### Returns

`Promise`&lt;[`PendingMediaReference`](PendingMediaReference.md)[]&gt;

***

### readLiveValues()

> **readLiveValues**(`seed`, `aliases`, `ids`, `options`): `Promise`&lt;`ReadonlyMap`&lt;`string`, `unknown`[]&gt;&gt;

The values of `aliases` for the entries among `ids` the public API can return (stored, not trashed and,
when `publishedOnly`, published), by id.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### aliases

readonly `string`[]

##### ids

readonly `string`[]

##### options

[`MediaPublicationOptions`](MediaPublicationOptions.md)

#### Returns

`Promise`&lt;`ReadonlyMap`&lt;`string`, `unknown`[]&gt;&gt;

***

### readScopes()

> **readScopes**(): `Promise`&lt;`ReadonlyMap`&lt;`string`, `string`&gt;&gt;

Stored publication signature per scope, the trigger sentinel included.

#### Returns

`Promise`&lt;`ReadonlyMap`&lt;`string`, `string`&gt;&gt;

***

### realign()

> **realign**(`realignment`): `Promise`&lt;`void`&gt;

#### Parameters

##### realignment

[`MediaReferenceRealignment`](MediaReferenceRealignment.md)

#### Returns

`Promise`&lt;`void`&gt;
