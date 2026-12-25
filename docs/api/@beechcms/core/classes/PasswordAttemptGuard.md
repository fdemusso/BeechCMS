[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PasswordAttemptGuard

# Class: PasswordAttemptGuard

## Implements

- [`IPasswordAttemptGuard`](../interfaces/IPasswordAttemptGuard.md)

## Constructors

### Constructor

> **new PasswordAttemptGuard**(`dependencies`): `PasswordAttemptGuard`

#### Parameters

##### dependencies

[`PasswordAttemptGuardDependencies`](../interfaces/PasswordAttemptGuardDependencies.md)

#### Returns

`PasswordAttemptGuard`

## Methods

### clear()

> **clear**(`email`): `Promise`&lt;`void`&gt;

Called once the account proved its password, or replaced it through a reset link.

#### Parameters

##### email

`string`

#### Returns

`Promise`&lt;`void`&gt;

#### Implementation of

[`IPasswordAttemptGuard`](../interfaces/IPasswordAttemptGuard.md).[`clear`](../interfaces/IPasswordAttemptGuard.md#clear)

***

### pruneExpired()

> **pruneExpired**(): `Promise`&lt;`number`&gt;

Deletes windows that have elapsed; returns how many.

#### Returns

`Promise`&lt;`number`&gt;

#### Implementation of

[`IPasswordAttemptGuard`](../interfaces/IPasswordAttemptGuard.md).[`pruneExpired`](../interfaces/IPasswordAttemptGuard.md#pruneexpired)

***

### reserve()

> **reserve**(`email`): `Promise`&lt;[`PasswordAttemptDecision`](../type-aliases/PasswordAttemptDecision.md)&gt;

Spends one attempt for `email` before its password is checked. Unknown addresses are counted the same way.

#### Parameters

##### email

`string`

#### Returns

`Promise`&lt;[`PasswordAttemptDecision`](../type-aliases/PasswordAttemptDecision.md)&gt;

#### Implementation of

[`IPasswordAttemptGuard`](../interfaces/IPasswordAttemptGuard.md).[`reserve`](../interfaces/IPasswordAttemptGuard.md#reserve)
