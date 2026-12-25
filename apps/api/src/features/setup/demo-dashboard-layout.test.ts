// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { checkDashboardWidgets, dashboardLayoutSchema } from '@beechcms/core'
import { DEMO_SEED_DEFINITIONS } from '../../shared/db/fixtures/demo-seeds'
import { DEMO_DASHBOARD_LAYOUT } from './demo-dashboard-layout'

describe('DEMO_DASHBOARD_LAYOUT', () => {
  it('passes the save validation with the demo seeds', () => {
    const shape = dashboardLayoutSchema.safeParse(DEMO_DASHBOARD_LAYOUT)
    const result = checkDashboardWidgets(DEMO_DASHBOARD_LAYOUT, DEMO_SEED_DEFINITIONS)

    expect(shape.success).toBe(true)
    expect(result).toEqual({ issues: [], unchecked: [] })
  })
})
