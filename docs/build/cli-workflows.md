---
title: CLI commands
description: Every command and flag of the beech CLI in a BeechCMS project.
type: reference
---

# CLI commands

A new project has `@beechcms/cli` in its development dependencies. Run `npx beech <command>` from the project folder. `--help` or `-h` prints the help, and an unknown command prints it and exits with `1`.

`db`, `schema`, `types`, `agent`, `keys` and `hooks` commands accept a space or a colon: `beech db migrate` is `beech db:migrate`. Commands for working on BeechCMS itself are in [Development](/resources/development).

## Create a project

```bash
npx @beechcms/cms@latest <project-name>
```

| Flag | Effect |
| :--- | :--- |
| `--yes`, `-y` | Asks no questions. This is also the behaviour outside an interactive terminal. |
| `--no-install` | Does not install dependencies. |

## Project

### init

`npx beech init` checks that `worker.ts` (or `worker.js`), the Wrangler configuration and `.dev.vars` exist. It writes `PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY` to `.dev.vars` when they are missing or empty, never over a value. It prints the publishable key and whether the secret key is set. It does not touch the database, and exits with `1` if a file is missing.

| Flag | Effect |
| :--- | :--- |
| `--remote` | Skips `.dev.vars`. |

### update

`npx beech update` installs the latest `@beechcms/api` and `@beechcms/core`, then applies the local migrations. See [Upgrade a project](/build/upgrade). No flags.

#### Moving a 0.10.x project to publishable and secret keys

```bash
npx beech keys:migrate
```

Run it from the project root. It removes `PUBLIC_READ_API_KEY`, `PUBLIC_WRITE_API_KEY`, `JWT_SECRET` and `PUBLIC_TIME_TRAP_SECRET` from the `vars` of `wrangler.jsonc` or `wrangler.json` and adds `BEECH_PUBLISHABLE_KEY` there. `JWT_SECRET`, `BEECH_SECRET_KEY` and `PUBLIC_TIME_TRAP_SECRET` go to `.dev.vars`. `PRIVACY_MASTER_KEY` and `MFA_ENCRYPTION_KEY` are not touched.

- The committed secrets get new values, because the old ones are in the Git history. Everyone signs in again.
- It prints the production steps and runs none of them. Run `npm run deploy` first, then `npx wrangler secret put` for the three names: Cloudflare refuses a secret whose name is still a plain-text variable.
- It stops without writing when `wrangler.jsonc` or `.dev.vars` is missing or `vars` cannot be edited safely, and it refuses the old names inside `env.<name>.vars`. A second run changes nothing.

## Database

### db:migrate

`npx beech db:migrate` applies the migrations to the local database, through the `db:migrate:local` script of the project. No flags. For the remote database, use [`beech deploy`](#deploy) or `npm run db:migrate:remote`.

### db:reset

`npx beech db:reset` runs the `db:reset:local` script, or removes `.wrangler/state` when there is none. It deletes all local data, including local files. No flags.

## Types

Both commands read the content types from D1, the local database unless you pass `--remote`.

### types generate

`npx beech types generate` (`beech types:generate`) writes `beech.generated.ts`, with `SeedRegistryTypes` and a `SCHEMA_FINGERPRINT` constant. Pass the constant to `@beechcms/client` as `schemaFingerprint`: a build made from an older schema then gets a `409 schema_drift` problem.

| Flag | Effect |
| :--- | :--- |
| `--local`, `--remote` | Database to read. Default local. |
| `-o`, `--output`, `--out <file>` | Destination. Default `beech.generated.ts`. |
| `--db <name>` | D1 database name. Default: the first one in the Wrangler configuration. |

`beech gen-types`, `beech gen:types`, `beech generate:types` and `beech gen types typescript` do the same, but print to stdout when you give no destination.

### types check

`npx beech types check` (`beech types:check`) compares the file with the database and writes nothing. It exits with `1` when the file is missing or out of date. It takes `--remote`, `-o`/`--output`/`--out <file>` and `--db <name>`.

## Schema

The manifest is `beech.schema.ts`: export it, review it in Git, compare, plan, apply. See [Schema manifest](/build/schema-manifest). Loading a manifest needs Node 22.18 or later.

`export`, `diff`, `audit` and `migrate` read D1 directly and take `--remote` and `--db <name>`. `plan` and `apply` go through the API of a running project.

### schema export

`npx beech schema export` (`beech schema:export`) writes the current schema.

| Flag | Effect |
| :--- | :--- |
| `--out`, `-o <file>` | Destination. Default `beech.schema.ts`. |
| `--stdout` | Prints instead of writing. |

### schema diff

`npx beech schema diff` (`beech schema:diff`) compares the manifest with the deployed schema, and the definitions with the physical tables. `--manifest <file>` chooses the manifest. It exits with `1` on any difference.

### schema audit

`npx beech schema audit` (`beech schema:audit`) checks how relation fields are stored and lists field definitions in the format used before 0.9. It changes nothing and exits with `1` when it finds something.

| Finding | Meaning |
| :--- | :--- |
| `wrong_storage` | Values are stored in the shape of an earlier definition. |
| `missing_storage` | The column or table the definition needs does not exist. |
| `fk_target_mismatch` | The foreign key points at another content type. |
| `fk_on_delete_mismatch` | The foreign key has another delete rule. |

Values counted as stranded are no longer read by the API but are still stored. Do not drop their column or table.

### schema migrate

`npx beech schema migrate` (`beech schema:migrate`) converts content types saved before 0.9: a `text` field with `options` becomes a single-choice `tags` field, and string options become `{ value, color }` objects. Without `--apply` it prints the plan, writes nothing and exits with `1` while work is pending.

| Flag | Effect |
| :--- | :--- |
| `--apply` | Writes. It can be run again after an interruption. |

Stored values outside the options are reported and left in place. A content type with a field it cannot convert safely is not changed and is listed as a manual step. After applying, run `types generate` again.

### schema plan

`npx beech schema plan` (`beech schema:plan`) shows what applying the manifest would do. It writes nothing and exits with `1` when a content type cannot be applied.

| Flag | Effect |
| :--- | :--- |
| `--manifest <file>` | Manifest to read. |
| `--api-url <url>` | API to call. |

### schema apply

`npx beech schema apply` (`beech schema:apply`) applies the manifest. It only adds: it never drops, renames or retypes, and it keeps content types that the manifest does not list. A content type that did not change is skipped, unless its search index has to be rebuilt. It takes `--manifest`, `--api-url` and `-y`/`--yes`. Outside an interactive terminal it needs `--yes`.

The default API address is `BEECH_API_URL` from the environment, then from `.dev.vars`, then `http://localhost:8789`. The first run opens the browser to authorize the CLI. You can revoke the grant in **Settings** → **Connected apps**.

## Agents and scripts

### agent setup

`npx beech agent setup` (`beech agent:setup`) writes the `beechcms` entry of `.mcp.json`, an agent skill, `.beech/scripts/README.md` and an example script, and adds `@beechcms/cli` to the development dependencies. It does not replace a file you changed.

| Flag | Effect |
| :--- | :--- |
| `--force` | Replaces files that differ. |
| `--api-url <url>` | API the agent connects to. |

### run

`npx beech run <name|path>` executes `.beech/scripts/<name>.ts` with the permissions of the signed-in user and prints a report. It needs Node 22.18 or later. See [Work with an agent locally](/build/local-agent).

| Flag | Effect |
| :--- | :--- |
| `--arg <key=value>` | Argument for the script. Repeatable. |
| `--dry-run` | Records every write and sends none. |
| `--json` | Prints the report as one JSON document. |
| `--out <file>` | Writes the report to a file. |
| `--api-url <url>` | API to call. |

The exit code is `0` when the status is `ok`, including actions waiting for approval, and `1` otherwise. An unknown flag is an error.

| Report field | Meaning |
| :--- | :--- |
| `version` | Format version. |
| `script` | Script path, relative to the current folder. |
| `status` | `ok` or `error`. |
| `dryRun` | `true` with `--dry-run`. |
| `apiUrl` | API the script ran against. |
| `durationMs` | Run time. |
| `result` | What the script returned, or `null` on error. |
| `error` | `code`, `message`, `status` and `operationId`, or `null`. Besides API codes: `script_load_failed`, `sdk_unresolved`, `invalid_script`, `script_error`, `result_not_serializable`. |
| `logs` | Lines from `context.log` and `console.log`. |
| `calls` | Every SDK call, with its outcome. |
| `pendingIntents` | Actions that did not run and wait for approval. |

A script that writes the Dashboard layout must pass the version it read: `beech.layout.update(body, { ifMatch })` and `beech.layout.reset({ ifMatch })`, where `ifMatch` is the `updatedAt` of `beech.layout.get()`, or `null` for a first save. If someone saved in between, the call fails with `409 layout-conflict`: read again and reapply. See [Dashboard layout API](/reference/dashboard-layout).

## Code generation

### forms

`npx beech forms` (also `form`, `forms:add`) writes a form component for a content type. It asks questions unless you pass `--yes` or `--json`.

| Flag | Effect |
| :--- | :--- |
| `--seed <slug>` | Content type. Required with `--yes` or `--json`. |
| `--framework <name>` | `react`, `vue`, `svelte` or `vanilla`. Default `react`. Another value produces a web component. |
| `--mode <mode>` | `styled` (default) or `headless`. |
| `--out <path>` | Destination. Default `src/components/BeechForm` with the extension of the framework. |
| `--yes`, `-y` | Takes the defaults of the other flags without asking. |
| `--json` | Skips the questions too. |

```bash
npx beech forms --seed posts --framework react --out src/components/PostForm.tsx
```

### hooks init

`npx beech hooks init` (`beech hooks:init`) writes `hooks.ts` and connects it to `worker.ts` if that file is unchanged, otherwise it prints the lines to add. `--force` replaces an existing file. See [Business rules](/build/business-rules).

## Cloudflare

### setup:cloudflare

`npx beech setup:cloudflare` (`setup:cf`) creates the D1 database, the R2 bucket and the queue named in `wrangler.jsonc`, writes the database id into it and sets the R2 and setup token secrets. Run `npx wrangler login` first. See [Deploy a project](/build/deploy#create-the-database-the-bucket-and-the-queue).

| Flag | Effect |
| :--- | :--- |
| `--name <name>` | Renames the database to `<name>-db` and the bucket to `<name>-media` in `wrangler.jsonc`. The scripts of `package.json` keep the old database name, so change them too. |
| `--yes`, `-y` | Asks no questions, so no R2 credentials are set. |

### deploy

`npx beech deploy` lists the pending migrations of the remote database and asks before it applies them. It then runs `npm run deploy`. While no administrator exists it issues a `SETUP_TOKEN` and prints the wizard link. Last, it requests `/admin`.

It exits with `1`, before it deploys, when you refuse, when a migration fails, when Wrangler cannot read the database, or when migrations are pending and there is no interactive terminal.

| Flag | Effect |
| :--- | :--- |
| `--skip-check` | Skips the request to `/admin`. |
| `--skip-seed` | Deprecated, does nothing. |
