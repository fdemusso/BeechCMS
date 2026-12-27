---
title: Field-level localization
description: Why BeechCMS translates individual fields, how translations are stored, merged and read, and what localized fields cannot do.
type: explanation
---

# Field-level localization

BeechCMS translates fields, not entries. You mark a `text`, `richtext` or `json` Branch with `localized: true`, and the rest stays shared. One entry keeps one ID, one slug and one set of relations, so a price or an image cannot drift between languages. The alternative, one entry per language, would copy all of that and need something to keep the copies together.

To set up languages and fields, follow [Localize content](/build/localize-content).

## Storage

A localized field keeps its own column and stores a dictionary of locale codes:

```json
{ "it": "Scarpa da trail", "en": "Trail shoe" }
```

Turning `localized` on or off changes only the Seed definition. No column is altered and no row is rewritten. A value written before is read as the default language. Turning it off again exposes the stored dictionary as it is.

Removing a language from the settings keeps its translations, and they return if you add it again.

## Reading

A reader asking for one language gets, field by field, the first value available: the requested language, the default language, any stored translation, then `null`. A missing translation therefore shows another language, not an empty space.

The [Public API](/reference/public-api) picks the language from `?lang=`, then `Accept-Language`, then the default, and `?lang=all` returns the dictionaries. Filters and sorting compare the value the reader sees. Search indexes every translation.

## Writing merges

A write is merged into the dictionary. A plain value sets the default language, a dictionary sets the languages it names, and `null` for one language clears only that one. `null` for the whole field clears all of them. This is why saving the English text cannot erase the French one.

Merging means reading before writing, so two simultaneous writes could lose a translation. Localized writes are version-checked: the loser gets `409` and must read again.

## Localized sub-fields

A `text`, `richtext` or `json` field inside a `group` or `repeater` can be localized, such as the alternative text of an image. The container itself cannot. The same merge rules apply inside the group, but a sub-field that is not localized is replaced by what you send and removed if you omit it.

## Repeater rows

The list you send decides which rows exist and in which order. Rows are matched with stored rows by `_id`, not by position, so reordering keeps every translation on its row. A new `_id` starts without translations, and a stored row that you omit is deleted with them.

A write is refused with `400` when it contains rows without `_id` and omits a stored row that has a translation in a non-default language.

## Limits

- Localized fields use `plain` storage, so they cannot be encrypted or hashed.
- Bulk edit and the **Edit field** automation action refuse them.
- They cannot be the Kanban axis, and they cannot be retyped until localization is turned off.
- CSV import and export are refused for a Seed with localized fields. Use NDJSON.
- Sub-fields are not indexed by full-text search and cannot be filtered or sorted on.
- Generated types describe the single-language value. Cast when you read `?lang=all`.
