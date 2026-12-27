---
title: Create automations
description: For administrators. Run actions when entries are created, updated or deleted.
type: how-to
---

# Create automations

An automation belongs to one content type. When something happens to an entry, it checks your conditions and runs your actions.

> [!NOTE]
> In a project created with `npx @beechcms/cms` on version 0.13.2, **Scheduled (cron)** automations can be saved but never run. Automations triggered by creating, updating or deleting an entry do run.

You need permission to manage automations. Saving one also needs the [permissions its conditions and actions use](/manage/roles-permissions#automations).

## Create an automation

1. Open the content type in a table or gallery view and click the automation icon.
2. Click **New automation** and give it a name.
3. Under **When**, click **Add trigger** and choose **Entry created**, **Entry updated**, **Entry deleted** or **Scheduled (cron)**. You can add several.
4. Optionally, click **Add condition**.
5. Under **Do**, click **+ Add action**.
6. Click **Enable**.

<Shot name="automations-panel" alt="The Automations panel of a content type" />

<Shot name="automation-editor" alt="The automation editor with a trigger, a condition and an action" />

## Add conditions

Each condition compares a field with a value, for example "equals", "contains", "greater than" or "is empty". Combine them with **AND** or **OR**, reverse one with **NOT**, and use **Group with alternative** to nest them.

## Choose actions

| Action | What it does |
| --- | --- |
| **Send email** | Sends a message with a recipient, subject and body. Offered only if email is set up for your site. |
| **Webhook** | Sends a request to an `https://` address. Private and local addresses are refused. |
| **Edit field** | Changes a field of the entry. |
| **Create entry** | Creates an entry of another content type. |
| **Set variable** | Looks up entries so that later actions can use their values. |

In text boxes you can insert values of the entry. The hint under each box shows how.

## Turn off, edit or delete

In the **Automations** panel, the switch turns an automation off and on. The pencil opens it, and **Save** stores your changes.

> [!WARNING]
> The trash icon deletes an automation immediately, without asking for confirmation.

The Dashboard has no history of past runs. If an action did not happen, check that the automation is on and its conditions match, then ask whoever runs your site to look at the server logs.

## Related pages

- [Create and change content types](/manage/content-types)
