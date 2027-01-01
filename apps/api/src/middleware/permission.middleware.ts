// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { Context, MiddlewareHandler, Next } from 'hono'
import { GLOBAL_SCOPE, hasPermission, hasPermissionAnywhere, type Permission } from '@beechcms/core'
import { resolveEffectivePermissions } from '../shared/rbac/effective-permissions'
import type { AppEnv, Env, Variables } from '../types'

/** Frozen error-code map for this gate, per the `auth/constants.ts` convention. */
const PERMISSION_ERRORS = {
  FORBIDDEN: 'forbidden',
  ACCOUNT_DISABLED: 'account_disabled',
  ROUTE_NOT_REGISTERED: 'route_not_registered',
} as const

/**
 * How a route's scope is derived.
 * - `'global'`   — the route is not seed-scoped; it is checked at `GLOBAL_SCOPE`.
 * - `'capture1'` — capture group 1 of `pattern` is the `seeds.slug` to check against.
 */
type ScopeSource = 'global' | 'capture1'

/**
 * What a route demands.
 * - `{ permission, scope }`     — a real RBAC check.
 * - `{ permissions }` (any-scope) — a COARSE gate for administration endpoints whose
 *                                 scope is not in the URL: the caller must hold at
 *                                 least one listed permission on at least one scope.
 *                                 The slice behind it MUST still make the exact
 *                                 per-scope decision (`hasPermission` / `canGrant`).
 * - `{ permissions }` (any-global) — like any-scope, but the permission must be held at `GLOBAL_SCOPE`.
 * - `'authenticated'`           — any active account; self-service and dashboard chrome.
 */
export type RouteRequirement =
  | { kind: 'permission'; permission: Permission; scope: ScopeSource }
  | { kind: 'permission-any-scope'; permissions: readonly Permission[] }
  | { kind: 'permission-any-global'; permissions: readonly Permission[] }
  | { kind: 'authenticated' }

interface ProtectedRoute {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  /** Tested against `c.req.path`, which includes the `/api` prefix. */
  pattern: RegExp
  requirement: RouteRequirement
}

const perm = (permission: Permission, scope: ScopeSource): RouteRequirement =>
  ({ kind: 'permission', permission, scope })
const anyScope = (...permissions: Permission[]): RouteRequirement =>
  ({ kind: 'permission-any-scope', permissions })
const anyGlobal = (...permissions: Permission[]): RouteRequirement =>
  ({ kind: 'permission-any-global', permissions })
const AUTHED: RouteRequirement = { kind: 'authenticated' }

/**
 * Closed allowlist of every route mounted under `apiProtected`.
 *
 * ORDER IS SIGNIFICANT — first match wins. Literal `/api/content/...` prefixes
 * (`notifications`, `drafts`, `stats`) MUST precede the `/api/content/:slug`
 * patterns, because `:slug` would otherwise swallow them.
 *
 * Enforcement is fail-closed: any `/api/*` path not listed here is refused for every
 * caller. Adding a route without adding a row breaks that route loudly in the
 * completeness test, which is the intended failure mode.
 */
const PROTECTED_ROUTES: readonly ProtectedRoute[] = [
  // --- settings: self-service first, then the site-wide ones -------------------
  { method: 'GET',    pattern: /^\/api\/settings\/me$/,                    requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/profile$/,               requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/email-change$/,          requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/email-change$/,          requirement: AUTHED },
  { method: 'DELETE', pattern: /^\/api\/settings\/email-change$/,          requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/email-change\/confirm$/, requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/password$/,              requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/reauth$/,                requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/mfa$/,                   requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/mfa\/enrolment$/,        requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/mfa\/enrolment\/confirm$/, requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/settings\/mfa\/disable$/,          requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/avatar$/,                requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/language$/,              requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/sessions$/,              requirement: AUTHED },
  { method: 'DELETE', pattern: /^\/api\/settings\/sessions\/[^/]+$/,       requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/notifications$/,         requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/notifications$/,         requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/ui-preferences$/,        requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/ui-preferences$/,        requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/activity$/,              requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/settings\/storage$/,               requirement: perm('view_analytics', 'global') },
  { method: 'GET',    pattern: /^\/api\/settings\/?$/,                     requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/settings\/?$/,                     requirement: perm('manage_users', 'global') },

  // --- schema: read is dashboard chrome; seed form layout writes are schema authoring, so manage_seeds at the global scope ---
  { method: 'GET',    pattern: /^\/api\/schema\/?$/,                       requirement: AUTHED },
  { method: 'PUT',    pattern: /^\/api\/schema\/[^/]+\/layout$/,           requirement: perm('manage_seeds', 'global') },
  { method: 'DELETE', pattern: /^\/api\/schema\/[^/]+\/layout$/,           requirement: perm('manage_seeds', 'global') },

  // --- seeds: schema mutation, manage_seeds at the global scope only ---
  { method: 'GET',    pattern: /^\/api\/seeds(\/.*)?$/,                    requirement: perm('manage_seeds', 'global') },
  { method: 'POST',   pattern: /^\/api\/seeds(\/.*)?$/,                    requirement: perm('manage_seeds', 'global') },
  { method: 'PUT',    pattern: /^\/api\/seeds(\/.*)?$/,                    requirement: perm('manage_seeds', 'global') },
  { method: 'PATCH',  pattern: /^\/api\/seeds(\/.*)?$/,                    requirement: perm('manage_seeds', 'global') },
  { method: 'DELETE', pattern: /^\/api\/seeds(\/.*)?$/,                    requirement: perm('manage_seeds', 'global') },

  // --- dashboard layout --------------------------------------------------------
  // The handler's projection is the authorization decision for the read: tabs outside the
  // caller's role audience and widgets on seeds they cannot read never leave the server.
  { method: 'GET',    pattern: /^\/api\/dashboard-layout\/?$/,             requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/dashboard-layout\/roles$/,         requirement: perm('manage_roles', 'global') },
  { method: 'GET',    pattern: /^\/api\/dashboard-layout\/widgets$/,       requirement: anyGlobal('manage_layout', 'manage_roles') },
  // Same bar as the handler: `manage_layout` or `manage_roles` at the GLOBAL scope. The handler still
  // refuses structural changes to callers without `manage_roles@*`.
  { method: 'PUT',    pattern: /^\/api\/dashboard-layout\/?$/,             requirement: anyGlobal('manage_layout', 'manage_roles') },
  { method: 'DELETE', pattern: /^\/api\/dashboard-layout\/?$/,             requirement: perm('manage_roles', 'global') },

  // --- /api/content literal prefixes — MUST precede the :slug patterns ---------
  { method: 'GET',    pattern: /^\/api\/content\/notifications$/,          requirement: AUTHED },
  { method: 'PATCH',  pattern: /^\/api\/content\/notifications\/[^/]+\/(read|unread)$/, requirement: AUTHED },
  // Notifications are a shared admin inbox: destructive / bulk mutations need the same bar as site settings.
  { method: 'DELETE', pattern: /^\/api\/content\/notifications\/[^/]+$/,   requirement: perm('manage_users', 'global') },
  { method: 'POST',   pattern: /^\/api\/content\/notifications\/mark-all-read$/, requirement: perm('manage_users', 'global') },
  // The handler's scope projection is the authorization decision for this route and is
  // strictly narrower than a global `content:read` gate — a caller with no readable seed
  // receives an empty list, a seed-scoped caller receives their own subset.
  { method: 'GET',    pattern: /^\/api\/content\/drafts$/,                 requirement: AUTHED },
  // The handler's scope projection is the authorization decision for these three routes:
  // counts and the activity feed cover only seeds the caller may read (brief: stats leak).
  { method: 'GET',    pattern: /^\/api\/content\/stats\/total$/,           requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/content\/stats\/breakdown$/,       requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/content\/stats\/recent-activity$/, requirement: AUTHED },
  // Exposes seed slugs and system state: administration only.
  { method: 'GET',    pattern: /^\/api\/content\/stats\/setup-checklist$/, requirement: perm('manage_users', 'global') },
  // Infrastructure, not seed data.
  { method: 'GET',    pattern: /^\/api\/content\/stats\/health$/,          requirement: perm('view_analytics', 'global') },
  { method: 'GET',    pattern: /^\/api\/content\/stats\/cloudflare$/,      requirement: perm('view_analytics', 'global') },
  { method: 'POST',   pattern: /^\/api\/content\/stats\/storage\/sync$/,   requirement: perm('view_analytics', 'global') },
  // Coarse gate only. The exact decision — creator OR holder of content:create on the job's
  // TARGET seed — is made in the handler, because that scope is not in the URL. Same shape as
  // the /api/content/drafts row above.
  { method: 'GET',    pattern: /^\/api\/content\/import-jobs\/[^/]+$/,     requirement: AUTHED },

  // --- /api/content per-seed: capture group 1 IS the scope ---------------------
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/views$/,          requirement: perm('content:read',   'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/views$/,          requirement: perm('content:update', 'capture1') },
  { method: 'PUT',    pattern: /^\/api\/content\/([^/]+)\/views\/order$/,   requirement: perm('content:update', 'capture1') },
  { method: 'PATCH',  pattern: /^\/api\/content\/([^/]+)\/views\/[^/]+$/,   requirement: perm('content:update', 'capture1') },
  { method: 'DELETE', pattern: /^\/api\/content\/([^/]+)\/views\/[^/]+$/,   requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/entry-templates$/,        requirement: perm('content:read',   'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/entry-templates$/,        requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+$/, requirement: perm('content:update', 'capture1') },
  { method: 'PATCH',  pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+$/, requirement: perm('content:update', 'capture1') },
  { method: 'DELETE', pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+$/, requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+\/prefill$/, requirement: perm('content:create', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/entry-templates\/[^/]+\/entries$/, requirement: perm('content:create', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/facets$/,        requirement: perm('content:read',   'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/export$/,        requirement: perm('content:read',   'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/import$/,        requirement: perm('content:create', 'capture1') },
  { method: 'PATCH',  pattern: /^\/api\/content\/([^/]+)\/bulk$/,          requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/trash$/,                 requirement: perm('content:read',   'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/trash\/bulk-restore$/,   requirement: perm('content:update', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/trash\/bulk-purge$/,     requirement: perm('content:delete', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/trash\/reconcile$/,      requirement: perm('content:delete', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/[^/]+\/restore$/,        requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/by-slug\/[^/]+$/, requirement: perm('content:read',  'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/[^/]+\/backrefs$/, requirement: perm('content:read', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/[^/]+\/draft$/,  requirement: perm('content:read',   'capture1') },
  { method: 'PUT',    pattern: /^\/api\/content\/([^/]+)\/[^/]+\/draft$/,  requirement: perm('content:update', 'capture1') },
  { method: 'DELETE', pattern: /^\/api\/content\/([^/]+)\/[^/]+\/draft$/,  requirement: perm('content:update', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/[^/]+\/draft\/publish$/, requirement: perm('content:update', 'capture1') },
  { method: 'PATCH',  pattern: /^\/api\/content\/([^/]+)\/[^/]+\/kanban-move$/, requirement: perm('content:update', 'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)\/[^/]+\/rotate-field$/, requirement: perm('content:update', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)\/[^/]+$/,         requirement: perm('content:read',   'capture1') },
  { method: 'PUT',    pattern: /^\/api\/content\/([^/]+)\/[^/]+$/,         requirement: perm('content:update', 'capture1') },
  { method: 'DELETE', pattern: /^\/api\/content\/([^/]+)\/[^/]+$/,         requirement: perm('content:delete', 'capture1') },
  { method: 'GET',    pattern: /^\/api\/content\/([^/]+)$/,                requirement: perm('content:read',   'capture1') },
  { method: 'POST',   pattern: /^\/api\/content\/([^/]+)$/,                requirement: perm('content:create', 'capture1') },

  // --- widgets: last path segment is the seed ---------------------------------
  { method: 'GET',    pattern: /^\/api\/widget\/(?:aggregate|growth|leaderboard|list|timeseries|distribution)\/([^/]+)$/, requirement: perm('content:read', 'capture1') },

  // --- automations, search: global scope ------------------------------
  { method: 'GET',    pattern: /^\/api\/automations(\/.*)?$/,              requirement: perm('manage_automations', 'global') },
  { method: 'POST',   pattern: /^\/api\/automations\/?$/,                  requirement: perm('manage_automations', 'global') },
  { method: 'PUT',    pattern: /^\/api\/automations\/[^/]+$/,              requirement: perm('manage_automations', 'global') },
  { method: 'PATCH',  pattern: /^\/api\/automations\/[^/]+\/toggle$/,      requirement: perm('manage_automations', 'global') },
  { method: 'DELETE', pattern: /^\/api\/automations\/[^/]+$/,              requirement: perm('manage_automations', 'global') },
  // The handler's scope projection is the authorization decision for this route and is
  // strictly narrower than a global `content:read` gate — a caller with no readable seed
  // receives an empty list, a seed-scoped caller receives their own subset.
  { method: 'GET',    pattern: /^\/api\/search\/?$/,                       requirement: AUTHED },
  // --- media: global scope only
  { method: 'POST',   pattern: /^\/api\/upload(\/(presign|confirm))?$/,    requirement: perm('media:upload', 'global') },
  { method: 'GET',    pattern: /^\/api\/upload\/download-url\/.+$/,        requirement: perm('media:read',   'global') },
  { method: 'DELETE', pattern: /^\/api\/upload\/.+$/,                      requirement: anyGlobal('media:delete', 'media:delete_any') },
  // --- media library: global scope only. `files/move`, `files/lookup` and `files/delete` are POST-only, so they never meet PATCH `files/:key`.
  { method: 'GET',    pattern: /^\/api\/media-library\/files$/,              requirement: perm('media:read',     'global') },
  { method: 'POST',   pattern: /^\/api\/media-library\/files\/move$/,        requirement: perm('media:organize', 'global') },
  { method: 'POST',   pattern: /^\/api\/media-library\/files\/lookup$/,      requirement: perm('media:read',     'global') },
  { method: 'PATCH',  pattern: /^\/api\/media-library\/files\/[^/]+$/,       requirement: perm('media:organize', 'global') },
  { method: 'GET',    pattern: /^\/api\/media-library\/files\/[^/]+\/usage$/, requirement: perm('media:read', 'global') },
  // Owner, or a holder of media:delete_any at the global scope; the deletion path makes that decision.
  { method: 'POST',   pattern: /^\/api\/media-library\/files\/delete$/,      requirement: anyGlobal('media:delete', 'media:delete_any') },
  { method: 'GET',    pattern: /^\/api\/media-library\/folders$/,            requirement: perm('media:read',     'global') },
  { method: 'POST',   pattern: /^\/api\/media-library\/folders$/,            requirement: perm('media:organize', 'global') },
  { method: 'PATCH',  pattern: /^\/api\/media-library\/folders\/[^/]+$/,     requirement: perm('media:organize', 'global') },
  { method: 'DELETE', pattern: /^\/api\/media-library\/folders\/[^/]+$/,     requirement: perm('media:organize', 'global') },

  // --- RBAC administration: coarse gate here, exact scope decided inside the slice ---
  { method: 'GET',    pattern: /^\/api\/rbac\/users$/,                     requirement: anyScope('manage_users') },
  { method: 'POST',   pattern: /^\/api\/rbac\/users$/,                     requirement: anyScope('manage_users') },
  { method: 'GET',    pattern: /^\/api\/rbac\/users\/[^/]+\/assignments$/, requirement: anyScope('manage_users') },
  { method: 'PATCH',  pattern: /^\/api\/rbac\/users\/[^/]+\/active$/,      requirement: anyScope('manage_users') },
  { method: 'GET',    pattern: /^\/api\/rbac\/users\/[^/]+$/,              requirement: anyScope('manage_users') },
  { method: 'GET',    pattern: /^\/api\/rbac\/roles$/,                     requirement: anyScope('manage_users', 'manage_roles') },
  { method: 'POST',   pattern: /^\/api\/rbac\/roles$/,                     requirement: anyScope('manage_roles') },
  { method: 'PUT',    pattern: /^\/api\/rbac\/roles\/[^/]+$/,              requirement: anyScope('manage_roles') },
  { method: 'DELETE', pattern: /^\/api\/rbac\/roles\/[^/]+$/,              requirement: anyScope('manage_roles') },
  { method: 'POST',   pattern: /^\/api\/rbac\/assignments$/,               requirement: anyScope('manage_users') },
  { method: 'DELETE', pattern: /^\/api\/rbac\/assignments\/[^/]+$/,        requirement: anyScope('manage_users') },
  { method: 'GET',    pattern: /^\/api\/rbac\/invitations$/,                         requirement: anyScope('manage_users') },
  { method: 'POST',   pattern: /^\/api\/rbac\/invitations$/,                         requirement: anyScope('manage_users') },
  { method: 'POST',   pattern: /^\/api\/rbac\/invitations\/[^/]+\/regenerate$/,      requirement: anyScope('manage_users') },
  { method: 'DELETE', pattern: /^\/api\/rbac\/invitations\/[^/]+$/,                  requirement: anyScope('manage_users') },

  // --- agent intents: own intents only, checked in the handler
  { method: 'GET',    pattern: /^\/api\/agent\/session$/,                   requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/agent\/intents$/,                    requirement: AUTHED },
  { method: 'GET',    pattern: /^\/api\/agent\/intents\/[^/]+$/,             requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/agent\/intents\/[^/]+\/approve$/,    requirement: AUTHED },
  { method: 'POST',   pattern: /^\/api\/agent\/intents\/[^/]+\/reject$/,     requirement: AUTHED },
]

/** Resolves the rule for a request, plus the scope its pattern captured. */
export function resolveRouteRule(
  method: string,
  path: string,
): { requirement: RouteRequirement; scope: string } | null {
  for (const route of PROTECTED_ROUTES) {
    if (route.method !== method) continue
    const match = route.pattern.exec(path)
    if (!match) continue
    const scope =
      route.requirement.kind === 'permission' && route.requirement.scope === 'capture1'
        ? match[1] ?? GLOBAL_SCOPE
        : GLOBAL_SCOPE
    return { requirement: route.requirement, scope }
  }
  return null
}

function forbidden(code: string, detail: string): Response {
  return new Response(JSON.stringify({ error: code, error_description: detail }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  })
}

/**
 * Resolves the active account behind `jwtPayload`, or the 403 to return instead.
 *
 * Single source of truth for the "is this JWT holder still active" check, shared by
 * {@link permissionMiddleware} and {@link requireActiveAccount} so both refuse a
 * deactivated account with the exact same `account_disabled` shape.
 */
async function resolveActiveAccount(
  c: Context<{ Bindings: Env; Variables: Variables }>,
): Promise<{ ok: true; userId: string } | { ok: false; response: Response }> {
  const userId = c.get('jwtPayload')?.sub
  if (!userId) {
    return { ok: false, response: forbidden(PERMISSION_ERRORS.FORBIDDEN, 'No authenticated subject on this request.') }
  }

  const user = await c.get('userRepository').findById(userId)
  if (!user || !user.isActive) {
    return { ok: false, response: forbidden(PERMISSION_ERRORS.ACCOUNT_DISABLED, 'This account is deactivated.') }
  }

  return { ok: true, userId }
}

/**
 * Refuses a deactivated account with 403 `account_disabled`, same as {@link permissionMiddleware}.
 *
 * For JWT-only routes that never reach `permissionMiddleware` — their action isn't
 * representable as an RBAC permission (e.g. the OAuth authorize/consent flow, gated
 * solely on "an active account owns this JWT") — but must still honor the same
 * instant-revocation guarantee despite a still-valid 15-minute JWT.
 *
 * Registered AFTER `authMiddleware` (it needs `jwtPayload`).
 */
export function requireActiveAccount() {
  return async (c: Context<{ Bindings: Env; Variables: Variables }>, next: Next): Promise<Response | void> => {
    const active = await resolveActiveAccount(c)
    if (!active.ok) return active.response
    await next()
  }
}

/**
 * A second per-seed permission for a route whose PROTECTED_ROUTES row can name only one. The scope is the
 * `:slug` route param; the refusal is this gate's own 403 `forbidden`, so a caller cannot tell which check failed.
 * Registered in a slice router after `requireSeed`.
 */
export function requireSeedPermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const scope = c.req.param('slug') ?? GLOBAL_SCOPE
    if (!hasPermission(await resolveEffectivePermissions(c), permission, scope)) {
      return forbidden(PERMISSION_ERRORS.FORBIDDEN, `This endpoint requires '${permission}' on scope '${scope}'.`)
    }
    await next()
  }
}

/**
 * The single authorization gate for every request under `apiProtected`.
 *
 * Registered AFTER `authMiddleware` (it needs `jwtPayload`) and AFTER
 * `oauthScopeMiddleware` (an OAuth token must clear its scope allowlist before its
 * owner's permissions are even consulted). Both gates apply; neither replaces the other.
 *
 * Order of refusal, all 403:
 * 1. deactivated account — checked for EVERY requirement class, self-service included,
 *    which is what makes deactivation revoke access instantly despite 15-minute JWTs;
 * 2. unregistered route — fail-closed;
 * 3. missing permission at the route's scope.
 */
export function permissionMiddleware() {
  return async (c: Context<{ Bindings: Env; Variables: Variables }>, next: Next): Promise<Response | void> => {
    const active = await resolveActiveAccount(c)
    if (!active.ok) return active.response

    const rule = resolveRouteRule(c.req.method, c.req.path)
    if (!rule) {
      return forbidden(
        PERMISSION_ERRORS.ROUTE_NOT_REGISTERED,
        'This endpoint is not registered in the permission table.',
      )
    }

    if (rule.requirement.kind === 'authenticated') {
      await next()
      return
    }

    if (rule.requirement.kind === 'permission-any-scope') {
      const effective = await resolveEffectivePermissions(c)
      const permitted = rule.requirement.permissions.some(permission =>
        hasPermissionAnywhere(effective, permission),
      )
      if (!permitted) {
        return forbidden(
          PERMISSION_ERRORS.FORBIDDEN,
          `This endpoint requires one of '${rule.requirement.permissions.join("', '")}' on any scope.`,
        )
      }
      await next()
      return
    }

    if (rule.requirement.kind === 'permission-any-global') {
      const effective = await resolveEffectivePermissions(c)
      const permitted = rule.requirement.permissions.some(permission =>
        hasPermission(effective, permission, GLOBAL_SCOPE),
      )
      if (!permitted) {
        return forbidden(
          PERMISSION_ERRORS.FORBIDDEN,
          `This endpoint requires one of '${rule.requirement.permissions.join("', '")}' on scope '${GLOBAL_SCOPE}'.`,
        )
      }
      await next()
      return
    }

    const effective = await resolveEffectivePermissions(c)
    if (!hasPermission(effective, rule.requirement.permission, rule.scope)) {
      return forbidden(
        PERMISSION_ERRORS.FORBIDDEN,
        `This endpoint requires '${rule.requirement.permission}' on scope '${rule.scope}'.`,
      )
    }

    await next()
  }
}
