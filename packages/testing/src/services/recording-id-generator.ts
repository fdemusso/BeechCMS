// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SystemIdGenerator, type IIdGenerator } from '@beechcms/core'

/**
 * The production generator, remembering what it minted. For a suite that must assert WHICH id a request used.
 * The ids stay real: inventing or numbering them would hide the id-shape defects the integration tier exists for.
 */
export class RecordingIdGenerator implements IIdGenerator {
  private readonly ids: string[] = []

  /** Every id handed out so far, oldest first. */
  get minted(): readonly string[] {
    return this.ids
  }

  uuid(): string {
    const id = SystemIdGenerator.uuid()
    this.ids.push(id)
    return id
  }

  isValid(value: unknown): value is string {
    return SystemIdGenerator.isValid(value)
  }
}
