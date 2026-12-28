---
title: Import and export entries
description: Download the entries of a content type as a file, or create entries from a CSV or NDJSON file.
type: how-to
---

# Import and export entries

Both actions start from the **Export / Import** icon above a content type's list.

## Export entries

1. To export only some entries, [filter or search](/manage/views-and-filters#filter-entries) the list first.
2. Click **Export / Import**, then **Export…**.
3. Choose a format:
   - **CSV** opens in spreadsheet programs. It is disabled when the content type has fields that do not fit one cell, such as rich text, tags, relations, groups, lists or translated fields.
   - **NDJSON** works for every content type, with one entry per line.
4. For CSV, tick **Protect spreadsheets from formulas** if you will open the file in a spreadsheet. Do not import a protected file back.
5. Fields classified as confidential are left out of the file. To export them, tick **Include confidential fields**: their values are written unencrypted, under names that start with `confidential:`.
6. Click **Download**.

<Shot name="export-dialog" alt="The export dialog with the CSV and NDJSON formats" />

Restricted, masked and hidden fields are never exported. The activity log records who exported what, including which confidential fields were in the file.

An export holds up to 50,000 entries unless your administrator changed the limit. Above it, narrow your filters. Exporting needs permission to read the content type.

## Prepare a file

- Name the columns or keys after the field names of the content type. Other columns are ignored.
- `slug` and `status` are optional. An entry without a status arrives as a draft.
- Protected fields are encrypted or hashed again on the way in. A name that starts with `confidential:`, as in an export, is accepted only for a protected field.
- An import only creates entries. It never updates existing ones.

## Import entries

1. Click **Export / Import**, then **Import…**.
2. Choose the **Format** and the **File**.
3. Check **Preview of the first rows** and the list of ignored columns.
4. Click **Upload and start import**.

<Shot name="import-wizard" alt="The import dialog with the preview of the first rows" />

Importing needs permission to create entries and to upload media, because the file is uploaded first. A file can be up to 50 MB.

## Follow an import

The dialog shows the state (**Pending**, **Processing**, **Completed** or **Failed**) and counts **Rows read**, **Inserted** and **Failed**. Rows that fail are listed with their row number, field and reason, and **Download error report** saves them. Correct those rows and import a file containing only them, so that you do not create the others twice.

## Fix common problems

| Problem | Cause |
| --- | --- |
| **Upload and start import** is disabled | Your role cannot upload media. |
| "Direct upload is not configured" | An administrator has to set up file storage keys for your site. |
| A row is reported as a duplicate | Another entry already has that slug or unique value. |
| The whole job fails with `privacy_not_configured` | The content type has protected fields and the site has no encryption key. An administrator has to set `PRIVACY_MASTER_KEY`. |
| The job fails or rows are refused over a `confidential:` name | The name points at a field that is not protected, or the file also has the same field without the prefix. |

## Related pages

- [Work with drafts](/manage/drafts)
