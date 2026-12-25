[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMediaCachePurger

# Interface: IMediaCachePurger

Asks the CDN or edge cache in front of the media route to drop every cached copy of a file (the original and
its preset variants). Implementations never throw for a refused or failed request: they report the keys they
could not purge so the caller retries them.

## Properties

### enabled

> `readonly` **enabled**: `boolean`

False when no cache is configured: `purge` then drops nothing and reports every key as purged.

## Methods

### purge()

> **purge**(`keys`): `Promise`&lt;[`MediaPurgeOutcome`](MediaPurgeOutcome.md)&gt;

#### Parameters

##### keys

readonly `string`[]

#### Returns

`Promise`&lt;[`MediaPurgeOutcome`](MediaPurgeOutcome.md)&gt;
