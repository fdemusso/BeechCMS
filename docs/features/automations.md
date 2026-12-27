---
title: How automations work
description: When a BeechCMS automation runs, in which order, with which permissions, and what happens when an action fails.
type: explanation
---

# How automations work

An automation is a rule stored in D1: a trigger, optional conditions and a list of actions. It lets someone without code access react to changes, which a [lifecycle hook](/build/business-rules) cannot do. To create one, follow [Create automations](/build/create-automations) or, for editors, [Automations](/manage/automations).

<Flow :steps="[{ title: 'Trigger', detail: 'An entry changes' }, { title: 'Conditions', detail: 'Must all hold' }, { title: 'Actions', detail: 'Run in order' }]" />

## What fires a trigger

The content handlers start automations after a create, update or delete. Publishing a draft and restoring one entry from the Trash count as updates. Public API submissions and edits fire them too.

Some writes do not fire them: bulk edit, import, bulk restore and purge. Changes made by an automation's own actions do not fire further automations, so two rules cannot loop.

## Why they run after the response

The Worker sends the response first and then runs the automations in the background. An editor or a form visitor never waits for a slow mail provider or receiver.

The cost is that nothing ties the actions to the write. The entry stays saved when an action fails. A failure is logged as `[automations] action failed`, the next action runs, and nothing is retried. If you need a guarantee, use a hook or let the receiver reconcile from the API.

## Conditions and variables

Conditions are checked before any action runs. A **Set variable** action loads other entries for the actions after it, so conditions cannot see those variables. It reads at most 10,000 entries and logs a warning when it stops there.

Templates such as `{{this.title}}` are filled when the action runs. The grammar is in the [Automations API](/reference/automations-api).

## Actions

| Action | Effect |
|---|---|
| **Webhook** | Sends an HTTP request, see [Webhook delivery](/features/webhooks) |
| **Send email** | Sends one message through the [email module](/features/email-module) |
| **Edit field** | Changes a field of the entry that triggered the rule |
| **Create entry** | Creates an entry in a Seed |
| **Set variable** | Loads data for later actions |

## Permissions

An automation acts without a signed-in user, so the checks happen around it. Managing automations needs `manage_automations` at `*`. Saving one also needs the rights its actions use, such as `content:create` on the target of **Create entry**.

A rule that reads a hidden or masked field, saved by someone who could not read such fields, is skipped at run time. The check is repeated on every run because a field can become hidden after the rule was saved. See [Roles and permissions](/manage/roles-permissions).

## Scheduled triggers

A cron trigger uses a five-field expression in UTC and needs a Worker with a `scheduled` handler. A project created with `npx @beechcms/cms` has none: you can save a cron automation there, but it never runs.

Where a handler exists, a run selects the entries that match the conditions. **Edit field** and **Create entry** run once per entry. **Webhook** and **Send email** run once for the whole batch.
