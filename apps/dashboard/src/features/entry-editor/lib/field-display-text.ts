// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Text a read-only field shows: input/textarea/select value when it is a native control, else the rendered text. */
export function readFieldDisplayText(container: HTMLElement): string {
  const control = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    "input:not([type=hidden]), textarea, select"
  )
  if (control instanceof HTMLSelectElement) return (control.selectedOptions[0]?.textContent ?? "").trim()
  if (control && control.type !== "checkbox" && control.type !== "radio") return control.value.trim()
  return (container.innerText ?? container.textContent ?? "").trim()
}
