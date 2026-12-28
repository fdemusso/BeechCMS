---
title: Localize content
description: Add content languages, make Branches translatable, and read one language from your site.
type: how-to
---

# Localize content

You translate single Branches, not whole entries: an entry keeps one ID, one slug and one set of relations. To learn why and how values are stored, read [Field-level localization](/features/localization).

You need a running project and a Seed (**Content type** in the Dashboard) with `text`, `richtext` or `json` Branches.

## Add the languages

1. Open **Settings → Site → Content languages**.
2. Under **Add a language**, enter a code such as `en`, `fr` or `pt-BR`, then select **Add**.
3. Choose **Make default** on the language that readers see when a translation is missing.
4. Select **Save languages**.

Removing a language later keeps its translations. They return if you add the language again.

## Make Branches translatable

Turn on **Localized** for each Branch in the content type builder. In a [schema manifest](/build/schema-manifest), set `localized` on the Branch:

```json
{ "alias": "title", "label": "Title", "type": "text", "localized": true }
```

Existing values stay as they are and count as the default language. A `text`, `richtext` or `json` sub-field of a `group` or `repeater` can be localized too. The container cannot.

A localized Branch cannot be encrypted or hashed. A Seed with localized Branches cannot use CSV import or export; use NDJSON.

## Translate an entry

1. Open the entry in the editor.
2. Pick a language in the **Content language** switcher.
3. Fill in the translated fields, or select **Copy from default** as a starting point.
4. Save the entry.

## Read a language

Add `lang` to a Public API request, or call `.lang()` with [the client SDK](/reference/client-sdk):

```typescript
import { createBeechBrowserClient } from '@beechcms/client/browser'

interface Post {
  id: string
  title: string
}

const beech = createBeechBrowserClient<{ posts: Post }>({
  baseUrl: 'http://localhost:8789',
  publishableKey: 'beech_pk_dev',
})

export async function postsInFrench(): Promise<Post[]> {
  const result = await beech.collection('posts').lang('fr').list()
  if (result.error) throw new Error(result.error.title)
  return result.data
}
```

Without `lang`, the Public API uses the `Accept-Language` header, then the default language. A code that you have not added falls back the same way. `?lang=all` returns every language as an object such as `{ "en": "Trail shoe", "fr": "Chaussure de trail" }`. Generated types describe the single-language value, so cast when you use `all`.

## Check the result

Request the same entry with two `lang` values. The localized Branches differ and the other Branches are identical.

```bash
curl -H "X-API-Key: beech_pk_dev" "http://localhost:8789/api/v1/public/posts?lang=fr"
```

If you see the default language instead, that field has no translation yet. The Seed also needs **Public access → Read**.

## Related

- [Field-level localization](/features/localization)
- [Public API](/reference/public-api)
- [Model your content](/build/schema-modeling)
