// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * The privacy repair job: rows stored before a field was encrypted, hashed or made filterable are brought in
 * line with its definition. It runs in the Worker, the only place that holds the master key, in small steps
 * that can be repeated: a value already in its stored form is left alone.
 */

import {
  MASK_PLACEHOLDER,
  UniqueConflictError,
  UnconfiguredPrivacyService,
  draftTableName,
  fromTrashedSlug,
  getExpectedColumns,
  hasBlindIndex,
  isDraftTable,
  planFtsRebuild,
  resolveClassification,
  resolvePolicies,
  slugify,
  tableName,
  type Branch,
  type IClock,
  type IIdGenerator,
  type IPrivacyRepairRepository,
  type IPrivacyService,
  type ISchemaMutator,
  type ISeedRepository,
  type PrivacyRepairIssueKind,
  type PrivacyRepairJob,
  type PrivacyRepairProgress,
  type PrivacyRepairRef,
  type PrivacyRepairReport,
  type Seed,
} from '@beechcms/core'
import { readSeedState } from '../../shared/seeds/read-seed-state'
import { isQuotableBranch } from '../../shared/policies/query-policies'

const PAGE_SIZE = 25
/** Writes after which a step stops at the next row: a Worker invocation has a bounded number of queries. */
const WRITE_BUDGET = 40
const LEASE_SECONDS = 120
const MAX_ATTEMPTS = 5
const MAX_REPORTED_ENTRIES = 200
const KEY_SAMPLE_SIZE = 10
/** Shorter slugs of a value would match slugs by chance. */
const MIN_EXPOSED_LENGTH = 3

const SEALED_SHAPE = /^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]+={0,2}$/
const DIGEST_SHAPE = /^[0-9a-f]{64}$/

export interface PrivacyRepairDependencies {
  repository: IPrivacyRepairRepository
  seedRepository: Pick<ISeedRepository, 'get'>
  schemaMutator: Pick<ISchemaMutator, 'execDestructive' | 'getColumns' | 'getIndexes' | 'getNotNullColumns' | 'getTriggers'>
  privacyService: IPrivacyService
  clock: IClock
  idGenerator: IIdGenerator
}

/** A field whose stored values the job reads, as it exists on one table. */
interface RepairedField {
  branch: Branch
  storage: 'plain' | 'encrypt' | 'hash'
  masked: boolean
  indexColumn?: string
}

/** The stored form a value should have, and what is worth telling about it. */
interface ValuePlan {
  value: unknown
  blindIndex: string | null
  issues: PrivacyRepairIssueKind[]
  /** The value in clear, when it could be known. */
  plaintext: string | null
  /** Set when the value itself has to be rewritten. */
  sealedAs?: 'encrypted' | 'hashed'
  /** Unreadable: neither column is touched. */
  keep?: boolean
}

function repairedFields(seed: Seed, columns: ReadonlySet<string>): RepairedField[] {
  return seed.branches.flatMap((branch): RepairedField[] => {
    // A relation column holds a foreign key: nothing sealed can go in it.
    if (branch.type === 'relation' || !columns.has(branch.alias)) return []
    const { storage } = resolveClassification(branch)
    const masked = resolvePolicies(branch).visibility === 'masked'
    if (storage === 'plain' && !masked) return []
    const indexColumn = `${branch.alias}_bidx`
    const ownsIndex = storage !== 'plain' && columns.has(indexColumn) && !seed.branches.some(b => b.alias === indexColumn)
    return [{ branch, storage, masked, ...(ownsIndex ? { indexColumn } : {}) }]
  })
}

async function openSealed(privacyService: IPrivacyService, sealed: string): Promise<string | null> {
  try {
    return await privacyService.decrypt(sealed)
  } catch {
    return null
  }
}

async function planValue(field: RepairedField, stored: unknown, privacyService: IPrivacyService): Promise<ValuePlan> {
  if (stored === null || stored === undefined) return { value: null, blindIndex: null, issues: [], plaintext: null }
  const text = String(stored)
  if (field.storage === 'plain') return { value: stored, blindIndex: null, issues: [], plaintext: text, keep: true }

  const unreadable: ValuePlan = { value: stored, blindIndex: null, issues: ['unreadable'], plaintext: null, keep: true }
  const blind = hasBlindIndex(field.branch)

  if (field.storage === 'encrypt') {
    if (text.startsWith('v1:')) {
      // Never sealed a second time: what cannot be opened is reported as it is.
      const plaintext = await openSealed(privacyService, text)
      if (plaintext === null) return unreadable
      return { value: stored, blindIndex: blind ? await privacyService.hash(plaintext) : null, issues: [], plaintext }
    }
    return {
      value: await privacyService.encrypt(text),
      blindIndex: blind ? await privacyService.hash(text) : null,
      issues: [],
      plaintext: text,
      sealedAs: 'encrypted',
    }
  }

  if (DIGEST_SHAPE.test(text)) {
    const issues: PrivacyRepairIssueKind[] = ['already_hashed']
    if (field.masked && text === (await privacyService.hash(MASK_PLACEHOLDER))) issues.push('masked_value')
    return { value: stored, blindIndex: null, issues, plaintext: null }
  }
  // A field that was encrypted until now: the digest is of the value, not of its ciphertext.
  const plaintext = SEALED_SHAPE.test(text) ? await openSealed(privacyService, text) : text
  if (plaintext === null) return unreadable
  return { value: await privacyService.hash(plaintext), blindIndex: null, issues: [], plaintext, sealedAs: 'hashed' }
}

/** The texts of a stored value a slug could have been built from: each translation of a localized field. */
function slugCandidates(branch: Branch, plaintext: string): string[] {
  if (branch.localized) {
    try {
      const dictionary: unknown = JSON.parse(plaintext)
      if (typeof dictionary === 'object' && dictionary !== null) {
        return Object.values(dictionary).filter((value): value is string => typeof value === 'string')
      }
    } catch {
      // Written before the field was localized: the text itself.
    }
  }
  return branch.type === 'text' || branch.type === 'number' ? [plaintext] : []
}

function slugHolds(slug: string, branch: Branch, plaintext: string): boolean {
  const segments = `-${fromTrashedSlug(slug)}-`
  return slugCandidates(branch, plaintext).some(candidate => {
    const derived = slugify(candidate)
    return derived.length >= MIN_EXPOSED_LENGTH && segments.includes(`-${derived}-`)
  })
}

function addIssue(report: PrivacyRepairReport, kind: PrivacyRepairIssueKind, ref: PrivacyRepairRef): void {
  const found = (report.issues[kind] ??= { count: 0, entries: [] })
  if (found.entries.some(e => e.id === ref.id && e.alias === ref.alias && e.table === ref.table)) return
  found.count++
  if (found.entries.length < MAX_REPORTED_ENTRIES) found.entries.push(ref)
}

function countWrite(report: PrivacyRepairReport, alias: string, plan: ValuePlan, next: Record<string, unknown>, indexColumn?: string): void {
  const counts = (report.fields[alias] ??= { encrypted: 0, hashed: 0, indexed: 0, unindexed: 0 })
  if (alias in next && plan.sealedAs) counts[plan.sealedAs]++
  if (indexColumn && indexColumn in next) counts[next[indexColumn] === null ? 'unindexed' : 'indexed']++
}

interface FieldTarget {
  table: string
  keyColumn: string
  key: string
  row: Record<string, unknown>
  field: RepairedField
  plan: ValuePlan
  ref: PrivacyRepairRef
}

/** Writes one field of one row. Returns the columns written and the number of write statements spent. */
async function writeField(
  repository: IPrivacyRepairRepository,
  report: PrivacyRepairReport,
  { table, keyColumn, key, row, field, plan, ref }: FieldTarget,
  dryRun: boolean,
): Promise<{ written: boolean; statements: number }> {
  const { alias } = field.branch
  const { indexColumn } = field
  const expected: Record<string, unknown> = { [alias]: row[alias] }
  if (indexColumn) expected[indexColumn] = row[indexColumn] ?? null

  const next: Record<string, unknown> = {}
  if (plan.value !== row[alias]) next[alias] = plan.value
  if (indexColumn && plan.blindIndex !== expected[indexColumn]) next[indexColumn] = plan.blindIndex
  if (Object.keys(next).length === 0) return { written: false, statements: 0 }

  if (dryRun) {
    countWrite(report, alias, plan, next, indexColumn)
    return { written: true, statements: 0 }
  }

  let statements = 1
  let outcome: 'updated' | 'stale'
  try {
    outcome = await repository.replaceValues({ table, keyColumn, key, expected, next })
  } catch (error) {
    if (!(error instanceof UniqueConflictError)) throw error
    addIssue(report, 'collision', ref)
    // A digest cannot do without its column. An encrypted value is still sealed, only its lookup is left out.
    if (!indexColumn) return { written: false, statements }
    if (expected[indexColumn] === null) delete next[indexColumn]
    else next[indexColumn] = null
    if (Object.keys(next).length === 0) return { written: false, statements }
    statements++
    outcome = await repository.replaceValues({ table, keyColumn, key, expected, next })
  }
  if (outcome === 'stale') {
    addIssue(report, 'skipped', ref)
    return { written: false, statements }
  }
  countWrite(report, alias, plan, next, indexColumn)
  return { written: true, statements }
}

/** One page of the content or draft table. */
async function repairPage(
  job: PrivacyRepairJob,
  seed: Seed,
  phase: 'drafts' | 'live',
  { repository, privacyService }: PrivacyRepairDependencies,
): Promise<PrivacyRepairProgress> {
  const { report } = job
  const table = phase === 'live' ? tableName(seed) : draftTableName(seed)
  const keyColumn = phase === 'live' ? 'id' : 'entry_id'
  const done: PrivacyRepairProgress = {
    phase: phase === 'live' ? 'fts' : 'live', cursor: '',
    scannedCount: job.scannedCount, updatedCount: job.updatedCount, report,
  }

  const columns = await repository.getColumns(table)
  if (!columns) return done
  const fields = repairedFields(seed, columns)
  if (fields.length === 0) return done

  const projection = fields.flatMap(f => (f.indexColumn ? [f.branch.alias, f.indexColumn] : [f.branch.alias]))
  const rows = await repository.readRows({
    table,
    keyColumn,
    columns: phase === 'live' ? ['slug', ...projection] : projection,
    after: job.cursor,
    limit: PAGE_SIZE,
    ...(phase === 'drafts' ? { slugTable: tableName(seed) } : {}),
  })

  let cursor = job.cursor
  let processed = 0
  let updated = 0
  let statements = 0
  for (const row of rows) {
    if (statements >= WRITE_BUDGET) break
    const key = String(row[keyColumn])
    let changed = false
    for (const field of fields) {
      const { alias } = field.branch
      const ref: PrivacyRepairRef = { id: key, alias, table: phase }
      const plan = await planValue(field, row[alias], privacyService)
      for (const issue of plan.issues) addIssue(report, issue, ref)
      if (plan.plaintext !== null) {
        if (typeof row.slug === 'string' && slugHolds(row.slug, field.branch, plan.plaintext)) addIssue(report, 'slug_exposure', ref)
        if (field.masked && plan.plaintext.includes(MASK_PLACEHOLDER)) addIssue(report, 'masked_value', ref)
      }
      if (plan.keep) continue
      const write = await writeField(repository, report, { table, keyColumn, key, row, field, plan, ref }, job.dryRun)
      statements += write.statements
      changed ||= write.written
    }
    cursor = key
    processed++
    if (changed) updated++
  }

  const scannedCount = job.scannedCount + processed
  const updatedCount = job.updatedCount + updated
  return processed === rows.length && rows.length < PAGE_SIZE
    ? { ...done, scannedCount, updatedCount }
    : { phase, cursor, scannedCount, updatedCount, report }
}

/**
 * Whether the key opens the ciphertext already stored. A wrong key would seal and hash the rows in clear with
 * it, so this runs before anything is written. True when there is no ciphertext to try it on.
 */
async function keyOpensStoredValues(seed: Seed, tables: string[], { repository, privacyService }: PrivacyRepairDependencies): Promise<boolean> {
  let tried = false
  for (const table of tables) {
    const columns = await repository.getColumns(table)
    for (const { branch, storage } of repairedFields(seed, columns ?? new Set())) {
      if (storage === 'plain') continue
      for (const sample of await repository.sampleSealed(table, branch.alias, KEY_SAMPLE_SIZE)) {
        if (!SEALED_SHAPE.test(sample)) continue
        if ((await openSealed(privacyService, sample)) !== null) return true
        tried = true
      }
    }
  }
  return !tried
}

/** Checks the key, then frees protected boolean columns from a `CHECK` that only a value in clear passes. */
async function prepareTables(job: PrivacyRepairJob, seed: Seed, deps: PrivacyRepairDependencies): Promise<PrivacyRepairProgress> {
  const { repository } = deps
  const { report, scannedCount, updatedCount } = job
  const live = tableName(seed)
  const drafts = draftTableName(seed)
  // The name may also be the content table of a seed called `{slug}_drafts`.
  const hasDrafts = isDraftTable((await repository.getColumns(drafts)) ?? new Set())
  const tables = hasDrafts ? [live, drafts] : [live]
  const counts = { scannedCount, updatedCount, report, cursor: '' }

  if (!(await keyOpensStoredValues(seed, tables, deps))) return { ...counts, phase: 'failed', error: 'wrong_key' }

  const sqlTypes = new Map(getExpectedColumns(seed).map(column => [column.name, column.sqlType]))
  const booleans = repairedFields(seed, new Set(sqlTypes.keys()))
    .filter(field => field.branch.type === 'boolean' && field.storage !== 'plain')
  for (const table of tables) {
    for (const { branch } of booleans) {
      if (!(await repository.hasBooleanCheck(table, branch.alias))) continue
      report.rebuiltColumns.push(`${table}.${branch.alias}`)
      if (!job.dryRun) await repository.dropColumnConstraints(table, branch.alias, sqlTypes.get(branch.alias)!)
    }
  }

  return { ...counts, phase: hasDrafts ? 'drafts' : 'live' }
}

/** Whether a field the activity log takes its titles from is protected: titles already stored may hold its value. */
function logMayQuoteProtectedValue(seed: Seed): boolean {
  const sources = ['title', 'name', seed.displayNameAlias]
  return seed.branches.some(branch => sources.includes(branch.alias) && !isQuotableBranch(branch))
}

async function advance(job: PrivacyRepairJob, deps: PrivacyRepairDependencies): Promise<PrivacyRepairProgress> {
  const { report, scannedCount, updatedCount } = job
  const stop = (error: PrivacyRepairProgress['error']): PrivacyRepairProgress =>
    ({ phase: 'failed', error, cursor: job.cursor, scannedCount, updatedCount, report })

  // Read on every step: the definition may have changed since the last one.
  const record = await deps.seedRepository.get(job.slug)
  if (!record || record.status !== 'active') return stop('seed_not_found')
  if (deps.privacyService instanceof UnconfiguredPrivacyService) return stop('not_configured')
  const seed = record.definition

  if (job.phase === 'ddl') return prepareTables(job, seed, deps)
  if (job.phase === 'drafts' || job.phase === 'live') return repairPage(job, seed, job.phase, deps)

  // The full-text table may still hold the clear values of a field that is no longer searchable.
  if (!job.dryRun) {
    const statements = planFtsRebuild(seed, await readSeedState(deps.schemaMutator, seed))
    if (statements.length > 0) await deps.schemaMutator.execDestructive(statements)
  }
  // Last, so a retried step does not count an already redacted log as empty.
  if (logMayQuoteProtectedValue(seed)) {
    const redacted = await deps.repository.redactLogTitles({ slug: seed.slug, table: tableName(seed), dryRun: job.dryRun })
    report.redactedLogTitles = (report.redactedLogTitles ?? 0) + redacted
  }
  return { phase: 'done', cursor: '', scannedCount, updatedCount, report }
}

/** Runs one bounded step. Returns whether the job has more to do. */
export async function runPrivacyRepairStep(id: string, deps: PrivacyRepairDependencies): Promise<boolean> {
  const { repository, clock, idGenerator } = deps
  const token = idGenerator.uuid()
  const job = await repository.claim(id, token, clock.nowSeconds(), LEASE_SECONDS)
  if (!job) return false

  try {
    const progress = await advance(job, deps)
    await repository.saveProgress(id, token, progress, clock.nowSeconds())
    return progress.phase !== 'done' && progress.phase !== 'failed'
  } catch (error) {
    await repository.recordFailure(id, token, MAX_ATTEMPTS, clock.nowSeconds())
    throw error
  } finally {
    await repository.release(id, token)
  }
}
