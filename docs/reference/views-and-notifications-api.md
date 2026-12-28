---
title: Views, notifications and stats API
description: Routes for the saved views of a Seed, the Dashboard notifications and the figures on the home page.
type: reference
---

# Views, notifications and stats API

These routes serve parts of the Dashboard: saved views, notifications and statistics.

They need `Authorization: Bearer <access_token>`. See [Roles and permissions](/manage/roles-permissions) for the permissions and [Error model](/reference/error-model) for the error shapes.

## Saved views

A saved view is a table, gallery or kanban layout of a Seed's entries, shared by everyone who works on that Seed.

| Route | Permission | Success |
| --- | --- | --- |
| `GET /api/content/:seed/views` | `content:read` | `200`, array of views |
| `POST /api/content/:seed/views` | `content:update` | `201`, view |
| `PATCH /api/content/:seed/views/:viewId` | `content:update` | `200`, view |
| `PUT /api/content/:seed/views/order` | `content:update` | `200`, array of views |
| `DELETE /api/content/:seed/views/:viewId` | `content:update` | `204` |

The first `GET` creates one untitled view for each view type the Seed allows.

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "seedSlug": "posts",
  "type": "table",
  "title": null,
  "position": 0,
  "config": {},
  "createdAt": 1767225600,
  "updatedAt": 1767225600,
  "updatedBy": "8e001bb7-f5f5-49cc-8eca-f985c14a6d90"
}
```

### Request bodies

| Route | Body |
| --- | --- |
| `POST` | `{ "type": "table", "title": "Drafts", "config": {} }`. `type` is `table`, `gallery` or `kanban`. `title` and `config` are optional |
| `PATCH` | `title` and `config`, at least one. `config` replaces the stored one |
| `PUT …/order` | `{ "ids": [...] }`, 1 to 200 ids, exactly the views the list returns |

`title` has at most 60 characters after trimming, and an empty title is stored as `null`.

### View config

Every key is optional, and unknown keys are dropped. `columnRef` is a branch id (`br_…`) or `slug`, `status`, `created_at` or `updated_at`. References to fields that no longer exist are removed.

| Key | Shape |
| --- | --- |
| `filters` | Up to 50 `{ columnRef, conditions }`, each with 1 to 3 `{ op, value }`. `op` is `eq`, `gt`, `gte`, `lt`, `lte`, `contains`, `is_empty` or `is_not_empty` |
| `sort` | `{ columnRef, desc }` or `null` |
| `groupBy` | `{ columnRef, datePrecision? }` or `null`. `datePrecision` is `year`, `month` or `day` |
| `appearance` | `{ density, hiddenColumns, columnOrder, pageSize }`. `density` is `compact`, `normal` or `comfortable`, and `pageSize` is 1 to 100 |
| `conditionalFormats` | Up to 50 `{ id, enabled, priority, label?, columnRef, conditions, tone, target, textStyles }`. `priority` is 0 to 1000, `tone` is `neutral`, `info`, `success`, `warning` or `danger`, `target` is `element` or `field`, `textStyles` holds `bold`, `italic`, `underline` |
| `kanban`, `card` | Settings of the kanban and card layouts |
| `folders` | Up to 100 folders, each with a `label` (60), a `description` (120), an icon and a colour: `slate`, `red`, `orange`, `amber`, `green`, `teal`, `blue`, `violet` or `pink` |

A multiple-choice `tags` field cannot sort or group.

| Status | `type` | When |
| --- | --- | --- |
| `404` | `content-seed-not-found`, `content-view-not-found` | Unknown Seed or view |
| `400` | `content-invalid-body` | The body is not JSON |
| `422` | `content-invalid-view` | The body breaks a rule above |
| `422` | `content-view-type-not-authorized` | The Seed does not allow this view type |
| `422` | `content-view-order-mismatch` | `ids` is not the full list of views |
| `409` | `content-view-last-table` | The view is the last table view |

## Notifications

| Route | Permission | Effect |
| --- | --- | --- |
| `GET /api/content/notifications` | Signed in | Newest 50 notifications about Seeds you can read |
| `PATCH /api/content/notifications/:id/read` | Signed in | Marks one as read |
| `PATCH /api/content/notifications/:id/unread` | Signed in | Marks one as unread |
| `DELETE /api/content/notifications/:id` | `manage_users` | Deletes one |
| `POST /api/content/notifications/mark-all-read` | `manage_users` | Marks all as read |

The list is an array:

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "title": "New entry",
    "message": "A post was created",
    "type": "info",
    "isRead": false,
    "createdAt": 1767225600
  }
]
```

`type` is `info`, `success`, `warning` or `error`. The response has an `ETag`, and a matching `If-None-Match` answers `304`.

The other routes answer `200 { "success": true }`. Errors use `{ "error": "..." }`: `404` with `Notification not found`, or `500`.

## Stats

| Route | Permission | Response |
| --- | --- | --- |
| `GET /api/content/stats/total` | Signed in | `{ total, today, week, month }` |
| `GET /api/content/stats/breakdown` | Signed in | `[{ slug, label, count }]` |
| `GET /api/content/stats/recent-activity` | Signed in | Up to 15 activity records |
| `GET /api/content/stats/setup-checklist` | `manage_users` | `{ systemTablesOk, seedsCount, contentTablesOk, adminExists, hasContent, firstSeedSlug }` |
| `GET /api/content/stats/health` | `view_analytics` | Storage and database usage |
| `GET /api/content/stats/cloudflare` | `view_analytics` | Recorded traffic and storage |
| `POST /api/content/stats/storage/sync` | `view_analytics` | `{ success: true, size }` |

`total`, `breakdown` and `recent-activity` cover only the Seeds you can read. `total` counts current entries, while `today`, `week` and `month` count entries created in the last 24 hours, 7 days and 30 days.

`recent-activity` takes an optional `slug` query parameter. It lists work on content, media and Seeds:

```json
[
  {
    "id": "...",
    "user_id": "...",
    "user_email": "ada@example.com",
    "user_name": "Ada",
    "action": "create",
    "entity_type": "content",
    "entity_id": "...",
    "entity_slug": "posts",
    "details": null,
    "created_at": 1767225600
  }
]
```

`health` returns:

```json
{
  "storage": { "used": 1048576, "limit": 10737418240, "percentage": 0 },
  "database": { "requests30d": 1200, "limit": 1000000, "percentage": 0.1 },
  "status": "healthy",
  "lastUpdate": 1767225600
}
```

`status` is `warning` from 90% of either limit. `cloudflare` returns `visitors` and `requests` (`value`, `trend`, `isPositive`), `bandwidth` and `cacheRate` (the same plus `unit`) and `storage` (`used`, `limit`, `unit`, `percentage`). `bandwidth` is an estimate from the request count, `cacheRate` and every `trend` are always `0`, and the figures are only the traffic the project recorded.

`storage/sync` recounts the size of the R2 bucket and stores it.
