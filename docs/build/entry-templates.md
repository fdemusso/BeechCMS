---
title: Entry Templates
description: Named sets of pre-filled values for the entries of a content type; how an agent lists, creates, edits, deletes and uses an entry template through MCP.
keywords: entry template, entry templates, entrytemplates, createEntry, prefill, create entry from template, recurring content, preset, date expression, today, now
---

# Entry Templates

An agent manages the [entry templates](/reference/internal-content#entry-templates) of a content type and creates entries from them, with the same validation and permissions as the dashboard. There is no dedicated MCP tool: the agent finds the operations with `beech_search "entry template"` and calls `beech.entrytemplates.*` from a script. An entry template holds field values for entries of an existing content type; it is not a Seed Builder template, which creates a content type.

| What you ask for | SDK call | Permission on the seed |
|---|---|---|
| "Which templates do posts have?" | `list` | `content:read` |
| "Show, create, change or delete a template" | `get`, `create`, `update`, `delete` | `content:update` |
| "What would this template fill in?" | `prefill` | `content:create` and `content:read` |
| "Write this week's digest from the template" | `createEntry` | `content:create` and `content:read` |

Values and overrides use field aliases. Text and date values may hold date expressions, resolved when the template is used:

::: v-pre

```ts
import { defineScript } from '@beechcms/cli/sdk'

export default defineScript(async (beech) => {
  const created = await beech.entrytemplates.create('posts', {
    name: 'Weekly digest',
    values: { title: 'Digest of {{today}}' },
  })
  if (created.kind !== 'executed') return created
  const { id } = created.data as { id: string }

  // A key here replaces the template value; send {} to take the template as it is.
  return beech.entrytemplates.createEntry('posts', id, { slug: 'digest-launch', status: 'draft' })
})
```

:::

A required field that neither the template nor the overrides fill makes `createEntry` fail with `400 content-validation-failed`, and nothing is created. Updating and deleting a template wait for no approval, and deletion is permanent. Creating an entry with `status: 'published'` needs approval in production, like any other publish.

## Related

- [Internal Content API: Entry Templates](/reference/internal-content#entry-templates): routes, request bodies, date expressions and errors.
- [Working with an Agent Locally](/build/local-agent): setup, scripts and approvals.
