[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IUserRepository

# Interface: IUserRepository

## Methods

### changePasswordAndRevokeSessions()

> **changePasswordAndRevokeSessions**(`userId`, `newPasswordHash`, `nowTimestamp`, `keepSessionTokenHash`): `Promise`&lt;`void`&gt;

Stores the new hash and revokes every refresh token of the user except the one whose hash is
`keepSessionTokenHash` (null revokes all), in one atomic batch. A pending email change is dropped with them.

#### Parameters

##### userId

`string`

##### newPasswordHash

`string`

##### nowTimestamp

`number`

##### keepSessionTokenHash

`string` \| `null`

#### Returns

`Promise`&lt;`void`&gt;

***

### countAll()

> **countAll**(): `Promise`&lt;`number`&gt;

Returns the total number of registered users.
Used to block re-setup when at least one administrator account already exists.

#### Returns

`Promise`&lt;`number`&gt;

***

### create()

> **create**(`user`): `Promise`&lt;`void`&gt;

Inserts a new user record.

#### Parameters

##### user

[`NewUserInput`](NewUserInput.md)

#### Returns

`Promise`&lt;`void`&gt;

***

### createInitialAdmin()

> **createInitialAdmin**(`user`, `roleGrant`): `Promise`&lt;`boolean`&gt;

Atomically creates the first administrator account AND its `roleGrant`,
guarded by a setup-completed marker row inserted in the same transaction.
The account can never exist without its role: callers must resolve the
grant before calling this, so a missing or unresolvable role aborts setup
with nothing written instead of leaving a stranded, unrecoverable admin.
Returns false instead of throwing when setup was already completed
concurrently.

#### Parameters

##### user

[`NewUserInput`](NewUserInput.md)

##### roleGrant

[`InitialRoleGrant`](InitialRoleGrant.md)

#### Returns

`Promise`&lt;`boolean`&gt;

***

### emailBelongsToAnotherUser()

> **emailBelongsToAnotherUser**(`email`, `currentUserId`): `Promise`&lt;`boolean`&gt;

Checks whether the given email is already registered to a different user.
Used during an email change to detect conflicts without exposing whether
an unrelated account exists.

#### Parameters

##### email

`string`

##### currentUserId

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### findAccountById()

> **findAccountById**(`userId`): `Promise`&lt;[`AccountSummary`](AccountSummary.md) \| `null`&gt;

One account by id, without credential material. Null when absent.

#### Parameters

##### userId

`string`

#### Returns

`Promise`&lt;[`AccountSummary`](AccountSummary.md) \| `null`&gt;

***

### findByEmail()

> **findByEmail**(`email`): `Promise`&lt;[`UserRecord`](UserRecord.md) \| `null`&gt;

Retrieves a user by their email address, or null if not found.

#### Parameters

##### email

`string`

#### Returns

`Promise`&lt;[`UserRecord`](UserRecord.md) \| `null`&gt;

***

### findById()

> **findById**(`userId`): `Promise`&lt;[`UserRecord`](UserRecord.md) \| `null`&gt;

Retrieves a user by their unique identifier, or null if not found.

#### Parameters

##### userId

`string`

#### Returns

`Promise`&lt;[`UserRecord`](UserRecord.md) \| `null`&gt;

***

### findUiPreferences()

> **findUiPreferences**(`userId`): `Promise`&lt;`string` \| `null`&gt;

The user's stored UI preferences container (`users.ui_prefs`) as a raw JSON string, or null when the
user does not exist. Parsing and defaults belong to `parseStoredUiPreferences`.

#### Parameters

##### userId

`string`

#### Returns

`Promise`&lt;`string` \| `null`&gt;

***

### listAccounts()

> **listAccounts**(`page`): `Promise`&lt;[`AccountSummary`](AccountSummary.md)[]&gt;

One page of accounts, oldest first, without credential material.

#### Parameters

##### page

[`PageRequest`](PageRequest.md)

#### Returns

`Promise`&lt;[`AccountSummary`](AccountSummary.md)[]&gt;

***

### setActive()

> **setActive**(`userId`, `isActive`): `Promise`&lt;[`AdminGuardedResult`](../type-aliases/AdminGuardedResult.md)&gt;

Flips `users.is_active`. `not-found` when the user does not exist.
Reversible by design (brief §4): rows, assignments and tokens are all preserved.
Deactivation returns `last-global-admin` and changes nothing when the account is the
last active global administrator.

#### Parameters

##### userId

`string`

##### isActive

`boolean`

#### Returns

`Promise`&lt;[`AdminGuardedResult`](../type-aliases/AdminGuardedResult.md)&gt;

***

### updateAvatarUrl()

> **updateAvatarUrl**(`userId`, `avatarUrl`): `Promise`&lt;`void`&gt;

Sets or clears the user's avatar URL.

#### Parameters

##### userId

`string`

##### avatarUrl

`string` \| `null`

#### Returns

`Promise`&lt;`void`&gt;

***

### updateLanguage()

> **updateLanguage**(`userId`, `language`): `Promise`&lt;`void`&gt;

Records the user's Dashboard language.

#### Parameters

##### userId

`string`

##### language

`"en"` \| `"it"` \| `"es"` \| `"de"` \| `"fr"`

#### Returns

`Promise`&lt;`void`&gt;

***

### updateNotificationPreferences()

> **updateNotificationPreferences**(`userId`, `preferencesJson`): `Promise`&lt;`void`&gt;

Persists the user's notification preferences as a JSON string.

#### Parameters

##### userId

`string`

##### preferencesJson

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### updatePasswordHash()

> **updatePasswordHash**(`userId`, `newPasswordHash`): `Promise`&lt;`void`&gt;

Replaces the user's stored password hash after a successful password change.

#### Parameters

##### userId

`string`

##### newPasswordHash

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### updateProfile()

> **updateProfile**(`userId`, `fields`): `Promise`&lt;`void`&gt;

Updates the user's name and/or surname. The email changes only through `IEmailChangeRepository`.

#### Parameters

##### userId

`string`

##### fields

###### name?

`string`

###### surname?

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### updateUiPreferences()

> **updateUiPreferences**(`userId`, `preferencesJson`): `Promise`&lt;`boolean`&gt;

Replaces the user's UI preferences container with `preferencesJson`, already validated against
`uiPreferencesSchema`. Returns false when no user row matched, so nothing was written.

#### Parameters

##### userId

`string`

##### preferencesJson

`string`

#### Returns

`Promise`&lt;`boolean`&gt;
