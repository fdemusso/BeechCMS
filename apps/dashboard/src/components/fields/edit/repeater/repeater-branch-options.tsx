// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useId, useState, type ComponentType, type ReactNode } from "react"
import { Trans, useTranslation } from "react-i18next"
import { LOCALIZABLE_BRANCH_TYPES, effectiveDeleteRule, isCompositeBranch, isImageMediaBranch, isSingleChoiceTags, resolvePolicies, tagOptionsIssues, TAG_OPTIONS_MAX_COUNT, type Branch, type DataClassification, type Seed } from "@beechcms/core"
import { ChevronDown, ChevronUp, Filter, Globe, HelpCircle, Key, Lock, Search, Shield, SortAsc, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ButtonGroup } from "@/components/ui/button-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { FieldEditRepeater } from "./repeater"
import { localizationBlocker } from "./repeater-localization"

/** Select item value standing for "no avatar": a Radix Select item cannot carry an empty string. */
const NO_AVATAR = "__none__"

/**
 * Properties for the {@link RelationOptionsForm} component.
 */
export interface RelationOptionsFormProps {
  /** The current branch definition containing relation metadata. */
  branch: Branch
  /** List of active seeds available to choose as target for the relation. */
  activeSeedsForRelation: Seed[]
  /** Callback triggered when any relation option value changes. */
  onChange: (updated: Branch) => void
}

/**
 * Form fragment for editing a relation branch settings.
 */
export function RelationOptionsForm({
  branch,
  activeSeedsForRelation,
  onChange,
}: RelationOptionsFormProps) {
  const { t } = useTranslation()
  const uid = useId()

  function set<K extends keyof Branch>(key: K, value: Branch[K]) {
    onChange({ ...branch, [key]: value })
  }

  // Only a single image file of the target can supply an avatar; none → the selector is not offered.
  const avatarCandidates = (activeSeedsForRelation.find(s => s.slug === branch.targetSeed)?.branches ?? []).filter(isImageMediaBranch)

  return (
    <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
      <p className="px-1 text-xs font-medium">{t("seedBuilder.branchEditor.relationOptions")}</p>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-targetSeed`} className="px-1 text-xs">{t("seedBuilder.branchEditor.targetSeed.label")}</Label>
        {/* A new target invalidates the avatar source: it names a field of the previous target. */}
        <Select value={branch.targetSeed ?? ""} onValueChange={v => onChange({ ...branch, targetSeed: v, avatarSource: undefined })}>
          <SelectTrigger id={`${uid}-targetSeed`}>
            <SelectValue placeholder={t("seedBuilder.branchEditor.targetSeed.placeholder")} />
          </SelectTrigger>
          <SelectContent>
            {activeSeedsForRelation.map(s => (
              <SelectItem key={s.slug} value={s.slug}>{s.labelPlural ?? s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2 px-1">
        <Checkbox
          id={`multiple-${branch.id}`}
          checked={!!branch.multiple}
          onCheckedChange={v => set("multiple", !!v)}
        />
        <Label htmlFor={`multiple-${branch.id}`} className="text-xs">{t("seedBuilder.branchEditor.multiple")}</Label>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-onDelete`} className="px-1 text-xs">{t("seedBuilder.branchEditor.onDelete")}</Label>
        <Select
          value={effectiveDeleteRule(branch)}
          onValueChange={v => set("onDelete", v as Branch["onDelete"])}
        >
          <SelectTrigger id={`${uid}-onDelete`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="CASCADE">{t("seedBuilder.branchEditor.onDeleteCascade")}</SelectItem>
            <SelectItem value="RESTRICT">{t("seedBuilder.branchEditor.onDeleteRestrict")}</SelectItem>
            <SelectItem value="SET NULL" disabled={!!branch.multiple || branch.requiredOnCreate === true}>{t("seedBuilder.branchEditor.onDeleteSetNull")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-avatarSource`} className="px-1 text-xs">{t("seedBuilder.branchEditor.avatarSource.label")}</Label>
        <Select
          value={branch.avatarSource ?? NO_AVATAR}
          onValueChange={v => set("avatarSource", v === NO_AVATAR ? undefined : v)}
          disabled={avatarCandidates.length === 0}
        >
          <SelectTrigger id={`${uid}-avatarSource`} aria-describedby={`${uid}-avatarHint`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_AVATAR}>{t("seedBuilder.branchEditor.avatarSourceNone")}</SelectItem>
            {avatarCandidates.map(b => (
              <SelectItem key={b.alias} value={b.alias}>{b.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* Always rendered: a control that appears only when the target qualifies cannot be discovered. */}
        <p id={`${uid}-avatarHint`} className="px-1 text-xs text-muted-foreground">
          {t(branch.targetSeed && avatarCandidates.length === 0
            ? "seedBuilder.branchEditor.avatarSourceUnavailable"
            : "seedBuilder.branchEditor.avatarSource.hint")}
        </p>
      </div>
    </div>
  )
}

/**
 * Properties for the {@link NumberOptionsForm} component.
 */
export interface NumberOptionsFormProps {
  /** The current branch definition containing number metadata. */
  branch: Branch
  /** Callback triggered when any number option value changes. */
  onChange: (updated: Branch) => void
}

/**
 * Form fragment for editing a number branch configuration.
 */
export function NumberOptionsForm({ branch, onChange }: NumberOptionsFormProps) {
  const { t } = useTranslation()
  const uid = useId()

  return (
    <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
      <p className="px-1 text-xs font-medium">{t("seedBuilder.branchEditor.numberOptions")}</p>
      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-min`} className="px-1 text-xs">{t("seedBuilder.branchEditor.min")}</Label>
          <Input id={`${uid}-min`}
            type="number"
            value={branch.numberOptions?.min ?? ""}
            onChange={e => onChange({ ...branch, numberOptions: { ...branch.numberOptions, min: e.target.value ? +e.target.value : undefined } })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-max`} className="px-1 text-xs">{t("seedBuilder.branchEditor.max")}</Label>
          <Input id={`${uid}-max`}
            type="number"
            value={branch.numberOptions?.max ?? ""}
            onChange={e => onChange({ ...branch, numberOptions: { ...branch.numberOptions, max: e.target.value ? +e.target.value : undefined } })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-step`} className="px-1 text-xs">{t("seedBuilder.branchEditor.step")}</Label>
          <Input id={`${uid}-step`}
            type="number"
            value={branch.numberOptions?.step ?? ""}
            onChange={e => onChange({ ...branch, numberOptions: { ...branch.numberOptions, step: e.target.value ? +e.target.value : undefined } })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-control`} className="px-1 text-xs">{t("seedBuilder.branchEditor.control")}</Label>
        <Select
          value={branch.numberOptions?.control ?? "input"}
          onValueChange={v => onChange({ ...branch, numberOptions: { ...branch.numberOptions, control: v as "input" | "slider" | "rating" | "stepper" } })}
        >
          <SelectTrigger id={`${uid}-control`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {["input", "slider", "rating", "stepper"].map(c => (
              <SelectItem key={c} value={c}>{t(`seedBuilder.branchEditor.control_${c}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

/**
 * Properties for the {@link FileOptionsForm} component.
 */
export interface FileOptionsFormProps {
  /** The current branch definition containing file upload metadata. */
  branch: Branch
  /** Callback triggered when any file option value changes. */
  onChange: (updated: Branch) => void
}

/**
 * Form fragment for editing a file field branch configuration.
 */
export function FileOptionsForm({ branch, onChange }: FileOptionsFormProps) {
  const { t } = useTranslation()
  const uid = useId()

  function set<K extends keyof Branch>(key: K, value: Branch[K]) {
    onChange({ ...branch, [key]: value })
  }

  return (
    <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
      <p className="px-1 text-xs font-medium">{t("seedBuilder.branchEditor.fileOptions")}</p>
      <div className="flex items-center gap-2 px-1">
        <Checkbox
          id={`file-multiple-${branch.id}`}
          checked={!!branch.multiple}
          onCheckedChange={v => set("multiple", !!v)}
        />
        <Label htmlFor={`file-multiple-${branch.id}`} className="text-xs">{t("seedBuilder.branchEditor.multiple")}</Label>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-fileAccept`} className="px-1 text-xs">{t("seedBuilder.branchEditor.fileAccept")}</Label>
        <Select
          value={branch.fileOptions?.accept ?? "any"}
          onValueChange={v => onChange({ ...branch, fileOptions: { ...branch.fileOptions, accept: v as "image" | "document" | "any" } })}
        >
          <SelectTrigger id={`${uid}-fileAccept`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {["any", "image", "document"].map(a => (
              <SelectItem key={a} value={a}>{t(`seedBuilder.branchEditor.fileAccept_${a}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

/** Color preset for a newly added option row; the author changes it with the color picker. */
export const DEFAULT_TAG_OPTION_COLOR = "#3F3D56" // design-ok: user-chosen option colour, stored as data

/**
 * Properties for the {@link TagOptionsForm} component.
 */
export interface TagOptionsFormProps {
  /** The current `tags` branch definition. */
  branch: Branch
  /** Callback triggered when the options list or the choice mode changes. */
  onChange: (updated: Branch) => void
}

/**
 * Form fragment for editing a `tags` branch: choice mode and the ordered list of `{ value, color }` options.
 * An empty list drops the `options` key (free tags). Issues come from the core; saving is never blocked here.
 */
export function TagOptionsForm({ branch, onChange }: TagOptionsFormProps) {
  const { t } = useTranslation()
  const options = branch.options ?? []
  const issues = tagOptionsIssues(branch)

  function setMultiple(multiple: boolean) {
    const next: Branch = { ...branch }
    if (multiple) delete next.multiple
    else next.multiple = false
    onChange(next)
  }

  function setOptions(nextOptions: NonNullable<Branch["options"]>) {
    const next: Branch = { ...branch }
    if (nextOptions.length === 0) delete next.options
    else next.options = nextOptions
    onChange(next)
  }

  function updateOption(index: number, patch: Partial<NonNullable<Branch["options"]>[number]>) {
    setOptions(options.map((option, i) => (i === index ? { ...option, ...patch } : option)))
  }

  function moveOption(index: number, offset: -1 | 1) {
    const reordered = [...options]
    const [moved] = reordered.splice(index, 1)
    reordered.splice(index + offset, 0, moved)
    setOptions(reordered)
  }

  return (
    <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
      <p className="px-1 text-xs font-medium">{t("seedBuilder.branchEditor.options")}</p>
      <div className="flex items-center gap-2 px-1">
        <Checkbox
          id={`tags-multiple-${branch.id}`}
          checked={!isSingleChoiceTags(branch)}
          onCheckedChange={v => setMultiple(!!v)}
        />
        <Label htmlFor={`tags-multiple-${branch.id}`} className="text-xs">{t("seedBuilder.branchEditor.multiple")}</Label>
      </div>

      {options.length === 0 && (
        <p className="px-1 text-xs text-muted-foreground">{t("seedBuilder.branchEditor.freeTags.hint")}</p>
      )}

      {options.map((option, index) => (
        <div key={index} className="flex items-center gap-1">
          <Input
            value={option.value}
            aria-label={t("seedBuilder.branchEditor.optionValue")}
            onChange={e => updateOption(index, { value: e.target.value })}
          />
          <Input
            type="color"
            value={option.color}
            aria-label={t("seedBuilder.branchEditor.optionColor")}
            className="w-12 shrink-0 p-1"
            onChange={e => updateOption(index, { color: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label={t("seedBuilder.branchEditor.moveOptionUp")}
            disabled={index === 0}
            onClick={() => moveOption(index, -1)}
          >
            <ChevronUp className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label={t("seedBuilder.branchEditor.moveOptionDown")}
            disabled={index === options.length - 1}
            onClick={() => moveOption(index, 1)}
          >
            <ChevronDown className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label={t("seedBuilder.branchEditor.removeOption")}
            onClick={() => setOptions(options.filter((_, i) => i !== index))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={options.length >= TAG_OPTIONS_MAX_COUNT}
        onClick={() => setOptions([...options, { value: "", color: DEFAULT_TAG_OPTION_COLOR }])}
      >
        {t("seedBuilder.branchEditor.addOption")}
      </Button>

      {issues.length > 0 && (
        <ul className="space-y-0.5 text-xs text-status-danger-foreground">
          {issues.map(issue => <li key={issue}>{issue}</li>)}
        </ul>
      )}
    </div>
  )
}

/**
 * Properties for the {@link CompositeOptionsForm} component.
 */
export interface CompositeOptionsFormProps {
  /** The current branch definition containing the sub-field layout. */
  branch: Branch
  /** Callback triggered when any item bound or subfield layout changes. */
  onChange: (updated: Branch) => void
  /** If true, indicates this composite is a nested subfield (depth restricted). */
  subField?: boolean
  /** Whether the parent table has no entries; sub-fields need it for the localization warning. */
  tableEmpty?: boolean
  /** Opens the content-language settings from a sub-field's Localized hint. */
  onOpenLanguages?: () => void
}

/**
 * Form fragment for editing the sub-fields of a repeater or group; item bounds for a repeater.
 */
export function CompositeOptionsForm({
  branch,
  onChange,
  subField,
  tableEmpty,
  onOpenLanguages,
}: CompositeOptionsFormProps) {
  const { t } = useTranslation()
  const uid = useId()

  function set<K extends keyof Branch>(key: K, value: Branch[K]) {
    onChange({ ...branch, [key]: value })
  }

  if (subField) return null

  return (
    <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
      <p className="px-1 text-xs font-medium">
        {t(branch.type === "group" ? "seedBuilder.branchEditor.groupFields" : "seedBuilder.branchEditor.repeaterFields")}
      </p>
      {branch.type === "repeater" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${uid}-minItems`} className="px-1 text-xs">{t("seedBuilder.branchEditor.minItems")}</Label>
            <Input id={`${uid}-minItems`}
              type="number"
              min={0}
              value={branch.minItems ?? ""}
              onChange={e => set("minItems", e.target.value ? +e.target.value : undefined)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${uid}-maxItems`} className="px-1 text-xs">{t("seedBuilder.branchEditor.maxItems")}</Label>
            <Input id={`${uid}-maxItems`}
              type="number"
              min={0}
              value={branch.maxItems ?? ""}
              onChange={e => set("maxItems", e.target.value ? +e.target.value : undefined)}
            />
          </div>
        </div>
      )}
      <FieldEditRepeater
        branch={{
          id: `${branch.id}_subfields`,
          alias: "fields",
          label: "",
          type: "repeater",
          repeater: {
            itemKind: "branch",
            itemLabel: t("seedBuilder.branchEditor.addSubField"),
            branchItemContext: {
              activeSeedsForRelation: [],
              subField: true,
              container: branch,
              tableEmpty,
              onOpenLanguages,
            },
          },
        } as unknown as Branch}
        value={branch.fields ?? []}
        onChange={(fields) => set("fields", fields as Branch[])}
      />
    </div>
  )
}

/**
 * Properties for the {@link PoliciesOptionsForm} component.
 */
export interface PoliciesOptionsFormProps {
  /** The current branch definition containing access policies. */
  branch: Branch
  /** Callback triggered when policy settings change. */
  onChange: (updated: Branch) => void
  /** If true, policies editing is skipped (subfields do not map directly to SQL search/sort). */
  subField?: boolean
  /**
   * If false, indicates the table already has entries.
   * Transitioning plain fields to confidential/restricted is forbidden when table has data.
   */
  tableEmpty?: boolean
}

const CLASSIFICATIONS: DataClassification[] = ["public", "internal", "confidential", "restricted"]

/** One icon per tier, from open (globe) to sealed (key). */
const CLASSIFICATION_ICONS = { public: Globe, internal: Shield, confidential: Lock, restricted: Key } as const

const POLICY_FLAGS = ["search", "filter", "sort", "public"] as const
const POLICY_FLAG_ICONS = { search: Search, filter: Filter, sort: SortAsc, public: Globe } as const

/**
 * Form fragment for configuring CRUD, privacy, and search index policies on top-level branch fields.
 */
export function PoliciesOptionsForm({
  branch,
  onChange,
  subField,
  tableEmpty = true,
}: PoliciesOptionsFormProps) {
  const { t } = useTranslation()

  if (subField) return null

  const effective = resolvePolicies(branch)

  const isComposite = isCompositeBranch(branch)
  const isRestricted = effective.classification === "restricted"
  const isConfidential = effective.classification === "confidential"
  const isInternal = effective.classification === "internal"

  // Initial classification of the branch (before any unsaved edits on this branch)
  const initialClassification = effective.classification
  const isInitiallyPlain = initialClassification === "public" || initialClassification === "internal"

  function isClassificationOptionDisabled(opt: DataClassification): boolean {
    if (tableEmpty) return false
    // When table is not empty, changing storage tier across plain <-> encrypt <-> hash is forbidden
    if (isInitiallyPlain) {
      return opt === "confidential" || opt === "restricted"
    }
    if (initialClassification === "confidential") {
      return opt !== "confidential"
    }
    if (initialClassification === "restricted") {
      return opt !== "restricted"
    }
    return false
  }

  function isPolicyDisabled(pol: "search" | "filter" | "sort" | "public"): boolean {
    if (isRestricted) return true
    if (pol === "search" || pol === "sort") return isComposite || isConfidential
    if (pol === "filter") return isComposite
    if (pol === "public") return isConfidential || isInternal
    return false
  }

  function handleClassificationChange(selected: DataClassification) {
    const currentPolicies = branch.policies ?? {}
    const nextPolicies: NonNullable<Branch["policies"]> = {
      ...currentPolicies,
      classification: selected,
    }

    if (selected === "restricted") {
      delete nextPolicies.search
      delete nextPolicies.filter
      delete nextPolicies.sort
      delete nextPolicies.public
      delete nextPolicies.publicEdit
      delete nextPolicies.visibility
    } else if (selected === "confidential") {
      delete nextPolicies.search
      delete nextPolicies.sort
      delete nextPolicies.public
      delete nextPolicies.publicEdit
    } else if (selected === "internal") {
      delete nextPolicies.public
      delete nextPolicies.publicEdit
    }

    onChange({
      ...branch,
      policies: nextPolicies,
    })
  }

  function setPolicy<K extends keyof NonNullable<Branch["policies"]>>(
    key: K,
    value: NonNullable<Branch["policies"]>[K]
  ) {
    onChange({
      ...branch,
      policies: {
        ...branch.policies,
        classification: effective.classification,
        [key]: value,
      },
    })
  }

  const lockedNotice = !tableEmpty
    ? initialClassification === "confidential"
      ? t("seedBuilder.policies.classification_locked_encrypted")
      : initialClassification === "restricted"
        ? t("seedBuilder.policies.classification_locked_restricted")
        : t("seedBuilder.policies.classification_locked_entries")
    : null

  return (
    // Same box as the other option groups: the corner is the controls' (10px) plus the 8px padding and 1px border around them.
    <div className="space-y-2 rounded-[calc(var(--radius-control)+9px)] border p-2">
      <div className="flex items-center justify-between">
        <p className="px-1 text-xs font-medium">{t("seedBuilder.branchEditor.policies")}</p>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("seedBuilder.policies.help")}
              className="-my-1 text-muted-foreground"
            >
              <HelpCircle className="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 space-y-3 p-3 text-xs">
            <section className="space-y-1.5">
              <p className="font-medium">{t("seedBuilder.policies.classification")}</p>
              {CLASSIFICATIONS.map((c) => {
                const Icon = CLASSIFICATION_ICONS[c]
                return (
                  <div key={c} className="flex gap-2">
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <p>
                      <span className="font-medium">{t(`seedBuilder.policies.classification_${c}`)}</span>
                      <span className="text-muted-foreground"> — {t(`seedBuilder.policies.classification_${c}_desc`)}</span>
                    </p>
                  </div>
                )
              })}
            </section>
            <section className="space-y-1.5 border-t pt-3">
              <p className="font-medium">{t("seedBuilder.policies.flags.title")}</p>
              {POLICY_FLAGS.map((pol) => {
                const Icon = POLICY_FLAG_ICONS[pol]
                return (
                  <div key={pol} className="flex items-center gap-2">
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    {t(`seedBuilder.policies.${pol}`)}
                  </div>
                )
              })}
            </section>
            {lockedNotice && (
              <p className="border-t pt-3 text-status-warning-foreground">{lockedNotice}</p>
            )}
          </PopoverContent>
        </Popover>
      </div>

      <TooltipProvider delayDuration={150}>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {/* Privacy tier: single choice, like the keys of a tape recorder */}
          <ButtonGroup role="radiogroup" aria-label={t("seedBuilder.policies.classification")}>
            {CLASSIFICATIONS.map((c) => (
              <PolicyKey
                key={c}
                icon={CLASSIFICATION_ICONS[c]}
                label={t(`seedBuilder.policies.classification_${c}`)}
                role="radio"
                active={effective.classification === c}
                disabled={isClassificationOptionDisabled(c)}
                onClick={() => handleClassificationChange(c)}
              />
            ))}
          </ButtonGroup>

          {/* Switches: each one stays pressed while on */}
          <ButtonGroup aria-label={t("seedBuilder.policies.flags.title")}>
            {POLICY_FLAGS.map((pol) => (
              <PolicyKey
                key={pol}
                icon={POLICY_FLAG_ICONS[pol]}
                label={t(`seedBuilder.policies.${pol}`)}
                role="checkbox"
                active={effective[pol]}
                disabled={isPolicyDisabled(pol)}
                onClick={() => setPolicy(pol, !effective[pol])}
              />
            ))}
          </ButtonGroup>
        </div>
      </TooltipProvider>
    </div>
  )
}

interface PolicyKeyProps {
  icon: ComponentType<{ className?: string }>
  label: string
  role: "radio" | "checkbox"
  active: boolean
  disabled: boolean
  onClick: () => void
}

/** An icon-only key: filled while on, faded while off, with its name as tooltip. */
function PolicyKey({ icon: Icon, label, role, active, disabled, onClick }: PolicyKeyProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          role={role}
          aria-checked={active}
          aria-label={label}
          variant={active ? "default" : "outline"}
          size="icon"
          disabled={disabled}
          onClick={onClick}
          className={cn(!active && "text-muted-foreground hover:text-foreground")}
        >
          <Icon className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Properties for the {@link LocalizedOptionsForm} component. */
export interface LocalizedOptionsFormProps {
  /** The branch being edited. */
  branch: Branch
  /** Fired with the updated branch. */
  onChange: (updated: Branch) => void
  /** The group or repeater `branch` is a sub-field of; its storage decides whether it can be localized. */
  container?: Branch
  /** True when the branch is already persisted (its column exists). */
  isExisting: boolean
  /** False when the seed's table already has entries. */
  tableEmpty?: boolean
  /** Opens the content-language settings; without it the hint names them as plain text. */
  onOpenLanguages?: () => void
}

/**
 * The "Localized" toggle. Shown only for text, richtext and json branches; disabled, with the reason, on
 * confidential / restricted fields and on the sub-fields of such a group or repeater. Turning it off is
 * metadata-only (translations stay stored), so unchecking a persisted branch of a table with entries warns about
 * what happens to them until it is re-enabled.
 */
export function LocalizedOptionsForm({
  branch,
  onChange,
  container,
  isExisting,
  tableEmpty = true,
  onOpenLanguages,
}: LocalizedOptionsFormProps) {
  const { t } = useTranslation()
  const [showDisableWarning, setShowDisableWarning] = useState(false)

  if (!LOCALIZABLE_BRANCH_TYPES.has(branch.type)) return null

  const blocker = localizationBlocker(branch, container)
  const checkboxId = `localized-${branch.id}`

  function handleToggle(checked: boolean) {
    setShowDisableWarning(!checked && isExisting && !tableEmpty)
    const next: Branch = { ...branch }
    if (checked) next.localized = true
    else delete next.localized
    onChange(next)
  }

  let hint: ReactNode = (
    <Trans
      i18nKey="seedBuilder.branchEditor.localized.hint"
      components={{
        languages: onOpenLanguages ? (
          <button type="button" onClick={onOpenLanguages} className="underline underline-offset-2 hover:text-foreground" />
        ) : (
          <span />
        ),
      }}
    />
  )
  if (blocker === "container-classification") hint = t("seedBuilder.branchEditor.localizedBlockedContainer")
  if (blocker === "classification") hint = t("seedBuilder.branchEditor.localizedBlockedClassification")

  return (
    <div className="space-y-1 border-t pt-3">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <Label htmlFor={checkboxId} className="text-xs">{t("seedBuilder.branchEditor.localized.label")}</Label>
        <Switch
          id={checkboxId}
          checked={branch.localized === true}
          disabled={blocker !== null}
          onCheckedChange={handleToggle}
        />
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {showDisableWarning && (
        <p role="status" className="text-xs text-status-warning-foreground">
          {t(container
            ? "seedBuilder.branchEditor.localizedDisableWarningSubField"
            : "seedBuilder.branchEditor.localizedDisableWarning")}
        </p>
      )}
    </div>
  )
}
