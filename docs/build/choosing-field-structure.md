---
title: Choose the right field type
description: What each field type is best at, when to avoid it, and a complete article that uses them together.
type: how-to
---

# Choose the right field type

The type of a Branch decides what editors can enter and what your site can do with it: filter it, sort it, search it, or keep its parts together. For the options of each type, see [Branch types](/build/schema-modeling#branch-types).

## Get the most from each type

| Type | Best for | Avoid it for |
| :--- | :--- | :--- |
| `text` | Titles, summaries, emails, codes and phone numbers | A fixed list of choices: use `tags` with `options` |
| `richtext` | The body of a page | Images that need alt text: the editor has no field for it |
| `number` | Prices and quantities you sort or compare | Postcodes and phone numbers, which lose their leading zeros |
| `boolean` | A yes or no you filter on, such as `featured` | A state with more than two values: use `tags` with `multiple: false` |
| `date` | Events and publication dates you sort by | Free text such as "Spring 2027" |
| `tags` | Labels and closed choices | Things with their own page or data: use `relation` |
| `relation` | Something that exists on its own and is reused, such as an author | Parts that belong to one entry only: use `group` or `repeater` |
| `file` | Downloads, decorative images and profile photos | Images that carry information: use an image `group` |
| `group` | Values that make sense only together, such as an image and its alt text | Anything you filter or sort by |
| `repeater` | An ordered list that belongs to the entry, such as a gallery | Long lists you search or reuse: use `relation` |
| `json` | Data written by another system | Anything an editor fills in by hand |

Two rules settle most cases:

- If your site filters or sorts by a value, give it its own Branch. Prices, dates and `noindex` stay outside groups, because sub-fields cannot be filtered.
- If a value has no meaning without another one, put both in a group. An alt text without its image describes nothing, and in a group you can require one when the other is present.

## Compare the four structures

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

The `cover` of the **Article** template is this same group. An entry without an image is valid. Creating or updating an entry with an image and no alt text is refused, with the error on the `alt` sub-field. Drafts are not checked: see [Known limits](/build/seo-and-images#known-limits).

To show the image and translate its text, see [Set up SEO and accessible images](/build/seo-and-images).

### SEO

Default alias `seo`. Use it for the title, description and sharing image a search engine or a social network reads. Nothing is required. In the default editor layout it sits in the **SEO** tab, as long as its alias is `seo` or starts with `seo_`. A name typed before you add the group changes the alias, so leave the name empty to keep it there. To turn these values into meta tags, see [Set up SEO and accessible images](/build/seo-and-images).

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

## A complete article

This [schema manifest](/build/schema-manifest) uses each type for what it does best:

```typescript
// beech.schema.ts
import { defineSchema, defineSeed, defineField } from '@beechcms/core/schema'

export default defineSchema({
  seeds: [
    defineSeed({
      slug: 'authors',
      label: 'Author',
      labelPlural: 'Authors',
      displayNameAlias: 'name',
      allowPublicRead: true,
      branches: [
        defineField.text({ alias: 'name', label: 'Name', requiredOnCreate: true }),
        defineField.file({ alias: 'photo', label: 'Photo', fileOptions: { accept: 'image' } }),
      ],
    }),
    defineSeed({
      slug: 'articles',
      label: 'Article',
      labelPlural: 'Articles',
      displayNameAlias: 'title',
      allowPublicRead: true,
      allowDrafts: true,
      branches: [
        defineField.text({ alias: 'title', label: 'Title', requiredOnCreate: true }),
        defineField.text({ alias: 'excerpt', label: 'Excerpt' }),
        defineField.richtext({ alias: 'body', label: 'Body' }),
        defineField.date({ alias: 'published_at', label: 'Published on', format: 'datetime' }),
        defineField.boolean({ alias: 'featured', label: 'Featured' }),
        defineField.tags({ alias: 'topics', label: 'Topics' }),
        defineField.relation({ alias: 'author', label: 'Author', targetSeed: 'authors', onDelete: 'SET NULL' }),
        defineField.group({
          alias: 'cover',
          label: 'Cover',
          fields: [
            defineField.file({ alias: 'image', label: 'Image', fileOptions: { accept: 'image' }, requiredOnCreate: true, requiredOnUpdate: true }),
            defineField.text({ alias: 'alt', label: 'Alt text', requiredOnCreate: true, requiredOnUpdate: true }),
          ],
        }),
        defineField.repeater({
          alias: 'gallery',
          label: 'Gallery',
          fields: [
            defineField.file({ alias: 'image', label: 'Image', fileOptions: { accept: 'image' }, requiredOnCreate: true, requiredOnUpdate: true }),
            defineField.text({ alias: 'alt', label: 'Alt text', requiredOnCreate: true, requiredOnUpdate: true }),
          ],
        }),
        defineField.group({
          alias: 'seo',
          label: 'SEO',
          fields: [
            defineField.text({ alias: 'title', label: 'Search title' }),
            defineField.text({ alias: 'description', label: 'Search description' }),
            defineField.file({ alias: 'image', label: 'Sharing image', fileOptions: { accept: 'image' } }),
            defineField.text({ alias: 'canonical', label: 'Canonical URL' }),
          ],
        }),
        defineField.boolean({ alias: 'noindex', label: 'Hide from search engines' }),
      ],
    }),
  ],
})
```

The author is a `relation` because one person writes many articles. `published_at`, `featured` and `noindex` are separate Branches because the site sorts or selects by them. The cover, the gallery and the SEO block keep their parts together.
