---
title: Create entries from templates
description: Save prepared values as a template and start new entries from it.
type: how-to
---

# Create entries from templates

A template holds values that new entries of one content type start with. Templates are shared by everyone who works on that type.

## Start an entry from a template

1. Open the content type.
2. Click the arrow next to **New**.
3. Click a template. The editor opens with its values filled in.
4. Complete the entry and click **Create**.

<Shot name="template-menu" alt="The menu of templates next to the New button" />

This needs permission to create entries. If a value no longer fits its field, for example because an option was removed, it is left out and a message tells you.

## Create a template

1. Click the arrow next to **New**, then **New template**.
2. Enter a **Template name**.
3. Fill in only the fields that entries should start with. Fields you leave untouched are not stored.
4. Click **Save template**.

<Shot name="template-editor" alt="The template editor with the template name and prefilled fields" />

A content type can have up to 20 templates, each with a different name. **New template** appears only if your role can update the content type.

### Use dates relative to today

In a text or date field, you can write an expression that is replaced when someone uses the template:

::: v-pre
| Write | You get |
| --- | --- |
| `{{today}}` | The day the template is used |
| `{{today+7}}` | Seven days later |
| `{{today-7}}` | Seven days earlier |
| `{{now}}` | The date and time of use |
:::

In a date field, the expression must be the whole value.

## Edit or delete a template

In the template menu, open a template's submenu and choose **Edit template** or **Delete template**. Deleting it removes it for everyone. Entries already created from it stay as they are.

## Related pages

- [Create and edit entries](/manage/content-editor)
- [Roles and permissions](/manage/roles-permissions)
