---
title: Show published entries in Hono
description: Read the entries of a Seed from a Hono Worker and render them as HTML.
type: how-to
---

# Show published entries in Hono

Serve a list of your posts and one page for each post from a Hono app on Cloudflare Workers.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npm create hono@latest my-site
```

Choose the `cloudflare-workers` template, then:

```bash
cd my-site
npm install
npm install @beechcms/client
```

## Configure the address and key

Create `.dev.vars`:

```bash
BEECH_URL=http://localhost:8789
BEECH_PUBLISHABLE_KEY=beech_pk_dev
```

Reading needs only the publishable key. The `browser` client is the read-only one and also runs on the server. To create or update entries, use `createBeechServerClient` with the secret key, in server code only; see [Client SDK](/reference/client-sdk).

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

export type Bindings = {
  BEECH_URL: string
  BEECH_PUBLISHABLE_KEY: string
}

export function getBeech(env: Bindings) {
  return createBeechBrowserClient<{ posts: Post }>({
    baseUrl: env.BEECH_URL,
    publishableKey: env.BEECH_PUBLISHABLE_KEY,
  })
}
```

## Fetch the list and one entry

Replace `src/index.ts`, which serves the list at `/` and one post at `/posts/:slug`:

```ts
import { Hono } from 'hono'
import { html, raw } from 'hono/html'
import { renderRichText } from '@beechcms/client/richtext'
import { getBeech, type Bindings } from './beech'

const app = new Hono<{ Bindings: Bindings }>()

app.get('/', async (c) => {
  const { data: posts, error } = await getBeech(c.env)
    .collection('posts')
    .orderBy('created_at', 'desc')
    .limit(10)
    .list()

  if (error) return c.text(error.detail, 500)

  return c.html(html`<!doctype html>
    <h1>Posts</h1>
    <ul>
      ${posts.map((post) => html`<li><a href="/posts/${post.slug}">${post.title}</a></li>`)}
    </ul>`)
})

app.get('/posts/:slug', async (c) => {
  const { data: post, error } = await getBeech(c.env)
    .collection('posts')
    .where({ slug: c.req.param('slug') })
    .first()

  if (error) return c.text(error.detail, 500)
  if (!post) return c.notFound()

  return c.html(html`<!doctype html>
    <article>
      <h1>${post.title}</h1>
      ${raw(renderRichText(post.body))}
    </article>`)
})

export default app
```

The `html` helper escapes every value you put in it. Use `raw` only for markup that is already safe: `renderRichText` escapes the text of the entry, so its output qualifies. Never pass a plain field such as `title` to `raw`.

## Run it

```bash
npm run dev
```

Open the address the command prints. You see your post titles. Select one to open `/posts/hello-beechcms`.

## Deploy

Set the deployed CMS address and publishable key on this Worker, then deploy it:

```bash
npx wrangler secret put BEECH_URL
npx wrangler secret put BEECH_PUBLISHABLE_KEY
npm run deploy
```

When both Workers are in the same Cloudflare account, connect them with a service binding in this app's Wrangler configuration. The service name is the `name` in the CMS `wrangler.jsonc`:

```jsonc
"services": [{ "binding": "CMS", "service": "my-app-api" }]
```

Then pass the binding to the client, so requests go through it. In `src/beech.ts`, add `CMS?: { fetch: typeof fetch }` to `Bindings` and this option to `createBeechBrowserClient`:

```ts
fetch: env.CMS ? (input, init) => env.CMS!.fetch(input, init) : undefined,
```

Keep `BEECH_URL` set to the address of the CMS Worker.

## Fix common problems

| Symptom | Fix |
|---|---|
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `baseUrl is required` | `BEECH_URL` is not set on the Hono Worker |

<LlmPromptNode framework="Hono" />
