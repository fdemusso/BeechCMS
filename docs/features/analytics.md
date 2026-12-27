---
title: What the Worker measures
description: The counters and health figures BeechCMS records, where the Dashboard shows them, and what they leave out.
type: explanation
---

# What the Worker measures

BeechCMS keeps a few counters in D1 so that the Dashboard can show traffic and storage without an external service. It is not an analytics product. In 0.13.2 the **Analytics** page (`/analytics`) is a placeholder that shows **No analytics data available**.

## Request counters

After a successful (2xx) request under `/api/`, the Worker adds one to a counter in the `analytics` table. The write happens in the background, so the response does not wait for it. `OPTIONS` requests and error responses are not counted.

There is one counter per UTC day and per label. A Public API request is stored under the first path segment after `/api/v1/public/`, which for content reads is the Seed slug. Every other request is stored under an empty label. No IP address, user or URL is recorded.

We aggregate at write time because a row per request would grow the database with the traffic. The cost is that you cannot ask questions the counter did not anticipate: there is no per-path, per-status or latency breakdown.

## Storage figure

The Worker keeps a running total of stored bytes in the `system_stats` table and updates it on upload and deletion. The total can drift from the bucket, for example when an object is removed outside BeechCMS. A sync request measures the bucket again and overwrites the total. It lists the whole bucket, so it is expensive on a large one.

## Where you see it

The home page widgets for these numbers (system health, site status and storage) are switched off in this version. You can see the stored bytes in [Storage settings](/manage/site-settings#check-storage), and read the rest from [the stats endpoints](#the-stats-endpoints).

Read them with these limits in mind:

- The request totals cover the last 30 days and include only the requests with an empty label. **Public API traffic is not part of them.**
- Visitors are never recorded, so that figure stays at 0. The cache rate and all trends are fixed at 0.
- Bandwidth is an estimate of 0.15 MB per counted request, not a measurement.
- The quota percentages compare against fixed values in the code: 10 GB of storage and 1,000,000 requests a month. They are not read from your Cloudflare account.

For real traffic, latency and error rates, use the Cloudflare dashboard of your Worker.

## The stats endpoints

The same numbers are available under `/api/content/stats`, on the protected API.

| Endpoint | Who can call it | Returns |
|---|---|---|
| `GET /total` | any signed-in user | entry totals |
| `GET /breakdown` | any signed-in user | entries per Seed |
| `GET /recent-activity` | any signed-in user | latest activity |
| `GET /setup-checklist` | `manage_users` at `*` | setup state |
| `GET /health` | `view_analytics` at `*` | storage and request quotas |
| `GET /cloudflare` | `view_analytics` at `*` | the 30-day figures above |
| `POST /storage/sync` | `view_analytics` at `*` | the recalculated storage size |

`total`, `breakdown` and `recent-activity` include only what the caller may read. See [Roles and permissions](/manage/roles-permissions).

To find files that nothing uses, see [Media library](/manage/media-library).
