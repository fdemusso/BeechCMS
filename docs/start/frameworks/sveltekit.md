---
title: Show published entries in SvelteKit
description: List the entries of a Seed in SvelteKit and show one by its slug.
type: how-to
---

# Show published entries in SvelteKit

List your posts with server load functions in SvelteKit 3, and show one post by its slug.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npx sv create my-site
cd my-site
npm install @beechcms/client
```

Choose TypeScript when `sv` asks.

## Configure the address and key

Create `.env`:

```bash
BEECH_URL=http://localhost:8789
BEECH_PUBLISHABLE_KEY=beech_pk_dev
```

Declare both variables in `src/env.ts`:

```ts
import { defineEnvVars } from '@sveltejs/kit/env'

export const variables = defineEnvVars({
  BEECH_URL: {},
  BEECH_PUBLISHABLE_KEY: {},
})
```

Reading needs only the publishable key. The `browser` client is the read-only one and also runs on the server. To create or update entries, use `createBeechServerClient` with the secret key, in server code only; see [Client SDK](/reference/client-sdk).

Create `src/lib/server/beech.ts`:

```ts
import { createBeechBrowserClient } from '@beechcms/client/browser'
import { BEECH_PUBLISHABLE_KEY, BEECH_URL } from '$app/env/private'

export interface Post {
  id: string
  slug: string
  title: string
  body: unknown
  created_at: number
}

export const beech = createBeechBrowserClient<{ posts: Post }>({
  baseUrl: BEECH_URL,
  publishableKey: BEECH_PUBLISHABLE_KEY,
})
```

On SvelteKit 2, skip `src/env.ts`, import `env` from `$env/dynamic/private`, and replace `#lib/server/beech.js` below with `$lib/server/beech`.

## Fetch the list

Create `src/routes/+page.server.ts`:

```ts
import { error } from '@sveltejs/kit'
import { beech } from '#lib/server/beech.js'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async () => {
  const result = await beech.collection('posts').orderBy('created_at', 'desc').limit(10).list()
  if (result.error) error(500, result.error.detail)
  return { posts: result.data }
}
```

Replace `src/routes/+page.svelte`:

```svelte
<script lang="ts">
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<h1>Posts</h1>
<ul>
  {#each data.posts as post (post.id)}
    <li><a href="/posts/{post.slug}">{post.title}</a></li>
  {/each}
</ul>
```

## Show one entry by slug

Create `src/routes/posts/[slug]/+page.server.ts`:

```ts
import { error } from '@sveltejs/kit'
import { beech } from '#lib/server/beech.js'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async ({ params }) => {
  const result = await beech.collection('posts').where({ slug: params.slug }).first()
  if (result.error) error(500, result.error.detail)
  if (!result.data) error(404, 'Post not found')
  return { post: result.data }
}
```

Create `src/routes/posts/[slug]/+page.svelte`:

```svelte
<script lang="ts">
  import { renderRichText } from '@beechcms/client/richtext'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<article>
  <h1>{data.post.title}</h1>
  {@html renderRichText(data.post.body)}
</article>
```

`renderRichText` turns the rich text value into HTML and escapes the text in it.

```bash
npm run dev
```

Open `http://localhost:5173`. You see your post titles, and each one opens its page.

## Deploy

Set `BEECH_URL` and `BEECH_PUBLISHABLE_KEY` in your host to the address and publishable key of the deployed Worker.

To host on Cloudflare, add the adapter:

```bash
npx sv add sveltekit-adapter="adapter:cloudflare"
```

## Fix common problems

| Symptom | Fix |
|---|---|
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `fetch failed` | Start the CMS, or check `BEECH_URL` |

<LlmPromptNode framework="SvelteKit" />
