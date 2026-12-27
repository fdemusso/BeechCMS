---
title: Search
description: The two kinds of search in BeechCMS, what each one indexes, and which of them work in a new project.
type: explanation
---

# Search

BeechCMS has two separate search paths. One serves people working in the Dashboard. The other lets a public site search its published titles. They differ in what they index and in what they need to run. To add search to your site, follow [Add search](/build/add-search).

## Full-text search

`GET /api/search` is for signed-in users and powers the content results in the Dashboard. It uses SQLite FTS5 tables in D1, one per Seed, kept current by database triggers. An entry is findable as soon as it is saved, with no extra service.

Only `text` and `richtext` fields that are public and searchable are indexed. Encrypted, hashed and concealed fields stay out, because a match would reveal their content. Results are limited to the content types the caller can read.

## Public site search

A public site can search one compiled index per Seed. The indexing jobs write it to R2, and the browser downloads it with `@beechcms/search-client` and matches the query itself. This avoids a search server, at the cost that every visitor downloads the index, so it suits sites with a modest number of entries.

What you can rely on is text search:

- Matching looks at titles only, because the index holds no other text.
- Only published entries of Seeds with public read access are indexed.
- The index also carries embeddings for ranking by meaning, but that ranking does not work in 0.13.2: the client does not read the answer of the embedding endpoint.

## How soon a change is searchable

Full-text search follows a save at once. The public index is compiled in the background. Writes are grouped, so a burst of changes compiles the index once per 15-second window and not once per entry. A change normally reaches the index within about 30 seconds. If a queue message is lost, the every-minute cron trigger compiles the index within about 3 minutes. A Worker without a queue binding compiles on every change.

The index routes are also cached for 5 minutes, so a visitor can see the previous index for that long.

## What a new project has

A project created with `npx @beechcms/cms` has full-text search in the Dashboard. It does not build public indexes: its Worker registers neither the indexing hooks nor the background jobs, and has no `AI` or `SEARCH_R2` binding. The public index routes therefore answer `404`.

Client options and method signatures are in the [search-client reference](/reference/search-client).
