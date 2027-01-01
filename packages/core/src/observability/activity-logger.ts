// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Activity Logger contract.
 *
 * Records side-effect events ("a user did X to entity Y") for the audit trail
 * displayed in the dashboard's settings activity tab and the recent activity
 * feed. The interface is intentionally framework-agnostic so it can be
 * fulfilled in production by a D1-backed implementation, in tests by an
 * in-memory implementation, and in the future by remote sinks.
 *
 * @module @beechcms/core/observability/activity-logger
 */

/**
 * What happened. `trash`, `restore` and `purge` keep a recoverable removal apart from an irreversible one, and
 * `publish` / `discard_draft` apart from an ordinary edit. `login`, `login_failed`, `logout` and `security_alert`
 * are the sign-in and abuse trail. An action never says *what* changed: `details` does (conventionally `op`).
 */
export type ActivityAction =
  | 'create' | 'update' | 'delete' | 'upload' | 'bulk_update' | 'security_alert'
  | 'trash' | 'restore' | 'purge' | 'publish' | 'discard_draft' | 'import' | 'export'
  | 'revoke' | 'accept' | 'authorize'
  | 'login' | 'login_failed' | 'logout'

/** What it happened to. */
export type EntityType =
  | 'content' | 'media' | 'seed'
  | 'user' | 'role' | 'assignment' | 'invitation'
  | 'settings' | 'session' | 'auth' | 'app'
  | 'automation' | 'layout' | 'view' | 'intent' | 'entry_template'

/**
 * The entity types of the sign-in, account and access-control trail. Their entries have a retention period of their
 * own; every other type is the routine record of work on content, media and configuration.
 */
export const SECURITY_ENTITY_TYPES = [
  'auth', 'session', 'user', 'role', 'assignment', 'invitation', 'app',
] as const satisfies readonly EntityType[]

/**
 * Identifies the human (or machine) actor that triggered the event.
 *
 * The actor MUST be assembled by the caller (typically a Hono handler that has
 * already authenticated the request). The logger never reaches into a
 * framework-specific context to discover who is acting — this avoids hidden
 * coupling and lets the same logger run inside CLI scripts and background
 * jobs.
 */
export interface ActivityActor {
  id: string
  email: string
  name?: string | null
}

export interface ActivityLogEntry {
  action: ActivityAction
  entityType: EntityType
  entityId: string
  entitySlug?: string
  details?: Record<string, unknown>
  actor: ActivityActor
}

export interface IActivityLogger {
  /**
   * Persist a single activity entry.
   *
   * Implementations decide whether to fire-and-forget (Cloudflare
   * `executionCtx.waitUntil`) or to wait inline (test environments).
   * In either case the call MUST NOT throw to the caller: logging is
   * observability, never a hard dependency of the request being served.
   * Internal errors must be swallowed and logged via `console.error` so the
   * mainline response path is never disturbed by audit-trail failures.
   */
  log(entry: ActivityLogEntry): Promise<void> | void
}
