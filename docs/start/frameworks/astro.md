---
title: Show published entries in Astro
description: Build static Astro pages from the entries of a Seed.
type: how-to
---

# Show published entries in Astro

Build a static list of your posts and one page for each post.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npm create astro@latest my-site -- --template minimal
cd my-site
npm install @beechcms/client
```

## Configure the address and key

Create `.env`:

```bash
BEECH_URL=http://localhost:8789
BEECH_PUBLISHABLE_KEY=beech_pk_dev
```

Reading needs only the publishable key. The `browser` client is the read-only one and also runs on the server. To create or update entries, use `createBeechServerClient` with the secret key, in server code only; see [Client SDK](/reference/client-sdk).

Create `src/lib/beech.ts`:

```ts
import { createBeechBrowserClient } from '@beechcms/client/browser'

export interface Post {
  id: string
  slug: string
  title: string
  body: unknown
  created_at: number
}

export const beech = createBeechBrowserClient<{ posts: Post }>({
  baseUrl: import.meta.env.BEECH_URL ?? 'http://localhost:8789',
  publishableKey: import.meta.env.BEECH_PUBLISHABLE_KEY ?? 'beech_pk_dev',
})
```

## Fetch the list

Replace `src/pages/index.astro`:

```astro
---
import { beech } from '../lib/beech'

const { data: posts, error } = await beech.collection('posts').orderBy('created_at', 'desc').limit(10).list()
if (error) throw new Error(error.detail)
---
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Posts</title>
  </head>
  <body>
    <h1>Posts</h1>
    <ul>
      {posts.map((post) => (
        <li><a href={`/posts/${post.slug}`}>{post.title}</a></li>
      ))}
    </ul>
  </body>
</html>
```

## Show one entry by slug

Create `src/pages/posts/[slug].astro`:

```astro
---
import { renderRichText } from '@beechcms/client/richtext'
import { beech, type Post } from '../../lib/beech'

export async function getStaticPaths() {
  const { data, error } = await beech.collection('posts').listAll()
  if (error) throw new Error(error.detail)
  return data.map((post) => ({ params: { slug: post.slug }, props: { post } }))
}

interface Props {
  post: Post
}

const { post } = Astro.props
---
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>{post.title}</title>
  </head>
  <body>
    <article>
      <h1>{post.title}</h1>
      <div set:html={renderRichText(post.body)} />
    </article>
  </body>
</html>
```

`renderRichText` turns the rich text value into HTML and escapes the text in it.

```bash
npm run dev
```

Open `http://localhost:4321`. You see your post titles, and each one opens its page.

## Deploy

Set `BEECH_URL` and `BEECH_PUBLISHABLE_KEY` to the address and publishable key of the deployed Worker, then run `npm run build`. The pages are built from the entries that exist at that moment, so rebuild the site after you publish.

To render on request instead, add an adapter. For Cloudflare, follow the [Astro Cloudflare adapter guide](https://docs.astro.build/en/guides/integrations-guide/cloudflare/), which also covers how to read variables there.

## Fix common problems

| Symptom | Fix |
|---|---|
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `fetch failed` | Start the CMS, or check `BEECH_URL` |
| A new post returns 404 on the deployed site | Rebuild and deploy the site |

<LlmPromptNode framework="Astro" />
