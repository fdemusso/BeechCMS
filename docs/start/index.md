---
title: What is BeechCMS
description: The parts of a BeechCMS project, the words it uses, and where to go next.
type: explanation
---

# What is BeechCMS

BeechCMS is a headless CMS that runs on Cloudflare. You define your content types in the Dashboard, editors write entries there, and your website or app reads them over HTTP.

## The parts that run

`npx @beechcms/cms` creates a small project with one Cloudflare Worker entry point. The CMS code comes from the `@beechcms/api` package.

| Part | What it does |
|---|---|
| Worker | Serves the HTTP APIs and the Dashboard at `/admin` |
| D1 | Stores users, settings, Seed definitions and entries |
| R2 | Stores uploaded files |
| Dashboard | The web app where you define Seeds and editors write entries |

The same project runs on your machine with `npm run dev`, against a local D1 database and a local R2 emulation.

A scaffolded project handles HTTP requests only. It has no scheduled or queue handler, so cron-triggered automations, background CSV/JSON import, semantic indexing and periodic clean-up jobs do not run.

## Seed, Branch, entry

BeechCMS names its content model after a beech tree. A Seed is the definition of a content type, such as posts. A Branch is one typed field of a Seed, such as a title or a body. The content the tree bears, one saved post, is its Fruit. These docs, the Dashboard and the code call it an entry.

The Dashboard says **Content Types** and "field" where the code and these docs say Seed and Branch.

Seed definitions live in D1. Creating a Seed in the Dashboard creates its table, so adding a content type needs no redeploy.

## Where to go next

| You want to | Read |
|---|---|
| Build a first project and deploy it | [Your first project](/start/first-project) |
| Show entries in a frontend | [React](/start/frameworks/react), [Next.js](/start/frameworks/nextjs), [Astro](/start/frameworks/astro), [Vue](/start/frameworks/vue), [Nuxt](/start/frameworks/nuxt), [Remix](/start/frameworks/remix), [SvelteKit](/start/frameworks/sveltekit), [Hono](/start/frameworks/hono) |
| Connect an AI assistant | [Connect an AI assistant](/start/mcp) |
| Design your content model | [Schema modeling](/build/schema-modeling) |
| Write and publish content | [Content management](/manage/) |
| Look up the query builder | [Client SDK](/reference/client-sdk) |
| Call the HTTP API directly | [Public API](/reference/public-api) |
