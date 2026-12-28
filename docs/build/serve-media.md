---
title: Serve images and files
description: Show uploaded files on your site, resize images with presets, and control who can read them.
type: how-to
---

# Serve images and files

A `file` Branch stores a URL, or a list of URLs when `multiple` is true. The Worker serves each file at `/api/media/<key>`, and your site uses that URL directly.

You need a running project, a published entry with an uploaded image, and **Public access → Read** on its Seed (**Content type** in the Dashboard).

## Make the file public

A file takes its access from the content that references it. It is public when a public Branch of a published entry, in a publicly readable Seed, points to it. Every other file is private and answers `404`, including:

- a file used only in a draft or in the trash;
- a file in a `confidential`, `internal` or `restricted` Branch;
- an upload that no entry uses yet.

Publish the entry and the file becomes readable. To describe an image, store it with its alt text in a group: see [Set up SEO and accessible images](/build/seo-and-images).

## Show an image

The Public API returns the file URL, so this is enough:

```tsx
export function Cover({ src, alt }: { src: string; alt: string }) {
  return <img src={src} alt={alt} />
}
```

Keys never go into image URLs.

## Resize with presets

The media route resizes JPEG, PNG, GIF and WebP images only through named presets, such as `card`, `thumbnail`, `hero` or a width like `w-640`. Free `w` and `h` parameters are refused. Build the URLs with `@beechcms/client`:

```tsx
import { media, mediaSrcSet } from '@beechcms/client'

export function Cover({ src, alt }: { src: string; alt: string }) {
  return (
    <img
      src={media(src, { preset: 'w-1280', format: 'webp' })}
      srcSet={mediaSrcSet(src, ['w-640', 'w-1280', 'w-1920'], { format: 'webp' })}
      sizes="(max-width: 800px) 100vw, 800px"
      alt={alt}
    />
  )
}
```

A project created with `npx @beechcms/cms` has no Cloudflare Images binding, so these URLs return the original file with the header `X-Beech-Media-Transform: passthrough-unsupported`. To resize, add the binding to `wrangler.jsonc` and deploy:

```jsonc
"images": { "binding": "IMAGES" }
```

Cloudflare bills image transformations under its Images pricing. To change the preset list, see the [media engine reference](/reference/media-engine).

## Use private files

The authenticated API adds a short-lived grant (`kid`, `exp`, `sig`) to every media URL it returns. A grant lasts 15 to 30 minutes, so fetch the URL when you need it and do not cache the page that holds it for longer. `media()` and `mediaSrcSet()` keep the grant.

## Put a CDN in front

Set `MEDIA_CDN_URL` to a CDN whose origin is the Worker. URLs then use that host, and the access rules still apply.

> [!WARNING]
> Never point a CDN or a public domain at the R2 bucket itself. It serves private files to anyone who has the link.

## Check the result

Request a published image without any key:

```bash
curl -I "http://localhost:8789/api/media/<key>"
```

Expect `200` and `Cache-Control: public, max-age=31536000, immutable`. A `404` means the file is private: check that the entry is published and the Seed is publicly readable.

## Related

- [Media engine reference](/reference/media-engine)
- [Media engine](/features/media-engine)
