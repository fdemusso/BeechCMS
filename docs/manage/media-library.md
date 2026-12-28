---
title: Manage files in the media library
description: Upload, organize, find and delete files, and attach them to entries.
type: how-to
---

# Manage files in the media library

The media library holds every uploaded file, in folders. Open it with **Media library** in the sidebar. The entry is there only if your role can read media.

<Shot name="media-library" alt="The media library with its toolbar, folders and files" />

## Upload files

1. Open the folder where the files belong.
2. Click **Upload** and choose the files, or drag them from your computer onto the page.

The **Uploads** panel shows the progress of each file.

| You can upload | Formats |
| --- | --- |
| Images | JPG, PNG, GIF, WebP, AVIF, BMP, ICO |
| Documents | PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV, MD |
| Archives and data | ZIP, TAR, GZ, JSON |

SVG files are not accepted. A file can be up to 50 MB unless your administrator changed the limit. A file whose content does not match its extension is refused.

## Organize files

- **New folder** creates a folder. Folders nest up to eight levels, and a name cannot contain `/`.
- To move files, drag them onto a folder, or open a file's menu and choose **Move to…**, then **Move here**. You can move up to 50 at once.
- **Rename…** changes the name shown in the library. The original file name is kept and links keep working.
- Only empty folders can be deleted.

## Find a file

Use **Search files**, the **File type** filter and **Sort**. Search looks in all folders. The **Unused** button shows files that no entry or template uses.

## See where a file is used

Click a file to open its details. They show its size, dimensions, upload date and link, with **Copy link** and **Download**. **Used by** lists the entries and templates that use it, including entries in the Trash.

<Shot name="media-details" alt="The details panel of a file with its Used by list" />

## Delete a file

> [!WARNING]
> A deleted file is gone for good. There is no Trash for media.

1. Open the file's menu and choose **Delete…**. You can select up to 50 files.
2. Confirm with **Delete**. If entries use the file, you see a warning and **Delete anyway**. Their links will stop working.

## Attach a file to an entry

In the [entry editor](/manage/content-editor), each file or image field offers three ways:

- upload a file from your computer;
- click **Choose from library**, select the file and click **Choose**, or **Add N files** for a field that takes several;
- paste an address that starts with `https://`.

<Shot name="media-picker" alt="The dialog for choosing a file from the library" />

Removing a file from a field does not delete it from the library.

## Permissions

Uploading, organizing and deleting are separate permissions. Deleting other people's files needs its own. A button you are not allowed to use is missing. See [Roles and permissions](/manage/roles-permissions).

## Related pages

- [Storage settings](/manage/site-settings#check-storage)
