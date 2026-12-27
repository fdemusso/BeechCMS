---
title: Show published entries in Remix (React Router)
description: List the entries of a Seed with React Router framework mode, the successor of Remix, and show one by its slug.
type: how-to
---

# Show published entries in Remix (React Router)

List your posts with server loaders, and show one post by its slug. Remix v2 continues as React Router, and its framework mode is the path for new apps, so this page uses it.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npx create-react-router@latest my-site
cd my-site
npm install
npm install @beechcms/client
```

## Configure the address and key

The code reads `BEECH_URL` and `BEECH_PUBLISHABLE_KEY` from the server environment and falls back to the local values.

Reading needs only the publishable key. The `browser` client is the read-only one and also runs on the server. To create or update entries, use `createBeechServerClient` with the secret key, in server code only; see [Client SDK](/reference/client-sdk).

Create `app/lib/beech.server.ts`. The `.server` suffix keeps the module out of the browser bundle.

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
  baseUrl: process.env.BEECH_URL ?? 'http://localhost:8789',
  publishableKey: process.env.BEECH_PUBLISHABLE_KEY ?? 'beech_pk_dev',
})
```

Replace `app/routes.ts`:

```ts
import { type RouteConfig, index, route } from '@react-router/dev/routes'

export default [
  index('routes/home.tsx'),
  route('posts/:slug', 'routes/post.tsx'),
] satisfies RouteConfig
```

## Fetch the list

Replace `app/routes/home.tsx`:

```tsx
import { data, Link } from 'react-router'
import { beech } from '../lib/beech.server'
import type { Route } from './+types/home'

export async function loader() {
  const { data: posts, error } = await beech.collection('posts').orderBy('created_at', 'desc').limit(10).list()
  if (error) throw data(error.detail, { status: error.status || 500 })
  return { posts }
}

export default function Home({ loaderData }: Route.ComponentProps) {
  return (
    <main>
      <h1>Posts</h1>
      <ul>
        {loaderData.posts.map((post) => (
          <li key={post.id}>
            <Link to={`/posts/${post.slug}`}>{post.title}</Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
```

## Show one entry by slug

Create `app/routes/post.tsx`:

```tsx
import { renderRichText } from '@beechcms/client/richtext'
import { data } from 'react-router'
import { beech } from '../lib/beech.server'
import type { Route } from './+types/post'

export async function loader({ params }: Route.LoaderArgs) {
  const { data: post, error } = await beech.collection('posts').where({ slug: params.slug }).first()
  if (error) throw data(error.detail, { status: error.status || 500 })
  if (!post) throw data('Post not found', { status: 404 })
  return { post }
}

export default function PostRoute({ loaderData }: Route.ComponentProps) {
  const { post } = loaderData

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

Open `http://localhost:5173`. You see your post titles, and each one opens its page.

## Deploy

Set `BEECH_URL` and `BEECH_PUBLISHABLE_KEY` in the environment of your server to the address and publishable key of the deployed Worker. On a runtime without `process.env`, pass the values from that platform's bindings to the client instead. See [React Router deployment](https://reactrouter.com/start/framework/deploying).

## Fix common problems

| Symptom | Fix |
|---|---|
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `fetch failed` | Start the CMS, or check `BEECH_URL` |

<LlmPromptNode framework="Remix" />
