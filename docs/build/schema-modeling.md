---
title: Model your content
description: Create Seeds and Branches, choose Branch types and options, and change a schema without losing data.
type: how-to
---

# Model your content

A Seed (**Content type** in the Dashboard) defines one kind of content, and its Branches (**Fields**) are the typed properties. Each saved item is an entry. Seeds are stored in D1, in the `seeds` table, so changing one needs no deploy.

## Create a Seed

1. In the Dashboard, open **Content Types** and select **New content type**.
2. On **General**, enter the label and the other settings, then select **Next**.
3. On **Fields**, add the Branches and choose the **Display name field**.
4. On **Dashboard**, set how the Seed appears in the sidebar, then select **Create**.

<Shot name="content-type-fields" alt="The Fields step of a new content type, with its list of fields" />

You can also describe Seeds in code with a [schema manifest](/build/schema-manifest), or let an agent create them through the [MCP server](/reference/mcp-server).

## Seed options

Only `slug`, `label`, `displayNameAlias` and `branches` are required.

| Field | Type | Required | Default | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `slug` | `string` | Yes | none | Table name is `content_{slug}`. Must match `^[a-z0-9_]+$`. Immutable after creation (renaming means creating a new seed). Some slugs collide with the tables of another Seed: see [Names that collide](#names-that-collide). |
| `label` | `string` | Yes | none | Singular UI label (e.g. `"Customer"`). |
| `labelPlural` | `string` | no | `label` | Plural UI label (e.g. `"Customers"`). |
| `displayNameAlias` | `string` | Yes | none | Alias of the branch shown as the entry's human-readable name in lists/pickers. Must match `^[a-z][a-zA-Z0-9_]*$`, must not be a system column, must not be a SQL reserved keyword. Should point to an existing branch alias. If it doesn't, validation emits a non-fatal warning (`applicable` stays `true`), but the UI will show blank names until fixed. |
| `branches` | `Branch[]` | Yes | `[]` | The field list: see [Branch options](#branch-options). |
| `allowPublicRead` | `boolean` | no | `false` | Enables `GET /api/v1/public/:seed`. |
| `allowPublicPost` | `boolean` | no | `false` | Enables anonymous `POST /api/v1/public/:seed/add` (public forms). A secret-key write does not need it. |
| `defaultPublicStatus` | `'draft' \| 'review' \| 'published'` | no | `'draft'` | Status of an entry created by an anonymous submission. `'published'` makes unmoderated public content visible at once. |
| `allowPublicEdit` | `boolean` | no | `false` | Enables `PUT /api/v1/public/:seed/edit/:id`. |
| `allowDrafts` | `boolean` | no | `false` | Provisions a mirror `content_{slug}_drafts` table and enables `/draft` endpoints for pending-review workflows. |
| `softDelete` | `boolean` | no | none | Deprecated, ignored: every seed has a Trash. Kept only so existing definitions still validate. See [Trash, Soft Delete & GDPR Purge](/features/trash). |
| `retentionDays` | `number` | no | none | Days a trashed entry is kept before the retention sweep purges it. An integer `0..36500`; overrides the global `trashRetentionDays` setting, and `0` means never purge. Absent means use the global value. |
| `dashboard` | `DashboardSeedConfig` | no | none | UI-only config (icon, sidebar group/order, feature toggles, authorized views). Completely ignored by the Botanical Engine, so safe to omit. See below. |
| `layout` | `unknown` | no | none | Custom editor form layout. Populated server-side; never set this from a candidate: it is engine-ignored and managed separately via the layout endpoints. |

The `dashboard` object is read by the Dashboard only:

```jsonc
{
  "icon": "Users",          // A name from the dashboard icon list (not Lucide). Default: 'Folder'.
  "group": "CRM",           // Sidebar section label. Ungrouped seeds share "Contents".
  "order": 10,              // Sort order within the group, lower = higher. Default: 99.
  "hidden": false,          // Hide from sidebar nav. Default: false.
  "description": "Customer records",
  "features": { "search": true, "filter": true, "export": true, "bulkDelete": true },
  "views": ["table", "gallery", "kanban"]  // Content-manager views authorized for this seed. Default: ['table'].
}
```

`icon` is a name from the Dashboard's own icon set, `DASHBOARD_ICON_NAMES` in `@beechcms/core`. Any other name renders the `Folder` icon, and validation returns a non-fatal warning that names the closest valid ones.

## Branch options

Only `id`, `alias`, `label` and `type` are required in a stored definition.

| Field | Type | Required | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Yes | Permanent logical handle, format `^br_[A-Za-z0-9]+$` (e.g. `br_01`, `br_title`). Renaming an alias never breaks FTS triggers, drafts, layouts, or automations, which all key off `id`. When calling `beech_schema_plan`/`apply` you may omit `id` on new branches: the server auto-assigns the next sequential `br_NN` (see `normalizeCandidate`), or preserves the existing stored id if the alias already exists. |
| `alias` | `string` | Yes | SQL column name and JSON payload key. Must match `^[a-z][a-zA-Z0-9_]*$` (lowercase, alphanumeric + underscore). Cannot collide with a system column (`id`, `slug`, `status`, `created_at`, `updated_at`, `deleted_at`), `rowid`, an automation-grammar reserved word, or a SQL reserved keyword. Must be unique in the Seed. Case is ignored in these checks, except for the automation words. Each is a fatal validation error, and so is a [name that collides](#names-that-collide). |
| `label` | `string` | Yes | UI display label. |
| `type` | `BranchType` | Yes | One of `text`, `number`, `boolean`, `date`, `file`, `relation`, `tags`, `repeater`, `group`, `richtext`, `json`. See [Branch types](#branch-types). |
| `hint` | `string` | no | Tooltip help text in the entry form. UI-only. |
| `format` | `'plain' \| 'markdown' \| 'html' \| 'date' \| 'datetime' \| 'asset-list'` | no | Semantic variant. `date`/`datetime` apply to `date` branches; `asset-list` on a `multiple: true` `file` branch enables gallery management. |
| `multiple` | `boolean` | no | On `file`: single URL vs `string[]` of URLs. On `relation`: single FK column vs many-to-many junction table, which takes at most 1000 ids per write. On `tags`: omitted/`true` = multiple choice, `false` = at most one value (the stored value is always an array). Kanban axis, sort and group-by require `multiple: false` (kanban also requires `options`). |
| `options` | `{ value: string, color: string }[]` | no | Closed vocabulary, valid **only** on `tags` (any other type is a fatal seed error). Non-empty, at most 50 entries, unique `value`s, `color` as `#RRGGBB`. Each `value` must already be in canonical tag form (see [Tag values](#tag-values)) and at most 25 characters, otherwise the seed is rejected with the corrected value in the message. Written values must be one of the option values (exact, case-sensitive match); duplicates and values outside the list are rejected with `400`. Static seed metadata, never persisted in entries; generates a TS union in generated types. |
| `requiredOnCreate` | `boolean` | no | The API refuses a create without a value, and the database refuses a write without one. You can turn it on or off at any time. An entry already stored without a value keeps it empty and can still be edited. On a single relation it also changes the default of `onDelete`. |
| `requiredOnUpdate` | `boolean` | no | Enforced at the API validation layer on update payloads. A masked, hidden or `restricted` Branch [can be left out](/build/field-policies#choose-a-classification). |
| `localized` | `boolean` | no | Stores a `{ locale: value }` dictionary in the branch's column so editors translate it per content language. `text`, `richtext` and `json` only, at top level or as a sub-field of a repeater or group; the field, or the container of a sub-field, needs `plain` storage, so never `confidential`/`restricted` (fatal validation error). Metadata-only: toggling it never emits DDL or rewrites rows. See [Field-Level Localization](/features/localization). |
| `policies` | `object` | no | Access/handling policy: see [Protect fields with policies](/build/field-policies). All sub-fields are optional. |
| `default` | `string \| number \| boolean \| string[]` | no | Value stored when a create (API, public form, import, automation) does not send the field. A sent value, `null` included, is kept; updates never apply it. Top-level `text`, `number`, `boolean`, `date`, `tags` only, and not together with `policies.unique`. Must be valid for the field. |
| `textOptions` | `{ pattern?, minLength?, maxLength? }` | no | `text` only, sub-fields included. `pattern` (at most 200 characters, `u` flag) must match the whole value, as the HTML `pattern` attribute does. Lengths count characters, so an emoji counts once. An empty value is not checked: use `requiredOnCreate`. A pattern with nested quantifiers, such as `(a+)+b`, can take very long on a short value that does not match, so avoid them. A `pattern` without `maxLength` caps values at 1000 characters. Stored values are checked only when written again. |
| `numberOptions` | `NumberFieldOptions` | no | Only meaningful when `type: 'number'`. Ignored otherwise. |
| `fileOptions` | `FileFieldOptions` | no | Only meaningful when `type: 'file'`. Ignored otherwise. |
| `targetSeed` | `string` | required for `relation` | Slug of the referenced seed (no `content_` prefix). Must reference an existing active seed slug: unknown targets are a fatal validation error. |
| `onDelete` | `'CASCADE' \| 'SET NULL' \| 'RESTRICT'` | no | FK behavior. Default `'SET NULL'` for an optional single relation, `'RESTRICT'` for one with `requiredOnCreate: true`, `'CASCADE'` for `multiple: true`. `SET NULL` is a fatal error on a required relation, which cannot be left empty, and on a `multiple: true` one, whose junction rows have no nullable FK slot; use `CASCADE` or `RESTRICT`. See [what `onDelete` does](/features/backrefs#what-ondelete-does). |
| `fields` | `Branch[]` | required for `repeater` and `group` | Sub-schema for repeater items and for the single object of a group. Sub-branches may be any type except `repeater`, `group` and `relation`, which are fatally rejected (`file` is allowed, with its own `accept`/`maxSize`). A `group` needs at least one sub-field. Same `id`/`alias` rules apply recursively. |
| `minItems` / `maxItems` | `number` | no | Repeater-only array length bounds (non-negative integers, `minItems <= maxItems`). Ignored (with a warning) on any other type. `minItems: 1, maxItems: 1, requiredOnCreate: true` models "exactly one required object". These do not by themselves make the field mandatory when absent: combine with `requiredOnCreate`. A repeater without `maxItems` accepts at most 500 items per write; declare `maxItems` to set another bound. |

## Branch types

| Type | Stored in D1 | Common Use Cases | Example Options & Constraints |
| :--- | :--- | :--- | :--- |
| `text` | `TEXT` | Titles, slugs, summaries, single-line text, emails | `textOptions: { pattern, minLength, maxLength }` |
| `number` | `REAL` | Prices, ratings, inventory, metrics | `numberOptions: { format: 'currency' \| 'decimal' \| 'percentage' \| 'compact', currency: 'EUR', min: 0, max: 100, step: 1, decimals: 2, grouping: true, control: 'input' \| 'slider' \| 'rating' \| 'stepper', prefix: '€', suffix: '/mo' }` |
| `boolean` | `INTEGER (0/1)`. The database refuses any other value, except when the Branch is `confidential` or `restricted` | Featured toggles, active statuses | `policies: { filter: true }` |
| `date` | `INTEGER (Unix timestamp in seconds)` | Event dates, deadlines, publication times (API accepts & returns ISO strings) | `format: 'date'` (YYYY-MM-DD, stored as the written day) or `format: 'datetime'` (ISO 8601 string) |
| `file` | `TEXT (URL or JSON Array)` | Images, PDF documents, avatar photos | `fileOptions: { accept: 'image' \| 'document' \| 'any', maxSize: 5242880 }`, URLs of at most 8192 characters, plus branch options `multiple: true`, `format: 'asset-list'` |
| `relation` | `TEXT (FK)` or Junction Table (`multiple: true`) | Author links, category references, many-to-many links | `targetSeed: 'authors'`, `onDelete: 'SET NULL' \| 'CASCADE' \| 'RESTRICT'` (defaults and limits under `onDelete` above). Junction table is named `rel_{seed}_{alias}` and must stay under 256 chars and unique across the whole registry. |
| `tags` | `TEXT (JSON Array)` | Controlled tag arrays, category badges (up to 10 tags of 25 characters each, see [Tag values](#tag-values)) | `options: [{ value: 'news', color: '#3b82f6' }, { value: 'tech', color: '#10b981' }]` (closed vocabulary & TS union types), `multiple: false` for a single choice; kanban axis, sort and group-by require `multiple: false` (kanban also requires `options`) |
| `repeater` | `TEXT (JSON Array)` | Structured repeatable blocks, feature lists | `fields: [...]` (nesting repeater, group or relation is disallowed; `file` is allowed), `minItems: 1, maxItems: 5` |
| `group` | `TEXT (JSON Object)` | A single object with named keys (image + alt text, SEO block) | `fields: [{ image: file }, { alt: text }]` (at least one sub-field; nesting repeater, group or relation is disallowed) |
| `richtext` | `TEXT (TipTap JSON Document)` | Long-form blog posts, articles, documentation | TipTap document format (HTML rendering is provided client-side by `@beechcms/client`) |
| `json` | `TEXT (JSON String)` | Metadata dictionaries, custom payload configurations | Raw JSON payload (validated, max depth 50, no `__proto__` key) |

For what each type is best at and when to avoid it, see [Choose the right field type](/build/choosing-field-structure).

There is no `password` or `secret` type. A plain `text` Branch is searchable, filterable, sortable and public by default, so classify sensitive values: see [Protect fields with policies](/build/field-policies).

### Group values

To decide when a group is the right type, and for the ready-made ones, see [Choose the right field type](/build/choosing-field-structure).

A `group` holds one object, never an array. Its value is `null` when the group is absent, and a group whose declared sub-fields are all empty (a switched-off boolean counts as empty when the group also has other sub-fields) is treated as absent and stored as `null`. A sub-field's `requiredOnCreate`/`requiredOnUpdate` is enforced only when the group is present; a required group that arrives empty is rejected as a missing required field, and a sub-field error reports the sub-field path (`cover.alt`). Updating a group replaces the whole stored object, except its [localized sub-fields](/features/localization#localized-sub-fields), which are merged per language. Sub-fields cannot be filtered or sorted on, are not indexed by full-text search, and the seed cannot be exported as CSV (use NDJSON). In the Dashboard, the content type editor creates a group with the "Group" type and its sub-fields in the field panel, and the entry editor shows it as one block of labelled sub-fields with each error at its own sub-field.

### Row identity

Every row of a `repeater` carries an `_id`, so a row can be told apart from its position in the list. When rows have [localized sub-fields](/features/localization#repeater-rows), a write that omits `_id` can be refused:

```json
[
  { "_id": "6f1c9a52-3b7e-4f0a-9d21-8c4b5e6a7f10", "name": "Anna" },
  { "_id": "row-1", "name": "Marco" }
]
```

- **Who creates it.** The server generates one for every row written without it. A client can also send its own: 1 to 64 characters among letters, digits, `_` and `-`.
- **Uniqueness.** An `_id` is unique within its list, not across entries, so copying a list into another entry is safe. A list with a repeated or malformed `_id` is rejected with `400`, naming the row (`items[1]._id`).
- **Keeping it.** Send the `_id` back to keep a row's identity when you edit, move or add rows. A row sent without one is treated as a new row.
- **Rows saved earlier.** A row stored without an `_id` reads as `row-0`, `row-1` and so on, from its position. It keeps that id once a write sends it back. No migration is needed.

A `group` has no rows, so it has no `_id`.

### Tag values

Tags are short labels. Every `tags` value goes through one canonical rule, `normalizeTagValue()` in `@beechcms/core`, shared by payload validation, seed option validation and query filters:

- Invisible and control characters are removed (zero-width spaces, bidi controls, BOM, soft hyphen…). A zero-width joiner that glues two emoji survives.
- Every whitespace run (tab, newline, NBSP…) collapses to one space, then the value is trimmed and converted to Unicode NFC.
- Case is preserved: `Foo` and `foo` are different tags.

| Limit | Value | Constant |
| :--- | :--- | :--- |
| Tags per field | 10 | `TAG_MAX_COUNT` |
| Characters per tag (grapheme clusters: one emoji or `é` counts as 1) | 25 | `TAG_MAX_LENGTH` |
| UTF-8 bytes per tag | 100 | `TAG_MAX_BYTES` |
| Options per branch | 50 | `TAG_OPTIONS_MAX_COUNT` |
| Raw array items accepted before cleaning | 50 | `TAG_RAW_MAX_COUNT` |

**Free tags** (no `options`) are normalized on write; values that clean to an empty string are dropped before the 10-tag cap is checked. A tag over the length limit or containing a lone UTF-16 surrogate is rejected, never truncated.

**Closed vocabulary** (`options`): option values must already be canonical when the seed is saved. A written value only gets NFC applied, then must match an option exactly, so a padded or invisible-character variant of an option is rejected.

## A complete Seed

This definition is the body an API or MCP client sends. `companies` and `groups` must already exist, or validation rejects the unknown `targetSeed`.

```jsonc
{
  "slug": "customers",
  "label": "Customer",
  "labelPlural": "Customers",
  "displayNameAlias": "email",
  "allowDrafts": true,
  "branches": [
    { "id": "br_01", "alias": "first_name",     "label": "First name",     "type": "text", "requiredOnCreate": true },
    { "id": "br_02", "alias": "last_name",  "label": "Last name",  "type": "text", "requiredOnCreate": true },
    { "id": "br_03", "alias": "email",    "label": "Email",    "type": "text" },

    // Hashed at rest, omitted from every API response.
    { "id": "br_04", "alias": "password", "label": "Password", "type": "text",
      "policies": { "classification": "restricted" } },

    // Encrypted but still filterable by exact match via the blind index.
    { "id": "br_05", "alias": "tax_code", "label": "Tax code", "type": "text",
      "policies": { "classification": "confidential" } },

    { "id": "br_06", "alias": "age", "label": "Age", "type": "number",
      "numberOptions": { "format": "decimal", "min": 0, "max": 120, "step": 1 } },

    { "id": "br_07", "alias": "active", "label": "Active", "type": "boolean" },

    { "id": "br_08", "alias": "signed_up_on", "label": "Signed up on", "type": "date", "format": "date" },

    { "id": "br_09", "alias": "avatar", "label": "Avatar", "type": "file",
      "fileOptions": { "accept": "image", "maxSize": 2097152 } },

    { "id": "br_10", "alias": "segments", "label": "Segments", "type": "tags",
      "options": [
        { "value": "vip", "color": "#8b5cf6" },
        { "value": "prospect", "color": "#3b82f6" },
        { "value": "churned", "color": "#ef4444" }
      ] },

    { "id": "br_11", "alias": "company", "label": "Company", "type": "relation",
      "targetSeed": "companies", "onDelete": "SET NULL" },

    { "id": "br_12", "alias": "groups", "label": "Groups", "type": "relation",
      "targetSeed": "groups", "multiple": true, "onDelete": "CASCADE" },

    { "id": "br_13", "alias": "addresses", "label": "Addresses", "type": "repeater",
      "minItems": 0, "maxItems": 5,
      "fields": [
        { "id": "br_13a", "alias": "street",  "label": "Street",  "type": "text" },
        { "id": "br_13b", "alias": "city", "label": "City", "type": "text" },
        { "id": "br_13c", "alias": "postcode",   "label": "Postcode",   "type": "text" }
      ]
    },

    { "id": "br_14", "alias": "notes", "label": "Notes", "type": "richtext" },
    { "id": "br_15", "alias": "metadata", "label": "Metadata", "type": "json" }
  ]
}
```

## Names that collide

The Botanical Engine builds table and column names from slugs and aliases. Validation refuses a name that would give two things the same table or column, and the message says what to change.

| You have | The engine uses | Refused |
| :--- | :--- | :--- |
| A Seed `posts` with `allowDrafts: true` | `content_posts_drafts` | A Seed `posts_drafts` |
| A Seed `posts` with a searchable Branch | `fts_posts` and the tables `fts_posts_data`, `_idx`, `_content`, `_docsize` and `_config` | A Seed `posts_data` with a searchable Branch, and the same for the other suffixes |
| A multiple relation `tags` on a Seed with drafts | `rel_{slug}_tags_drafts` | A multiple relation `tags_drafts` on the same Seed |
| A `confidential` or `restricted` Branch `email` with `filter` or `unique` | The column `email_bidx` | A Branch `email_bidx` |
| `allowDrafts: true` | The columns `entry_id` and `live_snapshot_at` | A Branch with either name |
| A searchable Branch | The search columns `entry_id`, `rank` and `fts_{slug}` | That Branch, when it has one of these names |

- The slugs `event_log` and `revisions` are always refused: the platform has the tables `content_event_log` and `content_revisions`.
- A Seed you deleted without purging it keeps its tables, so its names stay taken.
- A slug such as `posts_drafts` is valid while no other Seed needs that table.

## What a save changes in D1

- A new Seed creates `content_{slug}` with the columns `id`, `slug`, `status`, `created_at`, `updated_at` and `deleted_at`. The slug is unique among entries that are not in the Trash.
- `allowDrafts: true` also creates `content_{slug}_drafts`.
- A new Branch adds a column with `ALTER TABLE ... ADD COLUMN`.
- Filterable Branches get an index, and `text` and `richtext` Branches that are searchable and public join the `fts_{slug}` full-text table. The shared table `search_rows` links each entry to its row there.

## Change a schema

Ordinary updates are additive: you can add Branches and change metadata. This holds for `PUT /api/seeds/:slug` and for every MCP change. A request that renames an alias, drops a Branch or changes a type is rejected with `422 Unprocessable Entity`, or listed in `blockedReasons` by `beech_schema_plan`. Columns you leave out of the payload are not dropped. A `relation` Branch cannot be left out: `PUT` answers `422 relation-removal-not-supported`, and you delete it from the **Danger zone**.

## Danger zone operations

These changes have their own endpoints and need a confirmation in the body. The MCP server cannot run them: a person runs them from the **Danger zone** tab of the content type editor or with an authenticated API call.

### Delete a Seed
- Soft delete (`DELETE /api/seeds/:slug`): Marks the seed as deleted in D1 without dropping physical tables, preserving historic data.
- Hard delete (`DELETE /api/seeds/:slug/hard`): Works on an active or a soft-deleted seed. Permanently drops the physical `content_{slug}` table, staging table, FTS5 indexes, and purges all associated R2 media assets. It also removes the columns and junction tables of removed relations that still point at this Seed.
- Back-reference check: Both deletion endpoints verify if other Seeds reference the target seed via `relation` branches. If references exist, the API returns `409 Conflict`.
- Confirmation: Hard deletion requires explicit confirmation:
  ```json
  {
    "confirm": "<slug>"
  }
  ```

### Rename a Branch alias
To rename a branch alias without dropping data:
- Endpoint: `PATCH /api/seeds/:slug/branches/:branchId/rename`
- Confirmation payload:
  ```json
  {
    "newAlias": "headline",
    "confirm": "<slug>.<oldAlias>"
  }
  ```
Because physical storage maps to permanent branch IDs (`br_XX`), the engine executes `ALTER TABLE ... RENAME COLUMN` and triggers a full FTS index rebuild via `planFtsRebuild`.

### Change a Branch type
- Endpoint: `PATCH /api/seeds/:slug/branches/:branchId/retype`
- Confirmation payload:
  ```json
  {
    "newType": "<targetType>",
    "confirm": "<slug>.<alias>"
  }
  ```
Every stored value, pending drafts included, is converted to the form the new type stores:

| From | To | Result |
| :--- | :--- | :--- |
| `number` | `text` | The shortest form of the number: `5`, `0.1` |
| `boolean` | `text` | `true` or `false` |
| `date` | `text` | The ISO 8601 date |
| `json`, `tags`, `richtext` | `text` | The stored JSON, as text |
| `text` | `number` | The number. Text that is not exactly one number is refused, and so is one with more digits than a `number` field holds |
| `text`, `number` | `boolean` | Only `1`, `0`, `true` and `false` |
| `text` | `date` | Only ISO 8601 dates, without fractions of a second |
| `number` | `date` | Whole Unix seconds between the years 0000 and 9999 |
| `text` | `json` | Only a JSON object or array |
| `text` | `tags` | A JSON array of distinct tags, or one tag |
| `text` | `file` | Only an `http` or `https` URL |

If a value cannot be converted without changing what it says, the endpoint returns `422 retype-data-incompatible` and changes nothing. `detail` names up to 20 entries by id. Correct or clear those values, then send the request again.

The same error is returned in two more cases:

- Two entries of a `unique` Branch would end up with the same value, such as `1.5` and `1.50` converted to numbers.
- The Branch is `confidential` or `restricted` and holds values. Only `text`, `number` and the types stored as text can be converted, and only to `text`.

(Retyping to or from `'repeater'` or `'group'` is strictly disallowed and returns `422` because the nested JSON structures are incompatible.)
(A `localized: true` branch cannot be retyped either: the endpoint returns `422 retype-localized-not-supported`. Disable localization on the branch first.)

### Drop a Branch
- Endpoint: `DELETE /api/seeds/:slug/branches/:branchId`
- Confirmation payload:
  ```json
  {
    "confirm": "<slug>.<alias>"
  }
  ```
Permanently removes the branch metadata and drops the corresponding column from physical tables.

## Related

- [Choose the right field type](/build/choosing-field-structure)
- [Protect fields with policies](/build/field-policies)
- [Trash](/features/trash)
- [Seed API](/reference/seed-builder)
