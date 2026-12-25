// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { buildSelectQuery, defineSeed } from '@beechcms/core'
import { conditionToFilterGroup } from './filter-translation'

const seed = defineSeed({
  slug: 'pages',
  label: 'Pages',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    {
      id: 'br_02',
      alias: 'seo',
      label: 'SEO',
      type: 'group',
      fields: [{ id: 'br_03', alias: 'heading', label: 'Heading', type: 'text' }],
    },
  ],
})

describe('conditionToFilterGroup', () => {
  it('turns isempty on a group into a clause that also matches a stored empty object', () => {
    const filter = conditionToFilterGroup({ field: 'seo', op: 'isempty', value: '' }, seed)

    const { sql } = buildSelectQuery(seed, { filters: [filter] })
    expect(filter.type).toBe('repeater')
    expect(sql).toContain("seo = '{}'")
  })
})
