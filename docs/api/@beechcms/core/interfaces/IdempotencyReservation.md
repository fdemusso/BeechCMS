[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IdempotencyReservation

# Interface: IdempotencyReservation

## Properties

### entryId

> **entryId**: `string`

Id the entry gets, unless the reservation takes over an unfinished one.

***

### expiresAt

> **expiresAt**: `number`

***

### fingerprint

> **fingerprint**: `string`

***

### key

> **key**: `string`

***

### now

> **now**: `number`

***

### staleBefore

> **staleBefore**: `number`

An unfinished reservation made before this time may be taken over.
