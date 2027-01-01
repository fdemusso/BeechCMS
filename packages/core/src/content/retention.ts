// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../engine/types.js'

/** Global Trash retention when the setting was never configured (feature brief §2). */
export const DEFAULT_TRASH_RETENTION_DAYS = 14

/** Upper bound for any retention value: ~100 years. Keeps `days * 86400` far inside safe-integer range. */
export const MAX_RETENTION_DAYS = 36500

/**
 * Shortest period the activity log can be trimmed to. The dashboard counts what was created in the last 30 days
 * from these entries, so a shorter period would report wrong figures.
 */
export const MIN_ACTIVITY_RETENTION_DAYS = 30

/** True for `0` (keep forever) or an integer in [MIN_ACTIVITY_RETENTION_DAYS, MAX_RETENTION_DAYS]. */
export function isValidActivityRetentionDays(value: unknown): value is number {
  return isValidRetentionDays(value) && (value === 0 || value >= MIN_ACTIVITY_RETENTION_DAYS)
}

/** True for an integer in [0, MAX_RETENTION_DAYS]. `0` means "never purge". Rejects NaN, floats, strings, null. */
export function isValidRetentionDays(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= MAX_RETENTION_DAYS
}

/**
 * Effective retention for one seed: the seed's own `retentionDays` when it is a number (including 0),
 * otherwise `globalRetentionDays`. `0` = never purge. Pure; never throws.
 */
export function resolveRetentionDays(seed: Pick<Seed, 'retentionDays'>, globalRetentionDays: number): number {
  return typeof seed.retentionDays === 'number' ? seed.retentionDays : globalRetentionDays
}
