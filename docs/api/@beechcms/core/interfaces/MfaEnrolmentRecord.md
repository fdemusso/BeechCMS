[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MfaEnrolmentRecord

# Interface: MfaEnrolmentRecord

## Properties

### activatedAt

> **activatedAt**: `number` \| `null`

***

### createdAt

> **createdAt**: `number`

***

### lastUsedStep

> **lastUsedStep**: `number` \| `null`

Last accepted TOTP step; null until the first accepted code.

***

### secretCiphertext

> **secretCiphertext**: `string`

`v1:` envelope from IMfaSecretCipher. Never leaves the server.

***

### status

> **status**: [`MfaEnrolmentStatus`](../type-aliases/MfaEnrolmentStatus.md)

***

### userId

> **userId**: `string`
