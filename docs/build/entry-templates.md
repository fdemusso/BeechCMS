---
title: Create entries from templates with an agent
description: Let a script or an agent list, change and use the entry templates of a content type.
type: how-to
keywords: entry template, entry templates, entrytemplates, createEntry, prefill, create entry from template, recurring content, preset, date expression, today, now
---

# Create entries from templates with an agent

An entry template holds field values for new entries of one Seed (**Content type** in the Dashboard). A script or an agent manages templates and creates entries from them, with the same validation and permissions as the Dashboard. To use templates in the editor instead, see [Use templates](/manage/use-templates).

You need a project set up for [working with an agent](/build/local-agent) and a Seed, `posts` in this example.

## Find the operation

There is no dedicated MCP tool. The agent searches with `beech_search "entry template"` and calls `beech.entrytemplates.*` from a script.

| What you ask for | SDK call | Permission on the Seed |
| :--- | :--- | :--- |
| "Which templates do posts have?" | `list` | `content:read` |
| "Show, create, change or delete a template" | `get`, `create`, `update`, `delete` | `content:update` |
| "What would this template fill in?" | `prefill` | `content:create` and `content:read` |
| "Write this week's digest from the template" | `createEntry` | `content:create` and `content:read` |

## Write the script

Values and overrides use Branch aliases. Text and date values can hold date expressions, which are resolved when the template is used. Save this as `.beech/scripts/weekly-digest.ts`:

::: v-pre

```typescript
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

Run it as a dry run, then for real:

```bash
npx beech run weekly-digest --dry-run --json
npx beech run weekly-digest --json
```

## Check the result

The report lists both calls with the outcome `executed`, and the new draft appears in the Dashboard with today's date in its title.

## Common problems

- `400 content-validation-failed`: a required field is filled by neither the template nor the overrides. Nothing is created.
- A pending intent: creating an entry with `status: 'published'` needs [approval](/build/local-agent#approve-risky-actions) in production, like any publish.

Updating and deleting a template need no approval, and deletion is permanent.

## Related

- [Entry templates in the Internal Content API](/reference/internal-content#entry-templates): routes, request bodies, date expressions and errors.
