// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Allowed charset for a seed slug identifier.
 * Must consist solely of lowercase ASCII letters, digits, and underscores.
 * Shared by seed validation and by the DDL generators, which write slugs into SQL as they are.
 */
export const SEED_SLUG_RE = /^[a-z0-9_]+$/
