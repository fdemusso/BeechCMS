// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from "i18next"
import { coverImageValue, type Branch } from "@beechcms/core"

import type { ContentEntry } from "@/lib/dynamic-columns"
import { shouldShowPendingDraftBadge } from "@/lib/pending-draft"
import { resolveTagChips, type TagChipData } from "@/lib/tags-utils"
import { NO_ELEMENT_FORMAT, type ElementFormat, type ElementStyle } from "@/lib/conditional-format"
import { extractTextFromTiptap, isTipTapDoc } from "@/components/fields/display/richtext-plain"

import type { ResolvedCardFields } from "./resolve-card-fields"

export type StatusBadgeVariant = "default" | "secondary" | "outline" | "destructive"

type GalleryCardSlot = "status" | "title" | "excerpt" | "date" | "tags"

/** Campo extra della card personalizzata: valore grezzo, reso da `FieldDisplay`. */
interface GalleryCardMetadataItem {
  branch: Branch
  value: unknown
  style?: ElementStyle
}

export interface GalleryCardDisplayModel {
  entryId: string
  status: string
  /** Status badge is meaningful only for seeds that support drafts. */
  showStatus: boolean
  tags: TagChipData[]
  /** Valore della categoria, stringa vuota se assente: usato per raggruppare la galleria. */
  category: string
  imageUrl: string | null
  title: string
  excerpt: string
  /** Set when the title branch is a relation: the raw value is an id, rendered by `FieldDisplay` (resolves the label). */
  titleField?: GalleryCardMetadataItem
  /** Same as `titleField`, for the excerpt slot. */
  excerptField?: GalleryCardMetadataItem
  dateText: string
  metadata: GalleryCardMetadataItem[]
  ariaLabel: string
  statusVariant: StatusBadgeVariant
  hasPendingDraft: boolean
  /** Element-level conditional format. Absent when no `element` rule matches. */
  elementStyle?: ElementStyle
  /** Field-level conditional format per visible slot. Present only for slots whose column matched a `field` rule. */
  slotStyles?: Partial<Record<GalleryCardSlot, ElementStyle>>
}

export function getStatusBadgeVariant(status: string): StatusBadgeVariant {
  const normalized = status.trim().toLowerCase()
  if (!normalized) return "secondary"
  if (["error", "failed", "rejected", "archived"].includes(normalized)) return "destructive"
  if (["published", "active", "approved", "online"].includes(normalized)) return "default"
  return "outline"
}

export function resolveImageUrl(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!trimmed) return null
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === "object") {
        return resolveImageUrl(parsed)
      }
    } catch {
      // Non è JSON: trattiamolo come URL diretto.
    }
    return trimmed
  }

  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>
    const candidate = [obj.url, obj.src, obj.path].find(
      (item): item is string => typeof item === "string" && item.trim().length > 0
    )
    return candidate?.trim() ?? null
  }

  return null
}

export function toPlainText(value: unknown): string {
  if (isTipTapDoc(value)) {
    return extractTextFromTiptap(value)
  }
  if (typeof value === "string") {
    return value.replaceAll(/<[^>]*>/g, " ").replaceAll(/\s+/g, " ").trim()
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (Array.isArray(value)) {
    return value.map((item) => toPlainText(item)).join(" ").trim()
  }
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map((item) => toPlainText(item))
      .join(" ")
      .trim()
  }
  return ""
}

function toExcerpt(value: unknown, maxChars = 50): string {
  const plain = toPlainText(value)
  if (!plain) return ""
  if (plain.length <= maxChars) return plain
  return `${plain.slice(0, maxChars).trimEnd()}…`
}

function formatDate(value: unknown, language: string): string {
  if (value == null || value === "") return ""
  const rawNum = typeof value === "number" ? value : (typeof value === "string" && !isNaN(Number(value)) ? Number(value) : NaN)
  const finalVal = !isNaN(rawNum) && rawNum < 1e11 ? rawNum * 1000 : value
  const date = new Date(finalVal as string | number)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleDateString(language, {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

export function buildGalleryCardDisplayModel(
  entry: ContentEntry,
  branches: ResolvedCardFields,
  t: TFunction,
  language: string,
  format: ElementFormat = NO_ELEMENT_FORMAT,
  showStatus = true
): GalleryCardDisplayModel {
  const status = entry.status?.trim() || "—"
  const tags = branches.tagsBranch
    ? resolveTagChips(entry.data[branches.tagsBranch.alias], branches.tagsBranch)
    : []
  const category = branches.categoryBranch
    ? toPlainText(entry.data[branches.categoryBranch.alias])
    : ""
  const imageUrl = branches.coverBranch
    ? resolveImageUrl(coverImageValue(branches.coverBranch, entry.data[branches.coverBranch.alias]))
    : null
  const title = branches.titleBranch ? toPlainText(entry.data[branches.titleBranch.alias]) : ""
  const excerpt = branches.excerptBranch
    ? toExcerpt(entry.data[branches.excerptBranch.alias], 90)
    : ""
  const dateText = branches.dateBranch ? formatDate(entry.data[branches.dateBranch.alias], language) : ""

  const relationField = (branch: Branch | null): GalleryCardMetadataItem | undefined =>
    branch?.type === "relation" && entry.data[branch.alias] != null && entry.data[branch.alias] !== ""
      ? { branch, value: entry.data[branch.alias] }
      : undefined
  const titleField = relationField(branches.titleBranch)
  const excerptField = relationField(branches.excerptBranch)

  const metadata = branches.metadataBranches.map((branch): GalleryCardMetadataItem => {
    const style = format.fields[branch.alias]
    return style
      ? { branch, value: entry.data[branch.alias], style }
      : { branch, value: entry.data[branch.alias] }
  })

  const ariaLabel = title
    ? t("gallery.openDetail.ariaLabel", { title })
    : t("gallery.openDetailAriaLabelFallback", { id: entry.id })

  const slotColumnId: Partial<Record<GalleryCardSlot, string>> = {
    status: "status",
    title: branches.titleBranch?.alias,
    excerpt: branches.excerptBranch?.alias,
    date: branches.dateBranch?.alias,
    tags: branches.tagsBranch?.alias,
  }
  const slotStyles: Partial<Record<GalleryCardSlot, ElementStyle>> = {}
  for (const [slot, columnId] of Object.entries(slotColumnId) as [GalleryCardSlot, string | undefined][]) {
    if (!columnId) continue
    const style = format.fields[columnId]
    if (style) slotStyles[slot] = style
  }

  return {
    entryId: entry.id,
    status,
    showStatus,
    tags,
    category,
    imageUrl,
    title,
    excerpt,
    ...(titleField ? { titleField } : {}),
    ...(excerptField ? { excerptField } : {}),
    dateText,
    metadata,
    ariaLabel,
    statusVariant: getStatusBadgeVariant(status),
    hasPendingDraft: showStatus && shouldShowPendingDraftBadge(status, entry.has_pending_draft),
    ...(format.element ? { elementStyle: format.element } : {}),
    ...(Object.keys(slotStyles).length > 0 ? { slotStyles } : {}),
  }
}
