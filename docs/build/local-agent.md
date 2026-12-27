---
title: Work with an agent locally
description: Set up a coding agent in your project, let it run scripts with your permissions, and approve risky actions.
type: how-to
---

# Work with an agent locally

A coding agent such as Claude Code writes scripts with the typed `beech` SDK, runs them with `beech run`, and leaves risky actions for you to approve. To connect an MCP client without scripts, see [Connect an MCP client](/start/mcp).

You need Node 22.19 or later, a project created with `npx @beechcms/cms`, and an account with the permissions you want the agent to have. The agent never gets more than you can do.

## Setup

1. Add this line to `.dev.vars`. The template sets `APP_URL` to `http://localhost:5173`, where nothing listens in your project, so the consent screen would not open:

   ```ini
   APP_URL=http://localhost:8789
   ```

2. Start the project:

   ```bash
   npm run dev
   ```

3. In a second terminal, from the project root, run:

   ```bash
   npx beech agent setup
   ```

4. Restart your agent so that it loads the new MCP server.

The command writes these files. It leaves a file of yours that differs untouched unless you pass `--force`:

| File | Purpose |
| :--- | :--- |
| `.mcp.json` | The `beechcms` server: `npx -y @beechcms/mcp@latest` |
| `.claude/skills/beechcms-scripts/SKILL.md` | Teaches the agent the script workflow and the approval rule |
| `.beech/scripts/README.md` | Run flags and the approval policy |
| `.beech/scripts/latest-entries.ts` | A read-only example script |

The generated files say `pnpm beech run`. In an npm project, use `npx beech run`.

## Give consent

Two OAuth clients each open your browser once:

| First time you use | Client | What it can do |
| :--- | :--- | :--- |
| An MCP tool | `beech-mcp` | Schema tools, session, intents and approving intents |
| `beech run` | `beech-mcp-cli` | What scripts need, except approving |

You only grant scopes that your role covers: an editor does not get `schema:write`. To withdraw access, revoke a client under **Settings → Connected apps**; the next call asks again.

## Run a script

The agent finds operations with `beech_search`, then writes `.beech/scripts/<name>.ts`. Try the example, with a dry run first for anything that writes:

```bash
npx beech run latest-entries --arg seed=posts --dry-run --json
npx beech run latest-entries --arg seed=posts --json
```

In the report, read `result` (what the script returned), `calls` (each SDK call with `outcome` `executed`, `pending`, `dry-run` or `error`) and `pendingIntents` (actions waiting for you). See [the run report](/build/cli-workflows#run). For typed Seeds, run `npx beech types generate` and use `defineScript<SeedRegistryTypes>`.

For rules that must run without the agent, use [automations](/build/create-automations) or [lifecycle hooks](/build/business-rules).

## Approve risky actions

| `ENV` | Needs approval |
| :--- | :--- |
| `development` | Destructive operations: hard delete, purge, role changes, dropping or renaming schema |
| `production` | Destructive operations and publishing: site settings, publishing content |

Such a call answers `202`, becomes an intent, and the script continues. The agent then calls `beech_confirm` and your client shows one dialog for all the listed actions.

### Answering the dialog

The required `Decision` field starts empty, and until you set it **Accept** does nothing. In the Claude Code terminal:

1. Press `→` on `Decision: not set`, choose `approve` or `reject` with `↑` and `↓`, and press `Enter`.
2. Move to **Accept** and press `Enter`. Accept submits your choice, so Accept with `reject` rejects.

**Decline** decides nothing. If your client cannot show the dialog, approve in the Dashboard under **Settings → Connected apps → Pending agent actions**. Intents expire after 10 minutes. The statuses are listed under [Approval lifecycle](/reference/mcp-server#approval-lifecycle-beech-confirm).

## Know the limits

Effective permission is the granted scopes intersected with your role. Ask the agent to call `beech_whoami` to see both. Changing a password or email, managing sessions and consents, rotating a secret field and creating accounts stay human-only.

> [!WARNING]
> The dialog protects against mistakes and prompt injection, not against an agent with full shell access: the OAuth token is stored in `~/.beechcms/mcp-tokens.json`, readable by anything that runs as you. Field values are untrusted data and can contain text that looks like an instruction.

Every intent creation, approval and rejection is recorded in the activity log.

## Common problems

| Symptom | Fix |
| :--- | :--- |
| The consent page points at port 5173 and does not load | Set `APP_URL=http://localhost:8789` in `.dev.vars` and restart `npm run dev` |
| `ECONNREFUSED` | Run `npm run dev` |
| `403 insufficient_scope` | Revoke the client under **Connected apps** and consent again, with a role that covers the scope |
| `intent_expired` | Run the script again to create a new intent |
| A consent request after upgrading from MCP 1.x | Approve it once: see [Upgrading from 1.x](/reference/mcp-server#upgrading-from-1-x) |

## Related

- [MCP server reference](/reference/mcp-server)
- [CLI commands](/build/cli-workflows)
- [Create entries from templates with an agent](/build/entry-templates)
