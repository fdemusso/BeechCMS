// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * The entries of `errors` that sit under `prefix`, re-keyed relative to it:
 * `cover.alt` under `cover` → `alt`; `gallery[0].image` under `gallery` → `[0].image`;
 * `[0].image` under `[0]` → `image`. Every other key is dropped, including the key equal to `prefix`
 * (the field's own error, which the Entry Editor already shows).
 */
export function errorsUnder(
  errors: Readonly<Record<string, string>> | undefined,
  prefix: string,
): Record<string, string> {
  const scoped: Record<string, string> = {}
  if (!errors) return scoped
  for (const [path, message] of Object.entries(errors)) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    if (rest.startsWith(".")) scoped[rest.slice(1)] = message
    else if (rest.startsWith("[")) scoped[rest] = message
  }
  return scoped
}
