---
title: Dashboard layout API
description: Routes that read, save and reset the layout of the Dashboard home page.
type: reference
---

# Dashboard layout API

These routes store the layout of the Dashboard home page. There is one layout per project.

Every route needs `Authorization: Bearer <access_token>`. Errors are [problem details](/reference/error-model).

## Who may do what

| Action | Permission on `*` |
| --- | --- |
| Read the layout | Signed in. The content depends on the user |
| Read the widget catalog | `manage_layout` or `manage_roles` |
| Edit tab content (sections, columns, widgets) | `manage_layout` or `manage_roles` |
| Add, remove, reorder or rename tabs, change their audience, save the first layout | `manage_roles` |
| Reset the layout, list roles | `manage_roles` |

A permission on a single Seed gives nothing here.

## Versions

A stored layout has a version, `updatedAt`, which increases on every write. `PUT` and `DELETE` require a precondition:

| Header | Writes only if |
| --- | --- |
| `If-Match: "<updatedAt>"` | The stored version matches |
| `If-None-Match: *` | Nothing is stored |

`If-Match` wins when both are sent.

## Get the layout

`GET /api/dashboard-layout`

The response is `Cache-Control: no-store`. When nothing is stored:

```json
{ "layout": null, "updatedAt": null }
```

A stored layout:

```json
{
  "layout": {
    "version": 1,
    "pages": [
      {
        "id": "page-1",
        "slug": "overview",
        "label": "Overview",
        "icon": "LayoutDashboard",
        "sections": [
          { "id": "section-1", "columns": [{ "id": "col-1", "widgets": [{ "id": "w1", "type": "core/stat", "config": {} }] }] }
        ]
      }
    ]
  },
  "updatedAt": 1767225600
}
```

A widget is locked for you when you cannot read the Seed in its `config.seedSlug`, or lack a permission it requires.

- Layout editors get every tab. A locked widget is replaced with `{ "id": "w-locked", "type": "core/locked", "config": {} }`, which keeps only its id.
- Other users get the tabs without `roles` and the tabs for one of their roles. Locked widgets, and sections and tabs left empty, are removed.

## Save the layout

`PUT /api/dashboard-layout`

```http
PUT /api/dashboard-layout
Content-Type: application/json
If-Match: "1767225600"

{ "version": 1, "pages": [] }
```

The server checks the whole layout and the options of every built-in widget. Widgets that point to a deleted Seed are dropped. Custom widgets are stored as sent. Both add a warning. Locked widgets are kept from the stored layout: you cannot move, remove or forge them.

Response `200`:

```json
{ "ok": true, "layout": { "version": 1, "pages": [] }, "warnings": [], "updatedAt": 1767225601 }
```

`layout` is what `GET` would return to you.

An invalid layout answers `422` and stores nothing:

```json
{
  "type": "https://beechcms.dev/problems/invalid-layout",
  "title": "Invalid layout",
  "status": 422,
  "detail": "Widget 'w1' (core/text), option 'content': a value is required.",
  "errors": [
    { "field": "widgets.w1.config.content", "expected": "string", "received": "", "message": "Widget 'w1' (core/text), option 'content': a value is required." }
  ]
}
```

Problems with the layout itself are described in `detail` only: duplicate widget ids or tab slugs, unknown role ids, `columnSpans` that do not add up to 12, a widget `config` over 8 KB.

| Status | `type` | When |
| --- | --- | --- |
| `400` | `invalid-json` | The body is not JSON |
| `403` | `layout-edit-forbidden` | You hold the permission on a Seed, not on `*` |
| `403` | `layout-structure-forbidden` | Changing tabs without `manage_roles` |
| `409` | `layout-conflict` | The version does not match. Reload and apply your change again |
| `422` | `invalid-layout` | Invalid layout or locked widget changed |
| `428` | `precondition-required` | No precondition header |

## Reset the layout

`DELETE /api/dashboard-layout`

Needs `manage_roles` and a precondition. Response `200`: `{ "ok": true }`. The Dashboard then shows its default layout. Errors: `409 layout-conflict`, `428 precondition-required`.

## List roles

`GET /api/dashboard-layout/roles`

```json
[{ "id": "...", "name": "Editor", "icon": "Store" }]
```

`icon` can be `null`.

## Widget catalog

`GET /api/dashboard-layout/widgets`

Lists the built-in widgets that are available, with the JSON Schema of their `config`.

```json
{
  "widgets": [
    {
      "type": "core/text",
      "summary": "A free text block written by the author of the dashboard.",
      "options": { "type": "object", "properties": { "content": { "type": "string" } }, "required": ["content"] },
      "example": { "content": "Welcome to the dashboard.", "align": "left" }
    }
  ]
}
```

Seed slugs and field names in examples are placeholders. The `filters` of `core/stat` and `core/data-table` follow the [widget filter rules](/reference/widget-api#filters).
