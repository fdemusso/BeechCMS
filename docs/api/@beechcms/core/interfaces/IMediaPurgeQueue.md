[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMediaPurgeQueue

# Interface: IMediaPurgeQueue

The durable queue of files to purge from the cache. A row survives until its purge succeeded, so a failed or
rate-limited purge is never lost.

## Methods

### claim()

> **claim**(`limit`): `Promise`&lt;[`PendingMediaPurge`](PendingMediaPurge.md)[]&gt;

Takes up to `limit` due keys and leases them, so a concurrent drain does not take the same ones.

#### Parameters

##### limit

`number`

#### Returns

`Promise`&lt;[`PendingMediaPurge`](PendingMediaPurge.md)[]&gt;

***

### complete()

> **complete**(`keys`): `Promise`&lt;`void`&gt;

Forgets keys whose purge succeeded.

#### Parameters

##### keys

readonly `string`[]

#### Returns

`Promise`&lt;`void`&gt;

***

### enqueue()

> **enqueue**(`keys`, `reason`): `Promise`&lt;`void`&gt;

Queues `keys`; a key already queued keeps its retry state (a deletion upgrades an `unpublished` row).

#### Parameters

##### keys

readonly `string`[]

##### reason

[`MediaPurgeReason`](../type-aliases/MediaPurgeReason.md)

#### Returns

`Promise`&lt;`void`&gt;

***

### retry()

> **retry**(`pending`): `Promise`&lt;`void`&gt;

Puts claimed keys back to be tried again after a backoff that grows with their attempts.

#### Parameters

##### pending

readonly [`PendingMediaPurge`](PendingMediaPurge.md)[]

#### Returns

`Promise`&lt;`void`&gt;
