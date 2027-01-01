// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'

import { EntryReferencedError, RepositoryError } from './content.repository.js'

describe('EntryReferencedError', () => {
  it('is a RepositoryError carrying the relations that still point to the entry', () => {
    const references = [{ field: 'ticket.customer', total: 2, trashed: 0 }]

    const error = new EntryReferencedError('still referenced', references)

    expect(error).toBeInstanceOf(RepositoryError)
    expect(error.references).toEqual(references)
  })
})
