// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch } from "@beechcms/core"
import { newFieldId } from "./new-field-id"

/** Ready-made `group` fields that can be added to any content type. */
export type FieldPresetId = "image" | "seo" | "cta"

export const FIELD_PRESET_IDS: readonly FieldPresetId[] = ["image", "seo", "cta"]

export const FIELD_PRESET_ALIASES: Record<FieldPresetId, string> = { image: "main_image", seo: "seo", cta: "cta" }

/** Translates a key relative to `seedBuilder.presets`, e.g. `image.altLabel`. */
export type PresetLabel = (key: string) => string

interface PresetSubField {
  alias: string
  type: Branch["type"]
  required?: boolean
  hasHint?: boolean
  /** File fields only. */
  accept?: "image"
}

const PRESET_SUB_FIELDS: Record<FieldPresetId, PresetSubField[]> = {
  image: [
    { alias: "image", type: "file", accept: "image", required: true },
    { alias: "alt", type: "text", required: true, hasHint: true },
    { alias: "caption", type: "text" },
    { alias: "credits", type: "text" },
  ],
  seo: [
    { alias: "title", type: "text" },
    { alias: "description", type: "text" },
    { alias: "image", type: "file", accept: "image" },
  ],
  cta: [
    { alias: "label", type: "text", required: true },
    { alias: "url", type: "text", required: true },
  ],
}

/** Builds one `group` branch with fresh client-only ids; the caller owns its alias and label. */
export function buildFieldPreset(id: FieldPresetId, identity: { alias: string; label: string }, label: PresetLabel): Branch {
  const groupId = newFieldId()
  const fields = PRESET_SUB_FIELDS[id].map((subField): Branch => {
    const branch: Branch = {
      id: newFieldId(),
      alias: subField.alias,
      label: label(`${id}.${subField.alias}Label`),
      type: subField.type,
    }
    if (subField.required) {
      branch.requiredOnCreate = true
      branch.requiredOnUpdate = true
    }
    if (subField.hasHint) branch.hint = label(`${id}.${subField.alias}Hint`)
    if (subField.accept) branch.fileOptions = { accept: subField.accept }
    return branch
  })
  return { id: groupId, alias: identity.alias, label: identity.label, type: "group", fields }
}
