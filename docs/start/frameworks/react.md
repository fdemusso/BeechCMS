---
title: Show published entries in React
description: List the entries of a Seed in a React app and show one by its slug.
type: how-to
---

# Show published entries in React

List your posts in a React single-page app built with Vite, and show one post by its slug.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npm create vite@latest my-site -- --template react-ts
cd my-site
npm install
npm install @beechcms/client
```

## Configure the address and key

Create `.env.local`:

```bash
VITE_BEECH_URL=http://localhost:8789
VITE_BEECH_PUBLISHABLE_KEY=beech_pk_dev
```

Use only the publishable key here. It is read-only, and every `VITE_` variable ends up in the browser bundle.

Create `src/beech.ts`:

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
  baseUrl: import.meta.env.VITE_BEECH_URL,
  publishableKey: import.meta.env.VITE_BEECH_PUBLISHABLE_KEY,
})
```

`npx beech types generate`, run in the CMS project, can write these types for you. See [Client SDK](/reference/client-sdk).

## Fetch the list

Create `src/PostList.tsx`:

```tsx
import { useEffect, useState } from 'react'
import { beech, type Post } from './beech'

export function PostList() {
  const [posts, setPosts] = useState<Post[]>([])
  const [message, setMessage] = useState('Loading...')

  useEffect(() => {
    beech
      .collection('posts')
      .orderBy('created_at', 'desc')
      .limit(10)
      .list()
      .then(({ data, error }) => {
        if (error) return setMessage(error.detail)
        setPosts(data)
        setMessage(data.length ? '' : 'No posts yet.')
      })
  }, [])

  return (
    <main>
      <h1>Posts</h1>
      {message && <p>{message}</p>}
      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            <a href={`/posts/${post.slug}`}>{post.title}</a>
          </li>
        ))}
      </ul>
    </main>
  )
}
```

## Show one entry by slug

Create `src/PostPage.tsx`:

```tsx
import { useEffect, useState } from 'react'
import { renderRichText } from '@beechcms/client/richtext'
import { beech, type Post } from './beech'

export function PostPage({ slug }: { slug: string }) {
  const [post, setPost] = useState<Post | null>(null)
  const [message, setMessage] = useState('Loading...')

  useEffect(() => {
    beech
      .collection('posts')
      .where({ slug })
      .first()
      .then(({ data, error }) => {
        if (error) return setMessage(error.detail)
        setPost(data)
        setMessage(data ? '' : 'Post not found.')
      })
  }, [slug])

  if (!post) return <p>{message}</p>

  return (
    <article>
      <h1>{post.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: renderRichText(post.body) }} />
    </article>
  )
}
```

`renderRichText` turns the rich text value into HTML and escapes the text in it.

Replace `src/App.tsx`. This version picks the page from the URL; use your router if you have one.

```tsx
import { PostList } from './PostList'
import { PostPage } from './PostPage'

export default function App() {
  const slug = window.location.pathname.match(/^\/posts\/([^/]+)/)?.[1]
  return slug ? <PostPage slug={slug} /> : <PostList />
}
```

```bash
npm run dev
```

Open `http://localhost:5173`. You see your post titles, and each one opens its page.

## Deploy

Set `VITE_BEECH_URL` to your Worker address and `VITE_BEECH_PUBLISHABLE_KEY` to the `BEECH_PUBLISHABLE_KEY` of that Worker before you run `npm run build`. Configure your host to serve `index.html` for unknown paths, so that `/posts/...` loads.

The browser calls the Worker from another origin, so add your site's origin to `CORS_ORIGINS` in the CMS `wrangler.jsonc` (comma-separated) and deploy the CMS again.

## Fix common problems

| Symptom | Fix |
|---|---|
| The browser console shows a CORS error in production | Add the exact origin of your site to `CORS_ORIGINS`. In development any `localhost` origin is accepted |
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `Failed to fetch` | Start the CMS, or check `VITE_BEECH_URL` |

<LlmPromptNode framework="React" />
