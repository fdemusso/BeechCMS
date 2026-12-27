// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from "vitest"
import { renderHook, act } from "@testing-library/react"

import type { ConditionalFormatRule } from "@/lib/conditional-format"
import { useConditionalFormats } from "@/features/content-toolbar/toolbar-hooks/use-conditional-formats"
import { buildConditionalRule } from "@/features/content-toolbar/shared"
import { MAX_CONDITIONS_PER_FILTER } from "@/features/content-toolbar/shared"

const columns = [{ columnId: "status", label: "Stato", type: "select", selectOptions: ["draft"] }] as any

describe("useConditionalFormats", () => {
  it("normalizza, aggiunge, aggiorna e rimuove regole", () => {
    let committed: any[] = []
    const onConditionalFormatsChange = vi.fn((_viewId, next) => {
      committed = next
    })

    const { result, rerender } = renderHook(() =>
      useConditionalFormats({
        viewId: "table",
        conditionalFormatsInput: committed,
        formattableColumns: columns,
        onConditionalFormatsChange,
      })
    )

    act(() => result.current.addConditionalFormatRule("status"))
    rerender()
    expect(onConditionalFormatsChange).toHaveBeenCalled()
    expect(committed.length).toBe(1)

    const id = committed[0].id
    act(() => result.current.updateConditionalRule(id, { tone: "danger" as const }))
    rerender()
    expect(committed[0].tone).toBe("danger")

    const conditionId = committed[0].group.conditions[0].id
    act(() => result.current.updateConditionalCondition(id, conditionId, { value: "draft" }))
    rerender()
    expect(committed[0].group.conditions[0].value).toBe("draft")

    act(() => result.current.removeConditionalRule(id))
    rerender()
    expect(committed.length).toBe(0)
  })

  it("gestisce reorder e rimozione condizioni senza drop regola", () => {
    let committed: any[] = [
      {
        id: "r1",
        enabled: true,
        priority: 0,
        label: "Stato",
        columnId: "status",
        group: {
          columnId: "status",
          label: "Stato",
          type: "select",
          selectOptions: ["draft"],
          conditions: [
            { id: "c1", op: "eq", value: "draft" },
            { id: "c2", op: "eq", value: "published" },
          ],
        },
        tone: "warning",
        target: "element",
        textStyles: [],
      },
      {
        id: "r2",
        enabled: true,
        priority: 1,
        label: "Stato2",
        columnId: "status",
        group: {
          columnId: "status",
          label: "Stato",
          type: "select",
          selectOptions: ["draft"],
          conditions: [{ id: "c3", op: "eq", value: "draft" }],
        },
        tone: "info",
        target: "element",
        textStyles: [],
      },
    ]
    const onConditionalFormatsChange = vi.fn((_viewId, next) => {
      committed = next
    })

    const { result, rerender } = renderHook(() =>
      useConditionalFormats({
        viewId: "table",
        conditionalFormatsInput: committed,
        formattableColumns: columns,
        onConditionalFormatsChange,
      })
    )

    act(() => result.current.moveConditionalRule("r2", -1))
    rerender()
    expect(committed[0].id).toBe("r2")

    act(() => result.current.removeConditionalCondition("r1", "c1"))
    rerender()
    expect(committed.find((r) => r.id === "r1")?.group.conditions).toHaveLength(1)

    act(() => result.current.removeConditionalCondition("r1", "c2"))
    rerender()
    expect(committed.find((r) => r.id === "r1")?.group.conditions).toHaveLength(1)
  })

  it("removing the sole condition of a rule keeps the rule and its styling", () => {
    let committed: ConditionalFormatRule[] = [
      {
        id: "r1",
        enabled: true,
        priority: 0,
        label: "Stato",
        columnId: "status",
        group: {
          columnId: "status",
          label: "Stato",
          type: "select",
          selectOptions: ["draft"],
          conditions: [{ id: "c1", op: "eq", value: "draft" }],
        },
        tone: "danger",
        target: "element",
        textStyles: ["bold"],
      },
      {
        id: "r2",
        enabled: true,
        priority: 1,
        label: "Stato2",
        columnId: "status",
        group: {
          columnId: "status",
          label: "Stato",
          type: "select",
          selectOptions: ["draft"],
          conditions: [{ id: "c2", op: "eq", value: "draft" }],
        },
        tone: "info",
        target: "element",
        textStyles: [],
      },
    ]
    const onConditionalFormatsChange = vi.fn((_viewId: string, next: ConditionalFormatRule[]) => {
      committed = next
    })
    const { result, rerender } = renderHook(() =>
      useConditionalFormats({
        viewId: "table",
        conditionalFormatsInput: committed,
        formattableColumns: columns,
        onConditionalFormatsChange,
      })
    )

    act(() => result.current.removeConditionalCondition("r1", "c1"))
    rerender()

    // Dropping the rule here silently deleted its tone/styles and re-pointed the open editor at r2.
    expect(committed.map((r) => r.id)).toEqual(["r1", "r2"])
    expect(committed[0]).toMatchObject({ tone: "danger", textStyles: ["bold"] })
    expect(committed[0].group.conditions).toHaveLength(1)
  })

  it("refuses to add a condition to a rule that already holds MAX_CONDITIONS_PER_FILTER", () => {
    const ruleWith = (count: number): ConditionalFormatRule => ({
      id: "r1",
      enabled: true,
      priority: 0,
      label: "Stato",
      columnId: "status",
      group: {
        columnId: "status",
        label: "Stato",
        type: "select",
        selectOptions: ["draft"],
        conditions: Array.from({ length: count }, (_, i) => ({ id: `c${i}`, op: "eq" as const, value: "draft" })),
      },
      tone: "danger",
      target: "element",
      textStyles: [],
    })
    const onConditionalFormatsChange = vi.fn()
    const { result } = renderHook(() =>
      useConditionalFormats({
        viewId: "table",
        conditionalFormatsInput: [ruleWith(MAX_CONDITIONS_PER_FILTER)],
        formattableColumns: columns,
        onConditionalFormatsChange,
      })
    )

    act(() => result.current.addConditionalCondition("r1"))

    expect(onConditionalFormatsChange).not.toHaveBeenCalled()
  })

  it("moves the selection when its rule disappears and closes the editor with the last one", () => {
    const column = columns[0]
    const rules = [buildConditionalRule(column, 0), buildConditionalRule(column, 1)]
    const { result, rerender } = renderHook(
      ({ input }) =>
        useConditionalFormats({ viewId: "v1", conditionalFormatsInput: input, formattableColumns: columns }),
      { initialProps: { input: rules } }
    )
    expect(result.current.activeConditionalRuleId).toBe(rules[0].id)
    act(() => {
      result.current.setActiveConditionalRuleId(rules[1].id)
      result.current.setIsConditionalEditorOpen(true)
    })

    rerender({ input: [rules[0]] })
    expect(result.current.activeConditionalRuleId).toBe(rules[0].id)
    expect(result.current.isConditionalEditorOpen).toBe(true)

    rerender({ input: [] })
    expect(result.current.activeConditionalRuleId).toBeNull()
    expect(result.current.isConditionalEditorOpen).toBe(false)

    rerender({ input: rules })
    expect(result.current.activeConditionalRuleId).toBe(rules[0].id)
    expect(result.current.isConditionalEditorOpen).toBe(false)
  })
})
