---
title: Widget API
description: Read-only routes that compute the figures and lists shown by Dashboard widgets.
type: reference
---

# Widget API

Six `GET` routes under `/api/widget/<name>/:seed` compute figures and lists from the entries of a Seed.

Every route needs `Authorization: Bearer <access_token>` and `content:read` on the Seed. Columns are field aliases or `id`, `slug`, `status`, `created_at`, `updated_at`. Errors are `{ "type": "about:blank", "title", "status", "detail" }`: `404` for an unknown Seed, `400` for a bad parameter or column.

## Shared parameters

### Formula

`aggregate` and `growth` take `formula` as JSON:

```ts
type AggregateFormula =
  | { op: 'count' }
  | { op: 'sum' | 'avg' | 'min' | 'max'; column: string }
  | { op: 'countWhere'; column: string; value: unknown }
  | { op: 'percentageOf'; numeratorColumn: string; denominatorColumn: string }
```

A missing or malformed value answers `400` with `Invalid or missing formula parameter (must be JSON)`.

### Time window

| `window` | Entries created |
| --- | --- |
| `week` | In the last 7 days |
| `month` | In the last month |
| `year` | In the last year |
| `all` (default) | At any time |

`from` and `to`, in epoch seconds with `from <= to`, replace `window`.

## Aggregate {#aggregate}

`GET /api/widget/aggregate/:seed?formula={"op":"count"}&window=month`

Parameters: `formula` (required), `filters`, `window`, `from`, `to`.

```json
{ "value": 14, "window": "month" }
```

With `from` and `to`, `window` is `{ "from": 0, "to": 0 }`.

## Growth {#growth}

`GET /api/widget/growth/:seed`

Same parameters. Compares the window with the period of the same length before it. With `all`, the previous value is `0`.

```json
{ "current": 14, "previous": 9, "percentageChange": 55.6, "trend": "up" }
```

`percentageChange` is `(current - previous) / |previous| * 100`, rounded to one decimal. When `previous` is `0` it is `100`, `-100` or `0` according to the sign of `current`. `trend` is `up`, `down` or `flat`.

## Filters {#filters}

`aggregate`, `growth`, `list`, `timeseries` and `distribution` take `filters`, a JSON array of up to 10 filters. An entry must match all of them.

```ts
interface WidgetFilter {
  column: string
  op: 'eq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'is_empty' | 'is_not_empty'
  compare?:
    | { kind: 'value'; value: string | number | boolean }
    | { kind: 'date'; expression: string }
    | { kind: 'field'; column: string }
}
```

| Column | Operators, besides `is_empty` and `is_not_empty` | `value` |
| --- | --- | --- |
| `text`, single `relation`, `id`, `slug`, `status` | `eq`, `contains` | Non-empty string. For a relation, the target id |
| `number` | `eq`, `gt`, `gte`, `lt`, `lte` | Number |
| `date`, `created_at`, `updated_at` | `eq`, `gt`, `gte`, `lt`, `lte` | `YYYY-MM-DD` |
| `boolean` | `eq` | Boolean |
| `tags` | `contains` (has the tag) | Non-empty string |

Rich text, JSON, repeater, group, file and multiple relation fields cannot be filtered. Neither can encrypted, hashed, masked or hidden fields, or fields with `policies.filter: false`.

- `compare` is required, except with `is_empty` and `is_not_empty`, which refuse it.
- A date is compared as a whole day: the calendar date for `format: 'date'`, otherwise the day in the site time zone. `lte` includes the named day.
- `kind: 'field'` compares two fields of the same kind. A day-only field cannot be compared with a date and time field, and it does not apply to `tags` or `contains`. An entry with an empty side does not match.
- `contains` treats `%` and `_` literally. A translated field is compared in the default language.

::: v-pre

A `date` expression is `{{today}}`, `{{today+7}}` or `{{today-30}}`, with up to 9999 days, in the site time zone. `{{now}}` is not accepted.

:::

A filter that cannot be applied answers `400` and names the filter in `detail`.

## Leaderboard {#leaderboard}

`GET /api/widget/leaderboard/:seed`

| Parameter | Default | Description |
| --- | --- | --- |
| `scoreColumn` | required | Numeric field to sort by |
| `limit` | `10` | 1 to 100 |
| `orderDir` | `desc` | `asc` or `desc` |

```json
[{ "id": "...", "label": "Hello World", "score": 299.99 }]
```

Entries without a score are left out. `label` is the display-name field, or the id.

## List {#list}

`GET /api/widget/list/:seed`

| Parameter | Default | Description |
| --- | --- | --- |
| `search` | | Matches the display-name field |
| `filters` | | See [Filters](#filters) |
| `orderBy` | `created_at` | Field alias or system column |
| `orderDir` | `asc` | `asc` or `desc` |
| `limit` | `25` | 1 to 100 |
| `offset` | `0` | Rows to skip |

```json
{
  "entries": [
    { "id": "...", "slug": "hello-world", "status": "published", "createdAt": 1767225600, "updatedAt": 1767225600, "title": "Hello World" }
  ],
  "total": 1
}
```

Field visibility applies.

## Timeseries {#timeseries}

`GET /api/widget/timeseries/:seed`

| Parameter | Default | Description |
| --- | --- | --- |
| `formula` | `count` | The same JSON as `aggregate`, or `count`, `sum` or `avg` as a plain word |
| `valueColumn` | | Required for a plain `sum` or `avg` |
| `groupColumn` | `created_at` | Date column that gives the day |
| `filters` | | See [Filters](#filters) |
| `window`, `from`, `to` | `all` | Applied to `created_at` |

```json
{ "points": [{ "label": "2026-01-01", "value": 3 }] }
```

One point per day, oldest first. Days without entries are absent.

## Distribution {#distribution}

`GET /api/widget/distribution/:seed`

| Parameter | Default | Description |
| --- | --- | --- |
| `column` | required | Field to group by |
| `formula` | `{"op":"count"}` | What each slice measures: JSON of `count`, or of `sum` with a number field |
| `filters` | | See [Filters](#filters) |
| `limit` | `8` | 1 to 24 |
| `window`, `from`, `to` | `all` | Applied to `created_at` |

```json
{ "slices": [{ "label": "published", "value": 12 }, { "label": "∅", "value": 1 }], "total": 13 }
```

Slices come largest first, and `∅` holds the empty values. A slice of zero or less is left out, also from `total`. Encrypted and hashed fields are refused. Values past `limit` have no slice, but `total` counts them.
