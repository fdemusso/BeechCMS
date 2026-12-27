---
title: Connect an AI assistant
description: Connect an MCP client such as Claude Code to your BeechCMS project.
type: how-to
---

# Connect an AI assistant

Let an assistant inspect your Seeds, plan additive schema changes and run scripts with your permissions, through the `@beechcms/mcp` server.

You need:

- a [scaffolded project](/start/first-project) with `npm run dev` running and an account created
- Node.js 22.19 or later
- an MCP client, such as Claude Code, Claude Desktop or Cursor

The schema tools need the `manage_seeds` permission. The first account you create has it.

## Set the Dashboard address

A new project sets `APP_URL` to `http://localhost:5173` in `wrangler.jsonc`. The sign-in flow sends your browser to the consent page at that address, where nothing is listening.

Add this line to `.dev.vars`, which only affects your machine:

```bash
APP_URL=http://localhost:8789
```

Restart `npm run dev`.

## Add the server to your client

For Claude Code, run this in the project folder:

```bash
npx beech agent setup
```

It writes the `beechcms` entry in `.mcp.json`, an agent skill in `.claude/skills/beechcms-scripts/SKILL.md` and an example script in `.beech/scripts/`. Files you have changed are left as they are unless you pass `--force`. Restart Claude Code.

For other clients, add the server to their MCP configuration file:

```json
{
  "mcpServers": {
    "beechcms": {
      "command": "npx",
      "args": ["-y", "@beechcms/mcp@latest"],
      "env": {
        "BEECH_API_URL": "http://localhost:8789"
      }
    }
  }
}
```

## Allow access

Ask the assistant:

```text
List the seeds and tell me who I am.
```

On the first tool call your browser opens. Sign in if asked, review the permissions and select **Allow access**. The assistant then lists your Seeds and your permissions.

`beech run` uses a separate client and asks for its own consent the first time.

## Approve risky actions

A destructive action does not run when the assistant asks for it. It waits until you approve it, either in the dialog your client shows or in **Settings**, **Connected apps**, **Pending agent actions**. A pending request expires after 10 minutes. In production, publishing also needs approval.

## Connect to a deployed project

Set `BEECH_API_URL` to your Worker address. `APP_URL` on the deployed Worker must be that same address, or the consent page opens somewhere else.

## Fix common problems

| Symptom | Fix |
|---|---|
| The browser opens on port 5173 and the page does not load | Set `APP_URL` as described above, then restart `npm run dev` |
| `ECONNREFUSED` | Start the project with `npm run dev` |
| `invalid_client` | Apply the migrations: `npm run db:migrate:local` |
| `insufficient_scope` | Revoke the app under **Settings**, **Connected apps**, and allow access again |

For the tools, permissions and environment variables, see the [MCP server reference](/reference/mcp-server). For scripts and the approval workflow, see [Work with a local agent](/build/local-agent).
