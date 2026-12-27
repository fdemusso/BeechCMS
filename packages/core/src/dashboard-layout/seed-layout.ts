// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { z } from 'zod'
import { SystemIdGenerator } from '../common/id-generator.js'
import type { Seed, Branch } from '../engine/types.js'
import { findBranchById } from '../engine/seeds/seed-registry.js'

// ---------------------------------------------------------------------------
// Kanban view config — embedded in ContentViewConfig.kanban (seed_views)
// ---------------------------------------------------------------------------

export const kanbanViewConfigSchema = z.object({
  axisBranchId: z.string().nullable(),
  sort: z.object({ branchId: z.string(), dir: z.enum(['ASC', 'DESC']) }).nullable(),
  hiddenColumnValues: z.array(z.string()).optional(),
  collapsedColumnValues: z.array(z.string()).optional(),
  /** Tint each column with its option color. Absent ⇒ on. The board ignores it while conditional formats are active. */
  colorColumns: z.boolean().optional(),
  /** Card density. Absent ⇒ 'comfortable'. */
  cardSize: z.enum(['compact', 'comfortable']).optional(),
  /** Let the card header wrap on two lines instead of truncating. Absent ⇒ on. */
  wrapTitle: z.boolean().optional(),
  /** Show the field label above each metadata value. Absent ⇒ on. */
  showFieldLabels: z.boolean().optional(),
})
export type KanbanViewConfig = z.infer<typeof kanbanViewConfigSchema>

// ---------------------------------------------------------------------------
// Kanban card layout — embedded in ContentViewConfig.card (seed_views)
// ---------------------------------------------------------------------------

export const cardSlotFieldSchema = z.object({
  branchId: z.string().regex(/^br_[A-Za-z0-9]+$/),
})
export type CardSlotField = z.infer<typeof cardSlotFieldSchema>

export const kanbanCardConfigSchema = z.object({
  version: z.literal(1),
  /** Optional media/avatar slot. Full width. Max 1. */
  media: cardSlotFieldSchema.nullable().optional(),
  /** Full-width primary line. Max 1. */
  header: cardSlotFieldSchema.nullable().optional(),
  /** Full-width secondary line. Max 1. */
  subtitle: cardSlotFieldSchema.nullable().optional(),
  /** 2-column grid. Hard cap enforced by validator (see METADATA_SLOT_CAP). */
  metadata: z.array(cardSlotFieldSchema).max(6).default([]),
})
export type KanbanCardConfig = z.infer<typeof kanbanCardConfigSchema>

// ---------------------------------------------------------------------------
// Layout interfaces
// ---------------------------------------------------------------------------

/** Reference to a Seed branch by its stable id (e.g. 'br_03').
 *  Aliases can be renamed — ids cannot. When the id does not match any
 *  branch on the Seed at read time, the field is silently stripped (auto-cleanup). */
export interface LayoutField {
  branchId: string
}

export interface LayoutColumn {
  id: string
  fields: LayoutField[]
}

export interface LayoutSection {
  id: string
  label?: string
  hideLabel?: boolean
  hideBorder?: boolean
  collapsible?: boolean
  /** Max 4 columns. Enforced by validator. */
  columns: LayoutColumn[]
}

export interface LayoutTab {
  id: string
  label: string
  sections: LayoutSection[]
}

export interface FormLayout {
  /** Format version — bump when introducing breaking changes. */
  version: 1
  tabs: LayoutTab[]
}

// ---------------------------------------------------------------------------
// Branch-type rules used by both the default generator and the validator.
// ---------------------------------------------------------------------------

/** Branch types that must occupy a section alone, full width. */
export const FULL_WIDTH_BRANCH_TYPES = new Set<Branch['type']>(['richtext', 'json'])

/** Returns true when a branch is a gallery (file + multiple/asset-list). */
export function isGalleryBranch(branch: Branch): boolean {
  return branch.type === 'file'
    && (branch.multiple === true || branch.format === 'asset-list')
}

function isSingleImageFile(branch: Branch): boolean {
  return branch.type === 'file'
    && !isGalleryBranch(branch)
    && branch.fileOptions?.accept === 'image'
}

/** The single-image file that represents `branch`: itself, or the first single-image `file` sub-field of a group. */
export function coverImageField(branch: Branch): Branch | null {
  if (isSingleImageFile(branch)) return branch
  if (branch.type !== 'group') return null
  return branch.fields?.find(isSingleImageFile) ?? null
}

/** The image value of `branch` inside an entry: the value itself, or the one held by the group's cover image sub-field. */
export function coverImageValue(branch: Branch, value: unknown): unknown {
  if (branch.type !== 'group') return value
  const imageField = coverImageField(branch)
  if (!imageField || !value || typeof value !== 'object') return null
  return (value as Record<string, unknown>)[imageField.alias] ?? null
}

/** Candidate cover of the default editor layout: a single image file, or a group that opens with one. */
function isCoverImageBranch(branch: Branch): boolean {
  if (branch.type !== 'group') return isSingleImageFile(branch)
  const firstSubField = branch.fields?.[0]
  return firstSubField !== undefined && coverImageField(branch) === firstSubField
}

/** Branch types currently unsupported in the Layout Builder. */
export const UNSUPPORTED_BRANCH_TYPES = new Set<Branch['type']>([])

/** Aliases that are NEVER included in the editor form (handled by other UI). */
export const SYSTEM_ALIASES = new Set<string>([
  'id', 'slug', 'status', 'created_at', 'updated_at',
])

/** True when the branch is eligible to appear in the layout at all. */
export function isLayoutableBranch(branch: Branch): boolean {
  if (SYSTEM_ALIASES.has(branch.alias)) return false
  if (branch.policies?.visibility === 'hidden') return false
  if (UNSUPPORTED_BRANCH_TYPES.has(branch.type)) return false
  return true
}

/** True when the branch must occupy a dedicated full-width section. */
export function isFullWidthBranch(branch: Branch): boolean {
  return FULL_WIDTH_BRANCH_TYPES.has(branch.type) || isGalleryBranch(branch)
}

/** Branches considered SEO fields: `meta*` aliases, and groups aliased `seo` or `seo_*`. */
export function isSeoBranch(branch: Branch): boolean {
  if (branch.alias.startsWith('meta')) return true
  return branch.type === 'group' && (branch.alias === 'seo' || branch.alias.startsWith('seo_'))
}

// ---------------------------------------------------------------------------
// Kanban card eligibility + pure validator
// ---------------------------------------------------------------------------

export const METADATA_SLOT_CAP = 6

const CARD_FORBIDDEN_TYPES = new Set<Branch['type']>(['richtext', 'json', 'repeater', 'group'])

export function isCardEligibleBranch(branch: Branch): boolean {
  if (SYSTEM_ALIASES.has(branch.alias)) return false
  if (branch.policies?.visibility === 'hidden') return false
  if (CARD_FORBIDDEN_TYPES.has(branch.type)) return false
  return true
}

/** Gallery cover: a single-file branch that accepts images (a multi-file/asset-list branch has no single cover). */
export function isImageMediaBranch(branch: Branch): boolean {
  return isCardEligibleBranch(branch)
    && branch.type === 'file'
    && !isGalleryBranch(branch)
    && branch.fileOptions?.accept === 'image'
}

/** Branches the card Media slot can show as an image: a single image file, or a group that holds one. */
export function isCardMediaBranch(branch: Branch): boolean {
  if (isImageMediaBranch(branch)) return true
  return branch.type === 'group'
    && !SYSTEM_ALIASES.has(branch.alias)
    && branch.policies?.visibility !== 'hidden'
    && coverImageField(branch) !== null
}

export interface ValidateCardConfigOptions {
  /** Gallery cards only render an image cover: a non-image `media` slot is dropped. */
  mediaImageOnly?: boolean
}

export type ValidateCardConfigResult =
  | { ok: true; cleaned: KanbanCardConfig }
  | { ok: false; errors: string[]; cleaned: KanbanCardConfig }

export function validateCardConfigAgainstSeed(
  config: KanbanCardConfig,
  seed: Seed,
  options: ValidateCardConfigOptions = {},
): ValidateCardConfigResult {
  const errors: string[] = []
  const seen = new Set<string>()

  const keepSingle = (
    f: CardSlotField | null | undefined,
    accepts: (branch: Branch) => boolean = isCardEligibleBranch,
  ): CardSlotField | null => {
    if (!f) return null
    const b = findBranchById(seed, f.branchId)
    if (!b || !accepts(b)) return null
    if (seen.has(f.branchId)) { errors.push(`Branch ${f.branchId} placed more than once.`); return null }
    seen.add(f.branchId)
    return { branchId: f.branchId }
  }

  const acceptsMedia = options.mediaImageOnly
    ? isCardMediaBranch
    : (branch: Branch) => isCardEligibleBranch(branch) || isCardMediaBranch(branch)
  const media    = keepSingle(config.media, acceptsMedia)
  const header   = keepSingle(config.header)
  const subtitle = keepSingle(config.subtitle)

  const metadata: CardSlotField[] = []
  for (const f of config.metadata ?? []) {
    const b = findBranchById(seed, f.branchId)
    if (!b || !isCardEligibleBranch(b)) continue
    if (seen.has(f.branchId)) { errors.push(`Branch ${f.branchId} placed more than once.`); continue }
    seen.add(f.branchId)
    if (metadata.length >= METADATA_SLOT_CAP) { errors.push(`Metadata slot exceeds cap ${METADATA_SLOT_CAP}.`); continue }
    metadata.push({ branchId: f.branchId })
  }

  const cleaned: KanbanCardConfig = { version: 1, media, header, subtitle, metadata }
  return errors.length ? { ok: false, errors, cleaned } : { ok: true, cleaned }
}

// ---------------------------------------------------------------------------
// Zod schema for shape validation
// ---------------------------------------------------------------------------

/** Max serialized size of a form layout. Keeps the `seed_layouts` row far below D1's per-row limit. */
export const MAX_LAYOUT_BYTES = 256 * 1024

const LAYOUT_ID_MAX = 64
/**
 * Label limits. The layout builder enforces the same numbers on its inputs; the server enforces them for
 * real: a longer label can only come from a client other than the dashboard, and is refused (422) rather
 * than shortened.
 */
export const LAYOUT_TAB_LABEL_MAX = 15
export const LAYOUT_SECTION_LABEL_MAX = 50

/**
 * A layout label: trimmed, then checked. Control characters (including newlines, which no label needs) are
 * refused; markup is not stripped, because labels are only ever rendered as text.
 */
const layoutLabel = (max: number, min: number) =>
  z.string().trim().min(min).max(max).refine((value) => !/\p{Cc}/u.test(value), {
    message: 'Label must not contain control characters.',
  })
const MAX_SECTIONS_PER_TAB = 50
const MAX_FIELDS_PER_COLUMN = 100

export const layoutFieldSchema = z.object({ branchId: z.string().regex(/^br_[A-Za-z0-9]+$/) })
export const layoutColumnSchema = z.object({
  id: z.string().min(1).max(LAYOUT_ID_MAX),
  fields: z.array(layoutFieldSchema).max(MAX_FIELDS_PER_COLUMN),
})
export const layoutSectionSchema = z.object({
  id: z.string().min(1).max(LAYOUT_ID_MAX),
  label: layoutLabel(LAYOUT_SECTION_LABEL_MAX, 0).optional(),
  hideLabel: z.boolean().optional(),
  hideBorder: z.boolean().optional(),
  collapsible: z.boolean().optional(),
  columns: z.array(layoutColumnSchema).min(1).max(4),
})
export const layoutTabSchema = z.object({
  id: z.string().min(1).max(LAYOUT_ID_MAX),
  label: layoutLabel(LAYOUT_TAB_LABEL_MAX, 1),
  sections: z.array(layoutSectionSchema).min(1).max(MAX_SECTIONS_PER_TAB),
})
export const formLayoutSchema = z
  .object({
    version: z.literal(1),
    tabs: z.array(layoutTabSchema).min(1).max(8),
  })
  .refine((layout) => new TextEncoder().encode(JSON.stringify(layout)).length <= MAX_LAYOUT_BYTES, {
    message: `Layout exceeds the ${MAX_LAYOUT_BYTES / 1024} KB size limit.`,
  })
  .superRefine((layout, ctx) => {
    // The builder keys tabs, sections and columns (and drag-and-drop targets) by id alone.
    const seen = { tab: new Set<string>(), section: new Set<string>(), column: new Set<string>() }
    const claim = (kind: keyof typeof seen, id: string, path: (string | number)[]): void => {
      if (seen[kind].has(id)) ctx.addIssue({ code: 'custom', path, message: `Duplicate ${kind} id '${id}'.` })
      seen[kind].add(id)
    }
    layout.tabs.forEach((tab, ti) => {
      claim('tab', tab.id, ['tabs', ti, 'id'])
      tab.sections.forEach((section, si) => {
        claim('section', section.id, ['tabs', ti, 'sections', si, 'id'])
        section.columns.forEach((col, ci) => claim('column', col.id, ['tabs', ti, 'sections', si, 'columns', ci, 'id']))
      })
    })
  })

// ---------------------------------------------------------------------------
// Default layout generator
// ---------------------------------------------------------------------------

const DEFAULT_COLUMNS_PER_SECTION = 3

const defaultIdFactory = (): string => SystemIdGenerator.uuid()

function buildSectionsForBranches(
  branches: Branch[],
  newId: () => string,
): LayoutSection[] {
  const sections: LayoutSection[] = []
  let currentColumns: LayoutColumn[] = []

  function flushCompact(): void {
    if (currentColumns.length === 0) return
    sections.push({ id: newId(), columns: currentColumns })
    currentColumns = []
  }

  for (const branch of branches) {
    if (isFullWidthBranch(branch)) {
      flushCompact()
      sections.push({
        id: newId(),
        label: branch.label,
        hideLabel: true,
        columns: [{ id: newId(), fields: [{ branchId: branch.id }] }],
      })
    } else {
      currentColumns.push({ id: newId(), fields: [{ branchId: branch.id }] })
      if (currentColumns.length >= DEFAULT_COLUMNS_PER_SECTION) {
        flushCompact()
      }
    }
  }

  flushCompact()

  if (sections.length === 0) {
    sections.push({ id: newId(), columns: [{ id: newId(), fields: [] }] })
  }

  return sections
}

/**
 * Builds the default editor layout for a Seed with no custom `layout`: full-width branches
 * (richtext, json, galleries) each get their own dedicated section, the remaining branches are
 * packed three per section in seed order, and a single main cover candidate (a non-gallery image file,
 * or a group whose first sub-field is one) leads the Data tab alone in its own full-width section.
 */
export function generateDefaultLayout(
  seed: Seed,
  opts?: { newId: () => string },
): FormLayout {
  const newId = opts?.newId ?? defaultIdFactory
  const layoutable = seed.branches.filter(isLayoutableBranch)

  const seo = layoutable.filter(isSeoBranch)
  const main = layoutable.filter((b) => !isSeoBranch(b))

  const coverCandidates = main.filter(isCoverImageBranch)
  const cover = coverCandidates.length === 1 ? coverCandidates[0] : null

  const dataTabId = newId()
  let dataSections: LayoutSection[]
  if (cover) {
    const coverSection: LayoutSection = {
      id: newId(),
      label: cover.label,
      hideLabel: true,
      columns: [{ id: newId(), fields: [{ branchId: cover.id }] }],
    }
    const rest = main.filter((b) => b.id !== cover.id)
    dataSections = rest.length === 0
      ? [coverSection]
      : [coverSection, ...buildSectionsForBranches(rest, newId)]
  } else {
    dataSections = buildSectionsForBranches(main, newId)
  }

  const dataTab: LayoutTab = {
    id: dataTabId,
    label: 'Data',
    sections: dataSections,
  }
  const seoTab: LayoutTab = {
    id: newId(),
    label: 'SEO',
    sections: buildSectionsForBranches(seo, newId),
  }

  return { version: 1, tabs: [dataTab, seoTab] }
}

// ---------------------------------------------------------------------------
// Semantic validator
// ---------------------------------------------------------------------------

export type ValidateLayoutResult =
  | { ok: true; cleaned: FormLayout }
  | { ok: false; errors: string[]; cleaned: FormLayout }

export function validateLayoutAgainstSeed(
  layout: FormLayout,
  seed: Seed,
): ValidateLayoutResult {
  // Gracefully handle undefined/null layout, or missing tabs (e.g. from {} placeholder)
  if (!layout || !Array.isArray(layout.tabs)) {
    const defaultLayout = generateDefaultLayout(seed)
    return {
      ok: false,
      errors: ['Invalid layout structure: missing tabs'],
      cleaned: defaultLayout,
    }
  }

  const errors: string[] = []
  const seenBranchIds = new Set<string>()

  const cleanedTabs: LayoutTab[] = (layout.tabs ?? []).map((tab) => ({
    ...tab,
    sections: (tab?.sections ?? []).map((section) => ({
      ...section,
      columns: (section?.columns ?? []).map((col) => ({
        ...col,
        fields: (col?.fields ?? []).filter((f) => {
          if (!f || typeof f !== 'object' || !('branchId' in f)) return false
          const branch = findBranchById(seed, f.branchId)
          if (!branch) return false
          if (!isLayoutableBranch(branch)) return false
          return true
        }),
      })),
    })),
  }))

  // Duplicate and full-width constraint checks on cleaned layout
  for (const tab of cleanedTabs) {
    for (const section of tab.sections ?? []) {
      const fieldsInSection: Branch[] = []

      for (const col of section.columns ?? []) {
        for (const f of col.fields ?? []) {
          const branch = findBranchById(seed, f.branchId)
          if (!branch) continue

          if (seenBranchIds.has(f.branchId)) {
            errors.push(`Branch '${branch.alias}' (id=${f.branchId}) appears more than once in the layout.`)
          } else {
            seenBranchIds.add(f.branchId)
            fieldsInSection.push(branch)
          }
        }
      }

      // Full-width branches must occupy a dedicated single-column section
      const fullWidthInSection = fieldsInSection.filter(isFullWidthBranch)
      if (fullWidthInSection.length > 0) {
        if (fieldsInSection.length > 1) {
          for (const fw of fullWidthInSection) {
            errors.push(
              `Branch '${fw.alias}' (type=${fw.type}) must occupy a dedicated section and cannot share it with other fields.`,
            )
          }
        }
        if (section.columns.length > 1) {
          for (const fw of fullWidthInSection) {
            errors.push(
              `Branch '${fw.alias}' (type=${fw.type}) must occupy a single-column section.`,
            )
          }
        }
      }
    }
  }

  const cleaned: FormLayout = { ...layout, tabs: cleanedTabs }
  if (errors.length > 0) return { ok: false, errors, cleaned }
  return { ok: true, cleaned }
}

/**
 * Makes a stored layout safe to serve after the Seed changed. A layout that breaks the
 * full-width rules falls back to the generated default; otherwise layoutable branches the
 * layout never placed (added to the Seed later) are appended as trailing sections of the
 * first tab, so the editor can always render and fill them.
 */
export function reconcileLayoutWithSeed(layout: FormLayout, seed: Seed): FormLayout {
  const result = validateLayoutAgainstSeed(layout, seed)
  if (!result.ok) return generateDefaultLayout(seed)

  const placed = new Set<string>()
  for (const tab of result.cleaned.tabs) {
    for (const section of tab.sections) {
      for (const column of section.columns) {
        for (const field of column.fields) placed.add(field.branchId)
      }
    }
  }

  const unplaced = seed.branches.filter((b) => isLayoutableBranch(b) && !placed.has(b.id))
  if (unplaced.length === 0) return result.cleaned

  const [firstTab, ...otherTabs] = result.cleaned.tabs
  const extended: LayoutTab = {
    ...firstTab,
    sections: [...firstTab.sections, ...buildSectionsForBranches(unplaced, defaultIdFactory)],
  }
  return { ...result.cleaned, tabs: [extended, ...otherTabs] }
}
