[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMediaUrlSigner

# Interface: IMediaUrlSigner

Mints and checks the short-lived read grants of private files. Only the authenticated API mints them, for
callers that already passed the access checks on the content holding the file.

## Methods

### remainingSeconds()

> **remainingSeconds**(`key`, `signature`): `Promise`&lt;`number` \| `null`&gt;

Seconds the grant has left, or `null` when it was not minted for `key`, has expired, or names a key that is
not configured any more.

#### Parameters

##### key

`string`

##### signature

`Partial`&lt;[`MediaUrlSignature`](MediaUrlSignature.md)&gt;

#### Returns

`Promise`&lt;`number` \| `null`&gt;

***

### sign()

> **sign**(`key`, `options?`): `Promise`&lt;[`MediaUrlSignature`](MediaUrlSignature.md)&gt;

A grant to read `key`, valid for a bounded time. Grants minted in the same time window are identical. Without
`ttlSeconds` it lives between 15 and 30 minutes; with it, at least that long (capped at
`MEDIA_GRANT_MAX_TTL_SECONDS`) and at most one signing window more.

#### Parameters

##### key

`string`

##### options?

###### ttlSeconds?

`number`

#### Returns

`Promise`&lt;[`MediaUrlSignature`](MediaUrlSignature.md)&gt;
