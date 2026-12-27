---
title: Show published entries in Vue
description: List the entries of a Seed in a Vue app and show one by its slug.
type: how-to
---

# Show published entries in Vue

List your posts in a Vue 3 single-page app built with Vite, and show one post by its slug.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npm create vite@latest my-site -- --template vue-ts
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

Create `src/PostList.vue`:

::: v-pre

```vue
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { beech, type Post } from './beech'

const posts = ref<Post[]>([])
const message = ref('Loading...')

onMounted(async () => {
  const { data, error } = await beech
    .collection('posts')
    .orderBy('created_at', 'desc')
    .limit(10)
    .list()

  if (error) {
    message.value = error.detail
    return
  }
  posts.value = data
  message.value = data.length ? '' : 'No posts yet.'
})
</script>

<template>
  <main>
    <h1>Posts</h1>
    <p v-if="message">{{ message }}</p>
    <ul>
      <li v-for="post in posts" :key="post.id">
        <a :href="`/posts/${post.slug}`">{{ post.title }}</a>
      </li>
    </ul>
  </main>
</template>
```

:::

## Show one entry by slug

Create `src/PostPage.vue`:

::: v-pre

```vue
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { renderRichText } from '@beechcms/client/richtext'
import { beech, type Post } from './beech'

const props = defineProps<{ slug: string }>()
const post = ref<Post | null>(null)
const message = ref('Loading...')

onMounted(async () => {
  const { data, error } = await beech.collection('posts').where({ slug: props.slug }).first()

  if (error) {
    message.value = error.detail
    return
  }
  post.value = data
  message.value = data ? '' : 'Post not found.'
})
</script>

<template>
  <p v-if="!post">{{ message }}</p>
  <article v-else>
    <h1>{{ post.title }}</h1>
    <div v-html="renderRichText(post.body)" />
  </article>
</template>
```

:::

`renderRichText` turns the rich text value into HTML and escapes the text in it.

Replace `src/App.vue`. This version picks the page from the URL; use Vue Router if you have it.

```vue
<script setup lang="ts">
import PostList from './PostList.vue'
import PostPage from './PostPage.vue'

const slug = window.location.pathname.match(/^\/posts\/([^/]+)/)?.[1]
</script>

<template>
  <PostPage v-if="slug" :slug="slug" />
  <PostList v-else />
</template>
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

<LlmPromptNode framework="Vue" />
