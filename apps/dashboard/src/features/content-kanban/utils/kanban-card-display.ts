import type { Seed, Branch, KanbanCardConfig } from '@beechcms/core'
import { coverImageField, coverImageValue, findBranchById, isCardMediaBranch } from '@beechcms/core'
import type { ContentEntry } from '@/lib/dynamic-columns'
import { NO_ELEMENT_FORMAT, type ElementFormat } from '@/lib/conditional-format'
import type { KanbanCardDisplayModel, KanbanCardSlots, ResolvedSlotField } from '../types'

function resolveImageUrl(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) {
    try { const p = JSON.parse(value) as unknown; if (p && typeof p === 'object') return resolveImageUrl(p) } catch {}
    return value.trim()
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const url = [obj.url, obj.src, obj.path].find((v): v is string => typeof v === 'string' && v.trim().length > 0)
    return url?.trim()
  }
  return undefined
}

function toPlainText(value: unknown): string {
  if (typeof value === 'string') return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(toPlainText).join(' ').trim()
  if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).map(toPlainText).join(' ').trim()
  return ''
}

/** Image URL of the first image field filled in this entry; a top-level file wins over a group. */
function declaredImageUrl(seed: Seed | undefined, data: Record<string, unknown>): string | undefined {
  const candidates = (seed?.branches ?? []).filter(isCardMediaBranch)
  const files = candidates.filter((branch) => branch.type !== 'group')
  const groups = candidates.filter((branch) => branch.type === 'group')
  for (const branch of [...files, ...groups]) {
    const url = resolveImageUrl(coverImageValue(branch, data[branch.alias]))
    if (url) return url
  }
  return undefined
}

/** A group in the Media slot is shown through its image sub-field, so the card draws a thumbnail. */
function toImageSlot(slot: ResolvedSlotField | undefined): ResolvedSlotField | undefined {
  if (slot?.branch.type !== 'group') return slot
  const imageField = coverImageField(slot.branch)
  const image = coverImageValue(slot.branch, slot.value)
  return imageField && image ? { ...slot, branch: imageField, value: image } : undefined
}

const SYSTEM_KEYS = new Set(['id', 'slug', 'status', 'created_at', 'updated_at'])

/** Build a KanbanCardDisplayModel from an entry. When card config is present, resolves slots;
 *  otherwise falls back to the legacy heuristic (title/image). */
export function buildKanbanCardDisplayModel(
  entry: ContentEntry,
  _axisBranch: Branch,
  columnValue: string | null,
  seed?: Seed,
  card?: KanbanCardConfig,
  format: ElementFormat = NO_ELEMENT_FORMAT,
): KanbanCardDisplayModel {
  const data = entry.data as Record<string, unknown>

  const pos = (entry as unknown as Record<string, unknown>).position
  // A blank key is not a valid fractional index; treat it as unpositioned so resequencing assigns one.
  const position = typeof pos === 'string' && pos.trim() !== '' ? pos : null

  // Legacy heuristic (backwards compat when no card config)
  const titleBranch = Object.keys(data).find(k => !SYSTEM_KEYS.has(k) && typeof data[k] === 'string' && data[k] !== '')
  const title = titleBranch ? toPlainText(data[titleBranch]) : entry.id

  const titleRelation = titleBranch ? seed?.branches.find(b => b.alias === titleBranch && b.type === 'relation') : undefined
  const titleField: ResolvedSlotField | undefined = titleRelation
    ? { branch: titleRelation, value: data[titleRelation.alias] }
    : undefined

  const fileBranch = Object.keys(data).find(k => {
    const v = data[k]; return typeof v === 'string' && (v.includes('/') || v.startsWith('http'))
  })
  const imageUrl = declaredImageUrl(seed, data) ?? (fileBranch ? resolveImageUrl(data[fileBranch]) : undefined)

  let slots: KanbanCardSlots | undefined
  if (card && seed) {
    const resolve = (f?: { branchId: string } | null): ResolvedSlotField | undefined => {
      if (!f) return undefined
      const branch = findBranchById(seed, f.branchId)
      if (!branch) return undefined
      let val = data[branch.alias]
      if (branch.id === _axisBranch.id && columnValue !== undefined && columnValue !== null) {
        val = columnValue
      }
      const style = format.fields[branch.alias]
      return style ? { branch, value: val, style } : { branch, value: val }
    }
    slots = {
      media: toImageSlot(resolve(card.media)),
      header: resolve(card.header),
      subtitle: resolve(card.subtitle),
      metadata: (card.metadata ?? []).map(resolve).filter((x): x is ResolvedSlotField => x !== undefined),
    }
  }

  const statusStyle = format.fields.status
  const titleStyle = titleBranch ? format.fields[titleBranch] : undefined

  return {
    entryId: entry.id,
    title,
    ...(titleField ? { titleField } : {}),
    statusBadge: entry.status !== 'published' ? entry.status : undefined,
    imageUrl,
    axisValue: columnValue,
    position,
    slots,
    ...(format.element ? { elementStyle: format.element } : {}),
    ...(titleStyle ? { titleStyle } : {}),
    ...(statusStyle ? { statusStyle } : {}),
  }
}
