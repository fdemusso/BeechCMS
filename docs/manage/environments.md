---
title: Separate environments
description: Keep development, staging and production apart in one BeechCMS project.
type: how-to
---

# Separate environments

A new project has two environments: your machine, with a local database and local files, and one deployed Worker. This guide adds a staging Worker between them. For every variable and secret, see [Configuration](/reference/configuration).

## Development

`npm run dev` uses:

- a local database and local files in `.wrangler/state`
- the `vars` of `wrangler.jsonc`, overridden by `.dev.vars`

Keep local values in `.dev.vars`, which is not committed:

```ini
APP_URL=http://localhost:8789
```

Do not put the `R2_*` credentials of a real bucket there, or your local project uploads to it. `npx beech db:reset` empties the local environment.

## Production

The top level of `wrangler.jsonc` describes production, set up as in [Deploy a project](/build/deploy). `npm run deploy` publishes it with `ENV=production`.

## Staging

Add an `env.staging` block to `wrangler.jsonc`. Variables and bindings are not inherited by an environment, so repeat all of them with their own names:

```jsonc
"env": {
  "staging": {
    "name": "<project-name>-api-staging",
    "vars": {
      "ENV": "production",
      "CORS_ORIGINS": "https://staging.example.com",
      "BEECH_PUBLISHABLE_KEY": "beech_pk_staging_replace_me",
      "APP_URL": "https://cms-staging.example.com"
    },
    "d1_databases": [
      {
        "binding": "DB",
        "database_name": "<project-name>-staging-db",
        "database_id": "<staging-database-id>",
        "migrations_dir": "node_modules/@beechcms/api/migrations"
      }
    ],
    "r2_buckets": [
      { "binding": "MEDIA_BUCKET", "bucket_name": "<project-name>-staging-media" }
    ],
    "queues": {
      "producers": [{ "binding": "QUEUE", "queue": "<project-name>-staging-jobs" }],
      "consumers": [{ "queue": "<project-name>-staging-jobs", "max_batch_timeout": 5 }]
    }
  }
}
```

The `assets`, `main`, `triggers` and `compatibility_date` settings are inherited. Set `ENV` to `production` so that staging behaves like production.

Create the resources and copy the database id into the block:

```bash
npx wrangler d1 create <project-name>-staging-db
npx wrangler r2 bucket create <project-name>-staging-media
npx wrangler queues create <project-name>-staging-jobs
```

Set each secret with `--env staging`, using values that differ from production:

```bash
npx wrangler secret put JWT_SECRET --env staging
npx wrangler secret put BEECH_SECRET_KEY --env staging
npx wrangler secret put PUBLIC_TIME_TRAP_SECRET --env staging
npx wrangler secret put PRIVACY_MASTER_KEY --env staging
npx wrangler secret put MFA_ENCRYPTION_KEY --env staging
npx wrangler secret put SETUP_TOKEN --env staging
```

For uploads, also set the four `R2_*` secrets for the staging bucket and give it a [CORS policy](/build/deploy#allow-uploads-from-the-browser).

Apply the migrations and deploy:

```bash
npx wrangler d1 migrations apply <project-name>-staging-db --remote --env staging
npx wrangler deploy --minify --env staging
```

Open `https://<staging-address>/admin/setup` and enter the value of `SETUP_TOKEN`. `npx beech deploy` and `npx beech setup:cloudflare` work on the top level only, so use Wrangler for staging.

## Move content types between environments

The databases are separate. To bring the content types of one to another, export a manifest and apply it through the API of the target:

```bash
npx beech schema export --remote
npx beech schema apply --api-url https://<staging-address>
```

`schema export --remote` reads the production database. The manifest carries content types, not entries, files or accounts. See [Schema manifest](/build/schema-manifest).
