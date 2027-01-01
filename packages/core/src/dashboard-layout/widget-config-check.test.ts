// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import type { Seed } from '../engine/types.js'
import { PERMISSIONS } from '../rbac/permissions.js'
import type { EffectivePermissions } from '../rbac/types.js'
import { generateDefaultDashboardLayout, type DashboardLayout } from './dashboard-layout.js'
import { checkDashboardWidgets, checkWidgetConfig } from './widget-config-check.js'

const products: Seed = {
  slug: 'products',
  label: 'Product',
  displayNameAlias: 'name',
  branches: [
    { id: 'br_name', alias: 'name', label: 'Name', type: 'text' },
    { id: 'br_price', alias: 'price', label: 'Price', type: 'number' },
    { id: 'br_active', alias: 'active', label: 'Active', type: 'boolean' },
    { id: 'br_margin', alias: 'margin', label: 'Margin', type: 'number', policies: { visibility: 'hidden' } },
  ],
}

const check = (type: string, config: Record<string, unknown>) =>
  checkWidgetConfig({ id: 'w1', type, config }, [products])

const layoutWith = (...widgets: Array<{ id: string; type: string; config: Record<string, unknown> }>): DashboardLayout => ({
  version: 1,
  pages: [{ id: 'p1', slug: 'overview', label: 'Overview', sections: [{ id: 's1', columns: [{ id: 'c1', widgets }] }] }],
})

describe('checkWidgetConfig', () => {
  it('an unknown built-in type is refused with the close one suggested', () => {
    const issues = check('core/stats', {})

    expect(issues).toMatchObject([{ code: 'unknown_type', option: '', suggestion: 'core/stat' }])
  })

  it('a locked placeholder and a switched-off type with wrong options give no issue', () => {
    const issues = [...check('core/locked', { nope: 1 }), ...check('core/storage', { nope: 1 })]

    expect(issues).toEqual([])
  })

  it('an unknown option is named with the close one suggested', () => {
    const issues = check('core/data-table', { seedSlug: 'products', pagesize: 5 })

    expect(issues).toMatchObject([{ code: 'unknown_option', option: 'pagesize', suggestion: 'pageSize' }])
  })

  it('an empty content type is a missing option', () => {
    const issues = check('core/recent-content', { seedSlug: '' })

    expect(issues).toMatchObject([{ code: 'missing_option', option: 'seedSlug' }])
  })

  it('a formula without a content type is refused', () => {
    const issues = check('core/stat', { formula: { op: 'count' } })

    expect(issues).toMatchObject([{ code: 'missing_option', option: 'seedSlug' }])
  })

  it('a target without a content type is refused, and named', () => {
    const issues = check('core/stat', { statKey: 'total', target: 100 })

    expect(issues).toMatchObject([{ code: 'missing_option', option: 'seedSlug' }])
    expect(issues[0].message).toContain('target')
  })

  it.each(['core/pie-chart', 'core/percentage-bar'])('%s refuses an average as the size of a slice', (type) => {
    const issues = check(type, { seedSlug: 'products', column: 'name', formula: { op: 'avg', column: 'price' } })

    expect(issues).toMatchObject([{ code: 'invalid_value', option: 'formula.op', expected: 'one of: count, sum' }])
  })

  it('an unknown field is refused with the close one suggested', () => {
    const issues = check('core/stat', { seedSlug: 'products', formula: { op: 'sum', column: 'prize' } })

    expect(issues).toMatchObject([{ code: 'unknown_column', option: 'formula.column', suggestion: 'price' }])
    expect(issues[0].message).toBe(
      "Widget 'w1' (core/stat), option 'formula.column': 'prize' is not a field of 'products'. Did you mean 'price'?",
    )
  })

  it('a field of the wrong kind is unusable', () => {
    const issues = check('core/stat', { seedSlug: 'products', formula: { op: 'sum', column: 'name' } })

    expect(issues).toMatchObject([{ code: 'unusable_column', option: 'formula.column' }])
  })

  it('a hidden field is reported as unknown and never suggested', () => {
    const issues = check('core/stat', { seedSlug: 'products', formula: { op: 'sum', column: 'margin' } })

    expect(issues).toMatchObject([{ code: 'unknown_column' }])
    expect(issues[0].expected).not.toContain('margin')
    expect(issues[0].suggestion).not.toBe('margin')
  })

  it('a matched value that does not fit its field is refused', () => {
    const issues = check('core/stat', { seedSlug: 'products', formula: { op: 'countWhere', column: 'active', value: 'yes' } })

    expect(issues).toMatchObject([{ code: 'invalid_value', option: 'formula.value', expected: 'a boolean' }])
  })

  it('minimum on a chart is refused with the three formulas it accepts', () => {
    const issues = check('core/line-chart', { seedSlug: 'products', formula: { op: 'min', column: 'price' } })

    expect(issues).toMatchObject([{ code: 'invalid_value', option: 'formula.op', expected: 'one of: count, sum, avg' }])
  })

  it('a wrong filter names its position and the part that is wrong', () => {
    const filters = [
      { column: 'price', op: 'gt', compare: { kind: 'value', value: 1 } },
      { column: 'price', op: 'lt', compare: { kind: 'field', column: 'prize' } },
    ]

    const issues = check('core/data-table', { seedSlug: 'products', filters })

    expect(issues).toMatchObject([{ code: 'unknown_column', option: 'filters.1.compare.column' }])
  })

  it('an old operator is refused at its position', () => {
    const issues = check('core/stat', { seedSlug: 'products', filters: [{ column: 'price', op: '>' }] })

    expect(issues).toMatchObject([{ code: 'invalid_value', option: 'filters.0.op' }])
  })

  it('filters without a content type are refused', () => {
    const issues = check('core/stat', { filters: [{ column: 'price', op: 'is_empty' }] })

    expect(issues).toMatchObject([{ code: 'missing_option', option: 'seedSlug' }])
  })

  it('an eleventh filter is refused', () => {
    const filters = Array.from({ length: 11 }, () => ({ column: 'price', op: 'is_empty' }))

    const issues = check('core/data-table', { seedSlug: 'products', filters })

    expect(issues).toMatchObject([{ code: 'invalid_value', option: 'filters', expected: 'at most 10 items' }])
  })

  it('without seeds the options are checked and the fields are not', () => {
    const issues = checkWidgetConfig(
      { id: 'w1', type: 'core/data-table', config: { seedSlug: 'products', columns: ['ghost'], pageSize: 99 } },
      null,
    )

    expect(issues).toMatchObject([{ code: 'invalid_value', option: 'pageSize' }])
  })
})

describe('checkDashboardWidgets', () => {
  it('a custom widget gives no issue and is listed as unchecked', () => {
    const custom = { id: 'w1', type: '@acme/weather', config: { anything: true } }

    const result = checkDashboardWidgets(layoutWith(custom), [products])

    expect(result).toEqual({ issues: [], unchecked: [custom] })
  })

  it('reports every wrong widget at once', () => {
    const layout = layoutWith(
      { id: 'w1', type: 'core/text', config: {} },
      { id: 'w2', type: 'core/quick-draft', config: { variant: 'huge' } },
    )

    const result = checkDashboardWidgets(layout, [products])

    expect(result.issues.map((issue) => issue.widgetId)).toEqual(['w1', 'w2'])
  })

  it.each([
    ['with content types', [products]],
    ['without content types', []],
  ])('the default layout passes on a site %s', (_label, seeds: Seed[]) => {
    const permissions: EffectivePermissions = { global: new Set(PERMISSIONS), byScope: new Map() }
    const layout = generateDefaultDashboardLayout(seeds, permissions)

    const result = checkDashboardWidgets(layout, seeds)

    expect(result.issues).toEqual([])
  })
})
