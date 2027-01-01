// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024â€“2026 Flavio De Musso. All rights reserved.

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  isWidgetColumnUsable,
  WIDGET_SYSTEM_COLUMNS,
  type TimeWindow,
  type WidgetColumnRole,
  type WidgetFormula,
} from '@beechcms/core'

import { Button } from '@/components/ui/button'
import { IconPicker } from '@/components/ui/icon-picker'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSchema, usePermissions } from '@/features/shared'
import { widgetColumnLabel } from '../lib/widget-column-label'

// â”€â”€ Generic field wrappers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface FieldRowProps {
  readonly label: string
  /** A function receives the id the label points to, for controls whose root does not take it (`Select`). */
  readonly children: React.ReactNode | ((id: string) => React.ReactNode)
}

export function FieldRow({ label, children }: FieldRowProps) {
  const id = React.useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      {typeof children === 'function'
        ? children(id)
        : React.isValidElement(children)
          ? React.cloneElement(children, { id } as Partial<unknown>)
          : children}
    </div>
  )
}

export interface TextFieldProps {
  readonly label: string
  readonly value: string | undefined
  readonly onChange: (value: string) => void
  readonly placeholder?: string
  readonly maxLength?: number
}

export function TextField({ label, value, onChange, placeholder, maxLength }: TextFieldProps) {
  return (
    <FieldRow label={label}>
      <Input value={value ?? ''} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
    </FieldRow>
  )
}

export interface TextAreaFieldProps {
  readonly label: string
  readonly value: string | undefined
  readonly onChange: (value: string) => void
  readonly placeholder?: string
  readonly rows?: number
}

export function TextAreaField({ label, value, onChange, placeholder, rows = 4 }: TextAreaFieldProps) {
  return (
    <FieldRow label={label}>
      <textarea
        value={value ?? ''}
        placeholder={placeholder}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-0 rounded-control border border-input bg-transparent px-3 py-2 text-xs shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30"
      />
    </FieldRow>
  )
}

export interface NumberFieldProps {
  readonly label: string
  readonly value: number | undefined
  readonly onChange: (value: number | undefined) => void
  readonly placeholder?: string
  readonly min?: number
  readonly max?: number
}

export function NumberField({ label, value, onChange, placeholder, min, max }: NumberFieldProps) {
  return (
    <FieldRow label={label}>
      <Input
        type="number"
        value={value ?? ''}
        placeholder={placeholder}
        min={min}
        max={max}
        onChange={(e) => {
          const raw = e.target.value
          onChange(raw === '' ? undefined : Number(raw))
        }}
      />
    </FieldRow>
  )
}

export interface SwitchFieldProps {
  readonly label: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
}

export function SwitchField({ label, checked, onChange }: SwitchFieldProps) {
  const id = React.useId()
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

export interface IconFieldProps {
  readonly label: string
  readonly value: string | undefined
  readonly onChange: (value: string | undefined) => void
}

export function IconField({ label, value, onChange }: IconFieldProps) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1">
        {value && (
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(undefined)}>
            {t('dashboard.builder.config.noIcon')}
          </Button>
        )}
        <IconPicker
          value={value ?? ''}
          onChange={onChange}
          fallback="Hash"
          ariaLabel={t('seedBuilder.editor.selectIcon')}
          searchPlaceholder={t('seedBuilder.editor.searchIcons')}
          emptyLabel={t('seedBuilder.editor.noIconsFound')}
        />
      </div>
    </div>
  )
}

interface VariantOption {
  readonly value: string
  readonly labelKey: string
}

export interface VariantSelectProps {
  readonly label: string
  readonly value: string | undefined
  readonly options: readonly VariantOption[]
  readonly onChange: (value: string) => void
}

export function VariantSelect({ label, value, options, onChange }: VariantSelectProps) {
  const { t } = useTranslation()
  return (
    <FieldRow label={label}>
      {(id) => (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {t(opt.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FieldRow>
  )
}

// â”€â”€ SeedSelect â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface SeedSelectProps {
  readonly value: string | undefined
  readonly onChange: (slug: string) => void
  readonly label?: string
}

export function SeedSelect({ value, onChange, label }: SeedSelectProps) {
  const { t } = useTranslation()
  const { data: seeds } = useSchema()
  const { can } = usePermissions()
  const readableSeeds = (seeds ?? []).filter((seed) => can('content:read', seed.slug))

  return (
    <FieldRow label={label ?? t('dashboard.builder.config.seed.label')}>
      {(id) => (
        <Select value={value || undefined} onValueChange={onChange}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder={t('dashboard.builder.config.seed.placeholder')} />
          </SelectTrigger>
          <SelectContent>
            {readableSeeds.map((seed) => (
              <SelectItem key={seed.slug} value={seed.slug}>
                {seed.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FieldRow>
  )
}

// â”€â”€ BranchAliasSelect â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface BranchAliasSelectProps {
  readonly seedSlug: string | undefined
  readonly value: string | undefined
  readonly onChange: (alias: string) => void
  readonly label?: string
  /** Offers only the fields a widget can use this way. */
  readonly role?: WidgetColumnRole
  readonly placeholder?: string
}

export function BranchAliasSelect({
  seedSlug,
  value,
  onChange,
  label,
  role,
  placeholder,
}: BranchAliasSelectProps) {
  const { t } = useTranslation()
  const { data: seeds } = useSchema()

  const seed = (seeds ?? []).find((s) => s.slug === seedSlug)
  const fields = (seed?.branches ?? []).map((branch) => branch.alias)
  // Only the pickers that order or group by time or rank offer the system columns.
  const offered = seed && (role === 'date' || role === 'sort') ? [...new Set([...fields, ...WIDGET_SYSTEM_COLUMNS])] : fields
  const aliases = seed && role ? offered.filter((alias) => isWidgetColumnUsable(seed, alias, role)) : offered

  return (
    <FieldRow label={label ?? t('dashboard.builder.config.column')}>
      {(id) => (
        <Select value={value || undefined} onValueChange={onChange} disabled={!seedSlug}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder={placeholder ?? t('dashboard.builder.config.columnPlaceholder')} />
          </SelectTrigger>
          <SelectContent>
            {aliases.map((alias) => (
              <SelectItem key={alias} value={alias}>
                {widgetColumnLabel(seed!, alias, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FieldRow>
  )
}

export interface WindowSelectProps {
  readonly value: TimeWindow | undefined
  readonly onChange: (value: TimeWindow) => void
  readonly label?: string
}

export function WindowSelect({ value, onChange, label }: WindowSelectProps) {
  const { t } = useTranslation()
  return (
    <FieldRow label={label ?? t('dashboard.builder.config.window')}>
      {(id) => (
        <Select value={value ?? 'all'} onValueChange={(v) => onChange(v as TimeWindow)}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="week">{t('dashboard.builder.config.windowWeek')}</SelectItem>
            <SelectItem value="month">{t('dashboard.builder.config.windowMonth')}</SelectItem>
            <SelectItem value="year">{t('dashboard.builder.config.windowYear')}</SelectItem>
            <SelectItem value="all">{t('dashboard.builder.config.windowAll')}</SelectItem>
          </SelectContent>
        </Select>
      )}
    </FieldRow>
  )
}

// â”€â”€ FormulaEditor â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

type FormulaOp = WidgetFormula['op']

const FORMULA_OPS: readonly FormulaOp[] = ['count', 'sum', 'avg', 'min', 'max', 'countWhere', 'percentageOf']

const BOOLEAN_OPTIONS = [
  { value: 'true', labelKey: 'dashboard.builder.config.variants.true' },
  { value: 'false', labelKey: 'dashboard.builder.config.variants.false' },
]

export interface FormulaEditorProps {
  readonly seedSlug: string | undefined
  readonly value: WidgetFormula | undefined
  readonly onChange: (formula: WidgetFormula | undefined) => void
  readonly label?: string
  /** The calculations this widget supports. */
  readonly ops?: readonly FormulaOp[]
}

export function FormulaEditor({ seedSlug, value, onChange, label, ops = FORMULA_OPS }: FormulaEditorProps) {
  const { t } = useTranslation()
  const { data: seeds } = useSchema()
  const op = value?.op ?? 'count'

  const column = value && 'column' in value ? value.column : undefined
  const matchValue = value && 'value' in value ? value.value : undefined
  const fieldType = (alias: string | undefined) =>
    (seeds ?? []).find((seed) => seed.slug === seedSlug)?.branches.find((branch) => branch.alias === alias)?.type

  /** A cleared value is left out of the config, so the check reports it as missing. */
  function setMatch(nextColumn: string, nextValue: string | number | boolean | null | undefined) {
    onChange({ op: 'countWhere', column: nextColumn, value: nextValue } as WidgetFormula)
  }

  function setOp(nextOp: FormulaOp) {
    switch (nextOp) {
      case 'count':
        onChange({ op: 'count' })
        break
      case 'sum':
      case 'avg':
      case 'min':
      case 'max':
        onChange({ op: nextOp, column: '' })
        break
      case 'countWhere':
        onChange({ op: 'countWhere', column: '', value: '' })
        break
      case 'percentageOf':
        onChange({ op: 'percentageOf', numeratorColumn: '', denominatorColumn: '' })
        break
    }
  }

  return (
    <div className="space-y-2">
      <FieldRow label={label ?? t('dashboard.builder.config.formula')}>
        {(id) => (
          <Select value={op} onValueChange={(v) => setOp(v as FormulaOp)}>
            <SelectTrigger id={id} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ops.map((opOption) => (
                <SelectItem key={opOption} value={opOption}>
                  {t(`dashboard.builder.config.formulaOps.${opOption}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FieldRow>

      {(op === 'sum' || op === 'avg' || op === 'min' || op === 'max') && (
        <BranchAliasSelect
          seedSlug={seedSlug}
          value={column}
          onChange={(alias) => onChange({ op, column: alias })}
          role="number"
          label={t('dashboard.builder.config.column')}
        />
      )}

      {op === 'countWhere' && (
        <>
          <BranchAliasSelect
            seedSlug={seedSlug}
            value={column}
            // A value typed for one kind of field does not fit another.
            onChange={(alias) => setMatch(alias, fieldType(alias) === fieldType(column) ? matchValue : '')}
            role="match"
            label={t('dashboard.builder.config.column')}
          />
          {fieldType(column) === 'boolean' ? (
            <VariantSelect
              label={t('dashboard.builder.config.matchValue')}
              value={typeof matchValue === 'boolean' ? String(matchValue) : ''}
              options={BOOLEAN_OPTIONS}
              onChange={(next) => setMatch(column ?? '', next === 'true')}
            />
          ) : (
            <TextField
              label={t('dashboard.builder.config.matchValue')}
              value={String(matchValue ?? '')}
              onChange={(text) => setMatch(column ?? '', text || undefined)}
            />
          )}
        </>
      )}

      {op === 'percentageOf' && (
        <>
          <BranchAliasSelect
            seedSlug={seedSlug}
            value={value && 'numeratorColumn' in value ? value.numeratorColumn : undefined}
            onChange={(alias) =>
              onChange({
                op: 'percentageOf',
                numeratorColumn: alias,
                denominatorColumn: value && 'denominatorColumn' in value ? value.denominatorColumn : '',
              })
            }
            role="number"
            label={t('dashboard.builder.config.numerator')}
          />
          <BranchAliasSelect
            seedSlug={seedSlug}
            value={value && 'denominatorColumn' in value ? value.denominatorColumn : undefined}
            onChange={(alias) =>
              onChange({
                op: 'percentageOf',
                numeratorColumn: value && 'numeratorColumn' in value ? value.numeratorColumn : '',
                denominatorColumn: alias,
              })
            }
            role="number"
            label={t('dashboard.builder.config.denominator')}
          />
        </>
      )}
    </div>
  )
}
