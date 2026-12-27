---
title: Add search to your site
description: Search published entries with the Public API, and know what hybrid search needs.
type: how-to
---

# Add search to your site

Full-text search is part of the Public API and works in every project. Hybrid search, which adds semantic matching, needs a semantic index that a new project does not build until you add two bindings.

You need a running project with a few published entries.

## Make a Seed searchable

1. Under **Public access**, turn on **Read** for the Seed (**Content type** in the Dashboard).
2. Check that the text you want to search is in `text` or `richtext` Branches. A Branch is indexed when its `search` and `public` policies are both true, which is the default for `public` Branches. See [Protect fields with policies](/build/field-policies).

If a Seed has no indexable Branch, the `search` parameter is usually ignored and the request returns the whole list.

## Query from your site

Add `search` to a list request:

```bash
curl -H "X-API-Key: beech_pk_dev" "http://localhost:8789/api/v1/public/posts?search=cloud"
```

With [the client SDK](/reference/client-sdk):

```bash
npm install @beechcms/client
```

```typescript
import { createBeechBrowserClient } from '@beechcms/client/browser'

interface Post {
  id: string
  title: string
}

const beech = createBeechBrowserClient<{ posts: Post }>({
  baseUrl: 'http://localhost:8789',
  publishableKey: 'beech_pk_dev',
})

export async function searchPosts(term: string): Promise<Post[]> {
  const result = await beech.collection('posts').search(term).limit(10).list()
  if (result.error) throw new Error(result.error.title)
  return result.data
}
```

The whole term is matched as one phrase, and its last word also matches as a prefix: `edge clo` finds "edge cloud". Words in a different order do not match. You can combine `search` with filters, sorting and paging.

## Check the result

Search for the first letters of a word from a published entry. The entry appears in `data`. With the default settings, drafts do not.

## Hybrid search

`@beechcms/search-client` searches in the browser over an index that the Worker compiles into R2. Compiling it needs two bindings that a new project does not have: Workers AI and an R2 bucket named `SEARCH_R2`. Without them the index routes answer `404`: use the `search` parameter.

To build the index, create a bucket and add both bindings to `wrangler.jsonc`:

```bash
npx wrangler r2 bucket create <project-name>-search
```

```jsonc
"ai": { "binding": "AI" },
"r2_buckets": [
  { "binding": "MEDIA_BUCKET", "bucket_name": "<project-name>-media" },
  { "binding": "SEARCH_R2", "bucket_name": "<project-name>-search" }
]
```

Workers AI has no local version: with the `ai` binding, `npm run dev` calls your Cloudflare account and needs `npx wrangler login`. An entry is indexed the next time it is saved as published. A project created before 0.13.3 also needs the [background jobs](/build/upgrade#run-background-jobs).

In 0.13.2 the client also does not read the vector that the embedding route returns, so its results are lexical only. See the [search-client reference](/reference/search-client) for the API and [Search](/features/search) for how indexing works.

## Related

- [Public API](/reference/public-api)
- [Client SDK](/reference/client-sdk)
