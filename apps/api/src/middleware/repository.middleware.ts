// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { createMiddleware } from 'hono/factory'
import type { Context } from 'hono'
import { D1ContentRepository } from '../shared/db/repositories/content.repository.d1'
import { D1IdempotencyRepository } from '../shared/db/repositories/idempotency.repository.d1'
import { D1MediaRepository } from '../shared/db/repositories/media.repository.d1'
import { D1SystemStatsRepository } from '../shared/db/repositories/system-stats.repository.d1'
import { D1UserRepository } from '../shared/db/repositories/d1-user.repository'
import { D1SessionRepository } from '../shared/db/repositories/d1-session.repository'
import { D1PasswordResetTokenRepository } from '../shared/db/repositories/d1-password-reset-token.repository'
import { D1EmailChangeRepository } from '../shared/db/repositories/d1-email-change.repository'
import { D1ActivityLogRepository } from '../shared/db/repositories/d1-activity-log.repository'
import { D1NotificationRepository } from '../shared/db/repositories/d1-notification.repository'
import { D1WidgetRepository } from '../shared/db/repositories/d1-widget.repository'
import { D1SearchRepository } from '../shared/db/repositories/d1-search.repository'
import { D1AnalyticsRepository } from '../shared/db/repositories/d1-analytics.repository'
import { D1MediaUsageRepository } from '../shared/db/repositories/d1-media-usage.repository'
import { CachedMediaUsageRepository } from '../shared/db/repositories/cached-media-usage.repository'
import { D1SiteSettingsRepository } from '../shared/db/repositories/site-settings.repository.d1'
import { D1DemoDataRepository } from '../shared/db/repositories/demo-data.repository.d1'
import { D1SetupChecklistRepository } from '../shared/db/repositories/d1-setup-checklist.repository'
import { D1SeedLayoutRepository } from '../shared/db/repositories/seed-layout.repository.d1'
import { D1MediaLibraryRepository } from '../shared/db/repositories/media-library.repository.d1'
import { D1ContentViewRepository } from '../shared/db/repositories/content-view.repository.d1'
import { D1EntryTemplateRepository } from '../shared/db/repositories/entry-template.repository.d1'
import { contentRevisionRepositoryFor } from '../shared/db/repositories/content-revision.repository.d1'
import { privacyServiceFor } from '../shared/services/privacy/privacy-service-for'
import { D1MediaReferenceRepository }from '../shared/db/repositories/media-reference.repository.d1'
import { D1DashboardLayoutRepository } from '../shared/db/repositories/dashboard-layout.repository.d1'
import { D1SeedRepository } from '../shared/db/repositories/seed.repository.d1'
import { D1MediaPurgeQueue } from '../shared/db/repositories/media-purge-queue.repository.d1'
import { createMediaCachePurger } from '../shared/services/media/cloudflare-media-cache-purger'
import { D1SeedMediaPurgeRepository } from '../shared/db/repositories/seed-media-purge.repository.d1'
import { D1PrivacyRepairRepository } from '../shared/db/repositories/privacy-repair.repository.d1'
import { D1SchemaMutator } from '../shared/db/migrations/schema-mutator.d1'
import { D1TimeTrapTokenRepository } from '../shared/db/repositories/time-trap-token.repository.d1'
import { D1OAuthClientRepository } from '../shared/db/repositories/d1-oauth-client.repository'
import { D1OAuthAuthorizationCodeRepository } from '../shared/db/repositories/d1-oauth-authorization-code.repository'
import { D1OAuthTokenRepository } from '../shared/db/repositories/d1-oauth-token.repository'
import { D1OAuthConsentRepository } from '../shared/db/repositories/d1-oauth-consent.repository'
import { D1RoleRepository } from '../shared/db/repositories/d1-role.repository'
import { D1RoleAssignmentRepository } from '../shared/db/repositories/d1-role-assignment.repository'
import { D1BackrefRepository } from '../shared/db/repositories/d1-backref.repository'
import { D1InvitationRepository } from '../shared/db/repositories/d1-invitation.repository'
import { D1AgentIntentRepository } from '../shared/db/repositories/d1-agent-intent.repository'
import { D1MfaEnrolmentRepository } from '../shared/db/repositories/d1-mfa-enrolment.repository'
import { D1PasswordAttemptRepository } from '../shared/db/repositories/d1-password-attempt.repository'
import { SystemClock, SystemIdGenerator, PermissionRoleGuard, MfaService, WebCryptoTotpProvider, createMfaSecretCipher, MFA_DEFAULT_ISSUER, PasswordAttemptGuard } from '@beechcms/core'
import type { ContentRepository, IdempotencyRepository, MediaRepository, SystemStatsRepository, IUserRepository, ISessionRepository, IPasswordResetTokenRepository, IEmailChangeRepository, IActivityLogRepository, INotificationRepository, IWidgetRepository, ISearchRepository, IAnalyticsRepository, IClock, IIdGenerator, IAutomationRunner, IAutomationRepository, IScheduler, ISiteSettingsRepository, IDemoDataRepository, ISeedLayoutRepository, ISeedRepository, ISeedMediaPurgeRepository, IPrivacyRepairRepository, ISchemaMutator, IDashboardLayoutRepository, BeechHooks, ITimeTrapTokenRepository, IPrivacyService, IMfaService, IPasswordAttemptGuard, IOAuthClientRepository, IOAuthAuthorizationCodeRepository, IOAuthTokenRepository, IOAuthConsentRepository, IRoleGuard, IRoleRepository, IRoleAssignmentRepository, IInvitationRepository, IAgentIntentRepository, IDeletionLedger, IContentViewRepository, IEntryTemplateRepository, IBackrefRepository, IContentRevisionRepository, BeechBucket, IMediaReferenceRepository, IMediaPurgeQueue, IMediaCachePurger, IMediaUsageRepository, IMediaLibraryRepository } from '@beechcms/core'
import { NoOpScheduler } from '@beechcms/core'
import { createDeliveryMediaGrantor, mediaOriginsOf } from '../shared/services/media/delivery-media-grants'
import { AutomationRunner } from '../features/automations/engine/automation-runner'
import { D1AutomationRepository } from '../shared/db/repositories/automations.repository.d1'
import { ExecutionContextScheduler } from '../shared/services/scheduler/execution-context-scheduler'
import { createBucketProvider } from '../shared/storage/factory'
import { R2DeletionLedger } from '../shared/storage/deletion-ledger'
import type { Env, Variables } from '../types'
import type { EmailProviderFactory } from '../shared/email'

interface RepositoryOverrides {
  repository?: ContentRepository
  idempotencyRepository?: IdempotencyRepository
  mediaRepository?: MediaRepository
  systemStatsRepository?: SystemStatsRepository
  userRepository?: IUserRepository
  sessionRepository?: ISessionRepository
  passwordResetTokenRepository?: IPasswordResetTokenRepository
  emailChangeRepository?: IEmailChangeRepository
  activityLogRepository?: IActivityLogRepository
  notificationRepository?: INotificationRepository
  widgetRepository?: IWidgetRepository
  searchRepository?: ISearchRepository
  analyticsRepository?: IAnalyticsRepository
  mediaUsageRepository?: IMediaUsageRepository
  clock?: IClock
  idGenerator?: IIdGenerator
  automationRepository?: IAutomationRepository
  automationRunner?: IAutomationRunner
  emailProvider?: EmailProviderFactory
  scheduler?: IScheduler
  siteSettingsRepository?: ISiteSettingsRepository
  demoDataRepository?: IDemoDataRepository
  seedLayoutRepository?: ISeedLayoutRepository
  contentViewRepository?: IContentViewRepository
  entryTemplateRepository?: IEntryTemplateRepository
  mediaLibraryRepository?: IMediaLibraryRepository
  contentRevisionRepository?: IContentRevisionRepository
  mediaReferenceRepository?: IMediaReferenceRepository
  mediaPurgeQueue?: IMediaPurgeQueue
  mediaCachePurger?: IMediaCachePurger
  seedRepository?: ISeedRepository
  seedMediaPurgeRepository?: ISeedMediaPurgeRepository
  privacyRepairRepository?: IPrivacyRepairRepository
  schemaMutator?: ISchemaMutator
  dashboardLayoutRepository?: IDashboardLayoutRepository
  timeTrapTokenRepository?: ITimeTrapTokenRepository
  oauthClientRepository?: IOAuthClientRepository
  oauthAuthorizationCodeRepository?: IOAuthAuthorizationCodeRepository
  oauthTokenRepository?: IOAuthTokenRepository
  oauthConsentRepository?: IOAuthConsentRepository
  roleGuard?: IRoleGuard
  roleRepository?: IRoleRepository
  roleAssignmentRepository?: IRoleAssignmentRepository
  invitationRepository?: IInvitationRepository
  agentIntentRepository?: IAgentIntentRepository
  backrefRepository?: IBackrefRepository
  hooks?: BeechHooks
  privacyService?: IPrivacyService
  mfaService?: IMfaService
  passwordAttemptGuard?: IPasswordAttemptGuard
  deletionLedger?: IDeletionLedger
  /** Custom bucket from BeechAppConfig; the default deletion ledger writes here instead of the env-derived provider. */
  bucket?: BeechBucket
}

// One D1SeedRepository per binding: the seed registry cache is keyed by repository instance,
// so a fresh instance per request would rebuild the registry on every request.
// The clock is constant per app; an app with another clock on the same binding gets its own instance.
const d1SeedRepositories = new WeakMap<D1Database, { clock: IClock, repository: ISeedRepository }>()

function resolveD1SeedRepository(database: D1Database, clock: IClock): ISeedRepository {
  let entry = d1SeedRepositories.get(database)
  if (!entry || entry.clock !== clock) {
    entry = { clock, repository: new D1SeedRepository(database, clock) }
    d1SeedRepositories.set(database, entry)
  }
  return entry.repository
}

function buildScheduler(context: Context): IScheduler {
  try {
    return new ExecutionContextScheduler(context.executionCtx)
  } catch {
    return new NoOpScheduler()
  }
}

export const repositoryMiddleware = (overrides?: RepositoryOverrides) => {
  // Lives as long as this middleware (one per isolate), so the cached scan serves every request it handles.
  // It captures the first request's privacy service: it comes from `env`, constant per isolate.
  let defaultMediaUsage: { database: Env['DB'], repository: IMediaUsageRepository } | undefined
  return createMiddleware<{ Bindings: Env; Variables: Variables }>(async (context, next) => {
    const resolvedClock = overrides?.clock ?? SystemClock
    const resolvedIdGenerator = overrides?.idGenerator ?? SystemIdGenerator
    const database = context.env.DB

    const privacyService = overrides?.privacyService ?? privacyServiceFor(context.env)
    context.set('privacyService', privacyService)

    // Built here rather than read from context.get('bucket'): storageMiddleware runs AFTER
    // this middleware in factory.ts, and reordering it would rewire every other repository
    // consumer. Mirrors storage.middleware.ts's own bucket resolution: config.bucket wins.
    const baseUrl = context.env.MEDIA_BASE_URL?.trim().replace(/\/+$/, '') || new URL(context.req.url).origin
    const deletionLedger = overrides?.deletionLedger ?? new R2DeletionLedger(overrides?.bucket ?? createBucketProvider(context.env, baseUrl))
    context.set('deletionLedger', deletionLedger)

    context.set('repository', overrides?.repository ?? new D1ContentRepository(database, overrides?.hooks, privacyService, undefined, deletionLedger, resolvedClock))
    context.set('idempotencyRepository', overrides?.idempotencyRepository ?? new D1IdempotencyRepository(database, resolvedClock))
    context.set('mediaRepository', overrides?.mediaRepository ?? new D1MediaRepository(database))
    context.set('systemStatsRepository', overrides?.systemStatsRepository ?? new D1SystemStatsRepository(database))
    context.set('userRepository', overrides?.userRepository ?? new D1UserRepository(database))
    context.set('sessionRepository', overrides?.sessionRepository ?? new D1SessionRepository(database, resolvedClock))
    context.set('passwordResetTokenRepository', overrides?.passwordResetTokenRepository ?? new D1PasswordResetTokenRepository(database, resolvedIdGenerator))
    context.set('emailChangeRepository', overrides?.emailChangeRepository ?? new D1EmailChangeRepository(database))
    context.set('activityLogRepository', overrides?.activityLogRepository ?? new D1ActivityLogRepository(database))
    context.set('notificationRepository', overrides?.notificationRepository ?? new D1NotificationRepository(database, resolvedClock, resolvedIdGenerator))
    context.set('widgetRepository', overrides?.widgetRepository ?? new D1WidgetRepository(database))
    context.set('searchRepository', overrides?.searchRepository ?? new D1SearchRepository(database))
    context.set('analyticsRepository', overrides?.analyticsRepository ?? new D1AnalyticsRepository(database, resolvedClock))
    const seedRepository = overrides?.seedRepository ?? resolveD1SeedRepository(database, resolvedClock)
    let mediaUsageRepository = overrides?.mediaUsageRepository
    if (!mediaUsageRepository) {
      if (!defaultMediaUsage || defaultMediaUsage.database !== database) {
        defaultMediaUsage = {
          database,
          repository: new CachedMediaUsageRepository(
            new D1MediaUsageRepository(database, seedRepository, privacyService),
            resolvedClock,
            seedRepository,
          ),
        }
      }
      mediaUsageRepository = defaultMediaUsage.repository
    }
    context.set('mediaUsageRepository', mediaUsageRepository)
    context.set('clock', resolvedClock)
    context.set('mfaService', overrides?.mfaService ?? new MfaService({
      repository: new D1MfaEnrolmentRepository(database),
      cipher: createMfaSecretCipher(context.env.MFA_ENCRYPTION_KEY),
      totp: new WebCryptoTotpProvider(),
      clock: resolvedClock,
      issuer: MFA_DEFAULT_ISSUER,
    }))
    context.set('passwordAttemptGuard', overrides?.passwordAttemptGuard ?? new PasswordAttemptGuard({
      repository: new D1PasswordAttemptRepository(database),
      clock: resolvedClock,
    }))
    context.set('idGenerator', resolvedIdGenerator)
    const automationRepository = overrides?.automationRepository
      ?? new D1AutomationRepository(database, privacyService, resolvedClock, resolvedIdGenerator)

    context.set('automationRepository', automationRepository)
    context.set('emailProviderFactory', overrides?.emailProvider)
    // getSeed is set later by seedRegistryMiddleware — capture context by closure so the
    // runner reads the live value at call time, not at middleware creation time.
    const siteSettingsRepository = overrides?.siteSettingsRepository ?? new D1SiteSettingsRepository(database)
    context.set(
      'automationRunner',
      overrides?.automationRunner ?? new AutomationRunner({
        automationRepository,
        contentRepository: context.get('repository'),
        getSeed: (slug: string) => context.get('getSeed')?.(slug) ?? null,
        idGenerator: resolvedIdGenerator,
        siteSettings: siteSettingsRepository,
        clock: resolvedClock,
        env: context.env as unknown as Record<string, string | undefined>,
        emailProvider: overrides?.emailProvider,
        // Resolved per call: the signer is set by the storage middleware, after this one.
        grantMedia: (text, options) => {
          const signer = context.get('mediaUrlSigner')
          if (!signer) return Promise.resolve(text)
          return createDeliveryMediaGrantor(signer, () => mediaOriginsOf(context.req.url, context.env.MEDIA_BASE_URL, context.env.APP_URL))(text, options)
        },
      }),
    )
    context.set('scheduler', overrides?.scheduler ?? buildScheduler(context))
    context.set('siteSettingsRepository', siteSettingsRepository)
    context.set('demoDataRepository', overrides?.demoDataRepository ?? new D1DemoDataRepository(database, resolvedClock))
    context.set('setupChecklistRepository', new D1SetupChecklistRepository(database))
    context.set('seedLayoutRepository', overrides?.seedLayoutRepository ?? new D1SeedLayoutRepository(database, resolvedClock))
    context.set('contentViewRepository', overrides?.contentViewRepository ?? new D1ContentViewRepository(database, resolvedIdGenerator, resolvedClock))
    context.set('entryTemplateRepository', overrides?.entryTemplateRepository ?? new D1EntryTemplateRepository(database, resolvedIdGenerator, resolvedClock))
    context.set('mediaLibraryRepository', overrides?.mediaLibraryRepository ?? new D1MediaLibraryRepository(database, resolvedIdGenerator, resolvedClock))
    context.set('contentRevisionRepository', overrides?.contentRevisionRepository ?? contentRevisionRepositoryFor(database))
    context.set('mediaReferenceRepository', overrides?.mediaReferenceRepository ?? new D1MediaReferenceRepository(database, resolvedClock))
    context.set('mediaPurgeQueue', overrides?.mediaPurgeQueue ?? new D1MediaPurgeQueue(database, resolvedClock))
    context.set('mediaCachePurger', overrides?.mediaCachePurger ?? createMediaCachePurger(context.env))
    context.set('seedRepository', seedRepository)
    context.set('seedMediaPurgeRepository', overrides?.seedMediaPurgeRepository ?? new D1SeedMediaPurgeRepository(database))
    context.set('privacyRepairRepository', overrides?.privacyRepairRepository ?? new D1PrivacyRepairRepository(context.env.DB))
    context.set('schemaMutator', overrides?.schemaMutator ?? new D1SchemaMutator(database))
    context.set('dashboardLayoutRepository', overrides?.dashboardLayoutRepository ?? new D1DashboardLayoutRepository(database, resolvedClock))
    context.set('timeTrapTokenRepository', overrides?.timeTrapTokenRepository ?? new D1TimeTrapTokenRepository(database))
    context.set('oauthClientRepository', overrides?.oauthClientRepository ?? new D1OAuthClientRepository(database))
    context.set('oauthAuthorizationCodeRepository', overrides?.oauthAuthorizationCodeRepository ?? new D1OAuthAuthorizationCodeRepository(database, resolvedClock))
    context.set('oauthTokenRepository', overrides?.oauthTokenRepository ?? new D1OAuthTokenRepository(database, resolvedClock))
    context.set('oauthConsentRepository', overrides?.oauthConsentRepository ?? new D1OAuthConsentRepository(database, resolvedIdGenerator))
    context.set('roleGuard', overrides?.roleGuard ?? new PermissionRoleGuard())
    context.set('roleRepository', overrides?.roleRepository ?? new D1RoleRepository(database, resolvedIdGenerator))
    context.set('roleAssignmentRepository', overrides?.roleAssignmentRepository ?? new D1RoleAssignmentRepository(database, resolvedIdGenerator))
    context.set('invitationRepository', overrides?.invitationRepository ?? new D1InvitationRepository(database, resolvedIdGenerator))
    context.set('agentIntentRepository', overrides?.agentIntentRepository ?? new D1AgentIntentRepository(database, resolvedIdGenerator))
    context.set('backrefRepository', overrides?.backrefRepository ?? new D1BackrefRepository(database))
    await next()
  })
}
