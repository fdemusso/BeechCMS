// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useRecordAccountLanguage } from '../hooks/use-account-language'

/** Renders nothing: mounted once for a signed-in user, it records the language of their emails. */
export function AccountLanguageRecorder() {
  useRecordAccountLanguage()
  return null
}
