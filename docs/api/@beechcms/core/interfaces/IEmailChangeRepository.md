[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IEmailChangeRepository

# Interface: IEmailChangeRepository

At most one request per user: a new one replaces the one before, whose link stops working.

## Methods

### cancel()

> **cancel**(`userId`): `Promise`&lt;`boolean`&gt;

Drops the user's request. Returns false when there was none.

#### Parameters

##### userId

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### confirm()

> **confirm**(`input`): `Promise`&lt;`string` \| `null`&gt;

Redeems the request of `userId` in one atomic unit: stores the new address, signs out every session except
`keepSessionTokenHash`, voids the password reset links mailed to the old address and removes the request.
Returns the new address, or null (writing nothing) when the token is unknown, expired, already used or
another user's, or when the address went to another account in the meantime.

#### Parameters

##### input

[`ConfirmEmailChangeInput`](ConfirmEmailChangeInput.md)

#### Returns

`Promise`&lt;`string` \| `null`&gt;

***

### findPending()

> **findPending**(`userId`, `nowTimestamp`): `Promise`&lt;[`PendingEmailChange`](PendingEmailChange.md) \| `null`&gt;

The user's unexpired request, or null.

#### Parameters

##### userId

`string`

##### nowTimestamp

`number`

#### Returns

`Promise`&lt;[`PendingEmailChange`](PendingEmailChange.md) \| `null`&gt;

***

### replacePending()

> **replacePending**(`request`): `Promise`&lt;`void`&gt;

#### Parameters

##### request

[`NewEmailChangeRequest`](NewEmailChangeRequest.md)

#### Returns

`Promise`&lt;`void`&gt;
