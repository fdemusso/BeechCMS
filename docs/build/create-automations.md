---
title: Create automations
description: Send an email or a webhook, or write an entry, when content changes, without deploying code.
type: how-to
---

# Create automations

An automation is a rule stored in D1: one or more triggers, optional conditions and a list of actions. It belongs to one Seed (**Content type** in the Dashboard) and needs no deploy.

You need the `manage_automations` permission, plus the content permissions the rule itself uses, such as `content:create` on the target of a create action. See [Roles and permissions](/manage/roles-permissions#automations).

## Create the rule

1. In the Dashboard, open a content type and select **Automation** in the toolbar.
2. Select **New automation** and enter a name.
3. Under **When**, choose a trigger.
4. Add conditions with **Add condition** if the rule must run only for some entries.
5. Under **Do**, add one or more actions.
6. Select **Enable**.

<Shot name="automation-editor" alt="The automation editor with a trigger, a condition and an action" />

Scripts and agents can manage the same rules with `beech.automations.*`, and the REST routes are in the [Automations API](/reference/automations-api).

## Choose the trigger

| Trigger | Runs after |
| :--- | :--- |
| **Entry created** | a new entry, including a public form submission |
| **Entry updated** | an edit, a published draft or a restore from the Trash |
| **Entry deleted** | a move to the Trash |
| **Scheduled (cron)** | a five-field cron expression, evaluated in UTC |

Bulk actions, imports and moving a Kanban card do not run automations. Writes made by an automation do not trigger other automations.

Scheduled automations fire on the deployed Worker, not under `npm run dev`: see [Run the cron handler on your machine](/reference/app-config#run-the-cron-handler-on-your-machine). A project created before 0.13.3 needs [an upgrade of its Worker](/build/upgrade#run-background-jobs) first.

## Add conditions

A condition compares a value, such as `this.status`, with another. Combine conditions with **AND** and **OR**, and negate a group with **NOT**. The operators are equality, ranges, `contains`, `starts with`, `ends with`, list membership, empty checks and a regular expression match.

A range comparison with a missing or non-numeric value is false. Conditions cannot see the value an entry had before the change, or variables set by the actions.

## Add actions

Actions run in order. A failed action is logged as `[automations] action failed`, it is not retried, and the next one runs.

| Action | What it does | Limits |
| :--- | :--- | :--- |
| **Send email** | sends an HTML email | needs an [email provider](/build/configure-email); without an API key the action is skipped |
| **Webhook** | sends an HTTP request | `https` URL on a public host, fixed text; times out after 8 seconds; see [Verify webhook signatures](/build/verify-webhooks) |
| **Edit field** | sets one Branch of the triggering entry | not localized Branches, or groups and repeaters with localized sub-fields |
| **Create entry** | creates a draft in any Seed | each mapping takes a Branch of the triggering entry, or else the literal text; no placeholders |
| **Set variable** | loads an entry or a set of entries for later actions | reads at most 10,000 entries |

## Insert values with placeholders

The recipient, subject and body of an email, the body of a webhook and the value of an edit accept `{{...}}` placeholders.

::: v-pre

| Placeholder | Value |
| :--- | :--- |
| `{{this.title}}` | the `title` Branch of the triggering entry |
| `{{author.name}}` | a field of the entry held by the variable `author` |
| `{{orders.count}}` | how many entries the variable `orders` holds |
| `{{orders.sum.total}}` | the sum of `total`; also `avg`, `min`, `max` |
| `{{orders.pluck.title}}` | a comma-separated list of up to 100 values |
| `{{orders.firstone.title}}` | a field of the oldest entry; `lastone` is the newest |
| `{{orders.count.(status=paid)}}` | a count of the matching entries only |

There is no arithmetic. A webhook body escapes each value for a JSON string, so write the quotes yourself: `"{{this.title}}"`. An email body escapes values for HTML. A missing value becomes an empty string in a webhook and `[missing]` in an email.

:::

A placeholder that names a `confidential` Branch sends its clear value to the recipient. An automation that reads hidden or masked Branches runs only if the person who last saved it could manage content types.

## Check the result

Make a change that matches the trigger, then check the mailbox or the receiver. To see failures on the deployed Worker, watch its logs:

```bash
npx wrangler tail
```

Under `npm run dev`, the same messages appear in the terminal.

## Related

- [Automations API](/reference/automations-api)
- [Automations](/features/automations)
- [Add business rules](/build/business-rules)
