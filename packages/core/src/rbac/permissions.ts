// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * The closed atomic permission vocabulary.
 *
 * This tuple is the single source of truth for what a role may contain. It is
 * CLOSED BY DESIGN: new permissions arrive only as a developer code change plus a
 * migration widening the `role_permissions` CHECK constraint. Nothing at runtime —
 * no API, no plugin, no dashboard screen — may extend it.
 *
 * `manage_seeds` gates seed-schema mutation (`/api/seeds/*`, the dashboard Data Models
 * group). It is evaluated at the global scope only, so a seed-scoped grant confers
 * nothing. It replaces the former developer axis (`users.role = 'admin'`) as a deliberate
 * decision: whoever holds it (SuperAdmin by default) may change the schema, bounded by the
 * anti-escalation rule.
 *
 * Each non-CRUD dashboard surface owns one dedicated permission (`view_analytics` is
 * the first). Absence of the permission hides the surface; there is no default-visible
 * exception.
 *
 * `manage_layout` edits the content of every dashboard tab; it is evaluated at the global
 * scope only (a seed-scoped grant confers nothing on the dashboard).
 *
 * Media is its own surface, evaluated at the global scope only, so a seed-scoped grant
 * confers nothing. `media:read` covers browse, picker, "used by", copy URL and download;
 * `media:upload` adds files; `media:organize` handles folders, moves and display names;
 * `media:delete` deletes the actor's own uploads; `media:delete_any` deletes anyone's, on
 * its own as well. Each is independent of the others and of `content:*`.
 *
 * `manage_automations` covers every automation route, reads included, at the global scope only. An automation acts
 * without its author, so saving one also requires the author to hold what it does (see the automations slice).
 */
export const PERMISSIONS = [
  'content:read',
  'content:create',
  'content:update',
  'content:delete',
  'manage_users',
  'manage_roles',
  'view_analytics',
  'manage_layout',
  'manage_seeds',
  'media:read',
  'media:upload',
  'media:organize',
  'media:delete',
  'media:delete_any',
  'manage_automations',
] as const

/** A single atomic permission drawn from the closed vocabulary. */
export type Permission = (typeof PERMISSIONS)[number]

/**
 * The sentinel scope granting a permission across every seed, present and future.
 * Reserved for cross-cutting coordination roles (e.g. SuperAdmin).
 */
export const GLOBAL_SCOPE = '*'

/**
 * A permission perimeter: either {@link GLOBAL_SCOPE} or a `seeds.slug`.
 * Isolation is per-seed, never row-level.
 */
export type Scope = string

/** Narrows an arbitrary string to a known permission. */
export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value)
}

/**
 * Name of the system role seeded by `0000_v040_base.sql` with the full permission set.
 *
 * `roles.name` is UNIQUE, so the name is a stable handle; the id is minted by the
 * migration and differs per database, which is why nothing may hardcode it.
 */
export const SUPER_ADMIN_ROLE_NAME = 'SuperAdmin'
