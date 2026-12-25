// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { fireEvent, render, screen } from '@testing-library/react'
import type { EffectivePermissions } from '@beechcms/core'
import { describe, expect, it, vi } from 'vitest'
import type { DashboardBuilderActions } from './use-dashboard-builder'
import { WidgetBlock } from './widget-block'

vi.mock('@/features/shared', () => ({ useSchema: () => ({ data: undefined }) }))

describe('WidgetBlock', () => {
  it('double click opens a rename input that is opaque and stays inside the card', () => {
    render(
      <WidgetBlock
        pageId="page"
        sectionId="section"
        columnId="column"
        widget={{ id: 'widget', type: 'custom/unknown', title: 'Subscriptions', config: {} }}
        span={6}
        otherPages={[]}
        ops={{} as DashboardBuilderActions}
        permissions={{} as EffectivePermissions}
        onConfigure={vi.fn()}
        onNotice={vi.fn()}
      />,
    )

    fireEvent.doubleClick(screen.getByLabelText('Subscriptions'))

    // happy-dom has no layout: the classes that survive the merge with the base Input are the contract.
    const classes = screen.getByRole('textbox').classList
    expect([...classes]).not.toContain('dark:bg-input/30')
    expect([...classes]).not.toContain('w-full')
  })
})
