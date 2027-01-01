// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'

/** Nearest ancestor that clips or scrolls its content: the board must end inside it, not at the window edge. */
function clippingAncestor(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el)
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden' || overflowY === 'clip') return el
  }
  return null
}

/** Gap between the toolbar above the board and the board itself, so the bottom margin can mirror it. */
function gapAboveBoard(node: HTMLElement): number {
  for (let el: HTMLElement | null = node; el; el = el.parentElement) {
    const prev = el.previousElementSibling
    if (prev) return Math.max(8, Math.min(64, Math.round(node.getBoundingClientRect().top - prev.getBoundingClientRect().bottom)))
  }
  return 16
}

/**
 * Publishes --kanban-board-max: the height from the board's top to the bottom of its clipping container
 * (or the window), minus the same gap that separates the board from the toolbar. Kept current on resize
 * and layout shifts, so the board always fits the page and only the columns' card lists scroll.
 */
export function useBoardMaxHeight(ref: React.RefObject<HTMLDivElement | null>): void {
  React.useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const update = () => {
      const top = node.getBoundingClientRect().top
      const bottomEdge = Math.min(window.innerHeight, clippingAncestor(node)?.getBoundingClientRect().bottom ?? window.innerHeight)
      const max = Math.max(240, Math.floor(bottomEdge - top - gapAboveBoard(node)))
      node.style.setProperty('--kanban-board-max', `${max}px`)
    }
    update()
    window.addEventListener('resize', update)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(document.body)
    return () => {
      window.removeEventListener('resize', update)
      observer?.disconnect()
    }
  })
}
