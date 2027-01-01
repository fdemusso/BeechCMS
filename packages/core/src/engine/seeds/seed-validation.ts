// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Branch, Seed } from '../types.js'
import { isValidRetentionDays, MAX_RETENTION_DAYS } from '../../content/retention.js'
import { AUTOMATION_RESERVED_WORDS } from '../../automations/automations-grammar-words.js'
import {
  blindIndexOwner,
  ftsTableName,
  indexableSearchBranches,
  isBranchType,
  isMultiRelation,
  junctionTableName,
  ON_DELETE_RULES,
  SYSTEM_COLUMNS,
} from '../ddl/ddl.js'
import { findTableCollisions } from '../ddl/name-collisions.js'
import { isRequiredSingleRelation } from '../relations/delete-rule.js'
import { SEED_SLUG_RE } from './seed-slug.js'
import { LOCALIZABLE_BRANCH_TYPES } from '../localization/localization.js'
import { resolveClassification } from '../privacy/policies.js'
import { sortSeedsByDependencies } from './seed-registry.js'
import { isImageMediaBranch } from '../../dashboard-layout/seed-layout.js'
import { isCompositeBranch, SUBFIELD_DISALLOWED_TYPES } from '../validation/composite-branch.js'
import { tagOptionsIssues } from './tag-options.js'
import { fieldConstraintIssues } from './field-constraint-rules.js'
import { SQL_RESERVED_WORDS } from '../sql-reserved-words.js'
import { dashboardIconWarning } from './dashboard-icons.js'

const BRANCH_ID_RE = /^br_[A-Za-z0-9]+$/

/**
 * Allowed charset for a branch alias. An alias becomes a raw SQL column name in
 * CREATE TABLE / ADD COLUMN / CREATE INDEX and in SELECT/WHERE/ORDER BY clauses
 * (see engine.ts), so it MUST be restricted to a safe identifier charset to
 * prevent DDL/query injection. Exported so the seeds API rename route reuses the
 * exact same guard — do not inline a divergent copy.
 */
export const BRANCH_ALIAS_RE = /^[a-z][a-zA-Z0-9_]*$/

/**
 * Reason a branch alias is reserved, or `null` when free to use.
 * Single source for seed validation and the branch rename route. Names that are taken only in some seeds are
 * {@link branchColumnConflict}'s job. SQLite ignores the case of a column name, and so does this check.
 */
export function reservedBranchAliasReason(alias: string): string | null {
  const column = alias.toLowerCase()
  if (SYSTEM_COLUMNS.has(column)) {
    return `branch '${alias}' collides with reserved system column. ` +
      `System columns (id, slug, status, created_at, updated_at, deleted_at) cannot be used as branch aliases.`
  }
  if (column === 'rowid') {
    return `branch '${alias}' uses reserved alias. SQLite uses this name for the internal number of a row.`
  }
  if (AUTOMATION_RESERVED_WORDS.has(alias)) {
    return `branch '${alias}' uses reserved alias. ` +
      `This word is used by the automation template grammar.`
  }
  if (SQL_RESERVED_WORDS.has(column)) {
    return `branch '${alias}' uses SQL reserved keyword. ` +
      `Please pick a different alias to prevent database errors.`
  }
  return null
}

/**
 * Reason the column of `branch` would collide with one the engine creates for this seed, or `null`. It depends on
 * the definition: `rank` is free on a number field and taken on a searchable text.
 */
export function branchColumnConflict(branch: Branch, seed: Pick<Seed, 'slug' | 'allowDrafts' | 'branches'>): string | null {
  const encrypted = blindIndexOwner(seed, branch.alias)
  if (encrypted) {
    return `branch '${branch.alias}' has the name of the column that holds the blind index of '${encrypted.alias}'. Rename it.`
  }
  if (isMultiRelation(branch)) return null

  const column = branch.alias.toLowerCase()
  const searchable = indexableSearchBranches({ branches: [branch] }).length > 0
  if (seed.allowDrafts && (column === 'entry_id' || column === 'live_snapshot_at')) {
    return `branch '${branch.alias}' has the name of a system column of the drafts table. Rename it, or turn drafts off.`
  }
  if (searchable && ['entry_id', 'rank', ftsTableName(seed)].includes(column)) {
    return `branch '${branch.alias}' has a name the search index reserves. Rename it, or turn its search off.`
  }
  return null
}

/** Re-exported so route handlers and validation functions reuse the exact same guard. */
export { SEED_SLUG_RE }
export const SLUG_RE = SEED_SLUG_RE


export interface SeedValidationIssue {
  slug: string
  messages: string[]
  fatal: boolean
}

/**
 * Pure, console-free, throw-free validation of a seed set.
 * The single seed being created/edited should be validated in the context of
 * the full active set: call validateSeedDefinitions([...otherActiveSeeds, edited]).
 */
export function validateSeedDefinitions(seeds: Seed[]): SeedValidationIssue[] {
  const result: SeedValidationIssue[] = []

  // ── Fatal 1: missing or unknown relation targets ─────────────────────────
  const slugSet = new Set(seeds.map(s => s.slug))
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (branch.type !== 'relation') continue
      if (!branch.targetSeed) {
        messages.push(`branch '${branch.alias}' is a relation and requires a targetSeed`)
      } else if (!slugSet.has(branch.targetSeed)) {
        messages.push(`branch '${branch.alias}' targets unknown seed '${branch.targetSeed}'`)
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 1b: relation avatarSource must name an image file branch of the target ──
  const seedBySlug = new Map(seeds.map(s => [s.slug, s]))
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (branch.avatarSource === undefined) continue
      if (branch.type !== 'relation') {
        messages.push(`branch '${branch.alias}' sets avatarSource but is not a relation`)
        continue
      }
      // An unknown target is already reported by Fatal 1.
      const target = branch.targetSeed ? seedBySlug.get(branch.targetSeed) : undefined
      if (!target) continue
      const source = target.branches.find(b => b.alias === branch.avatarSource)
      if (!source || !isImageMediaBranch(source)) {
        messages.push(
          `branch '${branch.alias}' avatarSource '${branch.avatarSource}' must be a single image file branch of seed '${target.slug}'`,
        )
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 1c: values the DDL writes as they are ──────────────────────────
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (!isBranchType(branch.type)) {
        messages.push(`branch '${branch.alias}' has unknown type '${branch.type}'`)
      }
      if (branch.onDelete != null && !ON_DELETE_RULES.has(branch.onDelete)) {
        messages.push(`branch '${branch.alias}': onDelete must be one of ${[...ON_DELETE_RULES].join(', ')}.`)
      }
      if (branch.type === 'relation' && branch.targetSeed && !SEED_SLUG_RE.test(branch.targetSeed)) {
        messages.push(`branch '${branch.alias}': targetSeed '${branch.targetSeed}' is not a valid seed slug`)
      }
      if (branch.type === 'relation' && !isMultiRelation(branch)) {
        const { classification, storage } = resolveClassification(branch)
        if (storage !== 'plain') {
          messages.push(
            `branch '${branch.alias}': a relation cannot be '${classification}': its column holds the id of the ` +
            `related entry, which encryption or hashing would break.`,
          )
        }
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 2: SET NULL on a relation that cannot be emptied ───────────────
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (isMultiRelation(branch) && branch.onDelete === 'SET NULL') {
        messages.push(
          `Branch '${branch.alias}': multi-relations cannot use ON DELETE SET NULL. ` +
          `Use 'CASCADE' or 'RESTRICT'.`,
        )
      }
      if (branch.type === 'relation' && isRequiredSingleRelation(branch) && branch.onDelete === 'SET NULL') {
        messages.push(
          `Branch '${branch.alias}': a required relation cannot use ON DELETE SET NULL, because it cannot be left empty. ` +
          `Use 'RESTRICT' (the default) or 'CASCADE', or make the relation optional.`,
        )
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 3: table name collisions / length ──────────────────────────────
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (!isMultiRelation(branch)) continue
      const name = junctionTableName(seed.slug, branch.alias)
      if (name.length > 256) {
        messages.push(`Junction table name '${name}' exceeds 256 characters (${name.length})`)
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }
  for (const [slug, messages] of findTableCollisions(seeds)) result.push({ slug, messages, fatal: true })

  // ── Fatal 4: dependency cycles ────────────────────────────────────────────
  const hasUnknownTargets = result.some(e => e.fatal)
  if (!hasUnknownTargets) {
    try {
      sortSeedsByDependencies(seeds)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const cycleMatch = msg.match(/Cyclic dependency detected among seeds: (.*)/)
      if (cycleMatch) {
        const cycleSlugs = cycleMatch[1].split(', ')
        for (const slug of cycleSlugs) {
          result.push({ slug, messages: [msg], fatal: true })
        }
      } else {
        result.push({ slug: '<graph>', messages: [msg], fatal: true })
      }
    }
  }

  // ── Fatal 5: branch id format / uniqueness ───────────────────────────────
  for (const seed of seeds) {
    const messages: string[] = []
    const idsInSeed = new Set<string>()
    for (const branch of seed.branches) {
      if (!branch.id || !BRANCH_ID_RE.test(branch.id)) {
        messages.push(
          `branch '${branch.alias}' has invalid id '${branch.id}'. Expected format ^br_[A-Za-z0-9]+$.`,
        )
      } else if (idsInSeed.has(branch.id)) {
        messages.push(`duplicate branch id '${branch.id}'`)
      }
      if (branch.id) idsInSeed.add(branch.id)

      // Alias becomes a raw SQL column name — reject anything outside the safe
      // identifier charset before it can reach DDL/query string interpolation.
      if (typeof branch.alias !== 'string' || !BRANCH_ALIAS_RE.test(branch.alias)) {
        messages.push(
          `branch alias '${branch.alias}' is invalid. Expected format ${BRANCH_ALIAS_RE.source} ` +
          `(lowercase letter followed by alphanumeric characters or underscores).`,
        )
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 6: reserved aliases ─────────────────────────────────────────────
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      // An alias that is not a string is reported by Fatal 5.
      if (typeof branch.alias !== 'string') continue
      const reason = reservedBranchAliasReason(branch.alias) ?? branchColumnConflict(branch, seed)
      if (reason) messages.push(reason)
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 10: composite (repeater / group) sub-field constraints ─────────
  {
    for (const seed of seeds) {
      const messages: string[] = []
      for (const branch of seed.branches) {
        if (!isCompositeBranch(branch)) continue
        if (branch.type === 'group' && (branch.fields ?? []).length === 0) {
          // Fatal 10b
          messages.push(`branch '${branch.alias}': a group needs at least one sub-field in 'fields'.`)
        }
        const subIds = new Set<string>()
        const subAliases = new Set<string>()
        for (const sub of branch.fields ?? []) {
          if (SUBFIELD_DISALLOWED_TYPES.has(sub.type)) {
            messages.push(
              `branch '${branch.alias}': sub-field '${sub.alias}' has disallowed type '${sub.type}'. ` +
              `Sub-fields of a ${branch.type} cannot be 'repeater', 'group' or 'relation'.`,
            )
          }

          if (!sub.id || !BRANCH_ID_RE.test(sub.id)) {
            messages.push(
              `branch '${branch.alias}': sub-field '${sub.alias}' has invalid id '${sub.id}'. ` +
              `Expected format ^br_[A-Za-z0-9]+$.`,
            )
          } else if (subIds.has(sub.id)) {
            messages.push(`branch '${branch.alias}': duplicate sub-field id '${sub.id}'`)
          }
          if (sub.id) subIds.add(sub.id)

          if (typeof sub.alias !== 'string' || !BRANCH_ALIAS_RE.test(sub.alias)) {
            messages.push(
              `branch '${branch.alias}': sub-field alias '${sub.alias}' is invalid. ` +
              `Expected format ${BRANCH_ALIAS_RE.source}.`,
            )
          } else if (subAliases.has(sub.alias)) {
            messages.push(`branch '${branch.alias}': duplicate sub-field alias '${sub.alias}'`)
          }
          subAliases.add(sub.alias)
        }
      }
      if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
    }
  }

  // ── Warning 7: duplicate slug ─────────────────────────────────────────────
  {
    const slugsSeen = new Set<string>()
    for (const seed of seeds) {
      const messages: string[] = []
      if (slugsSeen.has(seed.slug)) {
        messages.push(`duplicate slug "${seed.slug}" — each seed must have a unique slug`)
      }
      slugsSeen.add(seed.slug)
      if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: false })
    }
  }

  // ── Fatal 8: duplicate branch alias within a seed ─────────────────────────
  for (const seed of seeds) {
    const messages: string[] = []
    const aliasesSeen = new Map<string, string>()
    for (const { alias } of seed.branches) {
      const column = String(alias).toLowerCase()
      const first = aliasesSeen.get(column)
      if (first === undefined) aliasesSeen.set(column, alias)
      else if (first === alias) messages.push(`duplicate branch alias "${alias}"`)
      else messages.push(`duplicate branch alias "${alias}": SQLite ignores case, so it names the same column as "${first}"`)
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 9: displayNameAlias not in branches ───────────────────────────
  for (const seed of seeds) {
    const allAliases = new Set(seed.branches.map(b => b.alias))
    if (!allAliases.has(seed.displayNameAlias)) {
      result.push({
        slug: seed.slug,
        messages: [`displayNameAlias "${seed.displayNameAlias}" not found in branches`],
        fatal: true,
      })
    }
  }

  // ── Fatal 11 / Warning 10: repeater cardinality bounds ───────────────────
  {
    for (const seed of seeds) {
      const fatals: string[] = []
      const warnings: string[] = []
      for (const branch of seed.branches) {
        const hasBounds = branch.minItems !== undefined || branch.maxItems !== undefined
        if (!hasBounds) continue

        if (branch.type !== 'repeater') {
          warnings.push(
            `branch '${branch.alias}': minItems/maxItems are ignored on type ` +
            `'${branch.type}' (repeater-only).`,
          )
          continue
        }
        for (const [key, val] of [['minItems', branch.minItems], ['maxItems', branch.maxItems]] as const) {
          if (val !== undefined && (!Number.isInteger(val) || val < 0)) {
            fatals.push(`branch '${branch.alias}': ${key} must be a non-negative integer (got ${val}).`)
          }
        }
        if (
          Number.isInteger(branch.minItems) && Number.isInteger(branch.maxItems) &&
          (branch.minItems as number) > (branch.maxItems as number)
        ) {
          fatals.push(
            `branch '${branch.alias}': minItems (${branch.minItems}) must be <= maxItems (${branch.maxItems}).`,
          )
        }
      }
      if (fatals.length > 0) result.push({ slug: seed.slug, messages: fatals, fatal: true })
      if (warnings.length > 0) result.push({ slug: seed.slug, messages: warnings, fatal: false })
    }
  }

  // ── Fatal 12: displayNameAlias format validation ───────────────────────────
  for (const seed of seeds) {
    if (typeof seed.displayNameAlias !== 'string' || !BRANCH_ALIAS_RE.test(seed.displayNameAlias)) {
      result.push({
        slug: seed.slug,
        messages: [
          `displayNameAlias '${seed.displayNameAlias}' is invalid. Expected format ${BRANCH_ALIAS_RE.source} ` +
          `(lowercase letter followed by alphanumeric characters or underscores).`,
        ],
        fatal: true,
      })
    } else if (SYSTEM_COLUMNS.has(seed.displayNameAlias.toLowerCase())) {
      result.push({
        slug: seed.slug,
        messages: [
          `displayNameAlias '${seed.displayNameAlias}' collides with reserved system column. ` +
          `System columns (id, slug, status, created_at, updated_at) cannot be used as displayNameAlias.`,
        ],
        fatal: true,
      })
    } else if (SQL_RESERVED_WORDS.has(seed.displayNameAlias.toLowerCase())) {
      result.push({
        slug: seed.slug,
        messages: [
          `displayNameAlias '${seed.displayNameAlias}' uses SQL reserved keyword. ` +
          `Please pick a different alias to prevent database errors.`,
        ],
        fatal: true,
      })
    }
  }

  // ── Fatal 13: retentionDays validation ─────────────────────────────────────
  for (const seed of seeds) {
    if (seed.retentionDays !== undefined && !isValidRetentionDays(seed.retentionDays)) {
      result.push({
        slug: seed.slug,
        messages: [
          `retentionDays must be an integer between 0 and ${MAX_RETENTION_DAYS} (0 = never purge; got ${seed.retentionDays}).`,
        ],
        fatal: true,
      })
    }
  }

  // ── Fatal 14: publicEdit validation ─────────────────────────────────────────
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (branch.policies?.publicEdit !== undefined && typeof branch.policies.publicEdit !== 'boolean') {
        messages.push(`branch '${branch.alias}': policies.publicEdit must be a boolean`)
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 15: seed slug format validation ─────────────────────────────────
  for (const seed of seeds) {
    if (typeof seed.slug !== 'string' || !SEED_SLUG_RE.test(seed.slug)) {
      result.push({
        slug: seed.slug,
        messages: [
          `slug '${seed.slug}' is invalid. Expected format ${SEED_SLUG_RE.source} ` +
          `(lowercase letters, numbers, and underscores only).`,
        ],
        fatal: true,
      })
    }
  }

  // ── Fatal 17: field-level localization constraints ─────────────────────────
  // A localized value is a readable locale dictionary. Encrypted or hashed storage turns it into an
  // opaque blob: per-locale extraction would be meaningless and would break decryption. A sub-field of a
  // repeater or group may be localized, and then the same rule applies to the container's storage.
  for (const seed of seeds) {
    const messages: string[] = []
    for (const branch of seed.branches) {
      if (branch.localized !== undefined && typeof branch.localized !== 'boolean') {
        messages.push(`branch '${branch.alias}': localized must be a boolean`)
      } else if (branch.localized === true) {
        if (!LOCALIZABLE_BRANCH_TYPES.has(branch.type)) {
          messages.push(
            `branch '${branch.alias}': localized is only supported on text, richtext and json branches ` +
            `(got '${branch.type}').`,
          )
        } else {
          const { classification, storage } = resolveClassification(branch)
          if (storage !== 'plain') {
            messages.push(
              `branch '${branch.alias}': localized cannot be combined with '${classification}' classification ` +
              `(values are stored ${storage === 'encrypt' ? 'encrypted' : 'hashed'}).`,
            )
          }
        }
      }
      let hasLocalizedSubField = false
      for (const sub of branch.fields ?? []) {
        if (sub.localized !== undefined && typeof sub.localized !== 'boolean') {
          messages.push(`branch '${branch.alias}': sub-field '${sub.alias}': localized must be a boolean`)
        } else if (sub.localized === true) {
          if (LOCALIZABLE_BRANCH_TYPES.has(sub.type)) {
            hasLocalizedSubField = true
          } else {
            messages.push(
              `branch '${branch.alias}': sub-field '${sub.alias}': localized is only supported on text, richtext ` +
              `and json sub-fields (got '${sub.type}').`,
            )
          }
        }
      }
      if (hasLocalizedSubField) {
        const { classification, storage } = resolveClassification(branch)
        if (storage !== 'plain') {
          messages.push(
            `branch '${branch.alias}': localized sub-fields cannot be combined with '${classification}' classification ` +
            `(values are stored ${storage === 'encrypt' ? 'encrypted' : 'hashed'}).`,
          )
        }
      }
    }
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 18: tags options / cardinality ───────────────────────────────────
  for (const seed of seeds) {
    const messages = seed.branches.flatMap(branch => tagOptionsIssues(branch))
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Fatal 20: unique / default / textOptions ───────────────────────────────
  for (const seed of seeds) {
    const messages = fieldConstraintIssues(seed)
    if (messages.length > 0) result.push({ slug: seed.slug, messages, fatal: true })
  }

  // ── Warning 19: dashboard.icon outside the dashboard icon set ───────────────
  // Not fatal: the dashboard still renders the default icon, so existing seeds keep working.
  for (const seed of seeds) {
    const warning = dashboardIconWarning('dashboard.icon', seed.dashboard?.icon)
    if (warning) result.push({ slug: seed.slug, messages: [warning], fatal: false })
  }

  return result
}

/** Convenience: true iff no fatal issues. */
export function isSeedSetValid(seeds: Seed[]): boolean {
  return validateSeedDefinitions(seeds).every(i => !i.fatal)
}
