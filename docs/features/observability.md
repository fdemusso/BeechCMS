---
title: Activity log and notifications
description: What BeechCMS records about who did what, who sees it, and how notifications are delivered.
type: explanation
---

# Activity log and notifications

BeechCMS keeps two records in D1. The activity log answers "who changed this". Notifications tell people that something needs attention. Both are written in the background, so they do not slow the request that caused them, and a failed write does not fail it.

## Activity log

Each record has an action, a kind of target and the person. Content, media, Seeds, sign-ins, accounts, roles, settings, connected apps and automations are covered. A password change records that it happened, never the password.

Sign-ins also record the IP address, country, city and browser that Cloudflare reports. These are personal data, and the log is kept without a time limit in 0.13.2.

Because writing is best-effort, treat the log as a history for your team, not as a guaranteed audit trail.

## Who sees what

The **Recent Activity** widget shows work on content, media and content types, limited to what the viewer may see. Sign-ins and account changes never appear there. Each person finds their own history in **Settings → My account**, see [Account](/manage/account).

## Notifications

Notifications appear under the bell icon. A notification about an entry is shown only to users who can read that content type. One that belongs to no content type is shown only to users who can read all content. Read notifications are pruned after 90 days by a periodic job, which a project created with `npx @beechcms/cms` does not run.

## Delivery through QStash

By default the Worker writes a notification straight to D1. If `QSTASH_TOKEN` and a callback address (`QSTASH_CALLBACK_URL` or `APP_URL`) are set, it publishes to Upstash QStash instead, which calls `/api/webhooks/qstash` on your Worker to store it.

The callback is verified with `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`, so set both. This buys retries at the cost of a third-party service. It applies to notifications only. Automations, webhooks and background jobs do not go through QStash. `QSTASH_URL`, if you set it, is the base address without `/v2/publish`. The variables are listed in [Configuration](/reference/configuration).
