---
title: Build and deploy your first project
description: Create a BeechCMS project, publish an entry, read it from code and deploy it to Cloudflare.
type: tutorial
---

# Build and deploy your first project

You will run BeechCMS on your machine, create a `posts` Seed (a content type), publish one entry, read it with the client SDK and deploy the project to Cloudflare.

You need Node.js 22.19 or later and npm. The deploy steps also need a Cloudflare account.

## Create the project

```bash
npx @beechcms/cms@latest my-app
```

The wizard asks for a **Project name** and then **Configure Cloudflare credentials now?** Enter `my-app` and answer **No**: you create the Cloudflare resources when you deploy.

The scaffolder writes the project, installs its dependencies and prints the next steps.

| File | Content |
|---|---|
| `worker.ts` | The Worker entry point, which calls `createBeechWorker` |
| `wrangler.jsonc` | D1, R2, queue and Dashboard bindings, the cron trigger, and plain variables |
| `.dev.vars` | Local secrets. Git ignores it |
| `package.json` | The `dev`, `deploy` and local database scripts |
| `tsconfig.json` | TypeScript settings for the Worker |

## Start it

```bash
cd my-app
npm run dev
```

The command applies the database migrations to the local D1 database, then starts the Worker on port 8789.

## Create the administrator account

Open `http://localhost:8789/admin`. The setup wizard has three steps.

1. Choose the language, timezone and currency, then select **Next**.
2. Enter your name, email and a password of at least 8 characters, then select **Next**.
3. On a local project the wizard shows the developer setup. Leave **Load demo content into the database** unchecked and select **Complete setup**.

<Shot name="setup" alt="The BeechCMS setup wizard" />

Sign in with the email and password you chose. You see the Dashboard.

## Create the posts Seed

1. In the sidebar, open **Content Types** and select **New content type**.
2. In the **General** step, enter `Posts` as **Label**. The **Slug** fills in as `posts`.
3. Under **Public access**, turn on **Read**. Without it, the Public API answers as if the Seed did not exist. Select **Next**.
4. In the **Fields** step, type `Title` in **Field name, then Enter**, keep the **Text** type and press Enter. In the field settings, turn on **Required**.
5. Type `Body`, choose the **Rich text** type and press Enter. Select **Next**.
6. In the **Dashboard** step, keep the defaults and select **Create**.

<Shot name="content-type-fields" alt="The Fields step of a new content type" />

**Posts** appears in the sidebar. BeechCMS has created the `content_posts` table in D1.

You did not add a slug field. Every entry already has a `slug` column, filled from the title.

## Publish an entry

1. Open **Posts** in the sidebar and select **Create your first Posts**.
2. Enter `Hello BeechCMS` as the title and write a sentence in the body.
3. Select **Create**.

<Shot name="entry-editor" alt="The entry editor with a title and a body" />

The entry appears in the list. It is saved as published, so the Public API returns it, and its slug is `hello-beechcms`.

## Read the entry from code

In a second terminal, in the `my-app` folder, install the client:

```bash
npm install @beechcms/client
```

Create `read.mjs`:

```js
import { createBeechBrowserClient } from '@beechcms/client/browser'
import { renderRichText } from '@beechcms/client/richtext'

const beech = createBeechBrowserClient({
  baseUrl: process.env.BEECH_API_URL ?? 'http://localhost:8789',
  publishableKey: 'beech_pk_dev',
})

const { data, error } = await beech
  .collection('posts')
  .where({ slug: 'hello-beechcms' })
  .first()

if (error) throw new Error(error.detail)
if (!data) throw new Error('No entry with that slug')

console.log(data.title)
console.log(renderRichText(data.body))
```

```bash
node read.mjs
```

The terminal shows `Hello BeechCMS` followed by the body as HTML.

`beech_pk_dev` is the publishable key in `wrangler.jsonc`. It can only read, and only Seeds with public read, so it may appear in client code. The `browser` client is the read-only one; it also runs in Node.js.

## Create the Cloudflare resources

Sign in to Cloudflare, then create the database and the bucket:

```bash
npx wrangler login
npx wrangler d1 create my-app-db
npx wrangler r2 bucket create my-app-media
```

In `wrangler.jsonc`, replace `FILL_IN_YOUR_D1_DATABASE_ID` with the `database_id` that Wrangler prints. The names already match the ones in the file.

## Set the production secrets

Production needs its own values, not the ones in `.dev.vars`. Generate a random value with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Run each command and paste a new value when asked. If Wrangler offers to create the Worker, accept.

```bash
npx wrangler secret put JWT_SECRET
npx wrangler secret put BEECH_SECRET_KEY
npx wrangler secret put PUBLIC_TIME_TRAP_SECRET
npx wrangler secret put PRIVACY_MASTER_KEY
npx wrangler secret put MFA_ENCRYPTION_KEY
```

Start the `BEECH_SECRET_KEY` value with `beech_sk_live_`. Outside development the API refuses the local key `beech_sk_dev`.

> [!WARNING]
> Keep a copy of `PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY`, and never change them once data is stored. Protected fields can no longer be read without the first, and users with two-factor authentication can no longer sign in without the second.

## Deploy

```bash
npx beech deploy
```

The command lists the migrations that the remote database misses. Confirm them: they create the tables. It then runs `npm run deploy`, which deploys the Worker with `ENV` set to `production`. While no administrator exists, it also stores a new `SETUP_TOKEN` secret and prints a link ending in `/admin/setup#token=...`.

Open the link and complete the wizard. In production, step 3 asks for your company name and website.

If no link was printed, set `SETUP_TOKEN` yourself with `npx wrangler secret put SETUP_TOKEN`, open `<your-worker-url>/admin/setup` and enter the same value.

The deployed database has no content types yet: the Seed and the entry you created live in your local database. Create them again in the deployed Dashboard. Then read them by running the script against your Worker:

::: code-group

```bash [macOS and Linux]
BEECH_API_URL=https://my-app-api.example.workers.dev node read.mjs
```

```powershell [PowerShell]
$env:BEECH_API_URL = 'https://my-app-api.example.workers.dev'; node read.mjs
```

:::

Replace the address with the one `beech deploy` printed.

The script still sends `beech_pk_dev`. The deployed Worker accepts it, because `npm run deploy` publishes the `vars` of `wrangler.jsonc` and `BEECH_PUBLISHABLE_KEY` is one of them. For a real site, [use a key of your own](/build/deploy#set-the-production-address) in `wrangler.jsonc` and in your code.

Last, set `APP_URL` in the `vars` of `wrangler.jsonc` to that address and run `npm run deploy` again. BeechCMS builds the links in password reset and invitation emails from it.

## Next steps

- [Deploy to production](/build/deploy): custom domain, CORS, email and file uploads
- [Schema modeling](/build/schema-modeling): the other field types and relations
- [Show entries in your framework](/start/frameworks/react)
- [Roles and permissions](/manage/roles-permissions): add your team
- [Connect an AI assistant](/start/mcp)
