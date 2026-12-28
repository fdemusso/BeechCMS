---
title: Protect fields with policies
description: Classify a Branch, encrypt or hash its value, and control who reads, filters and searches it.
type: how-to
---

# Protect fields with policies

A Branch with no `policies` is stored in plain text, returned by the Public API when the Seed allows public reads, and open to filtering, sorting and search. To protect a value, give the Branch a classification.

You need a Seed (**Content type** in the Dashboard) and, for encrypted or hashed Branches, the `PRIVACY_MASTER_KEY` secret. See [Master key provisioning](#master-key-provisioning).

## Choose a classification

| Classification | Stored as | Anonymous reads | Authenticated reads | Use for |
| :--- | :--- | :--- | :--- | :--- |
| `public` (default) | plain text | returned | returned | published content |
| `internal` | plain text | omitted | returned | staff notes |
| `confidential` | AES-256-GCM ciphertext | omitted | returned, decrypted | personal data |
| `restricted` | HMAC-SHA256 digest | omitted | omitted | secrets you only compare |

`confidential` values are not masked. Any caller who can read the entry receives the clear value. To show `••••••••` instead, also set `visibility: 'masked'`.

A write cannot send `••••••••` back to a masked field: the API answers `400` and keeps the stored value. To keep it, leave the field out of the request. The Dashboard does this for every masked field you do not change.

`requiredOnUpdate` does not change this: an update can leave out a masked, hidden or `restricted` Branch, and the stored value is kept. Sending `null` or an empty value is still refused, and a create still needs the value of a `requiredOnCreate` Branch.

## Set the policy

In the Dashboard, open the Branch in the content type editor and choose **Data classification**. The Dashboard offers **Confidential** and **Restricted** only while the content type has no entries.

In a [schema manifest](/build/schema-manifest), set `policies` on the Branch:

```typescript
import { defineSchema, defineSeed, defineField } from '@beechcms/core/schema'

export default defineSchema({
  seeds: [
    defineSeed({
      slug: 'customers',
      label: 'Customer',
      displayNameAlias: 'name',
      branches: [
        defineField.text({ alias: 'name', label: 'Name' }),
        defineField.text({
          alias: 'phone',
          label: 'Phone',
          policies: { classification: 'confidential', visibility: 'masked' },
        }),
        defineField.text({
          alias: 'access_code',
          label: 'Access code',
          policies: { classification: 'restricted' },
        }),
      ],
    }),
  ],
})
```

`privacy: 'encrypt'` is another way to write `confidential`, and `privacy: 'hash'` to write `restricted`. When `classification` is set, `privacy` is ignored: `{ classification: 'internal', privacy: 'encrypt' }` stores plain text. Set one of the two.

## Override a default

| Property | Values | Default |
| :--- | :--- | :--- |
| `classification` | `public`, `internal`, `confidential`, `restricted` | `public` |
| `privacy` | `plain`, `encrypt`, `hash` | follows the classification |
| `visibility` | `full`, `masked`, `hidden` | `hidden` for `restricted`, otherwise `full` |
| `public` | boolean | `true` for `public`, otherwise `false` |
| `publicEdit` | boolean | for `public`, the value of `public`; otherwise `false` |
| `filter` | boolean | `true`, except for `restricted`, hidden or masked, and composite Branches |
| `sort` | boolean | `true`, except for encrypted, hashed, hidden or masked, and composite Branches |
| `search` | boolean | same as `sort` |
| `unique` | boolean | `false` |

Composite Branches are `repeater` and `group`. A policy on one covers the whole value, not single sub-fields.

The overrides have these limits:

- `public: true` does not make an `internal`, `confidential` or `restricted` value readable by anonymous callers. It does let an anonymous or publishable-key create write an `internal` or `restricted` Branch.
- `visibility` cannot reveal a `restricted` value. API responses omit it.
- `filter: true` on a hidden or masked Branch lets a caller learn about the value from match counts.
- The full-text index holds only `text` and `richtext` Branches whose `search` and `public` are both `true`.

## Know what public writes accept

Reading and writing are separate. On a Seed with `allowPublicPost`, an anonymous create can set any `public` or `confidential` Branch, which is what a contact form needs. It cannot set a Branch with `public: false`, or an `internal` or `restricted` Branch without `public: true`.

A public edit never writes `internal` or `restricted` Branches, and writes other Branches only when `publicEdit` resolves to `true`.

## Filter an encrypted Branch

A `confidential` Branch gets a second column, `<alias>_bidx`, holding an HMAC-SHA256 of the value, with an index on it. This blind index is what lets you filter without decrypting rows. Setting `filter: false` removes it.

Filters on an encrypted Branch accept only `eq`, `neq`, `in`, `not_in`, `is_empty` and `is_not_empty`. The match is exact, including case and spaces. Range and substring operators fail. The query format is in the [Internal Content API](/reference/internal-content).

## Change a restricted value

A normal entry update refuses a `restricted` Branch with `422 content-sensitive-field-edit`. Use the `rotate-field` route of the [Internal Content API](/reference/internal-content), which requires the current value.

## Require unique values

`unique: true` creates a partial unique index, so the rule holds for every write path, scripts and hooks included.

- It applies to top-level `text`, `number`, `date` and single `relation` Branches that are not localized. An encrypted Branch is checked through its blind index, so it cannot set `filter: false`.
- The comparison is exact: `ab123cd` and `AB123CD` are two values. Restrict the case with `textOptions.pattern` when it matters.
- Empty values never collide. A trashed entry releases its value, and restoring it is refused if another entry has taken the value.
- A conflict answers `409 content-unique-conflict` with the Branch in `errors[]`. On a public form this tells the sender that the value is already registered, so do not mark a sensitive Branch unique on an anonymous form.
- Turning `unique` on while active entries share a value is refused with `422 unique-violates-existing-data`. Turning it off drops the index.

## Master key provisioning

Encrypted and hashed Branches need `PRIVACY_MASTER_KEY`. Without it, a write to them fails with `PRIVACY_MASTER_KEY is not configured`.

`npx @beechcms/cms` writes a key into `.dev.vars` for local development. To generate one yourself:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

For the deployed Worker, set it as a secret:

```bash
npx wrangler secret put PRIVACY_MASTER_KEY
```

> [!WARNING]
> Do not change the key after protected data is stored. BeechCMS cannot rotate it: existing ciphertext can no longer be decrypted and hashes no longer match. Keep a copy in a secret manager.

The AES key is the SHA-256 of the master key. The HMAC key, used for hashes and blind indexes, is the raw UTF-8 bytes of the same secret. There is no HKDF step: adding one would invalidate stored hashes, which cannot be recomputed. Ciphertext is stored as `v1:<iv_base64>:<ciphertext_base64>`.

## Related

- [Model your content](/build/schema-modeling)
- [Confidential data](/features/confidential-data)
- [Data handling](/manage/data-handling)
