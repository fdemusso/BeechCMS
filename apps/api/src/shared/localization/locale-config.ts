// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { carriesLocalizedContent, resolveLocaleConfig } from '@beechcms/core'
import type { ISiteSettingsRepository, LocaleConfig, Seed } from '@beechcms/core'

/**
 * Loads the project's LocaleConfig for a write on `seed`, or `undefined` when the seed has neither a localized
 * branch nor a localized sub-field — the only cases where the config changes validation — so other seeds pay
 * no D1 read.
 * Deliberately uncached: an isolate cache invalidated on settings PUT would stay stale in every other
 * isolate, and writes can afford one small read.
 */
export async function loadLocaleConfig(
  repository: Pick<ISiteSettingsRepository, 'getAll'>,
  seed: Pick<Seed, 'branches'>,
): Promise<LocaleConfig | undefined> {
  if (!seed.branches.some(carriesLocalizedContent)) return undefined
  return resolveLocaleConfig(await repository.getAll())
}
