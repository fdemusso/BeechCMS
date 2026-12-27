---
title: Set up SEO and accessible images
description: Store search titles, sharing images and alt text with each entry, and turn them into meta tags on your site.
type: how-to
---

# Set up SEO and accessible images

BeechCMS stores what search engines, social networks and screen readers need. Your site renders it as `<title>`, `<meta>`, `alt` and JSON-LD. The CMS returns typed data and never HTML tags, so your framework keeps control of the page head.

You need a Seed with public read access and a site that reads it, such as the one in [Next.js](/start/frameworks/nextjs) or [Astro](/start/frameworks/astro).

## What BeechCMS provides

| You need | In BeechCMS |
| :--- | :--- |
| Image with alt text | Ready-made group. The Worker refuses to create, update or publish an entry that has an image without alt text. A draft can be saved without it |
| Search title, description and sharing image | Ready-made **SEO** group. The values are optional and their length is not checked |
| Canonical URL, `noindex` | Not built in. Add your own Branches, as below |
| JSON-LD | Not built in. Your site builds it from the Branches of the entry |
| Preview of the search result | Not available in the Dashboard |

## Add the Branches

1. Open the Seed (**Content type** in the Dashboard) and go to the **Fields** step.
2. Open **Ready-made groups** and add the image group, with the name `Cover`.
3. Add the **SEO** group and leave the name empty. The alias `seo` puts it in the **SEO** tab of the entry editor.
4. Add a `boolean` Branch with the alias `noindex`, outside the group.
5. Only if some entries are copies of a page on another address, add a `text` sub-field `canonical` to the SEO group. BeechCMS does not check that it is a valid URL.

To do the same in code, see [the complete article](/build/choosing-field-structure#a-complete-article).

## Build the metadata

Leave the SEO group empty for most entries and let the site fall back to the title, the excerpt and the cover. Editors then write a search title only when it differs from the title on the page.

Create `lib/seo.ts`:

```ts
import { richTextToPlainText } from '@beechcms/client/richtext'

export interface Article {
  id: string
  slug: string
  title: string
  excerpt: string | null
  body: unknown
  cover: { image: string; alt?: string } | null
  seo: { title?: string; description?: string; image?: string; canonical?: string } | null
  noindex: boolean | null
  published_at: string | null
  updated_at: number
}

const SITE_URL = process.env.SITE_URL ?? 'http://localhost:3000'
const BEECH_URL = process.env.BEECH_URL ?? 'http://localhost:8789'

export function articleMeta(article: Article) {
  const { seo, cover } = article
  const image = seo?.image || cover?.image

  return {
    title: seo?.title || article.title,
    description:
      seo?.description || article.excerpt || richTextToPlainText(article.body).slice(0, 160),
    canonical: seo?.canonical || new URL(`/articles/${article.slug}`, SITE_URL).href,
    image: image ? new URL(image, BEECH_URL).href : undefined,
    imageAlt: seo?.image ? undefined : cover?.alt,
    noindex: article.noindex === true,
  }
}

export function articleJsonLd(article: Article): string {
  const meta = articleMeta(article)
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: meta.description,
    image: meta.image,
    datePublished: article.published_at ?? undefined,
    dateModified: new Date(article.updated_at * 1000).toISOString(),
    mainEntityOfPage: meta.canonical,
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
```

- Sharing images need an absolute URL, which `new URL(image, BEECH_URL)` guarantees.
- The alt text of the cover describes the cover only, so the code drops it when the SEO group has its own image.
- Escaping `<` stops a title that contains `</script>` from closing the JSON-LD tag.

## Render it

In Next.js, put this in `app/articles/[slug]/page.tsx`. `getArticle` reads one entry by slug, like `getPost` in the [Next.js guide](/start/frameworks/nextjs):

```tsx
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { renderRichText } from '@beechcms/client/richtext'
import { getArticle } from '@/lib/articles'
import { articleJsonLd, articleMeta } from '@/lib/seo'

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = await getArticle((await params).slug)
  if (!article) return {}
  const meta = articleMeta(article)

  return {
    title: meta.title,
    description: meta.description,
    alternates: { canonical: meta.canonical },
    robots: meta.noindex ? { index: false } : undefined,
    openGraph: {
      type: 'article',
      title: meta.title,
      description: meta.description,
      url: meta.canonical,
      images: meta.image ? [{ url: meta.image, alt: meta.imageAlt }] : undefined,
    },
  }
}

export default function ArticlePage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <ArticleContent params={params} />
    </Suspense>
  )
}

async function ArticleContent({ params }: Props) {
  const article = await getArticle((await params).slug)
  if (!article) notFound()

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: articleJsonLd(article) }} />
      <h1>{article.title}</h1>
      {article.cover && <img src={article.cover.image} alt={article.cover.alt ?? ''} />}
      <div dangerouslySetInnerHTML={{ __html: renderRichText(article.body) }} />
    </article>
  )
}
```

In any other framework, write the same values in the `<head>`: `<title>`, `<meta name="description">`, `<link rel="canonical">`, `<meta name="robots" content="noindex">` and the `og:` tags.

## Leave hidden pages out of the sitemap

Read every entry and drop the hidden ones in your code:

```ts
const { data, error } = await beech.collection('articles').listAll()
if (error) throw new Error(error.detail)
const visible = data.filter((article) => article.noindex !== true)
```

Do not use `.where({ noindex: false })`. Entries saved before you added the Branch have no value, so that filter leaves them out too.

## Handle decorative images

A purely decorative image needs an empty description. Use a plain `file` Branch for it and render `alt=""` on your site. In a rich text body, the editor marks the image with **Decorative image** and `renderRichText` does the rest.

## Translate the texts

1. Add the languages of the project in **Settings → Site → Content languages**.
2. In the content type editor, open the alt text sub-field and switch on **Localized**. Do the same for the title and description of the SEO group.
3. In the entry editor, pick a language with the **Content language** switcher and write the texts.
4. Request one language with `?lang=en`, or `.lang('en')` in the client. Each text comes back as a plain string.

A text written before you switched on **Localized** belongs to the default language. A missing translation falls back to it. A group with localized sub-fields is refused by bulk edit and by the `edit_field` automation action.

## Check the result

Publish an entry with a cover and an empty SEO group, then view the source of its page. The description comes from the excerpt, and `og:image` is a full URL that opens in a private window. If it answers `404`, the file is not public yet: see [Make the file public](/build/serve-media#make-the-file-public).

## Known limits

Before 0.13.3, publishing a draft did not check required fields. An image published that way can still lack its alt text until someone edits the entry, so the example falls back to `alt=""`.

The alt text of an image in a rich text body is optional. `renderRichText` leaves the `alt` attribute out when nobody wrote one, and renders `alt=""` for an image marked as decorative. Images added before 0.13.3 have no text until an editor writes it. Where the text must be there, use an image group or a [gallery](/build/choosing-field-structure#galleries).

To help editors write these texts, share [Write alt text and search descriptions](/manage/seo-and-alt-text) with them.
