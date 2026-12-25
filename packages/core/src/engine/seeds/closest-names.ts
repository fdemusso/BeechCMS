// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution)
    }
    previous = current
  }
  return previous[b.length]
}

/** Whether one name contains the other, ignoring case. An empty name is related to nothing. */
export function areRelatedNames(a: string, b: string): boolean {
  const left = a.toLowerCase()
  const right = b.toLowerCase()
  return left.length > 0 && right.length > 0 && (left.includes(right) || right.includes(left))
}

/**
 * The candidates nearest to `name`, best first. Names that contain, or are contained in, the input
 * rank ahead of the rest, which are ordered by edit distance. Case-insensitive.
 */
export function closestNames<T extends string>(name: string, candidates: readonly T[], limit = 3): T[] {
  const needle = name.toLowerCase()
  const scored = candidates.map((candidate) => ({
    candidate,
    rank: areRelatedNames(needle, candidate) ? 0 : 1,
    distance: editDistance(needle, candidate.toLowerCase()),
  }))
  scored.sort((a, b) => a.rank - b.rank || a.distance - b.distance)
  return scored.slice(0, limit).map((entry) => entry.candidate)
}

/** The candidate close enough to `name` to be worth proposing as a correction, if any. */
export function suggestName(name: string, candidates: readonly string[]): string | undefined {
  const [best] = closestNames(name, candidates, 1)
  if (best === undefined) return undefined
  const maxDistance = Math.max(2, Math.floor(name.length / 3))
  const near = editDistance(name.toLowerCase(), best.toLowerCase()) <= maxDistance
  return near || areRelatedNames(name, best) ? best : undefined
}
