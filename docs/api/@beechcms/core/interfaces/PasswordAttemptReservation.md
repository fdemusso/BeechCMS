[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PasswordAttemptReservation

# Interface: PasswordAttemptReservation

## Properties

### allowed

> **allowed**: `boolean`

False when the window already held `limit.maxAttempts` attempts before this one.

***

### isFirstRefusal

> **isFirstRefusal**: `boolean`

True only for the one attempt that found the window just filled, whatever runs in parallel.

***

### windowStartedAt

> **windowStartedAt**: `number`

Unix seconds when the current window opened.
