// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Gravatar address for an email, or null when it cannot be computed: `crypto.subtle` exists only in
 * a secure context, so a dashboard served over plain HTTP outside localhost has none.
 */
export async function gravatarUrl(email: string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null
  const normalized = email.trim().toLowerCase()
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized))
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("")
  return `https://www.gravatar.com/avatar/${hex}?d=mp&s=40`
}
