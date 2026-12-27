---
title: Automations API
description: Routes, triggers, conditions, actions and limits of automations.
type: reference
---

# Automations API

An automation runs actions when entries of a Seed are created, updated or deleted, or on a schedule.

Every route needs `Authorization: Bearer <access_token>` and `manage_automations` on `*`. Saving also needs the permissions the actions use, otherwise the answer is `403 automation-forbidden`, see [Roles and permissions](/manage/roles-permissions#automations). Errors are [problem details](/reference/error-model).

Cron triggers run from the Worker's `scheduled` handler. A project created before 0.13.3 has none until you [add it](/build/upgrade#run-background-jobs).

## Routes

| Route | Success |
| --- | --- |
| `GET /api/automations?seed=<slug>` | `200`, the Seed's automations, newest first |
| `GET /api/automations/:id` | `200`, one automation |
| `POST /api/automations` | `201 { "id" }` |
| `PUT /api/automations/:id` | `204`. Only the keys you send change, and `triggers` or `actions` replace the whole list |
| `PATCH /api/automations/:id/toggle` | `204`. Body `{ "enabled": false }` |
| `DELETE /api/automations/:id` | `204` |

| Status | `type` | When |
| --- | --- | --- |
| `400` | `missing-seed` | The list has no `seed` parameter |
| `400` | `invalid-json` | The body is not JSON |
| `400` | `automation-validation-failed` | The body breaks a rule on this page |
| `400` | `webhook-header-value-required` | See [Webhook headers](#webhook-headers) |
| `404` | `automation-not-found` | Unknown id |
| `503` | `privacy-not-configured` | See [Webhook headers](#webhook-headers) |

## Automation

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "seed_slug": "posts",
  "name": "Notify on publish",
  "enabled": true,
  "triggers": [{ "event": "update" }],
  "trigger_conditions": {
    "kind": "predicate",
    "left": { "kind": "ref", "key": "this.status" },
    "op": "eq",
    "right": { "kind": "literal", "value": "published" }
  },
  "actions": [{ "type": "webhook", "url": "https://example.com/hook", "body_template": "{}" }],
  "created_at": 1767225600,
  "updated_at": 1767225600
}
```

The create body is `seed_slug`, `name` (1 to 100 characters), `triggers`, `actions` (at least one) and optionally `trigger_conditions`.

::: warning
`enabled` is ignored on create and update: a new automation is always enabled. Use the toggle route.
:::

## Triggers

`triggers` holds at least one `{ "event" }`, where `event` is `create`, `update`, `delete` or `cron`. Each event appears once. A `cron` trigger needs a valid `cron` expression, such as `0 9 * * 1`.

## Conditions

`trigger_conditions` is `null` or a tree at most 10 groups deep.

| Node | Shape |
| --- | --- |
| Predicate | `{ "kind": "predicate", "left", "op", "right?" }` |
| Group | `{ "kind": "group", "op": "AND" \| "OR", "children": [...], "negate?" }` |
| Operand | `{ "kind": "ref", "key" }` or `{ "kind": "literal", "value" }` |

Predicate operators: `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `startswith`, `endswith`, `in`, `notin`, `isempty`, `isnotempty`, `matches`.

Conditions see the current values of the entry. Previous values are not available, and neither are variables from `set_variable`.

## Actions

| `type` | Required | Optional |
| --- | --- | --- |
| `webhook` | `url`, `body_template` | `method` (`POST`, `GET`, `PUT`), `headers` |
| `send_mail` | `to`, `subject_template`, `body_template` | |
| `edit_field` | `field`, `value` | |
| `create_entry` | `seed_slug`, `field_map` | |
| `set_variable` | `name` | `seed_slug`, `fixed_id`, `column`, `filters`, `order_by`, `order` |

- `webhook`: `url` is a fixed `https://` address that does not point to a private host.
- `send_mail`: `to` is an email address or contains a placeholder.
- `edit_field`: changes only the entry that fired the automation. It refuses localized fields, and groups and repeaters with localized sub-fields.
- `create_entry`: `field_map` maps each target field to a source field alias or a literal value. The new entry is a draft.
- `set_variable`: `name` is an identifier that is not a reserved word. Each filter is `{ field, op, value }` with `op` one of `eq`, `neq`, `contains`, `gt`, `lt`, `isempty`, `isnotempty`. `order` is `asc` or `desc`.

To change a parent or related entry, use a [lifecycle hook](/build/business-rules).

## Webhook headers {#webhook-headers}

Header values are stored encrypted with `PRIVACY_MASTER_KEY`, and reads show each name with `null`.

- To keep a stored value, send `null`. This works only while the `url` is unchanged, otherwise the request answers `webhook-header-value-required`.
- Saving headers without the key answers `privacy-not-configured`.
- If the key is lost or replaced, the webhook fails until you enter the values again.

## Templates

::: v-pre

Placeholders work in `send_mail.to`, `subject_template`, `body_template`, `edit_field.value`, `set_variable.fixed_id` and string filter values.

| Placeholder | Value |
| --- | --- |
| `{{this.fieldAlias}}` or `{{this:fieldAlias}}` | A field of the entry |
| `{{varName.column}}`, `{{varName.count}}` | A variable from `set_variable` |

In a webhook body, put placeholders inside JSON strings, as in `{"note":"{{this.note}}"}`. Values are JSON-escaped, and numbers and booleans arrive as strings.

Templates do not evaluate expressions such as `{{this.stock - 1}}`.

:::
