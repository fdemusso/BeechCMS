// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import { GLOBAL_SCOPE, hasPermission, resolvePolicies } from '@beechcms/core'
import type {
  MediaReference,
  MediaUsageIndex,
  MediaUsageReport,
  MediaUsageSource,
  Seed,
} from '@beechcms/core'
import { loadDisplayLocaleConfig, resolveDisplayName } from '../localization/display-name'
import { resolveEffectivePermissions } from '../rbac/effective-permissions'
import type { AppEnv } from '../../types'

const MASKED_TITLE = '••••••••'

type EntryReference = Extract<MediaReference, { kind: 'entry' }>
type TemplateReference = Extract<MediaReference, { kind: 'entry_template' }>
type AvatarReference = Extract<MediaReference, { kind: 'avatar' }>

const SOURCE_KIND_ORDER: Record<MediaUsageSource['kind'], number> = { entry: 0, entry_template: 1, avatar: 2 }

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function sourceSortKey(source: MediaUsageSource): string[] {
  switch (source.kind) {
    case 'entry':
      return [source.seedSlug, source.entryId]
    case 'entry_template':
      return [source.seedSlug, source.templateId]
    case 'avatar':
      return [source.userId]
  }
}

function compareSources(left: MediaUsageSource, right: MediaUsageSource): number {
  const byKind = SOURCE_KIND_ORDER[left.kind] - SOURCE_KIND_ORDER[right.kind]
  if (byKind !== 0) return byKind
  const [leftKeys, rightKeys] = [sourceSortKey(left), sourceSortKey(right)]
  for (let index = 0; index < leftKeys.length; index++) {
    const byPart = compareText(leftKeys[index], rightKeys[index])
    if (byPart !== 0) return byPart
  }
  return 0
}

/** Display name as the actor may see it: localized, then hidden/masked by the display branch's policy. */
function presentTitle(seed: Seed, value: unknown, localeConfig: Parameters<typeof resolveDisplayName>[2]): string | null {
  const displayBranch = seed.branches.find((branch) => branch.alias === seed.displayNameAlias)
  if (displayBranch) {
    const { visibility } = resolvePolicies(displayBranch)
    if (visibility === 'hidden') return null
    if (visibility === 'masked') return value ? MASKED_TITLE : null
  }
  const resolved = resolveDisplayName(seed, value, localeConfig)
  return typeof resolved === 'string' ? resolved : null
}

/**
 * "Used by" of each key, from `index`, as the actor may see it. Sources in seeds the actor cannot read
 * (`content:read` at that seed) are counted in `hiddenCount`, never named. Keys without references get an empty report.
 */
export async function buildMediaUsageReports(
  context: Context<AppEnv>,
  index: MediaUsageIndex,
  keys: readonly string[],
): Promise<MediaUsageReport[]> {
  const effective = await resolveEffectivePermissions(context)
  const seedBySlug = new Map((await context.get('seedRepository').listAll()).map((record) => [record.slug, record.definition]))
  const actorId = context.get('jwtPayload').sub
  const mayNameUsers = actorId !== undefined && hasPermission(effective, 'manage_users', GLOBAL_SCOPE)

  const mayRead = (seedSlug: string): boolean =>
    seedBySlug.has(seedSlug) && hasPermission(effective, 'content:read', seedSlug)

  const referencesByKey = keys.map((key) => index.references.get(key) ?? [])
  const visibleEntries = referencesByKey.flat().filter(
    (reference): reference is EntryReference => reference.kind === 'entry' && mayRead(reference.seedSlug),
  )

  // One title read per seed across every requested key.
  const entryIdsBySeed = new Map<string, Set<string>>()
  for (const { seedSlug, entryId } of visibleEntries) {
    const ids = entryIdsBySeed.get(seedSlug) ?? new Set<string>()
    ids.add(entryId)
    entryIdsBySeed.set(seedSlug, ids)
  }
  const seedsWithVisibleEntries = [...entryIdsBySeed.keys()].flatMap((slug) => seedBySlug.get(slug) ?? [])
  const localeConfig = await loadDisplayLocaleConfig(context.get('siteSettingsRepository'), seedsWithVisibleEntries)
  const titlesBySeed = new Map<string, ReadonlyMap<string, unknown>>()
  for (const [slug, ids] of entryIdsBySeed) {
    const seed = seedBySlug.get(slug)
    if (seed) titlesBySeed.set(slug, await context.get('mediaUsageRepository').readEntryTitles(seed, [...ids]))
  }

  const entrySource = (reference: EntryReference): MediaUsageSource => {
    const seed = seedBySlug.get(reference.seedSlug) as Seed
    const rawTitle = titlesBySeed.get(reference.seedSlug)?.get(reference.entryId)
    return {
      kind: 'entry',
      seedSlug: reference.seedSlug,
      seedLabel: seed.labelPlural ?? seed.label,
      entryId: reference.entryId,
      title: rawTitle === undefined ? null : presentTitle(seed, rawTitle, localeConfig),
      fields: reference.fields.map((alias) => ({
        alias,
        label: seed.branches.find((branch) => branch.alias === alias)?.label ?? alias,
      })),
      state: reference.state,
    }
  }

  const templateSource = async (reference: TemplateReference): Promise<MediaUsageSource> => {
    const seed = seedBySlug.get(reference.seedSlug) as Seed
    const template = await context.get('entryTemplateRepository').get(reference.seedSlug, reference.templateId)
    return {
      kind: 'entry_template',
      seedSlug: reference.seedSlug,
      seedLabel: seed.labelPlural ?? seed.label,
      templateId: reference.templateId,
      name: template?.name ?? null,
    }
  }

  const avatarSource = async (reference: AvatarReference): Promise<MediaUsageSource> => {
    const mayName = reference.userId === actorId || mayNameUsers
    const user = mayName ? await context.get('userRepository').findById(reference.userId) : null
    const fullName = [user?.name, user?.surname].filter(Boolean).join(' ')
    return { kind: 'avatar', userId: reference.userId, name: fullName || null }
  }

  const reports: MediaUsageReport[] = []
  for (const [position, key] of keys.entries()) {
    const sources: MediaUsageSource[] = []
    let hiddenCount = 0
    for (const reference of referencesByKey[position]) {
      if (reference.kind === 'avatar') sources.push(await avatarSource(reference))
      else if (!mayRead(reference.seedSlug)) hiddenCount++
      else sources.push(reference.kind === 'entry' ? entrySource(reference) : await templateSource(reference))
    }
    sources.sort(compareSources)
    reports.push({ key, total: sources.length + hiddenCount, sources, hiddenCount })
  }
  return reports
}
