---
title: Create and change content types
description: For administrators. Define a content type and its fields in the Dashboard, and change or delete it safely.
type: how-to
---

# Create and change content types

A content type defines what one kind of entry contains. You need permission to manage content types. See [Roles and permissions](/manage/roles-permissions).

Open **Content Types** in the sidebar. The **Source** column says where each type comes from: **Created here** in the Dashboard, or **Defined in code** by your developers.

<Shot name="content-types" alt="The list of content types" />

## Create a content type

1. Click **New content type**.
2. In **General**, enter the **Label** (for example, Article), the **Slug** and the **Label (plural)**. You can also pick an icon. The slug cannot be changed later.
3. Turn on **Enable drafts** if editors should be able to [save unpublished work](/manage/drafts). A content type with drafts cannot have a kanban board.
4. Set **Public access**, described below. Click **Next**.
5. In **Fields**, add your fields and click **Next**.
6. In **Dashboard**, set how the type appears, and click **Create**.

<Shot name="content-type-new" alt="The General step of a new content type" />

### Public access

These switches apply to visitors who are not signed in, through your website's connection to Beech. Leave them off unless a developer asks for them.

| Switch | Effect |
| --- | --- |
| **Read** | Anyone can read entries. |
| **Create** | Anyone can submit new entries. |
| **Edit** | Anyone can change existing entries. |

Only public fields are exposed. Signed-in users follow their roles.

### Add fields

To begin with a ready set, choose under **Start from**: **Person**, **Event**, **Article** or **Contact request**. You can change the fields afterwards.

To add a field, type its name, choose a type and click **Add**. The types are **Text**, **Rich text**, **Number**, **Boolean** (yes or no), **Date**, **JSON**, **Tags** (choices), **File / Media**, **Relation** (a link to another content type), **Repeater** (a list of blocks) and **Group**.

Select a field to set it up:

- **Required**: entries cannot be saved without it.
- **Unique**: no two entries can hold the same value. Available for text, number, date and single relation fields that are not translated.
- **Default value**: fills new entries. Available for text, number, yes/no, date and tags fields that are not unique.
- **Localized**: editors fill it once per [content language](/manage/site-settings#add-content-languages).
- **Data classification**: **Public**, **Internal**, **Confidential** (stored encrypted) or **Restricted** (stored as a one-way hash, never readable again). The last two can be chosen only while the type has no entries.

You can [import](/manage/import-and-export) entries into a type with **Confidential** or **Restricted** fields: their values are encrypted or hashed as they are stored.

<Shot name="content-type-fields" alt="The Fields step with a field selected" />

### Set how it appears

Choose the **Display name field**, which titles each entry, the **Sidebar group**, the **Sort order**, a **Description**, and whether to **Hide from sidebar**. Under **Authorized views**, choose which of table, gallery and kanban editors may add.

## Change a content type

Click the pencil on its row, make your changes and click **Save**. To rename a stored field, change its type or delete it, use the **Danger zone** tab.

| Danger zone action | What happens |
| --- | --- |
| **Rename** | Renames the field. Automations that use the old name need updating. |
| **Change type** | Converts every value, or changes nothing if one cannot be converted. |
| **Drop** | Deletes the field and all its values for good. |
| Search index, **Rebuild** | Rebuilds search. No data is lost. |
| Orphan columns, **Drop** | Deletes stored data of fields that are no longer in the definition. |

The actions that change data ask you to type a confirmation. For a type **Defined in code**, fields cannot be changed here and the type cannot be deleted permanently: ask your developers.

## Delete a content type

There are two levels:

- The trash icon on the list hides the type and keeps its data. Creating a type with the same slug restores it. **Show deleted** lists hidden types, and **Purge permanently** removes one for good.
- **Delete content type**, at the bottom of the editing dialog, removes the type at once.

> [!WARNING]
> Both permanent actions delete the entries, fields and media of the type and cannot be undone. [Export](/manage/import-and-export) what you want to keep first.

If other content types link to this one, deletion is refused and they are listed.

## Related pages

- [Automations](/manage/automations)
