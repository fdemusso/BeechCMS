---
title: Views of content
description: Why one Seed can be shown as a table, a board or a gallery, what each view is for, and what it cannot do.
type: explanation
---

# Views of content

The same entries answer different questions. A list of orders is read in rows, a pipeline in columns, a portfolio in pictures. BeechCMS therefore separates the data from the view: a saved view changes how a Seed is shown, never what it stores.

A view is saved for the content type and shared by its users. To set up views, filters and colors, see [Views and filters](/manage/views-and-filters).

## Table

The table is the default and the densest view. It sorts by one column at a time, and you choose which columns are visible and how many rows a page holds.

With two or more rows selected, the row menu offers **Edit selected** and **Delete**. There is no bulk publish. Bulk edit writes the same value to every selected entry, so fields that need a per-entry merge, such as localized ones, are not offered. The value written is the one on screen: a checkbox you leave unchecked writes `false`.

When the value is refused, no entry changes and the Dashboard shows the reason. When the server does not answer in time, some entries may already have the new value, so check the list before you repeat the edit.

## Kanban

A board groups cards by a `boolean` Branch or a single-choice `tags` Branch. Dropping a card on another column writes that value to the entry.

The system `status` cannot be the column axis: moving a card changes your own field, not the publication state. Seeds with drafts cannot use the board at all, because a drag would write straight to the published entry. Free tags, multiple-choice tags and localized fields cannot be an axis either.

## Gallery

The gallery shows entries as cards with a cover image. When you group by a field, it shows one folder per value, ignoring case and surrounding spaces. Entries without a value go to **Other photos**.

A folder is derived from the values, not stored. It exists only while at least one entry has that value, although you can give it a name, description, color and icon.

## Limits

Table, board and gallery are the only layouts, and adding one means changing the Dashboard. Trashed entries appear in none of them, see [Trash](/features/trash).
