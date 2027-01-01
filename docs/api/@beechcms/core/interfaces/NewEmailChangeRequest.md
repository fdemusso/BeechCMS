[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / NewEmailChangeRequest

# Interface: NewEmailChangeRequest

A new account address waiting for its confirmation link to be used.

## Extends

- [`PendingEmailChange`](PendingEmailChange.md)

## Properties

### expiresAt

> **expiresAt**: `number`

Epoch seconds after which the link no longer works.

#### Inherited from

[`PendingEmailChange`](PendingEmailChange.md).[`expiresAt`](PendingEmailChange.md#expiresat)

***

### newEmail

> **newEmail**: `string`

#### Inherited from

[`PendingEmailChange`](PendingEmailChange.md).[`newEmail`](PendingEmailChange.md#newemail)

***

### tokenHash

> **tokenHash**: `string`

Only the hash is stored: the plaintext exists once, in the email to the new address.

***

### userId

> **userId**: `string`
