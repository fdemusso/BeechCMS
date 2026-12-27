---
title: Restore or erase deleted entries
description: Open the Trash of a content type, restore entries or delete them for good.
type: how-to
---

# Restore or erase deleted entries

Deleted entries go to the Trash of their content type. While there, they are hidden from your website, from search and from the list, but their content is kept.

## Restore an entry

1. In the sidebar, click the content type.
2. Click **Trash** at the top of the list.
3. Click **Restore** on the entry's row.

The entry returns to the list. If another entry took its slug in the meantime, it gets a new one and a message tells you which. Check any links that used the old address.

<Shot name="trash" alt="The Trash of a content type with the Restore and Delete forever buttons" />

## Delete an entry for good

> [!WARNING]
> **Delete forever** cannot be undone. Attached media are deleted too, and the entry stays deleted even if the database is later restored from a backup.

1. In the Trash, click **Delete forever** on the entry's row.
2. Confirm.

**Restore** needs permission to update the content type, and **Delete forever** needs permission to delete from it. Without the permission, the button is disabled. See [Roles and permissions](/manage/roles-permissions).

## Read the retention column

**Retention** shows how many days an entry has left according to your site's retention setting, or **Kept indefinitely** when there is no limit. An administrator sets it in [Site settings](/manage/site-settings#set-how-long-the-trash-keeps-entries).

In a project created before 0.13.3, entries are not erased when the count reaches zero until a developer [upgrades the Worker](/build/upgrade#run-background-jobs).

## Related pages

- [Create and edit entries](/manage/content-editor#delete-an-entry)
