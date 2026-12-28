[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IdempotencyRepository

# Interface: IdempotencyRepository

## Methods

### cleanup()

> **cleanup**(`now`): `Promise`&lt;`void`&gt;

#### Parameters

##### now

`number`

#### Returns

`Promise`&lt;`void`&gt;

***

### lookup()

> **lookup**(`key`): `Promise`&lt;[`IdempotencyRecord`](IdempotencyRecord.md) \| `null`&gt;

#### Parameters

##### key

`string`

#### Returns

`Promise`&lt;[`IdempotencyRecord`](IdempotencyRecord.md) \| `null`&gt;

***

### release()

> **release**(`key`, `entryId`, `reservedAt`): `Promise`&lt;`void`&gt;

Removes the reservation made at `reservedAt` for `entryId`, never a completed record or one taken over since.

#### Parameters

##### key

`string`

##### entryId

`string`

##### reservedAt

`number`

#### Returns

`Promise`&lt;`void`&gt;

***

### reserve()

> **reserve**(`reservation`): `Promise`&lt;\{ `entryId`: `string`; \} \| `null`&gt;

Holds the key for one request, in a single atomic step. Succeeds when the key is free, when its record has
expired, or when an unfinished reservation with the same fingerprint was made before `staleBefore`: that one
keeps its entry id. Returns the entry id to use, or null when another record holds the key.

#### Parameters

##### reservation

[`IdempotencyReservation`](IdempotencyReservation.md)

#### Returns

`Promise`&lt;\{ `entryId`: `string`; \} \| `null`&gt;

***

### store()

> **store**(`record`): `Promise`&lt;`void`&gt;

#### Parameters

##### record

[`IdempotencyRecord`](IdempotencyRecord.md)

#### Returns

`Promise`&lt;`void`&gt;
