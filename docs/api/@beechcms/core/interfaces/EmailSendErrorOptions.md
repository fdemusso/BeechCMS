[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / EmailSendErrorOptions

# Interface: EmailSendErrorOptions

What an [EmailSendError](../classes/EmailSendError.md) says about the failure.

## Properties

### retryAfterSeconds?

> `optional` **retryAfterSeconds?**: `number`

How long the service asks to wait before the next try, when it says so.

***

### temporary

> **temporary**: `boolean`

`true` when sending the same email again can work, and cannot deliver it twice.
