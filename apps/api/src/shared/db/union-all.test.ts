// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { unionAll } from './union-all'

describe('unionAll', () => {
  it('leaves five SELECTs in one statement', () => {
    const sql = unionAll(['A', 'B', 'C', 'D', 'E'])

    expect(sql).toBe('A UNION ALL B UNION ALL C UNION ALL D UNION ALL E')
  })

  it('groups the sixth SELECT so that no statement joins more than five', () => {
    const sql = unionAll(['A', 'B', 'C', 'D', 'E', 'F'])

    expect(sql).toBe('SELECT * FROM (A UNION ALL B UNION ALL C UNION ALL D UNION ALL E) UNION ALL SELECT * FROM (F)')
  })
})
