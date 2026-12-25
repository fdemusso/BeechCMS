[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / AesGcmMfaSecretCipher

# Class: AesGcmMfaSecretCipher

AES-256-GCM cipher keyed by the raw 32-byte value of MFA_ENCRYPTION_KEY.

## Implements

- [`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md)

## Constructors

### Constructor

> **new AesGcmMfaSecretCipher**(`keyHex`): `AesGcmMfaSecretCipher`

#### Parameters

##### keyHex

`string`

#### Returns

`AesGcmMfaSecretCipher`

#### Throws

MfaNotConfiguredError when `keyHex` does not match MFA_ENCRYPTION_KEY_PATTERN.

## Methods

### decrypt()

> **decrypt**(`ciphertext`, `userId`): `Promise`&lt;`string`&gt;

Throws MfaCiphertextError on unknown version, malformed envelope, wrong user or tampering.

#### Parameters

##### ciphertext

`string`

##### userId

`string`

#### Returns

`Promise`&lt;`string`&gt;

#### Implementation of

[`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md).[`decrypt`](../interfaces/IMfaSecretCipher.md#decrypt)

***

### encrypt()

> **encrypt**(`secret`, `userId`): `Promise`&lt;`string`&gt;

`v1:<iv_base64>:<ciphertext_base64>`, authenticated against `userId`.

#### Parameters

##### secret

`string`

##### userId

`string`

#### Returns

`Promise`&lt;`string`&gt;

#### Implementation of

[`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md).[`encrypt`](../interfaces/IMfaSecretCipher.md#encrypt)
