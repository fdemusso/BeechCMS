---
title: Development setup
description: For contributors. Run the BeechCMS monorepo locally, with its commands, Docker services, terminal UI and deploy steps.
type: how-to
---

# Development setup

This page is for contributors to the BeechCMS repository. To build a site with BeechCMS, start with the [first project](/start/first-project) instead.

## Prerequisites

- Node.js 22.19 or later.
- pnpm, through `corepack enable`. The version is pinned in the root `package.json`.
- Docker, running.

## Set up

```bash
git clone https://github.com/fdemusso/BeechCMS.git
cd BeechCMS
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars
pnpm build
pnpm beech dev
```

The build comes first because the API Worker serves the Dashboard from `apps/dashboard/dist`. `beech dev` starts the Docker services, applies the local D1 migrations, then runs the API on port 8789 and the Dashboard on [http://localhost:5173](http://localhost:5173). It fills in `PRIVACY_MASTER_KEY`, `MFA_ENCRYPTION_KEY` and `BEECH_SECRET_KEY` in `.dev.vars` when they are missing. Variables are described in the [configuration reference](/reference/configuration).

## Commands

Run them from the repository root as `pnpm beech <command>`.

| Command | Action |
|---|---|
| `beech dev`, `beech start` | Start Docker, the API and the Dashboard. `--plain` prints linear logs |
| `beech dev:stop` | Stop the containers and keep their data |
| `beech dev:reset` | Remove the containers and their volumes |
| `beech dev:tunnel` | Print the public tunnel URL |
| `beech db:migrate` | Apply pending migrations to the local D1 database |
| `beech db:reset` | Delete local Wrangler state and apply all migrations again |
| `beech reset` | Reset the database, the Docker stack or both: `--db`, `--docker`, `--all`, `--yes` |
| `beech logs <service>` | Follow the logs of `mailpit`, `db` (or `sqlite`), `tunnel` or `storage` (or `minio`) |
| `beech mailpit:clear` | Empty the local mail inbox |
| `beech test` | Run tests: `--tier`, `--diff`, `--coverage`, see [Testing](/testing) |
| `beech test:perf` | Run the k6 load suite |
| `beech lint` | Check test placement, then run ESLint in every workspace |
| `beech doctor` | Run React Doctor |
| `beech sonar [scan\|up\|mcp\|stop\|reset]` | Analyze the checkout with a local SonarQube on port 9010. `scan` is the default and `--coverage` runs the tests first; `mcp` prints the MCP server settings, `stop` keeps the history, `reset --yes` deletes it |

Any other command is forwarded to the published CLI, described in [CLI workflows](/build/cli-workflows).

The root `package.json` also has checks with no `beech` form: `pnpm type-check`, `pnpm lint:design`, `pnpm lint:migrations`, `pnpm lint:determinism` and `pnpm knip`.

## Docker services

The services are defined in `docker/docker-compose.yml` and listen on the loopback address.

| Service | Ports | Use |
|---|---|---|
| MinIO | 9000 API, 9001 console (`beechdev` / `beechdevsecret`) | Stands in for R2 |
| Mailpit | 1025 SMTP, 8025 web | Catches outgoing mail |
| SQLite Web | 8080 | Read-only view of the local D1 database |
| Webhook Tester | 8084 | Receives outgoing webhooks |
| cloudflared | none | Public `trycloudflare.com` URL for port 8789 |

The tunnel makes your local API reachable from the internet while the stack runs.

## Terminal UI

In an interactive terminal, `beech dev` opens a full-screen UI. Set `BEECH_DEV_PLAIN=1` or pass `--plain` for plain logs.

| Key | Action |
|---|---|
| `1` to `7` | Status, API logs, Dashboard logs, Core logs, System logs, Endpoints, Versions |
| `Tab`, `Shift+Tab`, `←`, `→` | Change tab |
| `↑`, `↓`, `PageUp`, `PageDown` | Scroll |
| `r` | Restart the API and the Dashboard |
| `d`, `x` | Expand or dismiss an error |
| `q`, `Ctrl+C` | Stop and quit |

## Database changes

The SQL files in `apps/api/migrations/` define the system tables. Content tables are created from Seeds by the engine. Add a change as a new file with the next number, never edit an applied one, then run `pnpm beech db:migrate`. `pnpm lint:migrations` checks the numbering.

## TypeScript versions

The Dashboard and the packages use TypeScript 7; the repository root stays on 5.9. `typescript-eslint` cannot read TypeScript 7 yet, so ESLint parses `.ts` and `.tsx` files with a no-op parser. Run `pnpm type-check` for type errors.

## Deploy from the monorepo

The configuration is `apps/api/wrangler.jsonc`. Before the first deploy:

1. Create the D1 database and put its ID in the file.
2. Fill in the placeholder domains under `env.production`.
3. Repeat `d1_databases` and your other bindings under `env.production`. Wrangler does not copy bindings into a named environment, and the shipped section declares only variables.
4. Set the secrets listed in that file with `npx wrangler secret put <NAME> --env production`.

Then build, apply the migrations and deploy:

```bash
pnpm build
pnpm --filter @beechcms/api exec wrangler d1 migrations apply beech-db --remote --env production
pnpm --filter @beechcms/api run deploy
```

The `deploy` script runs `wrangler deploy --minify --env production`. In CI, run the same three commands with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set.
