// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * @module Types
 * Core schema types for the Botanical Engine: `Seed` (content type definition),
 * `Branch` (field definition), and the query types consumed by `buildSelectQuery`.
 * Pure data shapes — no runtime logic lives here.
 */

import type { FileAccept } from '../media/file-types.js'
import type { DashboardView } from '../dashboard-layout/view-authorization.js'
import type { LocaleConfig } from './localization/localization.js'

/** All supported field value types for a Branch. */
export type BranchType = 'text' | 'number' | 'boolean' | 'json' | 'date' | 'richtext' | 'file' | 'tags' | 'relation' | 'repeater' | 'group'

/** Specialized configuration for a branch of type 'number'. */
export interface NumberFieldOptions {
  // ---- Presentation & formatting ----
  /** Visual display style. Default: 'decimal'. */
  format?: 'decimal' | 'currency' | 'percentage' | 'compact'
  /** ISO 4217 currency code (required when format === 'currency'). E.g. 'EUR', 'USD'. */
  currency?: string
  /** Custom text prepended to the formatted value. */
  prefix?: string
  /** Custom unit appended to the formatted value (e.g. 'kg', 'm²'). */
  suffix?: string
  /** Explicit number of decimal digits to display and enforce. */
  decimals?: number
  /** Enable/disable thousands separator grouping. Default: true. */
  grouping?: boolean

  // ---- Editor UI controls ----
  /** Alternative input mechanism for the entry editor. Default: 'input'. */
  control?: 'input' | 'slider' | 'rating' | 'stepper'

  // ---- Constraints & validation ----
  /** Minimum allowed value. */
  min?: number
  /** Maximum allowed value. */
  max?: number
  /** Value increment (e.g. 1 for strict integers, 0.5 for half-steps). */
  step?: number
}

/** Specialized configuration for a branch of type 'file'. */
export interface FileFieldOptions {
  /**
   * Semantic type of file accepted.
   * - 'image': renderable images with preview
   * - 'document': PDF/Office/text
   * - 'any': any file (default — UI shows a generic icon, no image render attempt)
   * Default: 'any'.
   */
  accept?: FileAccept
  /**
   * Maximum size of a single file, in bytes.
   * NOTE: the backend /upload endpoint enforces the global MAX_FILE_SIZE_BYTES (5MB) —
   * this field is informational for the UI only; it is not enforced on upload.
   * Default: 5_242_880.
   */
  maxSize?: number
}

/** 4-tier Data Classification matrix (Public, Internal, Confidential, Restricted). */
export type DataClassification = 'public' | 'internal' | 'confidential' | 'restricted'

/** Context representing the caller/actor executing an operation or reading API data. */
export interface ActorContext {
  type: 'public' | 'authenticated' | 'system'
  userId?: string
}

/** One entry of a `tags` branch's closed vocabulary. Array order is significant (menu, kanban columns, sort). */
export interface TagOption {
  /**
   * Stored value and identity. Unique within the branch; compared exactly (case-sensitive, never trimmed).
   * Must already be in canonical form (`normalizeTagValue(value).value === value`) and at most `TAG_MAX_LENGTH` characters.
   */
  value: string
  /** Presentation-only color, `#RRGGBB`. Lives in the seed only — never persisted in entries. */
  color: string
}

/** Value constraints of a `text` branch, enforced on every write. Empty values are left to `requiredOnCreate`. */
export interface TextFieldOptions {
  /** Regular expression (`u` flag) the whole value must match, as with the HTML `pattern` attribute. */
  pattern?: string
  /** Minimum number of characters. */
  minLength?: number
  /** Maximum number of characters. A `pattern` without it caps values at `PATTERN_DEFAULT_MAX_LENGTH`. */
  maxLength?: number
}

/** Literal value a `default` can declare. */
export type BranchDefaultValue = string | number | boolean | string[]

/** Branch: definition of a single field. `alias` is the SQL column name. */
export interface Branch {
  /**
   * Stable logical id of this branch, e.g. 'br_01', 'br_title'.
   * Format: ^br_[A-Za-z0-9]+$ — enforced by SeedRegistry at boot (sprint 04-pre).
   *
   * Used by every persistence layer that needs a reference that survives alias renames
   * (FTS triggers, draft indexing, layout JSON, automations). NEVER use alias for that purpose.
   *
   * The Botanical Engine still emits alias as the SQL column name; id is a logical handle.
   */
  id: string
  /** Human-readable alias, used in the API payload and as the SQL column name in the dedicated table. */
  alias: string
  /** UI display label. */
  label: string
  /** Optional help text shown as a tooltip next to the label in the form. UI-only, ignored by the engine. */
  hint?: string
  /** Value type. */
  type: BranchType
  /**
   * Optional semantic variant of the field for UI/validation purposes.
   * `asset-list` on a multiple `file` branch enables gallery management.
   */
  format?: 'plain' | 'markdown' | 'html' | 'date' | 'datetime' | 'asset-list'
  /**
   * Cardinality:
   * - `file`: false/undefined → single URL; true → URL list.
   * - `relation`: false/undefined → FK column; true → junction table.
   * - `tags`: undefined/true → multiple choice (default); false → at most one value. The value is always an array.
   */
  multiple?: boolean
  /**
   * Closed vocabulary — valid ONLY on `tags` (any other type is a fatal seed error).
   * When present: non-empty, at most `TAG_OPTIONS_MAX_COUNT` entries, unique canonical values, `#RRGGBB` colors;
   * written values must be one of the option values.
   * Static seed metadata, never persisted in entries.
   */
  options?: TagOption[]
  /** Required on create. The table refuses a write that leaves it NULL (`generateWriteRules`). */
  requiredOnCreate?: boolean
  /** Required on update. */
  requiredOnUpdate?: boolean
  /**
   * Access and handling policy for the field.
   * All values are optional — `resolvePolicies(branch)` supplies the defaults.
   */
  policies?: {
    /** 4-tier data classification level. Default: 'public'. */
    classification?: DataClassification | 'Public' | 'Internal' | 'Confidential' | 'Restricted'
    /** How the value is stored. Default: 'plain'. */
    privacy?: 'plain' | 'hash' | 'encrypt' | DataClassification | 'Public' | 'Internal' | 'Confidential' | 'Restricted'
    /** How the value is returned in API responses. Default: 'full'. */
    visibility?: 'full' | 'masked' | 'hidden'
    /** Whether the field is included in full-text search queries. Default: true. */
    search?: boolean
    /** Whether the field is available as a filter column in the dashboard. Default: true. */
    filter?: boolean
    /** Whether the field is available as a sort column in the dashboard. Default: true. */
    sort?: boolean
    /** Whether the field is included in Public API responses. Default: true. */
    public?: boolean
    /** Whether the field can be updated via public edit endpoints. Default: false for confidential/internal/restricted, true for public. */
    publicEdit?: boolean
    /**
     * No two active (not trashed) entries may hold the same value. Exact comparison. Default: false.
     * Top-level `text | number | date | relation` (single) branches only; enforced by a partial unique index.
     */
    unique?: boolean
  }
  /**
   * Value stored when a create does not send the field. An explicit value, `null` included, is kept.
   * Top-level `text | number | boolean | date | tags` branches only.
   */
  default?: BranchDefaultValue
  /** Value constraints for text fields. Valid only when type === 'text'. */
  textOptions?: TextFieldOptions
  /** Advanced options for number fields. Ignored if type !== 'number'. */
  numberOptions?: NumberFieldOptions
  /** Advanced options for file fields. Ignored if type !== 'file'. */
  fileOptions?: FileFieldOptions
  /**
   * Field-level localization. When true, the branch's existing column stores a locale dictionary
   * (`{"it": "Scarpa", "en": "Shoe"}`) instead of a single value. Metadata-only: toggling it never
   * emits DDL and never rewrites rows — values written before the toggle stay readable as-is.
   * Valid on `text | richtext | json` branches, either top-level with `plain` storage (not
   * `confidential` / `restricted`) or as a sub-field of a `repeater` or `group` with `plain` storage.
   * Enforced by seed-validation.ts (Fatal 17). Default: false.
   */
  localized?: boolean

  /**
   * Slug of the referenced Seed (without the `content_` prefix).
   * REQUIRED when `type === 'relation'`. Ignored otherwise.
   * Example: 'team' → references table `content_team(id)`.
   */
  targetSeed?: string

  /**
   * Alias of a single image `file` branch on the target seed whose URL is the avatar of this relation's
   * entries. `relation` only; absent = no avatar. Presentation metadata: never emits DDL, never touches rows.
   * Validated by seed-validation.ts (must be an image `file` branch of the target).
   */
  avatarSource?: string

  /**
   * SQLite ON DELETE rule applied to the foreign-key constraint.
   * - CASCADE  : delete dependent rows when the parent is deleted. Default of a `multiple` relation.
   * - SET NULL : null out the column when the parent is deleted. Default of an optional relation;
   *              rejected on a required or `multiple` one.
   * - RESTRICT : block parent deletion while dependent rows exist. Default of a required relation.
   *
   * Read it through `effectiveDeleteRule`, never with a default of your own.
   *
   * NOTE: When `multiple: true` (introduced in Sprint 5 for many-to-many), this
   * rule applies to the FK from the junction table to the target table.
   */
  onDelete?: 'CASCADE' | 'SET NULL' | 'RESTRICT'

  /**
   * Sub-schema for `type === 'repeater'` (each item of the array value) and `type === 'group'` (the single
   * object value). Each is a record keyed by sub-branch alias, validated against this list.
   * Sub-branches may be any type except `repeater`, `group` and `relation` (rule in
   * `composite-branch.ts`, enforced by seed-validation.ts and schema-builders.ts).
   * Required and non-empty for `group`. Ignored for any other branch type.
   */
  fields?: Branch[]

  /**
   * Minimum number of items a `repeater` value must contain when a value is
   * provided. Repeater-only — ignored for every other branch type.
   *
   * NOTE: this constrains array *length when the field is present*. It does NOT by
   * itself make the field mandatory — an absent/null payload is still allowed unless
   * `requiredOnCreate` / `requiredOnUpdate` is also set. To model "exactly one
   * required object", combine `minItems: 1, maxItems: 1, requiredOnCreate: true`.
   * Must be a non-negative integer and `<= maxItems` when both are set
   * (enforced at boot by seed-validation.ts). A `group` does not accept it (warning).
   */
  minItems?: number

  /**
   * Maximum number of items a `repeater` value may contain. Repeater-only — ignored
   * for every other branch type. `maxItems: 1` models a single "object" column.
   * When omitted, a value holds at most `DEFAULT_MAX_REPEATER_ITEMS` items.
   * Must be a non-negative integer and `>= minItems` when both are set.
   */
  maxItems?: number
}

/** Dashboard-specific config embedded in a Seed. All fields optional — defaults applied by the dashboard. */
export interface DashboardSeedConfig {
  /**
   * Icon name from `DASHBOARD_ICON_NAMES` (a reicon-react icon, resolved to a component client-side).
   * Any other name renders the default 'Folder' and draws a non-fatal validation warning.
   */
  icon?: string
  /** Sidebar group label. Ungrouped seeds share a single 'Contents' section. */
  group?: string
  /** Sort order within the group. Lower = higher. Default: 99. */
  order?: number
  /** Hide from sidebar navigation. Default: false. */
  hidden?: boolean
  /** Tooltip description shown in the sidebar. */
  description?: string
  /** UI feature toggles. All default to true unless specified. */
  features?: {
    search?: boolean
    filter?: boolean
    export?: boolean
    bulkDelete?: boolean
  }
  /**
   * Views authorized for this seed in the content manager. When omitted,
   * the dashboard falls back to DEFAULT_AUTHORIZED_VIEWS. 'table' is always
   * guaranteed at read time by resolveAuthorizedViews (universal fallback).
   */
  views?: DashboardView[]
}

/** Seed: schema definition of a content type. */
export interface Seed {
  /** Identifying slug — also the table name: `content_{slug}`. */
  slug: string
  /** Singular UI label. */
  label: string
  /** Plural UI label. Falls back to `label` when absent. */
  labelPlural?: string
  /** Enable reads from the Public API (`GET /api/v1/public/:seed`). Default: false. */
  allowPublicRead?: boolean
  /** Enable creation from the Public API (`POST /api/v1/public/:seed/add`). Default: false. */
  allowPublicPost?: boolean
  /**
   * Status of an entry created by an anonymous submission (`POST /api/v1/public/:seed/add` without a key).
   * Default: `'draft'`, so unmoderated input never reaches the public list. Set `'published'` to opt in.
   * A secret-key write is trusted: it takes the `status` in its body, else this value, else `'published'`.
   */
  defaultPublicStatus?: 'draft' | 'review' | 'published'
  /** Enable edits from the Public API (`PUT /api/v1/public/:seed/edit/:id`). Default: false. */
  allowPublicEdit?: boolean
  /**
   * Enables the "pending draft" feature for this seed.
   * When true, generates the `content_{slug}_drafts` table and enables the `/draft` endpoints.
   * Default: false.
   */
  allowDrafts?: boolean
  /**
   * @deprecated Ignored. Every seed has a Trash: `content_{slug}` always carries `deleted_at`,
   * `DELETE` is always a reversible soft delete, and every read excludes trashed rows unless
   * the caller opts in via `SelectOptions.trashed`. Kept only so existing seed definitions
   * still type-check.
   */
  softDelete?: boolean
  /**
   * Alias of the branch used as the entry's human-readable name (e.g. "title", "name", "author").
   * Required — UIs use it for display without heuristics.
   */
  displayNameAlias: string
  /**
   * Days a trashed entry is kept before the retention sweep purges it.
   * Overrides the global `trashRetentionDays` site setting; `0` means never purge.
   * Absent means use the global value. Integer `0..36500`.
   */
  retentionDays?: number
  /** List of fields (Branch). */
  branches: Branch[]
  /** Optional dashboard-specific UI config. Ignored by the Botanical Engine. */
  dashboard?: DashboardSeedConfig
  /** Custom editor form layout. Absent when no override is stored.
   *  Populated server-side by GET /api/schema. Ignored by the Botanical Engine.
   *  Type matches FormLayout from seed-layout.ts — kept as unknown here to avoid circular imports. */
  layout?: unknown
}

// ---- Query types (consumed by buildSelectQuery in the Botanical Engine) ----

/** Comparison/matching operator applied by a filter condition. */
export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'ends_with'
  | 'is_empty'
  | 'is_not_empty'
  | 'in'
  | 'not_in'
  | 'has_tag'
  | 'has_any_tag'
  | 'has_all_tags'

/** Declared value type of a filtered column, used to normalize/coerce filter values before binding. */
export type FilterType = 'text' | 'number' | 'date' | 'boolean' | 'tags' | 'select' | 'system' | 'json' | 'repeater'

/** A single operator + value pair applied to a FilterGroup's column. */
export interface FilterCondition {
  /** Operator to apply. */
  op: FilterOperator
  /** Comparison value(s). Arrays are only meaningful for `in`/`not_in`/`has_any_tag`/`has_all_tags`. */
  value: string | number | boolean | null | string[] | number[]
}

export interface FilterGroup {
  /** Column name: system column (id/slug/status/created_at/updated_at) or branch alias. */
  column: string
  /** Declared type of the column, used to normalize condition values. */
  type: FilterType
  /** Conditions applied to this column, ANDed together. */
  conditions: FilterCondition[]
}

/**
 * Soft-delete visibility for a read.
 *  - 'active'  (default) — only rows with `deleted_at IS NULL`
 *  - 'trashed'           — only rows with `deleted_at IS NOT NULL` (the Trash view)
 *  - 'any'               — no predicate (restore/purge lookups, reconciliation)
 */
export type TrashedMode = 'active' | 'trashed' | 'any'

/** The language a read resolves localized branches to (consumed by `buildSelectQuery`). */
export interface SelectLocale {
  /** Locale that filters and ORDER BY compare in. Must match `LOCALE_CODE_RE`; the builder throws otherwise. */
  readonly code: string
  readonly config: LocaleConfig
}

export interface SelectOptions {
  /** Filter groups. Joined by `filterLogic` (default AND); conditions within a group are always ANDed. */
  filters?: FilterGroup[]
  /** How top-level `filters` groups are combined. Defaults to 'AND'. */
  filterLogic?: 'AND' | 'OR'
  /** Sort column and direction. Ignored when `kanbanOrder` is set. */
  orderBy?: { column: string; dir: 'ASC' | 'DESC' }
  /** LIMIT/OFFSET pagination. */
  pagination?: { limit: number; offset: number }
  /** Filters by status. null = no status filter. */
  status?: string | null
  /** Soft-delete visibility. Defaults to 'active': omitting it can never leak a trashed row. */
  trashed?: TrashedMode
  /** Full-text search — uses FTS5 if the seed has indexable richtext/text branches. */
  search?: string
  /** Resolves relation targets so `search` can match a relation display name (see `resolveSearchSupport`). */
  resolveSeed?: (slug: string) => Seed | null | undefined
  /** Column projection. Empty = SELECT *. */
  fields?: string[]
  /** When set, LEFT JOIN kanban_positions and order by fractional index (KB-S04c/S05).
   *  Mutually exclusive with `orderBy`; if both present, `kanbanOrder` wins. */
  kanbanOrder?: { seedSlug: string; axisBranchId: string }
  /**
   * When true, generates a COUNT(*) query instead of fetching rows.
   * This omits projections, sorting/ordering clauses, and pagination limits/offsets,
   * while keeping the join/where clauses intact for accurate counts.
   */
  isCount?: boolean
  /**
   * When set, filters and ORDER BY on localized branches compare the value resolved to `locale.code`
   * (requested → default → first stored translation → legacy raw value) instead of the stored JSON.
   * Absent: every column is compared raw, exactly as before localization existed.
   */
  locale?: SelectLocale
}

/** SQL string paired with its ordered parameter bindings, ready for a D1 `.bind(...)` call. */
export interface ParameterizedQuery {
  /** Parameterized SQL statement, using `?` placeholders. */
  sql: string
  /** Values bound to the `?` placeholders, in order. */
  bindings: (string | number | boolean | null)[]
}
