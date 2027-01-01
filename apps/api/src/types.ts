// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * @module Types
 * Hono app-level type contracts: Cloudflare Worker bindings (`Env`),
 * per-request context values injected by middleware (`Variables`), and
 * the combined `AppEnv` used to type every Hono app/router in the API.
 */

/// <reference types="@cloudflare/workers-types" />
import type { Seed, ContentRepository, IdempotencyRepository, BeechBucket, MediaRepository, SystemStatsRepository, IHashProvider, ITokenService, IUserRepository, ISessionRepository, IPasswordResetTokenRepository, IEmailChangeRepository, IActivityLogger, IActivityLogRepository, INotificationRepository, INotificationService, IWidgetRepository, ISearchRepository, IAnalyticsRepository, ISeedRegistry, IClock, IIdGenerator, IAutomationRunner, IAutomationRepository, IScheduler, BackrefMap, ISiteSettingsRepository, IDemoDataRepository, JwtClaims, ISeedLayoutRepository, ISeedMediaPurgeRepository, IPrivacyRepairRepository, ISeedRepository, ISchemaMutator, IDashboardLayoutRepository, IQueueService, IPrivacyService, IMfaService, IPasswordAttemptGuard, ActorContext, ITimeTrapTokenRepository, IOAuthClientRepository, IOAuthAuthorizationCodeRepository, IOAuthTokenRepository, IOAuthConsentRepository, IRoleGuard, OAuthScope, IRoleRepository, IRoleAssignmentRepository, EffectivePermissions, IInvitationRepository, IAgentIntentRepository, IDeletionLedger, IImageTransformer, IContentViewRepository, IEntryTemplateRepository, IBackrefRepository, IContentRevisionRepository, IMediaReferenceRepository, IMediaUrlSigner, IMediaPurgeQueue, IMediaCachePurger, IMediaUsageRepository, IMediaLibraryRepository } from '@beechcms/core'
import type { IRateLimiterRegistry } from './middleware/rate-limit.middleware'
import type { EmailProviderFactory } from './shared/email'
import type { IntentDispatcher } from './shared/agent-intents/replay'
import type { ISetupChecklistRepository } from './shared/db/repositories/d1-setup-checklist.repository'

/**
 * Cloudflare Worker bindings and environment variables, as declared in `wrangler.toml`.
 * Populated by the Workers runtime; optional fields are unset in some environments (e.g. local dev, tests).
 */
export interface Env {
  /** D1 database binding, the source of truth for all content and system tables. */
  DB: D1Database
  /** Cloudflare Workers AI binding for embeddings / LLMs. */
  AI?: any
  /** Cloudflare R2 bucket binding for compiled search vectors and manifests. */
  SEARCH_R2?: R2Bucket
  /** Secret used to sign and verify JWTs. */
  JWT_SECRET: string
  /**
   * Operator secret that creating the first account requires outside `ENV=development`. Unset: setup is closed.
   * Useless once an account exists.
   */
  SETUP_TOKEN?: string
  /**
   * Keys that sign and check the read grants of private media: comma-separated `id:secret` entries (at most 3, id of
   * letters, digits, `-`, `_`; secret of 16+ characters). The first signs, every one verifies. Unset: one key
   * `default`, derived from `JWT_SECRET`.
   * @see docs/features/media-engine.md#who-can-read-a-file
   */
  MEDIA_SIGNING_KEYS?: string
  /** Expected `iss` claim on issued/verified JWTs. */
  JWT_ISSUER?: string
  /** Expected `aud` claim on issued/verified JWTs. */
  JWT_AUDIENCE?: string
  /** Native Cloudflare R2 bucket binding for media storage. */
  MEDIA_BUCKET?: R2Bucket
  /** R2-compatible access key ID for media storage. */
  R2_ACCESS_KEY_ID?: string
  /** R2-compatible secret access key for media storage. */
  R2_SECRET_ACCESS_KEY?: string
  /** R2-compatible S3 API endpoint. */
  R2_ENDPOINT?: string
  /** R2 bucket name used for media uploads. */
  R2_BUCKET_NAME?: string
  /** Rate limiter binding for the login endpoint. */
  LOGIN_RATE_LIMITER?: RateLimit
  /** Rate limiter binding for the token refresh endpoint. */
  REFRESH_RATE_LIMITER?: RateLimit
  /** Rate limiter binding for public (API-key) read endpoints. */
  PUBLIC_READ_RATE_LIMITER?: RateLimit
  /** Rate limiter binding for public (API-key) write endpoints. */
  PUBLIC_WRITE_RATE_LIMITER?: RateLimit
  /** Comma-separated list of allowed CORS origins. */
  CORS_ORIGINS?: string
  /** Publishable key: read-only Public API access (GET/HEAD/OPTIONS), safe in a browser. Local value `beech_pk_dev`. */
  BEECH_PUBLISHABLE_KEY?: string
  /** Secret key: full Public API access (every method), server-side only. Lives in `.dev.vars` / `wrangler secret put`. */
  BEECH_SECRET_KEY?: string
  /** When set, restricts the public API to `published` status entries only. */
  PUBLIC_PUBLISHED_ONLY?: string
  /** Seconds a client may reuse a public read without revalidating. Unset or 0: always revalidate (cheap `304`). */
  PUBLIC_READ_MAX_AGE?: string
  /** TTL, in seconds, for public API idempotency keys. */
  PUBLIC_IDEMPOTENCY_TTL_SECONDS?: string
  /** Base URL used to build public media asset URLs. */
  MEDIA_BASE_URL?: string
  /** CDN URL prepended to media asset URLs when serving through a CDN. */
  MEDIA_CDN_URL?: string
  /** Cloudflare zone that serves the media hostnames. With `CF_API_TOKEN`, files that stop being public are purged from its cache. */
  CF_ZONE_ID?: string
  /** Cloudflare API token with only the Cache Purge permission on `CF_ZONE_ID`. Secret. */
  CF_API_TOKEN?: string
  /** Maximum accepted upload size, in bytes. */
  MAX_UPLOAD_BYTES?: string
  /**
   * Cloudflare Images binding. When present, `GET /api/media/:key?preset=…` transforms at the edge;
   * when absent the route serves the original with `X-Beech-Media-Transform: passthrough-unsupported`.
   */
  IMAGES?: ImagesBinding
  /**
   * JSON object merged by name over DEFAULT_MEDIA_PRESETS from @beechcms/core; `null` removes a preset.
   * Deliberately absent from wrangler.jsonc `vars`: unset must mean "defaults", exactly like MAX_UPLOAD_BYTES.
   */
  MEDIA_PRESETS?: string
  /** Ceiling in pixels on either side of a derived variant. Unset → DEFAULT_MEDIA_MAX_DIMENSION; capped at ABSOLUTE_MAX_MEDIA_DIMENSION. */
  MEDIA_MAX_DIMENSION?: string
  /**
   * Maximum rows a single synchronous export may stream. Optional; falls back to
   * `DEFAULT_EXPORT_MAX_ROWS` from @beechcms/core. Deliberately absent from
   * wrangler.jsonc `vars`, exactly like MAX_UPLOAD_BYTES: an operator sets it per
   * deployment, and an unset binding must mean "use the default", not "no limit".
   */
  EXPORT_MAX_ROWS?: string
  /**
   * Ceiling in bytes on an import file. Unset falls back to DEFAULT_IMPORT_MAX_BYTES.
   * Deliberately absent from wrangler.jsonc `vars`, exactly like MAX_UPLOAD_BYTES.
   */
  IMPORT_MAX_BYTES?: string
  /**
   * Rows one queue invocation processes before persisting its cursor and re-enqueuing.
   * Unset falls back to DEFAULT_IMPORT_CHUNK_ROWS from @beechcms/core.
   */
  IMPORT_CHUNK_ROWS?: string
  /** API key for the Resend transactional email provider. */
  RESEND_API_KEY?: string
  /** Same as `RESEND_API_KEY`, and wins over it when both are set. */
  EMAIL_API_KEY?: string
  /** Public base URL of the dashboard app, used in outbound email links. */
  APP_URL?: string
  /** Default `From` address for outbound email. */
  EMAIL_FROM?: string
  /** Selects the email transport (e.g. `resend`, `smtp`). */
  EMAIL_PROVIDER?: string
  /** SMTP host, used when `EMAIL_PROVIDER` is SMTP. */
  SMTP_HOST?: string
  /** SMTP port, used when `EMAIL_PROVIDER` is SMTP. */
  SMTP_PORT?: string
  /** URL of a webhook-capture service used in dev/testing to inspect outbound webhook calls. */
  WEBHOOK_TESTER_URL?: string
  /** Rate limiter binding for the forgot-password endpoint. */
  FORGOT_PASSWORD_RATE_LIMITER?: RateLimit
  /** Rate limiter binding for the reset-password endpoint. */
  RESET_PASSWORD_RATE_LIMITER?: RateLimit
  /** Rate limiter binding for the first-admin setup endpoint. */
  SETUP_RATE_LIMITER?: RateLimit
  /** Deployment environment name (e.g. `development`, `production`). */
  ENV?: string
  /** `'true'` replaces every rate limiter with a no-op. Honoured only when `ENV` is `development`; used by the k6 load suite. */
  DISABLE_RATE_LIMITS?: string
  /** Default date format string used for display/formatting purposes. */
  DATE_FORMAT?: string
  /** Static assets binding, serving the dashboard SPA in production. */
  ASSETS?: Fetcher
  /** Cloudflare Queue binding for async job dispatch. */
  QUEUE?: Queue
  /** Auth token for the QStash scheduling/delivery service. */
  QSTASH_TOKEN?: string
  /** Base URL of the QStash API. */
  QSTASH_URL?: string
  /** Public base URL the worker is reachable at, used by QStash to call back the webhook (e.g. an ngrok tunnel in dev). Falls back to APP_URL. */
  QSTASH_CALLBACK_URL?: string
  /** Current QStash signing key, used to verify inbound webhook signatures. */
  QSTASH_CURRENT_SIGNING_KEY?: string
  /** Next QStash signing key, accepted during key rotation. */
  QSTASH_NEXT_SIGNING_KEY?: string
  /** Master key used for Application-Level Encryption (ALE). */
  PRIVACY_MASTER_KEY?: string
  /** 64 hex chars (32 random bytes). Encrypts stored TOTP secrets; never stored in D1. Changing it makes every MFA enrolment unreadable. */
  MFA_ENCRYPTION_KEY?: string
  /** Secret used to sign and verify public form time-trap tokens. */
  PUBLIC_TIME_TRAP_SECRET?: string
  /** Comma-separated list of allowed origins for public submissions. */
  ALLOWED_ORIGINS?: string
}

/**
 * Authentication material carried by a request that authenticated with an OAuth 2.1
 * access token instead of the dashboard admin JWT.
 *
 * `null` means the request authenticated with the admin JWT (or, on routers where
 * `authMiddleware` is not registered, did not authenticate at all). The scope gate
 * treats `null` as "not an OAuth request" and lets it through unchanged, so admin
 * dashboard behaviour is never affected by scope enforcement.
 */
export interface OAuthGrantContext {
  /** Client that presented the access token (`oauth_tokens.client_id`). */
  clientId: string
  /** Resource owner the token acts for (`oauth_tokens.user_id`). */
  userId: string
  /** Scopes frozen into the token record at issuance time. Never re-derived per request. */
  scope: OAuthScope[]
}

/**
 * Per-request context values (`c.get(...)` / `c.set(...)`), injected by middleware
 * before route handlers run. Every entry here must be set by some middleware on the request path.
 */
export interface Variables {
  /** Caller/actor context (public vs authenticated user vs system). */
  actor?: ActorContext
  /** Decoded JWT claims of the authenticated user. */
  jwtPayload: JwtClaims
  /**
   * Set by `authMiddleware({ acceptOAuth: true })`. Non-null only when the request
   * presented an OAuth access token. Read by `oauthScopeMiddleware()`.
   */
  oauthGrant: OAuthGrantContext | null
  /** Application-level privacy and encryption service. */
  privacyService: IPrivacyService
  /** TOTP second-factor state machine (enrolment, verification, replay protection). */
  mfaService: IMfaService
  /** Durable per-account window of password checks, shared by every isolate. */
  passwordAttemptGuard: IPasswordAttemptGuard
  /** GDPR erasure log, stored outside D1 so a restore cannot rewind it. */
  deletionLedger: IDeletionLedger
  /** Looks up a Seed definition by slug from the loaded schema. */
  getSeed: (slug: string) => Seed | null
  /** Registry of all loaded Seed definitions. */
  seedRegistry: ISeedRegistry
  /** Repository for reading/writing content entries. */
  repository: ContentRepository
  /** Repository for idempotency key storage (dedupes retried writes). */
  idempotencyRepository: IdempotencyRepository
  /** Media storage bucket abstraction (R2-backed). */
  bucket: BeechBucket
  /** Edge image transformer; `null` when the runtime has no `IMAGES` binding. Set by `storageMiddleware`. */
  imageTransformer: IImageTransformer | null
  /** Repository for media asset metadata. */
  mediaRepository: MediaRepository
  /** Index of the files a public field of a live entry references; decides which files are public. */
  mediaReferenceRepository: IMediaReferenceRepository
  /** Durable queue of files whose CDN cache copies must be purged. */
  mediaPurgeQueue: IMediaPurgeQueue
  /** Purges queued files from the CDN cache; a no-op without `CF_ZONE_ID` and `CF_API_TOKEN`. */
  mediaCachePurger: IMediaCachePurger
    /** Mints and checks the read grants of private files; `null` without a `MEDIA_SIGNING_KEYS` or `JWT_SECRET`. Set by `storageMiddleware`. */
  mediaUrlSigner: IMediaUrlSigner | null
  /** Repository for aggregate system/dashboard statistics. */
  systemStatsRepository: SystemStatsRepository
  /** Password hashing provider. */
  hashProvider: IHashProvider
  /** Issues and verifies auth tokens (JWT access/refresh). */
  tokenService: ITokenService
  /** Repository for user accounts. */
  userRepository: IUserRepository
  /** Repository for auth sessions. */
  sessionRepository: ISessionRepository
  /** Repository for password reset tokens. */
  passwordResetTokenRepository: IPasswordResetTokenRepository
  emailChangeRepository: IEmailChangeRepository
  /** Registry of configured rate limiters, keyed by route/binding. */
  rateLimiters: IRateLimiterRegistry
  /** Records activity log entries for auditing. */
  activityLogger: IActivityLogger
  /** Repository for reading activity log entries. */
  activityLogRepository: IActivityLogRepository
  /** Repository for user notifications. */
  notificationRepository: INotificationRepository
  /** Dispatches notifications (in-app, email, etc). */
  notificationService: INotificationService
  /** Repository for dashboard widget configuration. */
  widgetRepository: IWidgetRepository
  /** Repository backing full-text/content search. */
  searchRepository: ISearchRepository
  /** Repository for analytics event storage/queries. */
  analyticsRepository: IAnalyticsRepository
  /** Repository for content scan results (e.g. broken links, validation issues). */
  mediaUsageRepository: IMediaUsageRepository
  /** Clock abstraction, used instead of `Date.now()` for testability. */
  clock: IClock
  /** Generates unique IDs for new records. */
  idGenerator: IIdGenerator
  /** Repository for automation (workflow) definitions. */
  automationRepository: IAutomationRepository
  /** Executes automation runs. */
  automationRunner: IAutomationRunner
  /** Builds the email service of the project; `undefined` when it uses a built-in one. Read it through `mailTransportOf`. */
  emailProviderFactory: EmailProviderFactory | undefined
  /** Schedules deferred/delayed jobs. */
  scheduler: IScheduler
  /** Enqueues async jobs onto the Queue binding. */
  queue: IQueueService
  /** Map of reverse relation references, used to resolve backrefs between content types. */
  backrefMap: BackrefMap
  /** Repository for global site settings. */
  siteSettingsRepository: ISiteSettingsRepository
  /** Repository for demo/seed data generation. */
  demoDataRepository: IDemoDataRepository
  /** Repository tracking onboarding/setup checklist completion. */
  setupChecklistRepository: ISetupChecklistRepository
  /** Repository for per-seed layout configuration (form/list layouts). */
  seedLayoutRepository: ISeedLayoutRepository
  /** Repository for shared, ordered dashboard view instances (`seed_views`). */
  contentViewRepository: IContentViewRepository
  /** Repository for shared per-seed entry templates (`entry_templates`). */
  entryTemplateRepository: IEntryTemplateRepository
  /** Library view of media files and their virtual folders. */
  mediaLibraryRepository: IMediaLibraryRepository
  /** Revisions that key the public read edge cache; written by triggers, read per public read. */
  contentRevisionRepository: IContentRevisionRepository
  /** Repository for Seed (content type) definitions themselves. */
  seedRepository: ISeedRepository
  seedMediaPurgeRepository: ISeedMediaPurgeRepository
  /** State of the jobs that protect rows stored before their field was. */
  privacyRepairRepository: IPrivacyRepairRepository
  /** Applies schema mutations (create/alter/drop) to the database. */
  schemaMutator: ISchemaMutator
  /** Repository for dashboard layout configuration. */
  dashboardLayoutRepository: IDashboardLayoutRepository
  /** Repository for single-use time-trap token deduplication. */
  timeTrapTokenRepository: ITimeTrapTokenRepository
  /** Registry of OAuth clients authorized to use the authorization-code flow. */
  oauthClientRepository: IOAuthClientRepository
  /** Repository for single-use OAuth authorization codes (hash-only). */
  oauthAuthorizationCodeRepository: IOAuthAuthorizationCodeRepository
  /** Repository for OAuth access/refresh tokens (hash-only). */
  oauthTokenRepository: IOAuthTokenRepository
  /** Repository for per-(client,user) OAuth scope consents. */
  oauthConsentRepository: IOAuthConsentRepository
  /** Arbitrates which requested scopes a user's role may grant. Sole role-authorization seam in the OAuth flow. */
  roleGuard: IRoleGuard
  /** Storage for roles and their permission bundles. Read by RBAC enforcement from the next sprint on. */
  roleRepository: IRoleRepository
  /** Storage for (user, role, scope) assignments, decay-filtered on read. */
  roleAssignmentRepository: IRoleAssignmentRepository
  /** Repository for single-use onboarding invitations (hash-only). */
  invitationRepository: IInvitationRepository
  /** Repository for agent intents: risky OAuth requests stored for a human decision. */
  agentIntentRepository: IAgentIntentRepository
  /** In-process dispatcher into the whole app; set by `agentIntentGate`, read only by the approve handler. */
  intentDispatcher: IntentDispatcher
  /** Repository for reading back-references (entries that relate to a target entry). */
  backrefRepository: IBackrefRepository
  /**
   * The caller's folded authority, memoized by `resolveEffectivePermissions()`.
   * Absent until something on the request path asks for it.
   */
  effectivePermissions?: EffectivePermissions
}

/** Combined Hono generic type (`Bindings` + `Variables`) used to type every app/router in the API. */
export type AppEnv = { Bindings: Env; Variables: Variables }
