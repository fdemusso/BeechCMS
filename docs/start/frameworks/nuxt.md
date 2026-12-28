---
title: Show published entries in Nuxt
description: List the entries of a Seed in Nuxt and show one by its slug.
type: how-to
---

# Show published entries in Nuxt

List your posts with server-side rendering in Nuxt, and show one post by its slug.

## Before you start

You need the project from [Your first project](/start/first-project) running on `http://localhost:8789`: a `posts` Seed with `title` and `body`, public read on, and at least one entry.

## Create the app

```bash
npm create nuxt@latest my-site
cd my-site
npm install @beechcms/client
```

## Configure the address and key

Replace `nuxt.config.ts`, keeping any other options the file already has:

```ts
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  runtimeConfig: {
    public: {
      beechUrl: 'http://localhost:8789',
      beechKey: 'beech_pk_dev',
    },
  },
})
```

Nuxt overrides these values with `NUXT_PUBLIC_BEECH_URL` and `NUXT_PUBLIC_BEECH_KEY`. Everything under `public` reaches the browser, so never put the secret key there.

Create `app/composables/useBeech.ts`:

```ts
import { createBeechBrowserClient } from '@beechcms/client/browser'

export interface Post {
  id: string
  slug: string
  title: string
  body: unknown
  created_at: number
}

export function useBeech() {
  const { public: config } = useRuntimeConfig()

  return createBeechBrowserClient<{ posts: Post }>({
    baseUrl: config.beechUrl,
    publishableKey: config.beechKey,
  })
}
```

Replace `app/app.vue`:

```vue
<template>
  <NuxtPage />
</template>
```

## Fetch the list

Create `app/pages/index.vue`:

::: v-pre

```vue
<script setup lang="ts">
const beech = useBeech()

const { data: posts, error } = await useAsyncData('posts', async () => {
  const { data, error } = await beech.collection('posts').orderBy('created_at', 'desc').limit(10).list()
  if (error) throw createError({ statusCode: error.status || 500, statusMessage: error.detail })
  return data
})
</script>

<template>
  <main>
    <h1>Posts</h1>
    <p v-if="error">{{ error.statusMessage }}</p>
    <ul>
      <li v-for="post in posts" :key="post.id">
        <NuxtLink :to="`/posts/${post.slug}`">{{ post.title }}</NuxtLink>
      </li>
    </ul>
  </main>
</template>
```

:::

## Show one entry by slug

Create `app/pages/posts/[slug].vue`:

::: v-pre

```vue
<script setup lang="ts">
import { renderRichText } from '@beechcms/client/richtext'

const route = useRoute()
const slug = String(route.params.slug)
const beech = useBeech()

const { data: post } = await useAsyncData(`post-${slug}`, async () => {
  const { data, error } = await beech.collection('posts').where({ slug }).first()
  if (error) throw createError({ statusCode: error.status || 500, statusMessage: error.detail })
  return data
})

if (!post.value) throw createError({ statusCode: 404, statusMessage: 'Post not found' })
</script>

<template>
  <article v-if="post">
    <h1>{{ post.title }}</h1>
    <div v-html="renderRichText(post.body)" />
  </article>
</template>
```

:::

`renderRichText` turns the rich text value into HTML and escapes the text in it.

```bash
npm run dev
```

Open `http://localhost:3000`. You see your post titles, and each one opens its page.

## Deploy

Set `NUXT_PUBLIC_BEECH_URL` and `NUXT_PUBLIC_BEECH_KEY` in your host to the address and publishable key of the deployed Worker.

Client-side navigation calls the Worker from the browser, so add your site's origin to `CORS_ORIGINS` in the CMS `wrangler.jsonc` (comma-separated) and deploy the CMS again.

## Fix common problems

| Symptom | Fix |
|---|---|
| A CORS error after following a link in production | Add the exact origin of your site to `CORS_ORIGINS`. In development any `localhost` origin is accepted |
| `Content type 'posts' not found.` | Create the Seed on that CMS and turn on **Public access**, **Read** |
| `Missing or invalid API key` | Use the `BEECH_PUBLISHABLE_KEY` value of that Worker |
| `fetch failed` | Start the CMS, or check the address |

<LlmPromptNode framework="Nuxt" />
