---
title: Webhook verification API
description: Exports of @beechcms/client/webhooks.
type: reference
---

# Webhook verification API

Exports of `@beechcms/client/webhooks`, used to check the `X-BeechCMS-Signature` header.

## Signature format

```text
t=<unix_seconds>,v1=<hex_hmac_sha256>
```

The HMAC-SHA256 covers `<t>.<raw_body>`. If the header holds several `v1` values, one match is enough.

## `constructWebhookEvent<T>(options)`

Verifies the signature and returns the body parsed as JSON.

```typescript
constructWebhookEvent<T = Record<string, unknown>>(
  options: ConstructWebhookEventOptions,
): Promise<T>
```

`T` is a type assertion. The function does not validate the shape of the body.

| Error | Message | Cause |
|---|---|---|
| `WebhookVerificationError` | `Options object must be provided` | `options` is not an object |
| `WebhookVerificationError` | `Webhook payload must be a non-empty string` | `payload` is empty or not a string |
| `WebhookVerificationError` | `Webhook signature is missing or empty` | `signature` is absent or blank |
| `WebhookVerificationError` | `Webhook secret is missing or empty` | `secret` is absent or blank |
| `WebhookVerificationError` | `Webhook signature verification failed` | Malformed header, wrong signature, or timestamp out of tolerance |
| `SyntaxError` | Set by the runtime | The body passed verification but is not JSON |

A `GET` webhook has no body and signs the empty string. Verify it with `verifyBeechWebhookSignature`.

## `verifyBeechWebhookSignature(options)`

Returns `true` if the signature is valid. Invalid input returns `false` and does not throw.

```typescript
verifyBeechWebhookSignature(
  options: VerifyWebhookSignatureOptions,
): Promise<boolean>
```

## Options

Both functions take the same fields.

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `payload` | `string` | Yes | | Raw request body |
| `signature` | `string \| null \| undefined` | Yes | | Value of the signature header |
| `secret` | `string` | Yes | | Value of `WEBHOOK_SECRET` on the CMS Worker |
| `toleranceSeconds` | `number \| null` | No | `300` | Maximum difference between `t` and now, past or future. `null` disables the check |
| `nowSeconds` | `number` | No | Current time | Current Unix time, for tests |

A negative or non-finite `toleranceSeconds` fails the verification.

## Constants

| Name | Value |
|---|---|
| `BEECH_SIGNATURE_HEADER` | `'x-beechcms-signature'` |
| `DEFAULT_WEBHOOK_TOLERANCE_SECONDS` | `300` |

## `WebhookVerificationError`

Extends `Error`. Its `name` is `'WebhookVerificationError'`.
