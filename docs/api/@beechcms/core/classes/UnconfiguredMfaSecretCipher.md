[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / UnconfiguredMfaSecretCipher

# Class: UnconfiguredMfaSecretCipher

Fail-closed variant: every call throws MfaNotConfiguredError.

## Implements

- [`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md)

## Constructors

### Constructor

> **new UnconfiguredMfaSecretCipher**(): `UnconfiguredMfaSecretCipher`

#### Returns

`UnconfiguredMfaSecretCipher`

## Methods

### decrypt()

> **decrypt**(`_ciphertext`, `_userId`): `Promise`&lt;`string`&gt;

Throws MfaCiphertextError on unknown version, malformed envelope, wrong user or tampering.

#### Parameters

##### \_ciphertext

`string`

##### \_userId

`string`

#### Returns

`Promise`&lt;`string`&gt;

#### Implementation of

[`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md).[`decrypt`](../interfaces/IMfaSecretCipher.md#decrypt)

***

### encrypt()

> **encrypt**(`_secret`, `_userId`): `Promise`&lt;`string`&gt;

`v1:<iv_base64>:<ciphertext_base64>`, authenticated against `userId`.

#### Parameters

##### \_secret

`string`

##### \_userId

`string`

#### Returns

`Promise`&lt;`string`&gt;

#### Implementation of

[`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md).[`encrypt`](../interfaces/IMfaSecretCipher.md#encrypt)
