[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / ITotpProvider

# Interface: ITotpProvider

## Methods

### buildUri()

> **buildUri**(`input`): `string`

The standard `otpauth://totp/...` provisioning URI shown as QR and as a link.

#### Parameters

##### input

[`TotpUriInput`](TotpUriInput.md)

#### Returns

`string`

***

### generateSecret()

> **generateSecret**(): `string`

A fresh base32 (RFC 4648, upper case, no padding) secret of TOTP_SECRET_BYTES random bytes.

#### Returns

`string`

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
