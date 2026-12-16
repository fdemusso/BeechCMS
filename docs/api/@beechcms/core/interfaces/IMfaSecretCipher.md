[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMfaSecretCipher

# Interface: IMfaSecretCipher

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
