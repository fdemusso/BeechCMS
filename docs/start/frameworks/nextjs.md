---
title: Show published entries in Next.js
description: List the entries of a Seed in the Next.js App Router and show one by its slug.
type: how-to
---

# Show published entries in Next.js

List your posts with Server Components in the App Router, and show one post by its slug.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npx create-next-app@latest my-site --yes
cd my-site
npm install @beechcms/client
```

With `--yes` the app uses the `app/` directory, the `@/*` import alias and Cache Components, which the code below relies on.

## Configure the address and key

Create `.env.local`:

```bash
BEECH_URL=http://localhost:8789
BEECH_PUBLISHABLE_KEY=beech_pk_dev
```

Reading needs only the publishable key. The `browser` client is the read-only one and also runs on the server. To create or update entries, use `createBeechServerClient` with the secret key, in server code only; see [Client SDK](/reference/client-sdk).

Create `lib/posts.ts`:

```ts
import { cacheLife } from 'next/cache'
import { createBeechBrowserClient } from '@beechcms/client/browser'

export interface Post {
  id: string
  slug: string
  title: string
  body: unknown
  created_at: number
}

const beech = createBeechBrowserClient<{ posts: Post }>({
  baseUrl: process.env.BEECH_URL ?? 'http://localhost:8789',
  publishableKey: process.env.BEECH_PUBLISHABLE_KEY ?? 'beech_pk_dev',
})

export async function getPosts() {
  'use cache'
  cacheLife('minutes')
  const { data, error } = await beech.collection('posts').orderBy('created_at', 'desc').limit(10).list()
  if (error) throw new Error(error.detail)
  return data
}

export async function getPost(slug: string) {
  'use cache'
  cacheLife('minutes')
  const { data, error } = await beech.collection('posts').where({ slug }).first()
  if (error) throw new Error(error.detail)
  return data
}
```

`cacheLife('minutes')` lets Next.js refresh the data in the background, so a new entry appears without a rebuild.

## Fetch the list

Replace `app/page.tsx`:

```tsx
import Link from 'next/link'
import { getPosts } from '@/lib/posts'

export default async function HomePage() {
  const posts = await getPosts()

  return (
    <main>
      <h1>Posts</h1>
      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            <Link href={`/posts/${post.slug}`}>{post.title}</Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
```

## Show one entry by slug

Create `app/posts/[slug]/page.tsx`:

```tsx
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { renderRichText } from '@beechcms/client/richtext'
import { getPost } from '@/lib/posts'

type Params = Promise<{ slug: string }>

export default function PostPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <PostContent params={params} />
    </Suspense>
  )
}

async function PostContent({ params }: { params: Params }) {
  const { slug } = await params
  const post = await getPost(slug)
  if (!post) notFound()

  return (
    <article>
      <h1>{post.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: renderRichText(post.body) }} />
    </article>
  )
}
```

`renderRichText` turns the rich text value into HTML and escapes the text in it.

```bash
npm run dev
```

Open `http://localhost:3000`. You see your post titles, and each one opens its page.

## Deploy

Set `BEECH_URL` and `BEECH_PUBLISHABLE_KEY` in your host to the address and publishable key of the deployed Worker. `npm run build` prerenders the list, so the CMS must be reachable during the build.

To host Next.js on Cloudflare, follow [Cloudflare's Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/).

## Fix common problems

| Symptom | Fix |
|---|---|
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `fetch failed` | Start the CMS, or check `BEECH_URL` |
| `use cache` is rejected | Set `cacheComponents: true` in `next.config.ts` |

<LlmPromptNode framework="Next.js" />
