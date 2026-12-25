[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / createMfaSecretCipher

# Function: createMfaSecretCipher()

> **createMfaSecretCipher**(`keyHex`): [`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md)

AesGcmMfaSecretCipher for a valid key, UnconfiguredMfaSecretCipher for a missing, blank or malformed one. Never throws.

## Parameters

### keyHex

`string` \| `undefined`

## Returns

[`IMfaSecretCipher`](../interfaces/IMfaSecretCipher.md)
