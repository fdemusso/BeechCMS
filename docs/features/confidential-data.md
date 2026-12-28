---
title: Protected fields
description: How BeechCMS stores and returns internal, confidential and restricted values, and where that protection ends.
type: explanation
---

# Protected fields

Protection is set per Branch, because one entry usually mixes public and private values: a customer's company name next to a tax ID. The policy decides how the value is stored in D1 and who gets it back. To configure it, see [Field policies](/build/field-policies).

## Privacy policy modes

| Classification | Alias in `privacy` | Stored as | Signed-in API | Public API |
|---|---|---|---|---|
| `public` | `plain` | readable | returned | returned |
| `internal` | | readable | returned | omitted |
| `confidential` | `encrypt` | encrypted with AES-256-GCM | decrypted | omitted |
| `restricted` | `hash` | keyed HMAC-SHA256 | omitted | omitted |

Encryption and hashing happen in the Worker with `PRIVACY_MASTER_KEY`, so D1 and its backups hold no readable value for those two classes. Losing the key loses the encrypted data.

## Encryption or hash

Use encryption when someone must read the value again. Anyone who may read the entry through the signed-in API gets it in clear: encryption protects the database, not the value from your own users. To hide it from the screen as well, set `visibility` to `masked` or `hidden`.

Use a hash when you only need to compare. A hashed value can never be read back, so it is missing from responses instead of returned as `null`.

A concealed value (hidden or masked) cannot be filtered, sorted or searched by default, because a query result would reveal it.

## Changing a hashed value

`POST /api/content/:slug/:id/rotate-field` replaces a hashed value only when the caller also supplies the current one. It needs `content:update`. Send the Branch alias:

```json
{ "fieldAlias": "api_secret", "currentValue": "old value", "nextValue": "new value" }
```

The answer is `{ "success": true }`. A wrong current value answers `403` with the type `rotate-field-current-mismatch`. Every attempt counts against a rate limiter, which answers `429`, so the endpoint cannot be used to guess the value.

## Where the protection ends

- A draft cannot change a hashed field: the request answers `422` with `content-sensitive-field-edit`. Encrypted and internal fields can be drafted.
- The activity log records that an entry changed, and a rotation records the field alias. Neither is a per-field audit trail.
- An [export](/reference/import-export-api#export) can carry `confidential` values unencrypted when the caller asks for them. From then on the file is as sensitive as the data.
- A file in a protected field is private. See [Who can read a file](/features/media-engine#who-can-read-a-file).
- Localized fields must be stored in `plain` form, so they cannot be encrypted or hashed.
