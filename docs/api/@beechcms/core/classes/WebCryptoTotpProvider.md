[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / WebCryptoTotpProvider

# Class: WebCryptoTotpProvider

Edge-native [ITotpProvider](../interfaces/ITotpProvider.md): HMAC-SHA1, 6 digits, 30 s (RFC 6238).

## Implements

- [`ITotpProvider`](../interfaces/ITotpProvider.md)

## Constructors

### Constructor

> **new WebCryptoTotpProvider**(): `WebCryptoTotpProvider`

#### Returns

`WebCryptoTotpProvider`

## Methods

### buildUri()

> **buildUri**(`__namedParameters`): `string`

The standard `otpauth://totp/...` provisioning URI shown as QR and as a link.

#### Parameters

##### \_\_namedParameters

[`TotpUriInput`](../interfaces/TotpUriInput.md)

#### Returns

`string`

#### Implementation of

[`ITotpProvider`](../interfaces/ITotpProvider.md).[`buildUri`](../interfaces/ITotpProvider.md#builduri)

***

### generateSecret()

> **generateSecret**(): `string`

A fresh base32 (RFC 4648, upper case, no padding) secret of TOTP_SECRET_BYTES random bytes.

#### Returns

`string`

#### Implementation of

[`ITotpProvider`](../interfaces/ITotpProvider.md).[`generateSecret`](../interfaces/ITotpProvider.md#generatesecret)

***

### verify()

> **verify**(`secret`, `code`, `unixSeconds`): `Promise`&lt;`number` \| `null`&gt;

The time step `code` matches within ±TOTP_DRIFT_STEPS of `unixSeconds`, or null.
Never throws on malformed codes; returns null.

#### Parameters

##### secret

`string`

##### code

`string`

##### unixSeconds

`number`

#### Returns

`Promise`&lt;`number` \| `null`&gt;

#### Implementation of

[`ITotpProvider`](../interfaces/ITotpProvider.md).[`verify`](../interfaces/ITotpProvider.md#verify)
