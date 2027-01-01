// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** An open context menu closes on a press outside it: sends that press from the container, as when the list scrolls. */
export function dispatchCloseContextMenu(container: HTMLElement) {
  const event = new PointerEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    view: globalThis as unknown as Window,
    clientX: 0,
    clientY: 0,
  })
  container.dispatchEvent(event)
}
