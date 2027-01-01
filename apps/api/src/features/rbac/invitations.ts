// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { logActivity } from '../../shared/services/activity-log/log-activity'
import { GLOBAL_SCOPE, canGrant, hasPermission } from '@beechcms/core'
import { resolveEffectivePermissions } from '../../shared/rbac/effective-permissions'
import { sendInvitationEmail, resolveEmailLocale, resolveMailTransport, type EmailLocale } from '../../shared/email'
import { generateOpaqueToken } from '../../shared/utils/opaque-token'
import { sha256hex } from '@beechcms/core'
import { RBAC_ERRORS } from './constants'
import { pageOf, rbacProblem, type AppContext, type JsonContext, type PageContext } from './guards'
import type { createInvitationSchema } from './rbac.schema'

/** 72 hours (brief §3: "link di invito con scadenza"; §4: an expired one is regenerable). */
const INVITATION_TTL_SECONDS = 72 * 60 * 60

type InvitationStatus = 'pending' | 'accepted' | 'expired'

/** The literal union is declared here so it reaches the response type instead of widening to `string`. */
function invitationStatus(row: { usedAt: number | null; expiresAt: number }, now: number): InvitationStatus {
  if (row.usedAt !== null) return 'accepted'
  return row.expiresAt <= now ? 'expired' : 'pending'
}

/** Absolute accept-invite URL. Also returned to the caller so it can be copied manually
 *  when no email provider is configured, or as a secondary delivery channel when one is. */
function buildInviteUrl(context: AppContext, token: string): string {
  const { env, req } = context
  const baseUrl = (env.APP_URL ?? new URL(req.url).origin).replace(/\/$/, '')
  return `${baseUrl}/admin/accept-invite?token=${token}`
}

/** The link is a working credential (the accept route is public), so an OAuth caller never receives it:
 *  the invitee gets it by email, and only the dashboard session may copy it by hand. */
function inviteLinkFor(context: AppContext, inviteUrl: string): { inviteUrl: string } | Record<never, never> {
  return context.get('oauthGrant') ? {} : { inviteUrl }
}

/** The language recorded for the caller, else the site's default. */
async function callerLanguage(context: AppContext): Promise<EmailLocale> {
  const caller = await context.get('userRepository').findById(context.get('jwtPayload')?.sub ?? '')
  const site = await context.get('siteSettingsRepository').getAll()
  return resolveEmailLocale(caller?.language, site.defaultLanguage)
}

/**
 * Copied structurally from `password-reset/request.ts:96-126`, including the
 * `executionCtx` fallback that keeps tests working outside a Workers runtime.
 * No-ops when no email provider is configured: the invitation still exists and its
 * link is returned to the caller, so email is a convenience, not a requirement.
 *
 * @returns Whether a message was handed over for sending. The answer leaves before the provider replies, so this
 *   never says that it was delivered.
 */
function dispatchInvitationEmail(
  context: AppContext,
  args: { to: string; inviteUrl: string; roleName: string; scope: string; locale: EmailLocale },
): boolean {
  const { env } = context
  const transport = resolveMailTransport(env)
  if (!transport) return false

  const send = async () => {
    try {
      await sendInvitationEmail({
        to: args.to,
        inviteUrl: args.inviteUrl,
        roleName: args.roleName,
        scope: args.scope,
        locale: args.locale,
        isDev: env.ENV !== 'production',
        ...transport,
      })
    } catch (error) {
      const isTest = env.ENV === 'test' || (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV === 'test'
      if (env.ENV !== 'production' && !isTest) console.error('[rbac-invitations] Failed to send email:', error)
    }
  }

  try {
    context.executionCtx.waitUntil(send())
  } catch {
    void send()
  }
  return true
}

/**
 * POST /api/rbac/invitations
 * Issues a deferred (role, scope) grant: the same two anti-escalation checks as
 * `createAssignmentHandler`, because an invitation IS a deferred assignment.
 */
export const createInvitationHandler = async (context: JsonContext<typeof createInvitationSchema>) => {
  const input = context.req.valid('json')

  const email = input.email.toLowerCase()
  if (await context.get('userRepository').findByEmail(email)) {
    return rbacProblem(context, RBAC_ERRORS.EMAIL_TAKEN, 409, 'Conflict', 'An account with this email already exists.')
  }

  const { roleId, scope } = input
  if (!context.get('idGenerator').isValid(roleId)) {
    return rbacProblem(context, RBAC_ERRORS.VALIDATION_FAILED, 422, 'Unprocessable Entity', 'Malformed id.')
  }
  const role = await context.get('roleRepository').findById(roleId)
  if (!role) return rbacProblem(context, RBAC_ERRORS.NOT_FOUND, 404, 'Not Found', 'No such role.')

  if (scope !== GLOBAL_SCOPE && context.get('getSeed')(scope) === null) {
    return rbacProblem(context, RBAC_ERRORS.UNKNOWN_SCOPE, 422, 'Unprocessable Entity', 'Scope is not an active seed slug.')
  }

  const actor = await resolveEffectivePermissions(context)
  if (!hasPermission(actor, 'manage_users', scope)) {
    return rbacProblem(
      context,
      RBAC_ERRORS.FORBIDDEN,
      403,
      'Forbidden',
      `Inviting on scope '${scope}' requires 'manage_users' on that scope.`,
    )
  }
  if (!canGrant(actor, scope, role.permissions)) {
    return rbacProblem(
      context,
      RBAC_ERRORS.ESCALATION_REFUSED,
      403,
      'Forbidden',
      'The role carries permissions the caller does not hold on this scope.',
    )
  }

  const now = context.get('clock').nowSeconds()
  await context.get('invitationRepository').supersedePending(email)

  const token = generateOpaqueToken()
  const tokenHash = await sha256hex(token)
  const expiresAt = now + INVITATION_TTL_SECONDS

  const id = await context.get('invitationRepository').create({
    email,
    tokenHash,
    roleId,
    scope,
    invitedBy: context.get('jwtPayload')?.sub ?? '',
    expiresAt,
  })

  const inviteUrl = buildInviteUrl(context, token)

  const emailQueued = dispatchInvitationEmail(context, {
    to: email,
    inviteUrl,
    roleName: role.name,
    scope,
    // The invited person has no account yet: the best guess is the language of whoever invites them.
    locale: resolveEmailLocale(input.locale, await callerLanguage(context)),
  })

  logActivity(context, { action: 'create', entityType: 'invitation', entityId: id, details: { email, role: role.name, scope } })
  return context.json({ id, email, roleId, scope, expiresAt, emailQueued, ...inviteLinkFor(context, inviteUrl) }, 201)
}

/**
 * GET /api/rbac/invitations?limit&offset
 * Visibility is scope-gated the same way as any other administration listing: a scoped
 * `manage_users` holder must not enumerate invitations outside their perimeter.
 *
 * Paged over the invitations table; the visibility filter applies to each page afterwards, so
 * a page may hold fewer than `limit` rows. `nextOffset` is null on the last page.
 */
export const listInvitationsHandler = async (context: PageContext) => {
  const page = pageOf(context.req.valid('query'))

  const now = context.get('clock').nowSeconds()
  // One extra row tells whether another page exists without a COUNT.
  const fetched = await context.get('invitationRepository').list({ limit: page.limit + 1, offset: page.offset })
  const rows = fetched.slice(0, page.limit)
  const roles = await context.get('roleRepository').findByIds([...new Set(rows.map(row => row.roleId))])
  const roleById = new Map(roles.map(role => [role.id, role]))

  const actor = await resolveEffectivePermissions(context)
  const visible = rows.filter(row => hasPermission(actor, 'manage_users', row.scope))

  return context.json({
    invitations: visible.map(row => ({
      id: row.id,
      email: row.email,
      roleId: row.roleId,
      roleName: roleById.get(row.roleId)?.name ?? null,
      scope: row.scope,
      invitedBy: row.invitedBy,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
      status: invitationStatus(row, now),
    })),
    nextOffset: fetched.length > page.limit ? page.offset + page.limit : null,
  }, 200)
}

/**
 * POST /api/rbac/invitations/:invitationId/regenerate
 * Re-runs both authorization checks against the row's OWN (role, scope): the caller
 * regenerating may differ from the issuer, and the role's permissions may have changed.
 */
export const regenerateInvitationHandler = async (context: AppContext) => {
  const invitationId = context.req.param('invitationId')
  const notFound = () => rbacProblem(context, RBAC_ERRORS.NOT_FOUND, 404, 'Not Found', 'No such invitation.')
  if (!context.get('idGenerator').isValid(invitationId)) return notFound()

  const invitationRepository = context.get('invitationRepository')
  const row = await invitationRepository.findById(invitationId)
  if (!row) return notFound()

  if (row.usedAt !== null) {
    return rbacProblem(
      context,
      RBAC_ERRORS.INVITATION_ALREADY_USED,
      409,
      'Conflict',
      'A consumed invitation cannot be regenerated; issue a new one.',
    )
  }

  const role = await context.get('roleRepository').findById(row.roleId)
  if (!role) return notFound()

  if (row.scope !== GLOBAL_SCOPE && context.get('getSeed')(row.scope) === null) {
    return rbacProblem(context, RBAC_ERRORS.UNKNOWN_SCOPE, 422, 'Unprocessable Entity', 'Scope is not an active seed slug.')
  }

  const actor = await resolveEffectivePermissions(context)
  if (!hasPermission(actor, 'manage_users', row.scope)) {
    return rbacProblem(
      context,
      RBAC_ERRORS.FORBIDDEN,
      403,
      'Forbidden',
      `Regenerating on scope '${row.scope}' requires 'manage_users' on that scope.`,
    )
  }
  if (!canGrant(actor, row.scope, role.permissions)) {
    return rbacProblem(
      context,
      RBAC_ERRORS.ESCALATION_REFUSED,
      403,
      'Forbidden',
      'The role carries permissions the caller does not hold on this scope.',
    )
  }

  const now = context.get('clock').nowSeconds()
  const token = generateOpaqueToken()
  const tokenHash = await sha256hex(token)
  const expiresAt = now + INVITATION_TTL_SECONDS

  const regenerated = await invitationRepository.regenerate(invitationId, tokenHash, expiresAt)
  if (!regenerated) {
    return rbacProblem(
      context,
      RBAC_ERRORS.INVITATION_ALREADY_USED,
      409,
      'Conflict',
      'A consumed invitation cannot be regenerated; issue a new one.',
    )
  }

  const inviteUrl = buildInviteUrl(context, token)

  const emailQueued = dispatchInvitationEmail(context, {
    to: row.email,
    inviteUrl,
    roleName: role.name,
    scope: row.scope,
    locale: await callerLanguage(context),
  })

  logActivity(context, { action: 'update', entityType: 'invitation', entityId: invitationId, details: { op: 'regenerate', email: row.email, role: role.name, scope: row.scope } })
  return context.json({ id: invitationId, expiresAt, emailQueued, ...inviteLinkFor(context, inviteUrl) }, 200)
}

/**
 * DELETE /api/rbac/invitations/:invitationId
 * 404, not 403, when the caller lacks authority on the row's scope — same
 * enumeration-oracle reasoning as `deleteAssignmentHandler`.
 */
export const revokeInvitationHandler = async (context: AppContext) => {
  const invitationId = context.req.param('invitationId')
  const notFound = () => rbacProblem(context, RBAC_ERRORS.NOT_FOUND, 404, 'Not Found', 'No such invitation.')
  if (!context.get('idGenerator').isValid(invitationId)) return notFound()

  const invitationRepository = context.get('invitationRepository')
  const row = await invitationRepository.findById(invitationId)
  if (!row) return notFound()

  const actor = await resolveEffectivePermissions(context)
  if (!hasPermission(actor, 'manage_users', row.scope)) return notFound()

  const deleted = await invitationRepository.delete(invitationId)
  if (!deleted) return notFound()
  logActivity(context, { action: 'revoke', entityType: 'invitation', entityId: invitationId, details: { email: row.email, scope: row.scope } })
  return context.body(null, 204)
}
