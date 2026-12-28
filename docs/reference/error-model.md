---
title: Error model
description: The error bodies of the BeechCMS API, which routes use which, and the problem types they share.
type: reference
---

# Error model

The API answers errors with one of a few body shapes, depending on the route and on the check that failed.

## Which routes use which

| Surface | Body |
| --- | --- |
| Public API, content, drafts, trash, views, import and export, Seeds, schema, RBAC, dashboard layout, automations, setup | [Problem details](#problem-details) |
| Widget API | Problem details with `type: "about:blank"` |
| Authentication check, permission check, `/auth` routes, upload, media library and transforms, notifications, some stats routes, search | [`{ "error": "..." }`](#error-envelope) |
| Account settings and re-authentication | `{ "error" }`, or `{ type, title, status, detail }` with a bare `type` |
| OAuth | [`{ "error", "error_description" }`](#oauth-errors) |

Branch on `type` or `error`, never on `title`, `detail` or messages.

## Problem details {#problem-details}

Content type `application/problem+json`, following RFC 9457.

```json
{
  "type": "https://beechcms.dev/problems/validation-failed",
  "title": "Bad Request",
  "status": 400,
  "detail": "Validation failed",
  "instance": "/api/v1/public/posts/add",
  "errors": [
    { "field": "title", "expected": "string", "received": "number", "message": "Field 'title' expects type 'string' but received 'number'" }
  ]
}
```

`type` is `https://beechcms.dev/problems/<code>`, and this documentation writes only the code. `errors` lists field problems where a route has them: validation, unique values, layouts, export and import. A rejected payload lists at most 100 unknown keys and invalid values. Some responses, such as per-entry results of bulk operations, carry a bare code.

## Error envelope {#error-envelope}

```json
{ "error": "Invalid credentials" }
```

Some routes add `code` or other fields.

A request without a valid access token answers `401 { "error": "Unauthorized" }`. The permission check answers `403` with `error` and `error_description`:

| `error` | When |
| --- | --- |
| `account_disabled` | The account is deactivated |
| `route_not_registered` | No permission rule covers the route, so it is refused |
| `forbidden` | A permission is missing |

An unknown Public API route answers `404 { "error": "Not Found", "message": "..." }`.

## OAuth errors {#oauth-errors}

The [OAuth endpoints](/reference/oauth-api) answer `{ "error", "error_description" }`. A `/api` call with an OAuth token that lacks the scope answers `403 insufficient_scope` in the same shape, with a `WWW-Authenticate` header.

## Shared problem types {#standard-type-uris}

Types specific to a route are listed with the route.

| `type` | Status | Meaning |
| --- | --- | --- |
| `seed-not-found` | `404` | Unknown Seed, or one the Public API does not expose |
| `content-seed-not-found` | `404` | Unknown Seed on a content route |
| `entry-not-found`, `content-not-found` | `404` | Unknown entry, on the public and content routes |
| `validation-failed`, `content-validation-failed` | `400` | Invalid values. RBAC and Seed routes use `422` for `validation-failed` |
| `dangerous-content`, `content-dangerous-content` | `422` | Dangerous markup |
| `slug-conflict`, `content-slug-conflict` | `409` | The slug is taken |
| `content-unique-conflict` | `409` | A unique value is taken |
| `content-unreadable-field` | `500` | A stored value cannot be decrypted. `detail` names the Seed and the entry, `errors[0].field` the Branch. The Public API answers a plain `500` |
| `relation-target-not-found` | `422` | A related entry does not exist |
| `relation-in-use` | `409` | Other entries block the deletion |
| `service-overloaded` | `503` | The database is overloaded, with `Retry-After: 5` |
| `internal-server-error` | `500` | Unexpected error. The exception message is shown only when `ENV` is `development` or `test` |
