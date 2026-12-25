// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Input } from "@/components/ui/input"

interface SubmenuSearchInputProps {
  readonly value: string
  readonly onValueChange: (value: string) => void
  readonly placeholder: string
  readonly className?: string
}

/**
 * Search field above the scrollable item list of a dropdown submenu. The menu would otherwise read the keys typed here
 * as its own: letters jump to a matching item and ArrowLeft closes the submenu. ArrowDown enters the list.
 */
export function SubmenuSearchInput({ value, onValueChange, placeholder, className }: SubmenuSearchInputProps) {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" || event.key === "Tab") return
    event.stopPropagation()
    if (event.key !== "ArrowDown") return
    event.preventDefault()
    event.currentTarget
      .closest('[role="menu"]')
      ?.querySelector<HTMLElement>('[data-slot="scroll-area"] [role^="menuitem"]')
      ?.focus()
  }
  return (
    <Input
      aria-label={placeholder}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      onKeyDown={handleKeyDown}
      className={className}
    />
  )
}
