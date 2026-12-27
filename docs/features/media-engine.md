---
title: Media engine
description: Why uploads go straight to storage, how a file inherits its access from content, and what that costs.
type: explanation
---

# Media engine

Files live in R2 or another S3-compatible bucket, and each one BeechCMS serves has a row in the `media_objects` table. To manage files, see [Media library](/manage/media-library). To show them on a site, see [Serve media](/build/serve-media). Routes, presets and variables are in the [Media engine reference](/reference/media-engine).

## Uploads bypass the Worker

A Worker has little memory and CPU for large bodies, so the browser does not send the file to it. The Worker checks the name, type and declared size, then returns a presigned URL. The browser uploads to the bucket and asks the Worker to confirm, and only then is the file registered.

This needs S3 API credentials for the bucket. Without them, local development falls back to a route that passes the file through the Worker. That route is disabled when `ENV` is `production`.

The limits are applied when the URL is issued: 50 MB by default, 500 MB at most. For a `file` field that holds an external link, `maxSize` is checked only against the size the client declares. Any `http` or `https` link is accepted, so restrict sources on your site if that matters to you.

## Who can read a file

A file has no permissions of its own. It takes them from the content that references it.

- Public: a public field of a published, not trashed entry, in a Seed with `allowPublicRead`, references it. With `PUBLIC_PUBLISHED_ONLY` turned off, unpublished entries count too.
- Private: every other file, including one uploaded but not used, used only in a draft or a template, or used as a profile picture.

`GET /api/media/:key` serves a public file to anyone, with long-lived caching. A private file answers `404`, like a missing one, unless the URL carries a valid grant: the `kid`, `exp` and `sig` parameters. The signed-in API adds a grant to the media URLs in its JSON responses, so whoever may read an entry gets working links to its files.

A grant lasts 15 to 30 minutes, or 24 hours in a webhook or an automation email. Grants are never stored: the API strips them from URLs it receives. Someone who loses access keeps it to private files until the grants they already hold expire.

We derive access from content so that there is no second set of permissions to keep in step. The cost is bookkeeping: publishing, trashing or changing which fields are public updates the affected files right after the write. A periodic job finishes what a large change leaves behind, and a project created with `npx @beechcms/cms` does not run it.

## Rotating the signing keys

`MEDIA_SIGNING_KEYS` is a comma-separated list of up to 3 `id:secret` entries. The first signs new grants and all of them verify. An ID is 1 to 32 letters, digits, `-` or `_`, and a secret has at least 16 characters. An invalid list is refused.

Without the variable there is one key derived from `JWT_SECRET`, so rotating `JWT_SECRET` also signs everyone out. To set your own:

```bash
npx wrangler secret put MEDIA_SIGNING_KEYS
```

To rotate without breaking links, put the new key first and keep the old one, wait 24 hours and 15 minutes, then remove the old one. To revoke leaked grants at once, remove the compromised key, adding a new one first if the list would be empty. Replacing the derived key with your own list revokes the grants it signed.

## Caching and CDNs

A public file is cached for up to a year. With `CF_ZONE_ID` and `CF_API_TOKEN` set, BeechCMS purges a file from Cloudflare's cache when it is deleted or stops being public. A refused purge stays queued for the periodic job. Browsers keep their own copy until it expires, and other CDNs are not purged.

> [!WARNING]
> A CDN must use the Worker as its origin, never the bucket. A CDN or public bucket in front of the objects serves private files to anyone who has the link, and BeechCMS cannot prevent it.

With `MEDIA_CDN_URL` set, the storage settings check for this exposure and warn you, see the [reference](/reference/media-engine).

## Delivery safety

Responses carry `nosniff` and a sandboxing content security policy. SVG, HTML, XML and JavaScript are sent as downloads, because opened in place they could run script on your domain. Image transformations accept only named presets, so visitors cannot request unlimited variants.

## Sweeping files with no record

`media_objects` is the list of files BeechCMS serves. A bucket object with no row there answers `404` and does not appear in the Media library, but its bytes stay in storage. Such objects come from uploads that were never confirmed and from releases before 0.9.9, which kept files refused at confirm.

Nothing deletes them automatically, because a wrong guess would erase a file for good: R2 keeps no previous versions. To list, back up and delete them yourself, follow [Delete files with no record](/manage/data-handling#delete-files-with-no-record).
