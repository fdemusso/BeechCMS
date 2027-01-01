// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { createBeechApp, type BeechConfig } from './factory'
import { createTolerantSeedRegistry, SystemClock, SystemIdGenerator } from '@beechcms/core'
import type { BeechHooks, JobHandler, JobRegistry, QueueMessage } from '@beechcms/core'
import { isWebhookHeaderSealTick } from './features/automations/engine/cron-runner.utils'
import { runCronAutomations } from './features/automations/engine/cron-runner'
import { D1AutomationRepository } from './shared/db/repositories/automations.repository.d1'
import { D1ContentRepository } from './shared/db/repositories/content.repository.d1'
import { D1SeedRepository } from './shared/db/repositories/seed.repository.d1'
import { warnQuarantinedSeeds } from './shared/services/cache/seed-registry-cache'
import { D1MediaUsageRepository } from './shared/db/repositories/d1-media-usage.repository'
import { D1SchemaMutator } from './shared/db/migrations/schema-mutator.d1'
import { D1SeedMediaPurgeRepository } from './shared/db/repositories/seed-media-purge.repository.d1'
import { dispatchQueueBatch } from './shared/jobs/queue-consumer'
import { privacyServiceFor } from './shared/services/privacy/privacy-service-for'
import { createBucketProvider } from './shared/storage/factory'
import { CloudflareQueueService } from './shared/services/queue/cloudflare-queue-service'
import { runSeedMediaPurgeStep, SEED_MEDIA_PURGE_JOB } from './features/seeds/seed-media-purge'
import { PRIVACY_REPAIR_JOB } from './shared/seeds/queue-privacy-repair'
import { privacyRepairQueueJob, resumePrivacyRepairs } from './features/seeds/privacy-repair.worker'
import { isRetentionSweepTick, runRetentionSweep } from './features/content/jobs/retention-sweep'
import { isPasswordAttemptPruneTick, prunePasswordAttempts } from './auth/jobs/password-attempt-prune'
import { isSubmissionRecordPruneTick, pruneSubmissionRecords } from './public/jobs/submission-record-prune'
import { isAgentIntentPruneTick, pruneAgentIntents } from './features/agent-intents/jobs/agent-intent-prune'
import { isNotificationPruneTick, pruneReadNotifications } from './features/notifications/jobs/notification-prune'
import { D1ActivityLogRepository } from './shared/db/repositories/d1-activity-log.repository'
import { isActivityLogPruneTick, pruneActivityLog } from './features/activity-log/jobs/activity-log-prune'
import { D1MediaRepository } from './shared/db/repositories/media.repository.d1'
import { D1MediaReferenceRepository } from './shared/db/repositories/media-reference.repository.d1'
import { createMediaUrlSigner } from './shared/services/media/hmac-media-url-signer'
import { createDeliveryMediaGrantor, mediaOriginsOf } from './shared/services/media/delivery-media-grants'
import { drainMediaReferences, ensureMediaReferenceIndex, mediaPublicationOf } from './shared/services/media/media-reference-index'
import { D1MediaPurgeQueue } from './shared/db/repositories/media-purge-queue.repository.d1'
import { createMediaCachePurger } from './shared/services/media/cloudflare-media-cache-purger'
import { drainMediaPurges } from './shared/services/media/media-purge-drain'
import { D1SystemStatsRepository } from './shared/db/repositories/system-stats.repository.d1'
import { D1SiteSettingsRepository } from './shared/db/repositories/site-settings.repository.d1'
import { R2DeletionLedger } from './shared/storage/deletion-ledger'
import { semanticSearchHooks, semanticSearchJobs, drainSearchIndex } from './features/search'
import { contentImportJobs } from './features/content/jobs/import-chunk.worker'
import type { Env } from './types'

/** Adds the search indexing hooks to the project's own. Indexing goes first: an error in a project hook must not skip it. */
function withSearchIndexing(hooks: BeechHooks = {}): BeechHooks {
  return {
    ...hooks,
    afterCreate: async (entry, context) => {
      await semanticSearchHooks.afterCreate?.(entry, context)
      await hooks.afterCreate?.(entry, context)
    },
    afterUpdate: async (entry, context) => {
      await semanticSearchHooks.afterUpdate?.(entry, context)
      await hooks.afterUpdate?.(entry, context)
    },
    afterDelete: async (id, context) => {
      await semanticSearchHooks.afterDelete?.(id, context)
      await hooks.afterDelete?.(id, context)
    },
  }
}

/** The handlers a BeechCMS Worker exports. */
export interface BeechWorker {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>
  queue(batch: MessageBatch<unknown>, env: Env, ctx: ExecutionContext): Promise<void>
  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void>
}

/**
 * The complete Worker: the HTTP app of `createBeechApp`, the consumer of the `QUEUE` binding and the cron
 * handler behind scheduled automations, retention and clean-up. The built-in jobs win over `config.jobs`
 * entries with the same name. The replacement fields of `config` (repositories, bucket, clock) apply to HTTP
 * requests only: background work always runs on the bindings. `emailProvider` applies to both.
 *
 * The Worker needs a cron trigger that fires every minute. `QUEUE` is optional: without it, jobs run in the
 * background of the request that enqueued them.
 */
export function createBeechWorker(config: BeechConfig): BeechWorker {
  const jobs: JobRegistry = { ...config.jobs, ...semanticSearchJobs, ...contentImportJobs }
  const hooks = withSearchIndexing(config.hooks)
  const app = createBeechApp({ ...config, jobs, hooks })

  return {
    fetch: (request, env, ctx) => app.fetch(request, env, ctx),

    async queue(batch, env, ctx) {
      if (!env.DB) {
        console.warn('[queue] D1 binding missing. Acking batch without processing.')
        for (const m of batch.messages) m.ack()
        return
      }
      const purgeJob: JobHandler<{ jobId: string }> = async (payload, context) => {
        if (!payload || typeof payload.jobId !== 'string') throw new Error('Invalid seed purge job payload')
        const more = await runSeedMediaPurgeStep(payload.jobId, {
          repository: new D1SeedMediaPurgeRepository(env.DB),
          schemaMutator: new D1SchemaMutator(env.DB),
          bucket: context.bucket,
          clock: context.clock,
          idGenerator: context.idGenerator,
          mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), privacyServiceFor(env)),
        })
        if (more) await context.queue.enqueue(SEED_MEDIA_PURGE_JOB, payload)
      }
      await dispatchQueueBatch(batch as MessageBatch<QueueMessage>, env, ctx,
        { ...jobs, [SEED_MEDIA_PURGE_JOB]: purgeJob, [PRIVACY_REPAIR_JOB]: privacyRepairQueueJob(env.DB, privacyServiceFor(env)) })
    },

    async scheduled(controller, env, ctx) {
      const scheduledTime = controller?.scheduledTime ?? SystemClock.now()

      if (!env.DB) {
        console.warn('[cron] D1 binding missing. Skipping cron automations.')
        return
      }

      const automationRepository = new D1AutomationRepository(env.DB, privacyServiceFor(env))
      const seedRepository = new D1SeedRepository(env.DB)
      const seeds = await seedRepository.listActive()
      const { registry, quarantined } = createTolerantSeedRegistry(seeds)
      warnQuarantinedSeeds(quarantined)
      const getSeed = (slug: string) => registry.get(slug) ?? null

      const purgeRepository = new D1SeedMediaPurgeRepository(env.DB)
      const schemaMutator = new D1SchemaMutator(env.DB)
      // Fresh on every guard call, so no cache wraps it in these contexts.
      const mediaUsageRepository = new D1MediaUsageRepository(env.DB, seedRepository, privacyServiceFor(env))
      const pendingPurges = await purgeRepository.listPendingIds(10)
      const bucket = createBucketProvider(env, env.MEDIA_BASE_URL ?? '')
      const purgeQueue = env.QUEUE
        ? new CloudflareQueueService(env.QUEUE as Queue<QueueMessage>)
        : null
      // With the hooks: an entry an automation writes is validated and indexed like any other.
      const contentRepository = new D1ContentRepository(env.DB, hooks, privacyServiceFor(env), purgeQueue ?? undefined)
      for (const jobId of pendingPurges) {
        ctx.waitUntil((async () => {
          try {
            const more = await runSeedMediaPurgeStep(jobId, {
              repository: purgeRepository, bucket, clock: SystemClock,
              idGenerator: SystemIdGenerator, mediaUsageRepository, schemaMutator,
            })
            if (more) await purgeQueue?.enqueue(SEED_MEDIA_PURGE_JOB, { jobId })
          } catch (error) {
            console.error(`[seed-purge] job ${jobId} failed; cron will retry`, error)
          }
        })())
      }

      ctx.waitUntil(resumePrivacyRepairs(env.DB, privacyServiceFor(env), purgeQueue))

      const mediaPurgeQueue = new D1MediaPurgeQueue(env.DB, SystemClock)

      if (isRetentionSweepTick(scheduledTime)) {
        ctx.waitUntil((async () => {
          try {
            // Built with the ledger: purge without it would erase with nothing recorded.
            await runRetentionSweep(
              {
                repository: new D1ContentRepository(env.DB, undefined, privacyServiceFor(env), undefined, new R2DeletionLedger(bucket), SystemClock),
                siteSettingsRepository: new D1SiteSettingsRepository(env.DB),
                seeds: registry.all(),
                media: {
                  var: {
                    bucket,
                    mediaRepository: new D1MediaRepository(env.DB),
                    systemStatsRepository: new D1SystemStatsRepository(env.DB),
                    mediaPurgeQueue,
                  },
                },
                mediaUsageRepository,
              },
              Math.floor(scheduledTime / 1000),
            )
          } catch (error) {
            console.error('[retention-sweep] run failed; next sweep tick retries', error)
          }
        })())
      }

      if (isPasswordAttemptPruneTick(scheduledTime)) {
        ctx.waitUntil(
          prunePasswordAttempts(env.DB, SystemClock).catch((error) => {
            console.error('[password-attempts] prune failed; next prune tick retries', error)
          }),
        )
      }

      if (isSubmissionRecordPruneTick(scheduledTime)) {
        ctx.waitUntil(
          pruneSubmissionRecords(env.DB, SystemClock).catch((error) => {
            console.error('[submission-records] prune failed; next prune tick retries', error)
          }),
        )
      }

      if (env.PRIVACY_MASTER_KEY && isWebhookHeaderSealTick(scheduledTime)) {
        ctx.waitUntil(
          automationRepository.sealStoredHeaders().catch((error) => {
            console.error('[automations] sealing webhook headers failed; next tick retries', error)
          }),
        )
      }

      if (isActivityLogPruneTick(scheduledTime)) {
        ctx.waitUntil(
          pruneActivityLog({
            activityLogRepository: new D1ActivityLogRepository(env.DB),
            siteSettingsRepository: new D1SiteSettingsRepository(env.DB),
            clock: SystemClock,
          }).catch((error) => {
            console.error('[activity-log] prune failed; next prune tick retries', error)
          }),
        )
      }

      if (isNotificationPruneTick(scheduledTime)) {
        ctx.waitUntil(
          pruneReadNotifications(env.DB, SystemClock).catch((error) => {
            console.error('[notifications] prune failed; next prune tick retries', error)
          }),
        )
      }

      if (isAgentIntentPruneTick(scheduledTime)) {
        ctx.waitUntil(
          pruneAgentIntents(env.DB, SystemClock).catch((error) => {
            console.error('[agent-intents] prune failed; next prune tick retries', error)
          }),
        )
      }

      const mediaSigner = createMediaUrlSigner(env, SystemClock)
      const automations = runCronAutomations(
        {
          automationRepository,
          contentRepository,
          getSeed,
          env: env as unknown as Record<string, string | undefined>,
          emailProvider: config.emailProvider,
          idGenerator: SystemIdGenerator,
          siteSettings: new D1SiteSettingsRepository(env.DB),
          clock: SystemClock,
          grantMedia: mediaSigner
            ? createDeliveryMediaGrantor(mediaSigner, () => mediaOriginsOf(env.MEDIA_BASE_URL, env.APP_URL))
            : undefined,
        },
        scheduledTime,
      )
      ctx.waitUntil(automations)

      // Backstop of the public media index: whatever a request could not finish (a large import, a schema change
      // on a big seed, a failed recompute) is drained here, after the writes the automations of this tick make.
      ctx.waitUntil((async () => {
        try {
          const mediaReferences = new D1MediaReferenceRepository(env.DB, SystemClock)
          const publication = mediaPublicationOf(env)
          await ensureMediaReferenceIndex(mediaReferences, registry, publication)
          await automations.catch(() => undefined)
          await drainMediaReferences({ repository: mediaReferences, registry, publication })
        } catch (error) {
          console.error('[media-references] drain failed; next cron tick retries', error)
        }
        // After the references: dropping them queues the files whose cached copies must go.
        try {
          await drainMediaPurges({ queue: mediaPurgeQueue, purger: createMediaCachePurger(env) }, 10)
        } catch (error) {
          console.error('[media-purge] drain failed; next cron tick retries', error)
        }
      })())

      ctx.waitUntil(
        drainSearchIndex(env, purgeQueue, SystemClock).catch((error) => {
          console.error('[semantic-search] index drain failed; next cron tick retries', error)
        }),
      )
    },
  }
}
