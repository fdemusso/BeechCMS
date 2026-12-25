// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

let newFieldCounter = 0

/** Mints a client-only field id (`br_new_*`), unique even within one millisecond; the server replaces it on save. */
export function newFieldId(): string {
  return `br_new_${Date.now()}_${newFieldCounter++}`
}
