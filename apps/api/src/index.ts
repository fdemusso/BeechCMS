// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { createBeechApp } from './factory'
import { createTolerantSeedRegistry, PrivacyService, SystemClock, SystemIdGenerator, UnconfiguredPrivacyService } from '@beechcms/core'
import type { JobHandler, QueueMessage } from '@beechcms/core'
import { isWebhookHeaderSealTick } from './features/automations/engine/cron-runner.utils'
import { runCronAutomations } from './features/automations/engine/cron-runner'
import { D1AutomationRepository } from './shared/db/repositories/automations.repository.d1'
import { D1ContentRepository } from './shared/db/repositories/content.repository.d1'
import { D1SeedRepository } from './shared/db/repositories/seed.repository.d1'
import { warnQuarantinedSeeds } from './shared/services/cache/seed-registry-cache'
import { D1MediaUsageRepository } from './shared/db/repositories/d1-media-usage.repository'
import { D1SeedMediaPurgeRepository } from './shared/db/repositories/seed-media-purge.repository.d1'
import { dispatchQueueBatch } from './shared/jobs/queue-consumer'
import { createBucketProvider } from './shared/storage/factory'
import { CloudflareQueueService } from './shared/services/queue/cloudflare-queue-service'
import { runSeedMediaPurgeStep, SEED_MEDIA_PURGE_JOB } from './features/seeds/seed-media-purge'
import { isRetentionSweepTick, runRetentionSweep } from './features/content/jobs/retention-sweep'
import { isPasswordAttemptPruneTick, prunePasswordAttempts } from './auth/jobs/password-attempt-prune'
import { isSubmissionRecordPruneTick, pruneSubmissionRecords } from './public/jobs/submission-record-prune'
import { isNotificationPruneTick, pruneReadNotifications } from './features/notifications/jobs/notification-prune'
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
import { semanticSearchHooks, semanticSearchJobs } from './features/search'
import { contentImportJobs } from './features/content/jobs/import-chunk.worker'
import type { Env } from './types'

const jobs = { ...semanticSearchJobs, ...contentImportJobs }

// Same resolution as repositoryMiddleware: a configured master key, else a service that fails on sealed values.
const privacyServiceFor = (env: Env) =>
  env.PRIVACY_MASTER_KEY ? new PrivacyService(env.PRIVACY_MASTER_KEY) : new UnconfiguredPrivacyService()

const app = createBeechApp({ seeds: [], jobs, hooks: semanticSearchHooks })

// // TODO: remove debug log endpoints
// const globalLogs: any[] = []
// app.post('/auth/kanban-debug-log', async (c) => {
//   try {
//     const body = await c.req.json()
//     globalLogs.push({
//       timestamp: new Date().toISOString(),
//       message: body.message,
//       data: body.data
//     })
//     if (globalLogs.length > 200) globalLogs.shift()
//     return c.json({ success: true })
//   } catch (err) {
//     return c.json({ error: String(err) }, 500)
//   }
// })
// 
// app.get('/auth/kanban-debug-log', (c) => {
//   return c.json(globalLogs)
// })
// 
// app.delete('/auth/kanban-debug-log', (c) => {
//   globalLogs.length = 0
//   return c.json({ success: true })
// })

app.get('/', (c) => c.text('Beech API is running'))

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (env.ENV === 'development') {
      const checks: Array<{ name: string; url: string }> = [
        { name: 'MinIO',   url: (env.R2_ENDPOINT ?? 'http://localhost:9000') + '/minio/health/live' },
        { name: 'Mailpit', url: `http://${env.SMTP_HOST ?? 'localhost'}:${env.SMTP_PORT ?? '8025'}/livez` },
      ]
      for (const c of checks) {
        fetch(c.url).catch(() => {
          console.warn(
            `\n⚠️  ${c.name} non raggiungibile su ${c.url}\n` +
            `   Beech in dev richiede lo stack Docker completo.\n` +
            `   Avvialo con: pnpm dev:full\n`
          )
        })
      }
    }
    return app.fetch(request, env, ctx)
  },

  async queue(batch: MessageBatch<unknown>, env: Env, ctx: ExecutionContext) {
    if (!env.DB) {
      console.warn('[queue] D1 binding missing. Acking batch without processing.')
      for (const m of batch.messages) m.ack()
      return
    }
    const purgeJob: JobHandler<{ jobId: string }> = async (payload, context) => {
      if (!payload || typeof payload.jobId !== 'string') throw new Error('Invalid seed purge job payload')
      const more = await runSeedMediaPurgeStep(payload.jobId, {
        repository: new D1SeedMediaPurgeRepository(env.DB),
        bucket: context.bucket,
        clock: context.clock,
        idGenerator: context.idGenerator,
        mediaUsageRepository: new D1MediaUsageRepository(env.DB, new D1SeedRepository(env.DB), privacyServiceFor(env)),
      })
      if (more) await context.queue.enqueue(SEED_MEDIA_PURGE_JOB, payload)
    }
    await dispatchQueueBatch(batch as MessageBatch<QueueMessage>, env, ctx,
      { ...jobs, [SEED_MEDIA_PURGE_JOB]: purgeJob })
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const scheduledTime = controller?.scheduledTime ?? Date.now()

    if (!env.DB) {
      console.warn('[cron] D1 binding missing. Skipping cron automations.')
      return
    }

    const automationRepository = new D1AutomationRepository(env.DB, privacyServiceFor(env))
    const contentRepository = new D1ContentRepository(env.DB)
    const seedRepository = new D1SeedRepository(env.DB)
    const seeds = await seedRepository.listActive()
    const { registry, quarantined } = createTolerantSeedRegistry(seeds)
    warnQuarantinedSeeds(quarantined)
    const getSeed = (slug: string) => registry.get(slug) ?? null

    const purgeRepository = new D1SeedMediaPurgeRepository(env.DB)
    // Fresh on every guard call, so no cache wraps it in these contexts.
    const mediaUsageRepository = new D1MediaUsageRepository(env.DB, seedRepository, privacyServiceFor(env))
    const pendingPurges = await purgeRepository.listPendingIds(10)
    const bucket = createBucketProvider(env, env.MEDIA_BASE_URL ?? '')
    const purgeQueue = env.QUEUE
      ? new CloudflareQueueService(env.QUEUE as Queue<QueueMessage>)
      : null
    for (const jobId of pendingPurges) {
      ctx.waitUntil((async () => {
        try {
          const more = await runSeedMediaPurgeStep(jobId, {
            repository: purgeRepository, bucket, clock: SystemClock,
            idGenerator: SystemIdGenerator, mediaUsageRepository,
          })
          if (more) await purgeQueue?.enqueue(SEED_MEDIA_PURGE_JOB, { jobId })
        } catch (error) {
          console.error(`[seed-purge] job ${jobId} failed; cron will retry`, error)
        }
      })())
    }

    const mediaPurgeQueue = new D1MediaPurgeQueue(env.DB, SystemClock)

    if (isRetentionSweepTick(scheduledTime)) {
      ctx.waitUntil((async () => {
        try {
          // Built with the ledger: purge without it would erase with nothing recorded.
          await runRetentionSweep(
            {
              repository: new D1ContentRepository(env.DB, undefined, undefined, undefined, new R2DeletionLedger(bucket), SystemClock),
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

    if (isNotificationPruneTick(scheduledTime)) {
      ctx.waitUntil(
        pruneReadNotifications(env.DB, SystemClock).catch((error) => {
          console.error('[notifications] prune failed; next prune tick retries', error)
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
        idGenerator: SystemIdGenerator,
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
  },
} satisfies ExportedHandler<Env>
