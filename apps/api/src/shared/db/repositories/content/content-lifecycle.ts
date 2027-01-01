// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { BeechHooks, HookActor, HookContext, Seed } from '@beechcms/core'

/** The configured hooks, and the context each of them is called with. */
export interface ContentLifecycle {
  readonly hooks?: BeechHooks
  contextFor(seed: Seed, actor?: HookActor): HookContext
}
