[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMfaEnrolmentRepository

# Interface: IMfaEnrolmentRepository

## Methods

### activate()

> **activate**(`userId`, `expectedCiphertext`, `step`, `nowSeconds`, `keepSessionTokenHash`): `Promise`&lt;`boolean`&gt;

pending → active, records `step` as last used, and revokes every refresh token of the user
except the one whose hash is `keepSessionTokenHash` (null revokes none), all in one atomic write.
Applies only while the row is still pending with exactly `expectedCiphertext`; returns false otherwise
and then revokes nothing.

#### Parameters

##### userId

`string`

##### expectedCiphertext

`string`

##### step

`number`

##### nowSeconds

`number`

##### keepSessionTokenHash

`string` \| `null`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### consumeStep()

> **consumeStep**(`userId`, `step`): `Promise`&lt;`boolean`&gt;

Records `step` for an ACTIVE enrolment only when it is strictly greater than the last used step.
On success it also clears the attempt window.

#### Parameters

##### userId

`string`

##### step

`number`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### findByUserId()

> **findByUserId**(`userId`): `Promise`&lt;[`MfaEnrolmentRecord`](MfaEnrolmentRecord.md) \| `null`&gt;

#### Parameters

##### userId

`string`

#### Returns

`Promise`&lt;[`MfaEnrolmentRecord`](MfaEnrolmentRecord.md) \| `null`&gt;

***

### remove()

> **remove**(`userId`, `nowSeconds`, `keepSessionTokenHash`): `Promise`&lt;`boolean`&gt;

Deletes the enrolment (secret and replay state) and revokes every other refresh token, atomically.
Returns false and revokes nothing when the user has no enrolment.

#### Parameters

##### userId

`string`

##### nowSeconds

`number`

##### keepSessionTokenHash

`string` \| `null`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### reserveAttempt()

> **reserveAttempt**(`userId`, `nowSeconds`, `limit`): `Promise`&lt;[`MfaAttemptReservation`](../type-aliases/MfaAttemptReservation.md)&gt;

Counts one verification attempt against an ACTIVE enrolment in one atomic write. The attempt is refused
when the current window already holds `limit.maxAttempts` attempts or the enrolment is not active.
A window that started `limit.windowSeconds` or more ago restarts at this attempt.

#### Parameters

##### userId

`string`

##### nowSeconds

`number`

##### limit

[`AttemptLimit`](AttemptLimit.md)

#### Returns

`Promise`&lt;[`MfaAttemptReservation`](../type-aliases/MfaAttemptReservation.md)&gt;

***

### savePending()

> **savePending**(`userId`, `secretCiphertext`, `nowSeconds`): `Promise`&lt;`boolean`&gt;

Creates the pending row, or replaces the secret of an existing PENDING row.
Returns false and changes nothing when the user's enrolment is already active.

#### Parameters

##### userId

`string`

##### secretCiphertext

`string`

##### nowSeconds

`number`

#### Returns

`Promise`&lt;`boolean`&gt;
