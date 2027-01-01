[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MfaService

# Class: MfaService

Owns the MFA enrolment state machine (absent → pending → active).
Slices reach it only through the `mfaService` context variable.

## Implements

- [`IMfaService`](../interfaces/IMfaService.md)

## Constructors

### Constructor

> **new MfaService**(`dependencies`): `MfaService`

#### Parameters

##### dependencies

[`MfaServiceDependencies`](../interfaces/MfaServiceDependencies.md)

#### Returns

`MfaService`

## Methods

### confirmEnrolment()

> **confirmEnrolment**(`userId`, `code`, `keepSessionTokenHash`): `Promise`&lt;[`MfaConfirmResult`](../type-aliases/MfaConfirmResult.md)&gt;

Activates a pending enrolment and records the confirming code's step.

#### Parameters

##### userId

`string`

##### code

`string`

##### keepSessionTokenHash

`string` \| `null`

#### Returns

`Promise`&lt;[`MfaConfirmResult`](../type-aliases/MfaConfirmResult.md)&gt;

#### Implementation of

[`IMfaService`](../interfaces/IMfaService.md).[`confirmEnrolment`](../interfaces/IMfaService.md#confirmenrolment)

***

### disable()

> **disable**(`userId`, `keepSessionTokenHash`): `Promise`&lt;`boolean`&gt;

The caller enforces fresh strong re-auth. Needs no encryption key.

#### Parameters

##### userId

`string`

##### keepSessionTokenHash

`string` \| `null`

#### Returns

`Promise`&lt;`boolean`&gt;

#### Implementation of

[`IMfaService`](../interfaces/IMfaService.md).[`disable`](../interfaces/IMfaService.md#disable)

***

### getStatus()

> **getStatus**(`userId`): `Promise`&lt;[`MfaStatus`](../type-aliases/MfaStatus.md)&gt;

Works without an encryption key: never touches the cipher.

#### Parameters

##### userId

`string`

#### Returns

`Promise`&lt;[`MfaStatus`](../type-aliases/MfaStatus.md)&gt;

#### Implementation of

[`IMfaService`](../interfaces/IMfaService.md).[`getStatus`](../interfaces/IMfaService.md#getstatus)

***

### startEnrolment()

> **startEnrolment**(`userId`, `accountName`): `Promise`&lt;[`MfaEnrolmentStart`](../interfaces/MfaEnrolmentStart.md) \| `"already-active"`&gt;

#### Parameters

##### userId

`string`

##### accountName

`string`

#### Returns

`Promise`&lt;[`MfaEnrolmentStart`](../interfaces/MfaEnrolmentStart.md) \| `"already-active"`&gt;

#### Throws

MfaNotConfiguredError before any write when the encryption key is missing.

#### Implementation of

[`IMfaService`](../interfaces/IMfaService.md).[`startEnrolment`](../interfaces/IMfaService.md#startenrolment)

***

### verifyCode()

> **verifyCode**(`userId`, `code`): `Promise`&lt;[`MfaVerifyResult`](../type-aliases/MfaVerifyResult.md)&gt;

Accepts each code at most once; never reveals why a code was invalid.
`'newly-locked'` and `'locked'` when the account's attempt window is full; the caller answers 429 to both.
Only the first refusal of a window is `'newly-locked'`.

#### Parameters

##### userId

`string`

##### code

`string`

#### Returns

`Promise`&lt;[`MfaVerifyResult`](../type-aliases/MfaVerifyResult.md)&gt;

#### Implementation of

[`IMfaService`](../interfaces/IMfaService.md).[`verifyCode`](../interfaces/IMfaService.md#verifycode)
