---
title: Work with drafts
description: Create drafts, compare them with the published entry, publish or discard them.
type: how-to
---

# Work with drafts

A draft is work that visitors cannot see yet. The **Drafts** page lists two kinds:

| Badge | Meaning |
| --- | --- |
| **Never published** | A new entry that has not been published. |
| **Pending changes** | A published entry with changes waiting to go live. |

Drafts exist only for content types that have them turned on. An administrator does that in the [content type settings](/manage/content-types).

> [!WARNING]
> In the Dashboard, clicking **Save** on a published entry changes what visitors see immediately. There is no button that turns an edit of a published entry into a draft. **Pending changes** appear when a tool or integration connected to your site saves a draft for that entry.

## Create a draft

1. In the sidebar, click **Drafts**.
2. Click **New**. If more than one content type has drafts, pick one.
3. Fill in the fields.
4. Click **Save draft**.

## Continue a draft

1. Open **Drafts**.
2. Open the menu at the end of the row and choose **Edit**.
3. Make your changes and click **Save draft**.

Open the draft from **Drafts**, not from the content type list. From the list, the save button writes to the entry itself.

If someone else saved or published the draft after you opened it, your save is refused and nothing is overwritten. Copy your changes, click **Reload** in the message and apply them again.

If an entry has a pending draft and you open it from its list, a banner says so and offers **Edit draft** and **Discard draft**.

<Shot name="drafts-hub" alt="The Drafts page with the menu of one row open" />

## Compare a draft with the published entry

For a row with **Pending changes**, open the row menu and choose **Compare changes**. A panel shows each changed field with the **Current version** and the **Draft** side by side.

<Shot name="draft-compare" alt="The panel comparing the current version with the draft" />

## Publish a draft

Open the row menu and choose **Publish**. While you are editing a draft, you can also use the arrow next to **Save draft** and choose **Publish draft**. Publishing needs permission to update the content type. If you have unsaved changes, **Publish draft** saves them to the draft first. If they cannot be saved, nothing is published.

If a required field is empty, the draft is not published. Open it, choose **Publish draft** again to see the fields marked, fill them in and save.

If the published entry changed after the draft was created, publishing is refused and nothing is overwritten. Compare the two, copy what you want to keep, then discard the draft and start from the current version.

## Discard a draft

Open the row menu, choose **Discard** and confirm. For **Pending changes**, the published entry stays as it is.

Discarding a **Never published** draft moves the entry to the [Trash](/manage/trash), so it needs permission to delete entries of that content type.

## Related pages

- [Create and edit entries](/manage/content-editor)
- [Roles and permissions](/manage/roles-permissions)
