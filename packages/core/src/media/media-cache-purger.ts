// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** Most prefixes one purge request carries: the smallest limit of the documented plans. */
export const MEDIA_PURGE_BATCH_SIZE = 30

/** Why a file's cached copies must go: it stopped being public, or it no longer exists. */
export type MediaPurgeReason = 'unpublished' | 'deleted'

/** What one `purge` call achieved. Every requested key is in exactly one of the two lists. */
export interface MediaPurgeOutcome {
  /** Keys whose cached copies were dropped. */
  purged: string[]
  /** Keys that were not purged and must be asked again. */
  failed: string[]
  /** The cache provider refused for rate limiting: later batches were not attempted. */
  rateLimited: boolean
}

/**
 * Asks the CDN or edge cache in front of the media route to drop every cached copy of a file (the original and
 * its preset variants). Implementations never throw for a refused or failed request: they report the keys they
 * could not purge so the caller retries them.
 */
export interface IMediaCachePurger {
  /** False when no cache is configured: `purge` then drops nothing and reports every key as purged. */
  readonly enabled: boolean
  purge(keys: readonly string[]): Promise<MediaPurgeOutcome>
}

/** A file whose cached copies are waiting to be purged. */
export interface PendingMediaPurge {
  key: string
  /** Failed attempts so far; drives the retry backoff. */
  attempts: number
}

/**
 * The durable queue of files to purge from the cache. A row survives until its purge succeeded, so a failed or
 * rate-limited purge is never lost.
 */
export interface IMediaPurgeQueue {
  /** Queues `keys`; a key already queued keeps its retry state (a deletion upgrades an `unpublished` row). */
  enqueue(keys: readonly string[], reason: MediaPurgeReason): Promise<void>

  /** Takes up to `limit` due keys and leases them, so a concurrent drain does not take the same ones. */
  claim(limit: number): Promise<PendingMediaPurge[]>

  /** Forgets keys whose purge succeeded. */
  complete(keys: readonly string[]): Promise<void>

  /** Puts claimed keys back to be tried again after a backoff that grows with their attempts. */
  retry(pending: readonly PendingMediaPurge[]): Promise<void>
}
