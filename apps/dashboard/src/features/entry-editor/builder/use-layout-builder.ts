// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import i18n from 'i18next'
import { useState, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import {
  type FormLayout,
  type LayoutTab,
  type LayoutSection,
  type LayoutColumn,
  type Branch,
  isLayoutableBranch,
  isFullWidthBranch,
  generateDefaultLayout,
} from '@beechcms/core'
import type { Seed } from '@beechcms/core'
import { shareStructure } from '@/components/builder/share-structure'

export interface UseLayoutBuilderArgs {
  seed: Seed
  /** The saved layout: what `isDirty` and "discard" compare against. */
  initialLayout: FormLayout
  /** Unsaved work to resume from: the draft starts here instead of at `initialLayout`. */
  restoredDraft?: FormLayout
}

interface MoveFieldArgs {
  from: { tabId: string; sectionId: string; columnId: string; branchId: string }
  /** `index` is where the field lands in the destination column; omitted, it is appended. */
  to: { tabId: string; sectionId: string; columnId: string; index?: number }
}

/**
 * Everything the builder can do to the layout. None of it depends on the draft, so the object keeps its identity
 * while the draft changes: memoised blocks take this, not the whole result, and are not redrawn on every edit.
 */
export interface LayoutBuilderActions {
  setActiveTabId: (id: string) => void
  addTab(): void
  renameTab(tabId: string, label: string): void
  removeTab(tabId: string): void
  reorderTabs(fromIndex: number, toIndex: number): void
  addSection(tabId: string, columnCount?: number): void
  removeSection(tabId: string, sectionId: string): void
  reorderSections(tabId: string, fromIndex: number, toIndex: number): void
  toggleSectionFlag(tabId: string, sectionId: string, flag: 'hideLabel' | 'hideBorder' | 'collapsible'): void
  renameSection(tabId: string, sectionId: string, label: string | undefined): void
  setSectionColumnCount(tabId: string, sectionId: string, n: 1 | 2 | 3 | 4): void
  reorderColumns(tabId: string, sectionId: string, fromIndex: number, toIndex: number): void
  assignField(tabId: string, sectionId: string, columnId: string, branchId: string): boolean
  clearField(tabId: string, sectionId: string, columnId: string, branchId: string): void
  reorderFieldsInColumn(tabId: string, sectionId: string, columnId: string, fromIndex: number, toIndex: number): void
  moveField(args: MoveFieldArgs): boolean
  reset(): void
  replace(layout: FormLayout): void
}

export interface UseLayoutBuilderResult extends LayoutBuilderActions {
  draft: FormLayout
  /** The saved layout the draft is measured against. */
  saved: FormLayout
  activeTabId: string
  isDirty: boolean
  /** The same actions as above in one stable object. */
  actions: LayoutBuilderActions
  getUsedBranchIds(): Set<string>
  /** The layoutable branches not placed yet. Keeps its identity while fields only move around. */
  getAvailableBranches(): Branch[]
}

function makeColumn(id?: string): LayoutColumn {
  return { id: id ?? crypto.randomUUID(), fields: [] }
}

function makeSection(columnCount = 1): LayoutSection {
  const columns: LayoutColumn[] = Array.from({ length: columnCount }, () => makeColumn())
  return {
    id: crypto.randomUUID(),
    label: undefined,
    hideLabel: false,
    hideBorder: false,
    collapsible: false,
    columns,
  }
}

function wouldViolateFullWidthWithMap(
  section: LayoutSection,
  incomingBranch: Branch,
  branchMap: Map<string, Branch>,
  excludeColId?: string,
  excludeBranchId?: string,
): boolean {
  if (isFullWidthBranch(incomingBranch)) {
    // Cannot place full-width field in a multi-column section
    if (section.columns.length > 1) return true
    return section.columns.some((c) => {
      const fieldsToCheck = (c.id === excludeColId && excludeBranchId)
        ? c.fields.filter((f) => f.branchId !== excludeBranchId)
        : c.fields
      return fieldsToCheck.length > 0
    })
  } else {
    // Non-full-width branch cannot be placed into a section containing a full-width branch
    return section.columns.some((c) =>
      c.fields.some((f) => {
        if (c.id === excludeColId && f.branchId === excludeBranchId) return false
        const b = branchMap.get(f.branchId)
        return b != null && isFullWidthBranch(b)
      })
    )
  }
}

/**
 * Resolves the label of the full-width branch causing a layout constraint violation.
 * If the branch being moved/assigned is itself full-width, returns its label.
 * Otherwise, scans the target section's columns for an existing full-width branch.
 * Falls back to the incoming branch label if none is found.
 */
export function getFullWidthWarningLabel(
  branch: Branch,
  section?: Pick<LayoutSection, 'columns'>,
  branchById?: Record<string, Branch>
): string {
  if (isFullWidthBranch(branch)) {
    return branch.label
  }
  if (section && branchById) {
    for (const col of section.columns) {
      for (const f of col.fields) {
        if (f.branchId && Object.hasOwn(branchById, f.branchId)) {
          const b = branchById[f.branchId]
          if (b && isFullWidthBranch(b)) {
            return b.label
          }
        }
      }
    }
  }
  return branch.label
}

function placedBranchIds(layout: FormLayout): string[] {
  return layout.tabs.flatMap((tab) =>
    tab.sections.flatMap((section) => section.columns.flatMap((column) => column.fields.map((field) => field.branchId))),
  )
}

export function useLayoutBuilder({ seed, initialLayout, restoredDraft }: UseLayoutBuilderArgs): UseLayoutBuilderResult {
  const [draft, setDraft] = useState<FormLayout>(() => structuredClone(restoredDraft ?? initialLayout))
  const [storedInitial, setStoredInitial] = useState<FormLayout>(() => structuredClone(initialLayout))
  const [activeTabId, setActiveTabId] = useState<string>(() => (restoredDraft ?? initialLayout).tabs[0]?.id ?? '')

  // The saved layout only changes on save/reset; serialising it once keeps a draft edit down to a single stringify.
  const storedJson = useMemo(() => JSON.stringify(storedInitial), [storedInitial])
  const isDirty = useMemo(() => JSON.stringify(draft) !== storedJson, [draft, storedJson])

  const branchMap = useMemo<Map<string, Branch>>(
    () => new Map(seed.branches.map((b) => [b.id, b])),
    [seed]
  )

  // The latest draft for the moves that validate before they mutate, so those callbacks need not depend on it.
  const draftRef = useRef(draft)
  useLayoutEffect(() => {
    draftRef.current = draft
  }, [draft])

  const mutate = useCallback((fn: (d: FormLayout) => FormLayout) => {
    // Untouched tabs, sections and columns keep their identity, so memoised blocks skip the redraw.
    setDraft((prev) => shareStructure(prev, fn(structuredClone(prev))))
  }, [])

  // ── Tab ops ──────────────────────────────────────────────────────────────
  const addTab = useCallback(() => {
    mutate((d) => ({
      ...d,
      tabs: [...d.tabs, { id: crypto.randomUUID(), label: i18n.t('layoutBuilder.newTab'), sections: [makeSection(2)] } as LayoutTab],
    }))
  }, [mutate])

  const renameTab = useCallback((tabId: string, label: string) => {
    mutate((d) => ({ ...d, tabs: d.tabs.map((t) => (t.id === tabId ? { ...t, label } : t)) }))
  }, [mutate])

  const removeTab = useCallback((tabId: string) => {
    mutate((d) => {
      const remaining = d.tabs.filter((t) => t.id !== tabId)
      return { ...d, tabs: remaining.length > 0 ? remaining : d.tabs }
    })
  }, [mutate])

  const reorderTabs = useCallback((fromIndex: number, toIndex: number) => {
    mutate((d) => {
      const tabs = [...d.tabs]
      const [moved] = tabs.splice(fromIndex, 1)
      tabs.splice(toIndex, 0, moved)
      return { ...d, tabs }
    })
  }, [mutate])

  // ── Section ops ──────────────────────────────────────────────────────────
  const addSection = useCallback((tabId: string, columnCount = 2) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) =>
        t.id === tabId ? { ...t, sections: [...t.sections, makeSection(columnCount)] } : t
      ),
    }))
  }, [mutate])

  const removeSection = useCallback((tabId: string, sectionId: string) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) =>
        t.id === tabId ? { ...t, sections: t.sections.filter((s) => s.id !== sectionId) } : t
      ),
    }))
  }, [mutate])

  const reorderSections = useCallback((tabId: string, fromIndex: number, toIndex: number) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) => {
        if (t.id !== tabId) return t
        const sections = [...t.sections]
        const [moved] = sections.splice(fromIndex, 1)
        sections.splice(toIndex, 0, moved)
        return { ...t, sections }
      }),
    }))
  }, [mutate])

  const toggleSectionFlag = useCallback(
    (tabId: string, sectionId: string, flag: 'hideLabel' | 'hideBorder' | 'collapsible') => {
      mutate((d) => ({
        ...d,
        tabs: d.tabs.map((t) =>
          t.id === tabId
            ? { ...t, sections: t.sections.map((s) => s.id === sectionId ? { ...s, [flag]: !s[flag] } : s) }
            : t
        ),
      }))
    }, [mutate])

  const renameSection = useCallback((tabId: string, sectionId: string, label: string | undefined) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) =>
        t.id === tabId
          ? { ...t, sections: t.sections.map((s) => s.id === sectionId ? { ...s, label: label || undefined } : s) }
          : t
      ),
    }))
  }, [mutate])

  const setSectionColumnCount = useCallback((tabId: string, sectionId: string, n: 1 | 2 | 3 | 4) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) => {
        if (t.id !== tabId) return t
        return {
          ...t,
          sections: t.sections.map((s) => {
            if (s.id !== sectionId) return s
            // If section contains a full-width branch, refuse splitting into multiple columns
            const hasFullWidth = s.columns.some((c) =>
              c.fields.some((f) => {
                const b = branchMap.get(f.branchId)
                return b != null && isFullWidthBranch(b)
              })
            )
            if (hasFullWidth && n > 1) return s

            const current = s.columns
            if (n > current.length) {
              return { ...s, columns: [...current, ...Array.from({ length: n - current.length }, () => makeColumn())] }
            }
            if (n < current.length) return { ...s, columns: current.slice(0, n) }
            return s
          }),
        }
      }),
    }))
  }, [mutate, branchMap])

  // ── Column ops ───────────────────────────────────────────────────────────
  const reorderColumns = useCallback((tabId: string, sectionId: string, fromIndex: number, toIndex: number) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) => {
        if (t.id !== tabId) return t
        return {
          ...t,
          sections: t.sections.map((s) => {
            if (s.id !== sectionId) return s
            const cols = [...s.columns]
            const [moved] = cols.splice(fromIndex, 1)
            cols.splice(toIndex, 0, moved)
            return { ...s, columns: cols }
          }),
        }
      }),
    }))
  }, [mutate])

  // ── Field ops ────────────────────────────────────────────────────────────
  const assignField = useCallback(
    (tabId: string, sectionId: string, columnId: string, branchId: string): boolean => {
      const branch = branchMap.get(branchId)
      if (!branch) return false

      const tab = draftRef.current.tabs.find((t) => t.id === tabId)
      const section = tab?.sections.find((s) => s.id === sectionId)
      if (!section || wouldViolateFullWidthWithMap(section, branch, branchMap)) {
        return false
      }

      mutate((d) => ({
        ...d,
        tabs: d.tabs.map((t) =>
          t.id === tabId ? {
            ...t,
            sections: t.sections.map((s) =>
              s.id === sectionId ? {
                ...s,
                columns: s.columns.map((c) =>
                  c.id === columnId ? { ...c, fields: [...c.fields, { branchId }] } : c
                ),
              } : s
            ),
          } : t
        ),
      }))
      return true
    },
    [mutate, branchMap]
  )

  const clearField = useCallback((tabId: string, sectionId: string, columnId: string, branchId: string) => {
    mutate((d) => ({
      ...d,
      tabs: d.tabs.map((t) =>
        t.id === tabId ? {
          ...t,
          sections: t.sections.map((s) =>
            s.id === sectionId ? {
              ...s,
              columns: s.columns.map((c) =>
                c.id === columnId ? { ...c, fields: c.fields.filter((f) => f.branchId !== branchId) } : c
              ),
            } : s
          ),
        } : t
      ),
    }))
  }, [mutate])

  const reorderFieldsInColumn = useCallback(
    (tabId: string, sectionId: string, columnId: string, fromIndex: number, toIndex: number) => {
      mutate((d) => ({
        ...d,
        tabs: d.tabs.map((t) => {
          if (t.id !== tabId) return t
          return {
            ...t,
            sections: t.sections.map((s) => {
              if (s.id !== sectionId) return s
              return {
                ...s,
                columns: s.columns.map((c) => {
                  if (c.id !== columnId) return c
                  const fields = [...c.fields]
                  const [moved] = fields.splice(fromIndex, 1)
                  fields.splice(toIndex, 0, moved)
                  return { ...c, fields }
                }),
              }
            }),
          }
        }),
      }))
    },
    [mutate]
  )

  const moveField = useCallback(
    ({ from, to }: MoveFieldArgs): boolean => {
      const branch = branchMap.get(from.branchId)
      if (!branch) return false

      const toTab = draftRef.current.tabs.find((t) => t.id === to.tabId)
      const toSection = toTab?.sections.find((s) => s.id === to.sectionId)
      // Inside its own section the field does not count against itself.
      const sameSection = from.tabId === to.tabId && from.sectionId === to.sectionId
      if (
        !toSection ||
        wouldViolateFullWidthWithMap(
          toSection, branch, branchMap,
          sameSection ? from.columnId : undefined,
          sameSection ? from.branchId : undefined,
        )
      ) {
        return false
      }

      mutate((d) => ({
        ...d,
        tabs: d.tabs.map((t) => ({
          ...t,
          sections: t.sections.map((s) => ({
            ...s,
            columns: s.columns.map((c) => {
              // Remove from source
              if (t.id === from.tabId && s.id === from.sectionId && c.id === from.columnId) {
                return { ...c, fields: c.fields.filter((f) => f.branchId !== from.branchId) }
              }
              // Insert at the destination index (append when none). Removal above happens on the source
              // column only, so an index computed against the destination column stays valid.
              if (t.id === to.tabId && s.id === to.sectionId && c.id === to.columnId) {
                const fields = [...c.fields]
                const index = Math.min(Math.max(to.index ?? fields.length, 0), fields.length)
                fields.splice(index, 0, { branchId: from.branchId })
                return { ...c, fields }
              }
              return c
            }),
          })),
        })),
      }))
      return true
    },
    [mutate, branchMap]
  )

  const reset = useCallback(() => {
    const fresh = generateDefaultLayout(seed)
    setDraft(structuredClone(fresh))
    setStoredInitial(structuredClone(fresh))
    setActiveTabId(fresh.tabs[0]?.id ?? '')
  }, [seed])

  const replace = useCallback((layout: FormLayout) => {
    setDraft(structuredClone(layout))
    setStoredInitial(structuredClone(layout))
    setActiveTabId(layout.tabs[0]?.id ?? '')
  }, [])

  const getUsedBranchIds = useCallback((): Set<string> => new Set(placedBranchIds(draft)), [draft])

  // The placed ids as one string: a move only reorders it, so what is left to add keeps its identity and the
  // memoised "Add field" lists are not rebuilt by every edit.
  const placedKey = useMemo(() => placedBranchIds(draft).sort().join(','), [draft])
  const availableBranches = useMemo(() => {
    const placed = new Set(placedKey ? placedKey.split(',') : [])
    return seed.branches.filter((b) => isLayoutableBranch(b as Branch) && !placed.has((b as Branch).id)) as Branch[]
  }, [seed, placedKey])
  const getAvailableBranches = useCallback(() => availableBranches, [availableBranches])

  // Nothing in here reads the draft, so the object is stable while the draft changes: memoised blocks take this.
  const actions = useMemo<LayoutBuilderActions>(() => ({
    setActiveTabId,
    addTab, renameTab, removeTab, reorderTabs,
    addSection, removeSection, reorderSections, toggleSectionFlag, renameSection, setSectionColumnCount,
    reorderColumns,
    assignField, clearField, reorderFieldsInColumn, moveField,
    reset, replace,
  }), [
    addTab, renameTab, removeTab, reorderTabs,
    addSection, removeSection, reorderSections, toggleSectionFlag, renameSection, setSectionColumnCount,
    reorderColumns,
    assignField, clearField, reorderFieldsInColumn, moveField,
    reset, replace,
  ])

  return useMemo(
    () => ({
      ...actions, actions,
      draft, saved: storedInitial, activeTabId, isDirty,
      getUsedBranchIds, getAvailableBranches,
    }),
    [actions, draft, storedInitial, activeTabId, isDirty, getUsedBranchIds, getAvailableBranches],
  )
}
