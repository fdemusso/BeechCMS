// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { Context } from 'hono'
import type { AgentOperationSpec, ContentRepository, Seed } from '@beechcms/core'
import type { AppEnv } from '../../types'
import { resolveIfMatch } from '../utils/occ'
import { pathParams } from './summary'

/** The conditional headers an intent carries from the request to its replay. */
export interface IntentPreconditions {
  ifMatch: string | null
  ifNoneMatch: string | null
}

type VersionReader = (repository: ContentRepository, seed: Seed, entryId: string) => Promise<number | null>

const entryVersion: VersionReader = (repository, seed, entryId) => repository.getEntryVersion(seed, entryId)

/** Operations whose handler reads `If-Match` but runs without it; keyed by catalog operation id. */
const VERSION_READERS: Readonly<Record<string, VersionReader>> = Object.freeze({
  'content.update': entryVersion,
  'content.delete': entryVersion,
  'drafts.publish': (repository, seed, entryId) => repository.getPublishVersion(seed, entryId),
})

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** `If-Match` and `If-None-Match` exactly as the request carries them. */
export function readPreconditions(context: Context<AppEnv>): IntentPreconditions {
  return {
    ifMatch: context.req.header('If-Match') ?? null,
    ifNoneMatch: context.req.header('If-None-Match') ?? null,
  }
}

/**
 * The preconditions to store with an intent.
 *
 * @remarks
 * A direct request without a version writes over whatever is there at that moment. An intent runs minutes later, so
 * when the handler would find no version to check, the one the content has now is stored in its place: the approval
 * then fails if anyone wrote in between. An entry that does not exist has no version, and the replay answers 404.
 *
 * @param context - The request context, for the headers and the repository.
 * @param operation - The matched `agent` operation.
 * @param input - The request pathname and parsed JSON body.
 */
export async function buildIntentPreconditions(
  context: Context<AppEnv>,
  operation: AgentOperationSpec,
  input: { pathname: string; body: unknown },
): Promise<IntentPreconditions> {
  const received = readPreconditions(context)
  const readVersion = VERSION_READERS[operation.id]
  if (!readVersion) return received

  // Only `content.update` also accepts the version in the body.
  const isObject = typeof input.body === 'object' && input.body !== null
  const body = operation.id === 'content.update' && isObject ? (input.body as Record<string, unknown>) : {}
  if (resolveIfMatch(context, body) !== undefined) return received

  const { slug, id } = pathParams(operation.path, input.pathname)
  const seed = context.get('getSeed')(decoded(slug))
  const version = seed ? await readVersion(context.get('repository'), seed, decoded(id)) : null
  return version === null ? received : { ...received, ifMatch: `"${version}"` }
}
