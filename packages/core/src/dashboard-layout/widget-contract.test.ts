// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import { checkWidgetConfig } from './widget-config-check.js'
import { CORE_WIDGET_CONTRACTS, widgetCatalog } from './widget-contract.js'

describe('CORE_WIDGET_CONTRACTS', () => {
  it('every example passes its own check', () => {
    const issues = Object.entries(CORE_WIDGET_CONTRACTS).flatMap(([type, { example }]) =>
      checkWidgetConfig({ id: type, type, config: example }, null),
    )

    expect(issues).toEqual([])
  })
})

describe('widgetCatalog', () => {
  it('leaves out the six switched-off types', () => {
    const types: string[] = widgetCatalog().map((entry) => entry.type)

    expect(types).toHaveLength(15)
    for (const off of ['activity-feed', 'ai-insights', 'media-gallery', 'system-health', 'site-status', 'storage']) {
      expect(types).not.toContain(`core/${off}`)
    }
  })

  it('describes every option it offers', () => {
    const undescribed = widgetCatalog().flatMap(({ type, options }) => {
      const properties = (options as { properties?: Record<string, { description?: string }> }).properties ?? {}
      return Object.entries(properties)
        .filter(([, property]) => !property.description)
        .map(([name]) => `${type}.${name}`)
    })

    expect(undescribed).toEqual([])
  })

  it('survives a JSON round trip unchanged', () => {
    const catalog = widgetCatalog()

    const result: unknown = JSON.parse(JSON.stringify(catalog))

    expect(result).toEqual(catalog)
  })
})
