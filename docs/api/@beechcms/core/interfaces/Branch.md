[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / Branch

# Interface: Branch

Branch: definition of a single field. `alias` is the SQL column name.

## Properties

### alias

> **alias**: `string`

Human-readable alias, used in the API payload and as the SQL column name in the dedicated table.

***

### avatarSource?

> `optional` **avatarSource?**: `string`

Alias of a single image `file` branch on the target seed whose URL is the avatar of this relation's
entries. `relation` only; absent = no avatar. Presentation metadata: never emits DDL, never touches rows.
Validated by seed-validation.ts (must be an image `file` branch of the target).

***

### default?

> `optional` **default?**: [`BranchDefaultValue`](../type-aliases/BranchDefaultValue.md)

Value stored when a create does not send the field. An explicit value, `null` included, is kept.
Top-level `text | number | boolean | date | tags` branches only.

***

### fields?

> `optional` **fields?**: `Branch`[]

Sub-schema for `type === 'repeater'` (each item of the array value) and `type === 'group'` (the single
object value). Each is a record keyed by sub-branch alias, validated against this list.
Sub-branches may be any type except `repeater`, `group` and `relation` (rule in
`composite-branch.ts`, enforced by seed-validation.ts and schema-builders.ts).
Required and non-empty for `group`. Ignored for any other branch type.

***

### fileOptions?

> `optional` **fileOptions?**: [`FileFieldOptions`](FileFieldOptions.md)

Advanced options for file fields. Ignored if type !== 'file'.

***

### format?

> `optional` **format?**: `"date"` \| `"plain"` \| `"markdown"` \| `"html"` \| `"datetime"` \| `"asset-list"`

Optional semantic variant of the field for UI/validation purposes.
`asset-list` on a multiple `file` branch enables gallery management.

***

### hint?

> `optional` **hint?**: `string`

Optional help text shown as a tooltip next to the label in the form. UI-only, ignored by the engine.

***

### id

> **id**: `string`

Stable logical id of this branch, e.g. 'br_01', 'br_title'.
Format: ^br_[A-Za-z0-9]+$ — enforced by SeedRegistry at boot (sprint 04-pre).

Used by every persistence layer that needs a reference that survives alias renames
(FTS triggers, draft indexing, layout JSON, automations). NEVER use alias for that purpose.

The Botanical Engine still emits alias as the SQL column name; id is a logical handle.

***

### label

> **label**: `string`

UI display label.

***

### localized?

> `optional` **localized?**: `boolean`

Field-level localization. When true, the branch's existing column stores a locale dictionary
(`{"it": "Scarpa", "en": "Shoe"}`) instead of a single value. Metadata-only: toggling it never
emits DDL and never rewrites rows — values written before the toggle stay readable as-is.
Valid on `text | richtext | json` branches, either top-level with `plain` storage (not
`confidential` / `restricted`) or as a sub-field of a `repeater` or `group` with `plain` storage.
Enforced by seed-validation.ts (Fatal 17). Default: false.

***

### maxItems?

> `optional` **maxItems?**: `number`

Maximum number of items a `repeater` value may contain. Repeater-only — ignored
for every other branch type. `maxItems: 1` models a single "object" column.
When omitted, a value holds at most `DEFAULT_MAX_REPEATER_ITEMS` items.
Must be a non-negative integer and `>= minItems` when both are set.

***

### minItems?

> `optional` **minItems?**: `number`

Minimum number of items a `repeater` value must contain when a value is
provided. Repeater-only — ignored for every other branch type.

NOTE: this constrains array *length when the field is present*. It does NOT by
itself make the field mandatory — an absent/null payload is still allowed unless
`requiredOnCreate` / `requiredOnUpdate` is also set. To model "exactly one
required object", combine `minItems: 1, maxItems: 1, requiredOnCreate: true`.
Must be a non-negative integer and `<= maxItems` when both are set
(enforced at boot by seed-validation.ts). A `group` does not accept it (warning).

***

### multiple?

> `optional` **multiple?**: `boolean`

Cardinality:
- `file`: false/undefined → single URL; true → URL list.
- `relation`: false/undefined → FK column; true → junction table.
- `tags`: undefined/true → multiple choice (default); false → at most one value. The value is always an array.

***

### numberOptions?

> `optional` **numberOptions?**: [`NumberFieldOptions`](NumberFieldOptions.md)

Advanced options for number fields. Ignored if type !== 'number'.

***

### onDelete?

> `optional` **onDelete?**: `"CASCADE"` \| `"SET NULL"` \| `"RESTRICT"`

SQLite ON DELETE rule applied to the foreign-key constraint.
- CASCADE  : delete dependent rows when the parent is deleted. Default of a `multiple` relation.
- SET NULL : null out the column when the parent is deleted. Default of an optional relation;
             rejected on a required or `multiple` one.
- RESTRICT : block parent deletion while dependent rows exist. Default of a required relation.

Read it through `effectiveDeleteRule`, never with a default of your own.

NOTE: When `multiple: true` (introduced in Sprint 5 for many-to-many), this
rule applies to the FK from the junction table to the target table.

***

### options?

> `optional` **options?**: [`TagOption`](TagOption.md)[]

Closed vocabulary — valid ONLY on `tags` (any other type is a fatal seed error).
When present: non-empty, at most `TAG_OPTIONS_MAX_COUNT` entries, unique canonical values, `#RRGGBB` colors;
written values must be one of the option values.
Static seed metadata, never persisted in entries.

***

### policies?

> `optional` **policies?**: `object`

Access and handling policy for the field.
All values are optional — `resolvePolicies(branch)` supplies the defaults.

#### classification?

> `optional` **classification?**: [`DataClassification`](../type-aliases/DataClassification.md) \| `"Public"` \| `"Internal"` \| `"Confidential"` \| `"Restricted"`

4-tier data classification level. Default: 'public'.

#### filter?

> `optional` **filter?**: `boolean`

Whether the field is available as a filter column in the dashboard. Default: true.

#### privacy?

> `optional` **privacy?**: [`DataClassification`](../type-aliases/DataClassification.md) \| `"plain"` \| `"Public"` \| `"Internal"` \| `"Confidential"` \| `"Restricted"` \| `"hash"` \| `"encrypt"`

How the value is stored. Default: 'plain'.

#### public?

> `optional` **public?**: `boolean`

Whether the field is included in Public API responses. Default: true.

#### publicEdit?

> `optional` **publicEdit?**: `boolean`

Whether the field can be updated via public edit endpoints. Default: false for confidential/internal/restricted, true for public.

#### search?

> `optional` **search?**: `boolean`

Whether the field is included in full-text search queries. Default: true.

#### sort?

> `optional` **sort?**: `boolean`

Whether the field is available as a sort column in the dashboard. Default: true.

#### unique?

> `optional` **unique?**: `boolean`

No two active (not trashed) entries may hold the same value. Exact comparison. Default: false.
Top-level `text | number | date | relation` (single) branches only; enforced by a partial unique index.

#### visibility?

> `optional` **visibility?**: `"full"` \| `"masked"` \| `"hidden"`

How the value is returned in API responses. Default: 'full'.

***

### requiredOnCreate?

> `optional` **requiredOnCreate?**: `boolean`

Required on create. The table refuses a write that leaves it NULL (`generateWriteRules`).

***

### requiredOnUpdate?

> `optional` **requiredOnUpdate?**: `boolean`

Required on update.

***

### targetSeed?

> `optional` **targetSeed?**: `string`

Slug of the referenced Seed (without the `content_` prefix).
REQUIRED when `type === 'relation'`. Ignored otherwise.
Example: 'team' → references table `content_team(id)`.

***

### textOptions?

> `optional` **textOptions?**: [`TextFieldOptions`](TextFieldOptions.md)

Value constraints for text fields. Valid only when type === 'text'.

***

### type

> **type**: [`BranchType`](../type-aliases/BranchType.md)

Value type.
