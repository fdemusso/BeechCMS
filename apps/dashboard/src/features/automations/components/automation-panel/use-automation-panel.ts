// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from 'react'
import type { Automation } from '../../api/automations.api'

export function useAutomationPanel() {
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingAutomation, setEditingAutomation] = useState<Automation | undefined>(undefined)

  function openNew() {
    setEditingAutomation(undefined)
    setEditorOpen(true)
  }

  function openEdit(automation: Automation) {
    setEditingAutomation(automation)
    setEditorOpen(true)
  }

  function closeEditor() {
    setEditorOpen(false)
    setEditingAutomation(undefined)
  }

  return { editorOpen, editingAutomation, openNew, openEdit, closeEditor }
}
