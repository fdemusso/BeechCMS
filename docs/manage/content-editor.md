---
title: Create and edit entries
description: Sign in to the Dashboard, find your way around, and create, edit, publish and delete entries.
type: how-to
---

# Create and edit entries

An entry is one item of content, such as one article. Its content type decides which fields it has.

## Sign in

1. Open the Dashboard address your administrator gave you. It ends in `/admin`.
2. Enter your **Email** and **Password**.
3. Click **Login**.
4. If two-factor authentication is on for your account, enter the code and click **Verify**. See [Two-factor authentication](/manage/two-factor-authentication).

If you were invited, open the link in the invitation email instead, choose a password and click **Activate account**. Then sign in.

If you forgot your password, click **Forgot your password?**, enter your email and click **Send reset link**. Open the link in the message, enter the new password twice and click **Reset password**. A password has 8 to 128 characters.

After too many failed attempts, wait up to 15 minutes, or reset your password to get in immediately.

To sign out, click your profile card at the top of the sidebar, then **Log out**.

## Find your way around

<Shot name="sidebar" alt="The Dashboard sidebar with its search box and content groups" />

Everything starts from the sidebar:

- The search box **Search…** opens the [command palette](/manage/account#use-the-command-palette).
- **Dashboard** opens the [home page](/manage/home-dashboard), and **Notifications** opens your notifications.
- **Drafts** lists [unpublished work](/manage/drafts).
- **Media library** holds your [files](/manage/media-library).
- Below them, your content types appear in groups. Click one to see its entries.
- **Settings** at the bottom opens your [account and site settings](/manage/account).

You only see what your [role](/manage/roles-permissions) allows. **Analytics** and **Scheduled** are not available yet.

## Create an entry

1. In the sidebar, click the content type.
2. Click **New**. If it is greyed out, your role cannot create entries of this type.
3. Fill in the fields. Required fields are marked.
4. Click **Create**.

<Shot name="entry-editor" alt="The entry editor with its fields and the Create button" />

A new entry is published as soon as you create it. To keep it unpublished, [create it as a draft](/manage/drafts#create-a-draft).

The slug is the entry's name in web addresses. When you create an entry, it comes from the field that names the entry, such as the title. Only a public field that shows its full value is used; without one, the slug is the entry's ID.

To start from a prepared entry, click the arrow next to **New**. See [Entry templates](/manage/use-templates).

## Fill in the fields

- Translated fields: choose a language with the **Content language** switcher at the top of the editor. **Copy from default** copies the text of the default language.
- Images and files: upload a file, choose one with **Choose from library**, or paste an address that starts with `https://`. See [Attach a file to an entry](/manage/media-library#attach-a-file-to-an-entry).
- Groups: leave every field of a group empty to skip it. If you fill one, fill the required ones too. For images and the **SEO** tab, see [Write alt text and search descriptions](/manage/seo-and-alt-text).
- Lists: add, remove and reorder the rows.

## Edit an entry

1. Open the content type and double-click the entry. You can also right-click it and choose **Edit**.
2. Change the fields.
3. Click **Save**.

**Save** changes a published entry immediately. If your role cannot update the content type, the editor opens read-only.

If you close the editor with unsaved changes, it asks you to **Stay** or **Exit without saving**.

## Delete an entry

In the editor, click the trash icon. In a list, right-click the entry and choose **Delete**.

A single entry goes to the [Trash](/manage/trash) at once, and the message that appears offers **Undo** for a few seconds. When you delete several entries together, you confirm with **Move to Trash**.

If another entry depends on this one and blocks deletion, the delete button is disabled. Remove the reference first.

## Fix common problems

| Message or problem | What to do |
| --- | --- |
| **This entry was changed elsewhere — reload to see the latest version** | Someone saved it after you opened it. Copy your changes, click **Reload** and apply them again. |
| **Slug already exists for this schema** | Change the value the slug comes from, such as the title, and create the entry again. |
| A count of fields with validation errors | Correct the highlighted fields and save again. |
| You cannot find an entry | Clear the [filters](/manage/views-and-filters#filter-entries), then check **Drafts** and the [Trash](/manage/trash). |
| The website still shows the old text | Your site may keep a cached page. Ask whoever runs it to rebuild or refresh it. |

## Related pages

- [Views and filters](/manage/views-and-filters)
- [Import and export](/manage/import-and-export)
