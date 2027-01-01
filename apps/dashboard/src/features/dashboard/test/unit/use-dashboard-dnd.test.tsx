// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * How the home builder plugs its layout into the shared drag (`use-layout-dnd.test.tsx` covers the drag rules).
 * The builder underneath is the real one, so each case asserts what the draft holds after the drop.
 */

import { act, renderHook } from '@testing-library/react'
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/core'
import { MAX_WIDGETS_PER_COLUMN, type DashboardLayout, type DashboardWidgetInstance } from '@beechcms/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({ toast: { warning: vi.fn() } }))

import { toast } from 'sonner'
import { useDashboardBuilder } from '@/features/dashboard/builder/use-dashboard-builder'
import { dragIds, useDashboardDnd } from '@/features/dashboard/builder/use-dashboard-dnd'

const text = (id: string): DashboardWidgetInstance => ({ id, type: 'core/text', title: `Title ${id}`, config: {} })

const FULL = Array.from({ length: MAX_WIDGETS_PER_COLUMN }, (_, index) => text(`full-${index}`))

function layout(): DashboardLayout {
  return {
    version: 1,
    pages: [
      {
        id: 'p1',
        slug: 'one',
        label: 'One',
        sections: [
          {
            id: 's1',
            label: 'Top',
            columns: [{ id: 'a', widgets: [text('w1'), text('w2')] }, { id: 'b', widgets: [text('w3')] }],
            columnSpans: [6, 6],
          },
          { id: 's2', label: 'Bottom', columns: [{ id: 'full', widgets: FULL }], columnSpans: [12] },
        ],
      },
      {
        id: 'p2',
        slug: 'two',
        label: 'Two',
        sections: [{ id: 's3', columns: [{ id: 'c', widgets: [] }], columnSpans: [12] }],
      },
    ],
  }
}

const startOf = (id: string) => ({ active: { id, rect: { current: { initial: { width: 320 } } } } }) as unknown as DragStartEvent

const overZone = (id: string, sectionId: string, columnId: string) =>
  ({
    active: { id, rect: { current: { translated: null } } },
    over: { id: dragIds.zone('p1', sectionId, columnId), data: { current: { type: 'zone', rootId: 'p1', sectionId, columnId } } },
  }) as unknown as DragMoveEvent

const drop = (id: string, overId: string) => ({ active: { id }, over: { id: overId } }) as unknown as DragEndEvent

const onDraggingChange = vi.fn()

function renderDnd() {
  const initialLayout = layout()
  return renderHook(() => {
    const ops = useDashboardBuilder({ initialLayout })
    return { ops, dnd: useDashboardDnd({ ops, onDraggingChange }) }
  })
}

const widgetIds = (draft: DashboardLayout, sectionId: string, columnId: string) =>
  draft.pages[0].sections.find((s) => s.id === sectionId)!.columns.find((c) => c.id === columnId)!.widgets.map((w) => w.id)

describe('useDashboardDnd', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ['widget', dragIds.widget('w2'), { label: 'Title w2', widget: text('w2') }],
    ['section', dragIds.section('p1', 's2'), { label: 'Bottom', section: expect.objectContaining({ id: 's2' }) }],
    ['column', dragIds.column('p1', 's1', 'b'), { label: '', widgets: [text('w3')] }],
    ['page', dragIds.page('p2'), { label: 'Two' }],
  ])('draws the dragged %s in the overlay, at the width it was grabbed with', (kind, id, expected) => {
    const { result } = renderDnd()

    act(() => result.current.dnd.onDragStart(startOf(id)))

    expect(result.current.dnd.preview).toEqual({ kind, width: 320, ...expected })
  })

  it('moves a widget dropped on another column to the end of that column', () => {
    const { result } = renderDnd()
    act(() => result.current.dnd.onDragStart(startOf(dragIds.widget('w1'))))
    act(() => result.current.dnd.onDragMove(overZone(dragIds.widget('w1'), 's1', 'b')))

    act(() => result.current.dnd.onDragEnd(drop(dragIds.widget('w1'), dragIds.zone('p1', 's1', 'b'))))

    expect(widgetIds(result.current.ops.draft, 's1', 'a')).toEqual(['w2'])
    expect(widgetIds(result.current.ops.draft, 's1', 'b')).toEqual(['w3', 'w1'])
  })

  it('reorders a widget dropped further down its own column', () => {
    const { result } = renderDnd()
    act(() => result.current.dnd.onDragStart(startOf(dragIds.widget('w1'))))
    act(() => result.current.dnd.onDragMove(overZone(dragIds.widget('w1'), 's1', 'a')))

    act(() => result.current.dnd.onDragEnd(drop(dragIds.widget('w1'), dragIds.zone('p1', 's1', 'a'))))

    expect(widgetIds(result.current.ops.draft, 's1', 'a')).toEqual(['w2', 'w1'])
  })

  it('leaves the widget where it was and says why when the target column is full', () => {
    const { result } = renderDnd()
    act(() => result.current.dnd.onDragStart(startOf(dragIds.widget('w1'))))
    act(() => result.current.dnd.onDragMove(overZone(dragIds.widget('w1'), 's2', 'full')))

    act(() => result.current.dnd.onDragEnd(drop(dragIds.widget('w1'), dragIds.zone('p1', 's2', 'full'))))

    expect(result.current.ops.draft).toEqual(layout())
    expect(toast.warning).toHaveBeenCalledTimes(1)
  })

  it.each<[string, string, string, (draft: DashboardLayout) => string[], string[]]>([
    ['section', dragIds.section('p1', 's1'), dragIds.section('p1', 's2'), (d) => d.pages[0].sections.map((s) => s.id), ['s2', 's1']],
    ['column', dragIds.column('p1', 's1', 'a'), dragIds.column('p1', 's1', 'b'), (d) => d.pages[0].sections[0].columns.map((c) => c.id), ['b', 'a']],
    ['page', dragIds.page('p1'), dragIds.page('p2'), (d) => d.pages.map((p) => p.id), ['p2', 'p1']],
  ])('reorders a dropped %s', (_kind, activeId, overId, read, expected) => {
    const { result } = renderDnd()
    act(() => result.current.dnd.onDragStart(startOf(activeId)))

    act(() => result.current.dnd.onDragEnd(drop(activeId, overId)))

    expect(read(result.current.ops.draft)).toEqual(expected)
  })

  it('refuses a section dropped on another page and says why', () => {
    const { result } = renderDnd()
    const section = dragIds.section('p1', 's1')
    act(() => result.current.dnd.onDragStart(startOf(section)))

    act(() => result.current.dnd.onDragEnd(drop(section, dragIds.section('p2', 's3'))))

    expect(result.current.ops.draft).toEqual(layout())
    expect(toast.warning).toHaveBeenCalledTimes(1)
  })

  it.each<[string, (dnd: ReturnType<typeof useDashboardDnd>) => void]>([
    ['dropped', (dnd) => dnd.onDragEnd(drop(dragIds.page('p1'), dragIds.page('p1')))],
    ['cancelled', (dnd) => dnd.onDragCancel()],
  ])('tells the host the drag is over once it is %s', (_label, end) => {
    const { result } = renderDnd()
    act(() => result.current.dnd.onDragStart(startOf(dragIds.page('p1'))))

    act(() => end(result.current.dnd))

    expect(onDraggingChange.mock.calls).toEqual([[true], [false]])
  })

  it('releases the host when the builder unmounts in the middle of a drag', () => {
    const { result, unmount } = renderDnd()
    act(() => result.current.dnd.onDragStart(startOf(dragIds.page('p1'))))

    unmount()

    expect(onDraggingChange).toHaveBeenLastCalledWith(false)
  })
})
