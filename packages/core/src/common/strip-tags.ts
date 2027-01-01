// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Replaces each tag-like part of a text (`<` up to the next `>`) with a space, in time proportional to its
 * length. It is meant for plain-text previews and does not make the result safe to use as HTML.
 *
 * @param text - Text that may contain markup.
 * @returns The text without tags. A `<` that no `>` follows stays.
 */
export function stripTags(text: string): string {
  // Past the last `>` nothing can match, and the expression would scan to the end from every `<`.
  const end = text.lastIndexOf('>') + 1
  return text.slice(0, end).replace(/<[^>]*>/g, ' ') + text.slice(end)
}
