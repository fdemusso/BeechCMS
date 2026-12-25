[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IPasswordAttemptRepository

# Interface: IPasswordAttemptRepository

Durable fixed-window counter of password checks per account key, shared by every isolate.
Keys are opaque: the caller hashes them, the store never sees an address.

## Methods

### clear()

> **clear**(`accountKey`): `Promise`&lt;`void`&gt;

Forgets the window of `accountKey`.

#### Parameters

##### accountKey

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### deleteExpired()

> **deleteExpired**(`windowStartedAtOrBefore`): `Promise`&lt;`number`&gt;

Deletes every window that started at or before `windowStartedAtOrBefore`; returns how many.

#### Parameters

##### windowStartedAtOrBefore

`number`

#### Returns

`Promise`&lt;`number`&gt;

***

### reserve()

> **reserve**(`accountKey`, `nowSeconds`, `limit`): `Promise`&lt;[`PasswordAttemptReservation`](PasswordAttemptReservation.md)&gt;

Counts one attempt for `accountKey` in one atomic write and reports whether it fits the window.
A window that started `limit.windowSeconds` or more ago restarts at this attempt.

#### Parameters

##### accountKey

`string`

##### nowSeconds

`number`

##### limit

[`AttemptLimit`](AttemptLimit.md)

#### Returns

`Promise`&lt;[`PasswordAttemptReservation`](PasswordAttemptReservation.md)&gt;
