// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { PrivacyService, UnconfiguredPrivacyService, type IPrivacyService } from '@beechcms/core'

/**
 * The privacy service of an environment, the same for requests and background work: the one of the
 * configured master key, else a service that refuses to protect a value or to read a sealed one.
 */
export function privacyServiceFor(env: { PRIVACY_MASTER_KEY?: string }): IPrivacyService {
  return env.PRIVACY_MASTER_KEY ? new PrivacyService(env.PRIVACY_MASTER_KEY) : new UnconfiguredPrivacyService()
}
