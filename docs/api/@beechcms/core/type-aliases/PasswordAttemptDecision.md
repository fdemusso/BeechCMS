[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PasswordAttemptDecision

# Type Alias: PasswordAttemptDecision

> **PasswordAttemptDecision** = \{ `allowed`: `true`; \} \| \{ `allowed`: `false`; `isFirstRefusal`: `boolean`; `retryAfterSeconds`: `number`; \}

## Union Members

### Type Literal

\{ `allowed`: `true`; \}

***

### Type Literal

\{ `allowed`: `false`; `isFirstRefusal`: `boolean`; `retryAfterSeconds`: `number`; \}

`isFirstRefusal` marks the one refusal per window that is worth telling the account owner about.
