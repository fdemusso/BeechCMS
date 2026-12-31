---
title: Organize entry lists with views and filters
description: Add table, kanban and gallery views, filter, sort and group entries, and edit several entries at once.
type: how-to
---

# Organize entry lists with views and filters

A view is one saved way of looking at the entries of a content type. Its tab sits above the list.

> [!NOTE]
> Views are shared. What you change in a view is what your colleagues see. Changes are saved only if your role can update the content type.

## Add, rename, reorder and delete views

1. Point at the view tabs and click **+** (**Add view**).
2. Choose **Table**, **Gallery** or **Kanban**. A choice is greyed out when the content type does not allow it.

To rename a view, open **View settings** (the gear icon), type in **View name** and press Enter. To reorder views, drag their tabs. To delete one, right-click its tab, choose **Delete view** and confirm. Entries are not affected. You cannot delete the only **Table** view.

## Filter entries

1. Click the filter icon and choose a column.
2. Click the filter that appears above the list.
3. Choose a condition, enter a value and click **Add filter**. One column takes up to three conditions.

<Shot name="content-filters" alt="A filter above the table with its condition menu open" />

The conditions depend on the field. Numbers and dates can be compared (**Greater than**, **Less than**, **Equals** and so on), and text can be searched with **Contains**. **Is empty** and **Is not empty** find missing or present values.

To remove a column's conditions, open the filter and click **Remove all**. The trash icon on the filter removes the column from the filters.

## Sort and search

Click the sort icon and choose a column. Choose **Invert order** to switch between ascending and descending. A kanban board has no sort.

The magnifying glass searches the list. It is disabled for content types that are not searchable.

## Change how a view looks

Open **View settings**. What you find there depends on the view:

| Setting | What it does |
| --- | --- |
| **Group** | Collects entries by a field, such as a choice, a yes/no field, or a date by **Day**, **Month** or **Year**. |
| **Visible columns** | Shows or hides columns. |
| **Rows** | Sets how many entries a page shows, up to 100. |
| **Density** | Sets row height: **Compact**, **Normal** or **Comfortable**. |
| **Conditional colors** | Colors entries or fields that match a condition. |

In a table, you can also drag column headers to reorder them, drag their edges to resize them, and right-click a header to group by it. A grouped table loads at most 100 entries.

## Color entries with rules

1. In **View settings**, choose **Conditional colors** and add a rule.
2. Give it a **Rule name**, then set the **Color condition**.
3. Choose a **Color preset** and, under **Apply to**, **Field** or **Whole item**.

Rules work on choice, number, date, yes/no and tags fields, and apply from top to bottom.

## Use a kanban board

A kanban board shows one column for each value of a field, which you choose with **Group by column** in **View settings**. It works with a yes/no field or a single-choice field that has a list of options. Translated fields and the publication status cannot be used.

Drag a card to another column to change the value. **New entry in…** creates an entry already set to that column's value.

A kanban board is not available when the content type has drafts turned on, or has no suitable field.

<Shot name="content-kanban" alt="Support tickets on a kanban board with one column for each status" />

## Use a gallery

A gallery shows entries as cards. Click a card to open it. When the gallery is grouped, you see folders first: open one to see its entries. **Customize folder** changes a folder's name, description, color and icon.

<Shot name="content-gallery" alt="Articles as cards in a gallery" />

## Edit several entries at once

1. In a table, tick the entries.
2. Open the row menu and choose **Edit selected**.
3. Choose one **Field** and its new value, then click **Next**.
4. Check the list and click **Update N entries**.

Every selected entry gets the value you see in the form. If you leave a checkbox unticked, it is turned off on all of them.

**Next** stays disabled while a file is uploading or a JSON value is not valid.

Translated, hidden and protected fields are not offered.

| Result | What to do |
| --- | --- |
| **No entry was updated.** | The reason is shown below. Click **Back**, correct the value and try again. |
| Some entries failed | Click **Download failure report** to save a list of them. |
| **The server did not confirm the update.** | Some entries may already have the new value. Check the list before you try again. |

To delete the selection instead, choose **Delete** in the same menu.

## Related pages

- [Create and edit entries](/manage/content-editor)
- [Import and export](/manage/import-and-export)
- [Automations](/manage/automations)
