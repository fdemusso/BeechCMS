// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useId } from "react"
import { useTranslation } from "react-i18next"
import {
  DEFAULT_BRANCH_TYPES,
  UNIQUE_BRANCH_TYPES,
  tagOptionValues,
  type Branch,
  type TextFieldOptions,
} from "@beechcms/core"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"

/** Select item standing for "no default": a Radix Select item cannot carry an empty string. */
const NO_DEFAULT = "__none__"

export interface FieldConstraintsFormProps {
  /** The branch being edited. */
  branch: Branch
  /** Fired with the updated branch. */
  onChange: (updated: Branch) => void
  /** Sub-fields of a repeater or group take text constraints only. */
  isSubField: boolean
}

/** The `unique`, `default` and text constraint settings of a field; each shows only where core accepts it. */
export function FieldConstraintsForm({ branch, onChange, isSubField }: FieldConstraintsFormProps) {
  const { t } = useTranslation()
  const uid = useId()

  const canBeUnique =
    !isSubField && UNIQUE_BRANCH_TYPES.has(branch.type) && branch.localized !== true &&
    !(branch.type === "relation" && branch.multiple === true)
  const isUnique = branch.policies?.unique === true
  const canHaveDefault = !isSubField && !isUnique && DEFAULT_BRANCH_TYPES.has(branch.type)

  function setUnique(unique: boolean) {
    const next: Branch = { ...branch, policies: { ...branch.policies } }
    if (unique) {
      next.policies!.unique = true
      delete next.default
    } else {
      delete next.policies!.unique
    }
    onChange(next)
  }

  function setDefault(value: Branch["default"]) {
    const next: Branch = { ...branch }
    if (value === undefined) delete next.default
    else next.default = value
    onChange(next)
  }

  function setTextOption(key: keyof TextFieldOptions, value: string | number | undefined) {
    const options: TextFieldOptions = { ...branch.textOptions, [key]: value }
    if (value === undefined) delete options[key]
    const next: Branch = { ...branch, textOptions: options }
    if (Object.keys(options).length === 0) delete next.textOptions
    onChange(next)
  }

  const choices = branch.type === "boolean"
    ? [
        { value: "true", label: t("seedBuilder.branchEditor.defaultValue.true") },
        { value: "false", label: t("seedBuilder.branchEditor.defaultValue.false") },
      ]
    : branch.type === "tags"
      ? tagOptionValues(branch).map((value) => ({ value, label: value }))
      : []

  function renderDefault() {
    const id = `${uid}-default`
    if (choices.length > 0) {
      const current = Array.isArray(branch.default) ? branch.default[0] : branch.default
      return (
        <Select
          value={current === undefined ? NO_DEFAULT : String(current)}
          onValueChange={(v) => {
            if (v === NO_DEFAULT) setDefault(undefined)
            else if (branch.type === "boolean") setDefault(v === "true")
            else setDefault([v])
          }}
        >
          <SelectTrigger id={id}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_DEFAULT}>{t("seedBuilder.branchEditor.defaultValue.none")}</SelectItem>
            {choices.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )
    }
    return (
      <Input
        id={id}
        type={branch.type === "number" ? "number" : branch.type === "date" ? "date" : "text"}
        value={Array.isArray(branch.default) ? branch.default.join(", ") : String(branch.default ?? "")}
        onChange={(e) => {
          const raw = e.target.value
          if (raw === "") setDefault(undefined)
          else if (branch.type === "number") setDefault(Number(raw))
          else if (branch.type === "tags") setDefault(raw.split(",").map((tag) => tag.trimStart()))
          else setDefault(raw)
        }}
      />
    )
  }

  if (!canBeUnique && !canHaveDefault && branch.type !== "text") return null

  return (
    <div className="space-y-3">
      {canBeUnique && (
        <div className="space-y-1">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <Label htmlFor={`${uid}-unique`} className="text-xs">{t("seedBuilder.branchEditor.unique.label")}</Label>
            <Switch id={`${uid}-unique`} checked={isUnique} onCheckedChange={setUnique} />
          </div>
          <p className="text-xs text-muted-foreground">{t("seedBuilder.branchEditor.unique.hint")}</p>
        </div>
      )}

      {canHaveDefault && (
        <div className="space-y-1">
          <Label htmlFor={`${uid}-default`} className="text-xs">{t("seedBuilder.branchEditor.defaultValue.label")}</Label>
          {renderDefault()}
        </div>
      )}

      {branch.type === "text" && (
        <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
          <p className="px-1 text-xs font-medium">{t("seedBuilder.branchEditor.textOptions")}</p>
          <div className="grid grid-cols-2 gap-2">
            {(["minLength", "maxLength"] as const).map((key) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`${uid}-${key}`} className="px-1 text-xs">{t(`seedBuilder.branchEditor.${key}`)}</Label>
                <Input
                  id={`${uid}-${key}`}
                  type="number"
                  min={0}
                  value={branch.textOptions?.[key] ?? ""}
                  onChange={(e) => setTextOption(key, e.target.value === "" ? undefined : Number(e.target.value))}
                />
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${uid}-pattern`} className="px-1 text-xs">{t("seedBuilder.branchEditor.pattern")}</Label>
            <Input
              id={`${uid}-pattern`}
              value={branch.textOptions?.pattern ?? ""}
              onChange={(e) => setTextOption("pattern", e.target.value || undefined)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
