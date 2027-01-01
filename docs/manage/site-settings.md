---
title: Configure site settings
description: For administrators. Set site identity, regional defaults, Trash and activity log retention and content languages, check storage and manage connected apps.
type: how-to
---

# Configure site settings

Click **Settings** at the bottom of the sidebar. The **Site** page appears only if you manage users on all content, and **Storage** only if you can view analytics. See [Roles and permissions](/manage/roles-permissions).

## Set the site identity and regional defaults

In **Site**, fill in **Site Title / Company Name**, **Company Abbreviation** and **Company Website**. Under **Site Defaults**, choose the **Default Language**, **Default Timezone** and **Default Currency**. Click **Save changes**.

The timezone decides what "today" means in [template dates](/manage/use-templates#use-dates-relative-to-today).

<Shot name="site-settings" alt="The Site page of the settings dialog" />

## Set how long the Trash keeps entries

In **Trash**, enter **Retention (days)** and click **Save changes**. `0` means entries are never erased automatically.

## Set how long the activity log is kept

In **Activity log**, enter **Activity (days)** and **Security events (days)**, then click **Save changes**. `0` keeps entries forever, which is the default. The shortest period is 30 days. Erased entries cannot be recovered. See [what each period covers](/manage/data-handling#set-retention).

## Add content languages

Content languages are the languages editors can translate translated fields into.

1. Under **Content languages**, type a code such as `en`, `fr` or `pt-BR` in **Add a language** and click **Add**.
2. To change the default, click **Make default**. The default language is shown wherever a translation is missing.
3. Click **Save languages**.

Removing a language does not delete its translations. They return if you add it again. The default language cannot be removed.

## Check storage

**Storage** shows the space used and the number of files, compared with the free monthly allowance of the storage service. Beyond the allowance, storage is billed. **Review unused files** opens the [media library](/manage/media-library#find-a-file) with the unused files.

If the page warns **Private files are publicly reachable**, send the warning text to whoever runs your site straight away.

<Shot name="storage" alt="The Storage page with space used and file count" />

## Manage connected apps and agent actions

**Connected apps** is available to every user, for their own connections.

- **Pending agent actions** lists what an AI agent asked to do for you. Click **Review**, then **Approve and run** or **Reject**. Nothing runs without your approval, and a request expires after 10 minutes. If the entry or its draft changed after the agent asked, approving does nothing and the Dashboard tells you: ask the agent to try again.
- **Connected apps** lists the applications you authorized. The trash button ends one's access immediately, and the actions it left waiting can no longer be approved.

<Shot name="connected-apps" alt="Pending agent actions and connected apps" />

## Related pages

- [Manage your account and preferences](/manage/account)
- [Environments](/manage/environments)
