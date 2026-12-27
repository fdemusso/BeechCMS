---
title: Choose a field structure
description: Pick between file, group, repeater and relation, and use the ready-made groups.
type: how-to
---

# Choose a field structure

An article has a cover with a description, a page has a gallery, a post has an author. Pick the Branch type for each, or start from a ready-made group.

## Pick the type

| You have | Use | Example | Shape in the API | Main limit |
| :--- | :--- | :--- | :--- | :--- |
| A file with no meaning of its own | `file` | A profile photo | `"photo": "https://…"` | No alt text or caption travels with it |
| One thing made of several parts | `group` | An image with its alt text, an SEO block | `"cover": { "image": "https://…", "alt": "…" }` | Its sub-fields cannot be filtered, sorted or searched |
| A list of things | `repeater` | A photo gallery, a list of features | `"gallery": [{ "_id": "…", "image": "https://…", "alt": "…" }]` | Same as a group, for every row |
| A list that points to other entries | `relation` (`multiple: true`) | Authors, related articles | Entry ids, or the entries themselves with `?include=` | The data lives in the other content type |

A `relation` can also point to a single entry, when the thing already exists on its own, such as the author of an article.

## Add a ready-made group

In the editor of a content type (a Seed), the **Fields** step has a **Ready-made groups** menu next to **Add**. It works when you create a content type and when you edit one. Type a name first to use it as the label and alias of the group; leave the field empty to take the default. A second group of the same kind gets the alias with `_2`.

A ready-made group is an ordinary `group`: you can rename, add or remove its sub-fields. The group itself is optional. A sub-field marked as required is checked only when the group has at least one value.

### Image with alt text

Default alias `main_image`. Use it for any image that carries information: a cover, a hero, a product shot.

| Sub-field | Type | Required |
| :--- | :--- | :--- |
| `image` | `file` (images) | Yes |
| `alt` | `text` | Yes |
| `caption` | `text` | No |
| `credits` | `text` | No |

```json
{
  "main_image": {
    "image": "https://example.com/shoe.jpg",
    "alt": "A blue trail shoe on wet rock",
    "caption": "Spring collection",
    "credits": "Anna Rossi"
  }
}
```

The `cover` of the **Article** template is this same group.

### SEO

Default alias `seo`. Use it for the title, description and sharing image a search engine or a social network reads. Nothing is required. In the default editor layout it sits in the **SEO** tab, as long as its alias is `seo` or starts with `seo_`. A name typed before you add the group changes the alias, so leave the name empty to keep it there.

```json
{
  "seo": {
    "title": "Spring offers",
    "description": "Everything new this spring",
    "image": "https://example.com/sharing.png"
  }
}
```

### Button

Default alias `cta`. Use it for a call to action. `label` and `url` are both required once one of them is filled in. `url` is plain text: BeechCMS does not check that it is a valid address.

```json
{
  "cta": { "label": "Read more", "url": "https://example.com/more" }
}
```

## Render images with alt text

In the image group both `image` and `alt` are required, and the group is optional. An entry without an image is valid; an entry with an image and no alt text is refused, with the error on the `alt` sub-field.

A frontend reads the two values from the same object, and must handle the absent group:

```tsx
type Image = { image: string; alt: string }

export function Cover({ cover }: { cover: Image | null }) {
  if (!cover) return null
  return <img src={cover.image} alt={cover.alt} />
}
```

A purely decorative image needs no description. Use a plain `file` field for it, or turn off **Required** on the alt text sub-field when you create the group, and render `alt=""` on your site.

## Alt text in several languages

1. Add the languages of the project in **Settings → Site → Content languages**.
2. In the content type editor, open the alt text sub-field of the group and switch on **Localized**.
3. In the entry editor, pick a language with the **Content language** switcher and write the alt text for it.
4. Request one language from the Public API with `?lang=en`: `cover.alt` comes back as a plain string.

An alt text written before you switched on **Localized** becomes the text of the default language. See [Localized Sub-fields](/features/localization#localized-sub-fields) for the write and fallback rules.

The ready-made groups do not localize anything by default. A group with localized sub-fields is refused by bulk edit and by the `edit_field` automation action.

## Galleries

For a list of images that each need a description, use a `repeater` with the sub-fields `image` and `alt`:

```json
{
  "gallery": [
    { "_id": "6f1c9a52-3b7e-4f0a-9d21-8c4b5e6a7f10", "image": "https://example.com/1.jpg", "alt": "Front view" },
    { "_id": "0b7d2c14-9a1f-4a58-8f0e-2d6c1b3e4a95", "image": "https://example.com/2.jpg", "alt": "Side view" }
  ]
}
```

Every row has an [`_id`](/build/schema-modeling#row-identity): send it back to keep the row's identity. A `file` cannot be localized, so for a different image in each language, add one `file` sub-field per language to the row.

## Limits of groups and repeaters

- No filtering, sorting or full-text search on a sub-field.
- Data classification applies to the whole group or repeater, not to one sub-field.
- A content type with a group or repeater cannot be exported or imported as CSV. NDJSON works.
- No nesting: a sub-field cannot be a `group`, a `repeater` or a `relation`.
- A group cannot be the avatar of a relation. The avatar must be a top-level image field.
- `@beechcms/forms-react` does not render groups or repeaters: leave them out with `excludeFields`. See [Add a public form](/build/add-forms).

## Move an existing Branch to a group

A `repeater` with `maxItems: 1` stays an array and is not converted. To move to a group, add a new `group` Branch and copy the values into it.

## Declare a group in code

Declare a group with `defineField.group` in the [schema manifest](/build/schema-manifest):

```typescript
defineField.group({
  alias: 'cover',
  label: 'Cover',
  fields: [
    defineField.file({ alias: 'image', label: 'Image', fileOptions: { accept: 'image' }, requiredOnCreate: true, requiredOnUpdate: true }),
    defineField.text({ alias: 'alt', label: 'Alt text', requiredOnCreate: true, requiredOnUpdate: true }),
  ],
})
```
