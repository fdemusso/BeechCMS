---
title: Account and settings API
description: Routes under /api/settings for the signed-in user's profile, password, sessions and preferences, and for the site settings.
type: reference
---

# Account and settings API

The routes under `/api/settings` act on the signed-in user's account, plus the settings of the whole site.

They need `Authorization: Bearer <access_token>`. Unless a permission is named below, any active account can call them. Re-authentication and two-factor routes are in [Account security](/reference/auth-endpoints#account-security-api-settings).

Most errors are `{ "error": "..." }`. Some are a `{ type, title, status, detail }` body with a bare `type`. A body that is not a JSON object answers `400`.

## Site settings

### Get settings

`GET /api/settings`

```json
{
  "siteTitle": "My site",
  "siteLogo": "/beechLogoDark.svg",
  "defaultLanguage": "en",
  "locales": ["en"],
  "defaultLocale": "en",
  "timezone": "Europe/Rome",
  "currency": "EUR",
  "trashRetentionDays": 30,
  "activityRetentionDays": 0,
  "securityActivityRetentionDays": 0,
  "company": { "name": "Example", "website": "https://example.com", "abbreviation": null },
  "dateFormat": "DD-MM-YYYY",
  "features": { "drafts": true, "media": true, "search": true, "activityLog": true, "email": false }
}
```

`dateFormat` comes from [`DATE_FORMAT`](/reference/configuration). `features.email` is `true` when an email provider is configured.

### Update settings

`PUT /api/settings`

Permission: `manage_users`. Send only the keys to change. Response `200`: `{ "success": true }`.

| Key | Value |
| --- | --- |
| `siteTitle` | String. `null` or `""` makes it follow the company name |
| `defaultLanguage` | `en` or `it` |
| `timezone`, `currency` | String |
| `company` | `{ name, website, abbreviation }`, or `null` to clear. `website` is a URL or `""` |
| `locales` | 1 to 50 distinct locale codes for [content languages](/features/localization) |
| `defaultLocale` | One of `locales` |
| `trashRetentionDays` | 0 to 36500. `0` means never purge |
| `activityRetentionDays` | Days routine [activity log](/manage/data-handling#set-retention) entries are kept. `0` (forever) or 30 to 36500 |
| `securityActivityRetentionDays` | The same for sign-in, account and access entries |

Changing the company name without `siteTitle` also sets the site title. Removing a locale keeps the stored translations.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `bad-request` | Invalid language, website or other value |
| `400` | `settings-invalid-locales`, `settings-invalid-default-locale` | Malformed locale codes |
| `400` | `settings-default-locale-not-in-locales` | The default locale is not in the list |
| `400` | `settings-invalid-trash-retention` | Out of range |
| `400` | `settings-invalid-activity-retention` | Out of range, or under 30 days |

## Profile

### Get the current user

`GET /api/settings/me`

```json
{
  "id": "8e001bb7-f5f5-49cc-8eca-f985c14a6d90",
  "email": "ada@example.com",
  "name": "Ada",
  "surname": "Lovelace",
  "avatarUrl": "https://gravatar.com/avatar/<sha256>?d=404",
  "hasCustomAvatar": false,
  "language": "en",
  "notificationPrefs": { "contentCreate": true, "contentUpdate": true, "contentDelete": true, "mediaUpload": false },
  "permissions": { "global": [], "byScope": { "posts": ["content:read"] } },
  "manageableScopes": []
}
```

`permissions` is the account's effective [permissions](/manage/roles-permissions). `manageableScopes` lists the scopes where the account can assign roles. Without a custom avatar, `avatarUrl` is a Gravatar address that answers `404` when the email has no Gravatar. `language` is `null` until one is set.

### Update the profile

`PUT /api/settings/profile`

```json
{ "email": "ada@example.com", "name": "Ada", "surname": "Lovelace" }
```

All keys are optional. Names have at most 100 characters.

A new `email` needs a Dashboard session. Outside the [confirmation window](/reference/auth-endpoints#account-security-api-settings), also send `currentPassword`, and `mfaCode` if two-factor authentication is active:

```json
{ "email": "ada@example.com", "currentPassword": "a-long-password" }
```

| Status | Body | When |
| --- | --- | --- |
| `200` | `{ "success": true }` | Saved |
| `400` | `error: "No fields to update"` | Empty body |
| `400` | `type: "bad-request"` | Invalid email or name too long |
| `403` | `type: "reauth-required"` | New email without `currentPassword` and without an open window |
| `403` | `type: "invalid-credentials"` or `"mfa-code-required"` | Wrong password or code, or missing code |
| `403` | `type: "session-required"` | New email, and the token carries no session |
| `409` | `type: "conflict"` | The email is in use |
| `429` | `type: "rate-limited"` | Too many attempts |
| `503` | `type: "mfa-unavailable"` | The two-factor secret cannot be read |

### Set the avatar

`PUT /api/settings/avatar`

Body `{ "avatarUrl": "..." }`, or `null` to remove it. Response `200`: `{ "success": true }`.

### Set the language

`PUT /api/settings/language`

Body `{ "language": "it" }`: `en`, `it`, `es`, `de` or `fr`. It is the language of the [security notices](/features/email-module#security-notices) sent to the account. Response `200`: `{ "language": "it" }`. Any other value answers `400`.

## Password

`PUT /api/settings/password`

Needs a Dashboard session. After [`POST /api/settings/reauth`](/reference/auth-endpoints#post-api-settings-reauth), for 5 minutes the body is `{ "newPassword": "..." }`. Otherwise send `currentPassword`, and `mfaCode` if two-factor authentication is active:

```json
{ "currentPassword": "old-password", "newPassword": "new-password" }
```

The new password has 8 to 128 characters and at most 72 bytes in UTF-8. The change signs out every other session and emails a security notice. Response `200`: `{ "success": true }`.

| Status | Body | When |
| --- | --- | --- |
| `400` | `error` with the rule that failed | Missing or invalid password |
| `403` | `type: "session-required"` | The token carries no session, for example an OAuth token |
| `403` | `type: "invalid-credentials"` or `"mfa-code-required"` | Wrong password or code, or missing code |
| `429` | `type: "rate-limited"` | Too many attempts |

## Sessions and activity

| Route | Response `200` |
| --- | --- |
| `GET /api/settings/sessions` | Up to 20 `{ id, created_at, expires_at }` |
| `DELETE /api/settings/sessions/:id` | `{ "success": true }`. `404` if the session is unknown or already revoked |
| `GET /api/settings/activity` | Up to 30 of your actions: `{ id, action, entity_type, entity_id, entity_slug, details, created_at }`. `details` is a JSON string or `null` |

## Preferences

### Notification preferences

`GET /api/settings/notifications` returns `contentCreate`, `contentUpdate`, `contentDelete` and `mediaUpload`. The first three default to `true`.

`PUT /api/settings/notifications` takes the same booleans and answers `{ "success": true }`. A key you omit is saved as `false`.

### Interface preferences

`GET /api/settings/ui-preferences` and `PUT /api/settings/ui-preferences`

The body and response are `{ "palettePins": ["..."] }`. `PUT` replaces the stored value, up to 2048 bytes. Its `400` types are `ui-preferences-unknown-key` (with `keys`), `ui-preferences-too-large` (with `maxBytes`) and `ui-preferences-invalid` (with `field`).

## Storage

`GET /api/settings/storage`

Permission: `view_analytics`. Returns `{ totalBytes, limitBytes, fileCount, mediaExposure }`. `limitBytes` is the R2 free allowance, and `mediaExposure` reports whether `MEDIA_CDN_URL` serves private files.
