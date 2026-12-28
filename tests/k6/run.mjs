#!/usr/bin/env node
// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * `pnpm beech test:perf [scenario] [--profile smoke|load|stress] [--rows N] [--port N] [--target URL]`
 *
 * Boots a throwaway API (`wrangler dev` on its own port, its own D1 under tests/k6/.wrangler-perf),
 * provisions an admin plus a seed with N rows through the HTTP surface, then runs k6 against it.
 * Port 8789 belongs to `pnpm beech dev` and is never touched, as with the e2e tier (8799).
 *
 * k6 runs from the local binary when there is one, otherwise from the `grafana/k6` image.
 * `--target URL` skips the local Worker and provisioning and points k6 at a stack that is already
 * running (the admin and seed must exist; see tests/k6/lib/config.js for the variables).
 */

import { spawn, spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOTP_PERIOD_SECONDS, totpCode, totpStepAt } from './lib/totp-code.js'

const K6_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(K6_DIR, '../..')
const PERSIST_DIR = join(K6_DIR, '.wrangler-perf')
const DEFAULT_PORT = 8798
/** The Worker's port: `--port`, else `BEECH_PERF_PORT`, else the default. Assigned once, right after the arguments are parsed. */
let PORT = DEFAULT_PORT

const ADMIN = { email: 'perf-admin@beech.local', password: 'Perf-Admin-Passw0rd!' }
const SECRET_KEY = 'beech_sk_dev'
const PUBLISHABLE_KEY = 'beech_pk_dev'
/** Throwaway key that encrypts the TOTP secrets of the perf accounts. */
const MFA_KEY = '0123456789abcdef'.repeat(4)
const AUTHORS = 50
const ROWS_BY_PROFILE = { smoke: 100, load: 1000, stress: 5000 }
const MFA_PASSWORD = 'Perf-Mfa-Passw0rd!'
/** Accounts with TOTP for `08_mfa_login.js`: it gives each VU 30, so a VU never outruns the 30 s code step. */
const MFA_USERS_BY_PROFILE = { smoke: 30, load: 180, stress: 360 }
/** Read by the scenarios (tests/k6/lib/mfa-users.js); holds the TOTP secrets, wiped with the database. */
const MFA_USERS_FILE = join(PERSIST_DIR, 'mfa-users.json')

/**
 * `needsLimiters`: the scenario asserts on 429s, so the Worker must start with the limiters on.
 * `mfaUsers`: how many accounts with TOTP enabled the scenario needs, by profile.
 * `last`: leaves the Worker busy (queued writes), which inflates whatever runs next in the same session.
 */
const SCENARIOS = [
  { file: '01_smoke.js', aliases: ['smoke', '01'] },
  { file: '02_public_read.js', aliases: ['read', 'public-read', '02'] },
  { file: '03_auth_cpu.js', aliases: ['auth', 'auth-cpu', '03'] },
  { file: '04_write_contention.js', aliases: ['write', 'writes', 'write-contention', '04'], last: true },
  { file: '05_rate_limit.js', aliases: ['rate', 'rate-limit', '05'], needsLimiters: true, mfaUsers: () => 1 },
  { file: '06_spa_assets.js', aliases: ['spa', 'assets', '06'] },
  // Breakpoint run: minutes long and heavy on requests, so `all` leaves it out.
  { file: '07_read_capacity.js', aliases: ['capacity', 'breakpoint', '07'], optIn: true },
  { file: '08_mfa_login.js', aliases: ['mfa', 'mfa-login', '08'], mfaUsers: (profile) => MFA_USERS_BY_PROFILE[profile] },
]

function parseArgs(argv) {
  const opts = { scenario: 'smoke', profile: 'load', rows: undefined, target: undefined, keep: false }
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--profile') opts.profile = argv[++i]
    else if (arg === '--rows') opts.rows = Number(argv[++i])
    else if (arg === '--port') opts.port = Number(argv[++i])
    else if (arg === '--target') opts.target = argv[++i]
    else if (arg === '--keep') opts.keep = true
    else if (arg === '--provision') opts.provision = true
    else if (arg.startsWith('--')) fail(`Unknown option ${arg}`)
    else positional.push(arg)
  }
  if (positional[0]) opts.scenario = positional[0]
  if (!ROWS_BY_PROFILE[opts.profile]) fail(`Unknown profile "${opts.profile}". Use: ${Object.keys(ROWS_BY_PROFILE).join(', ')}`)
  opts.rows ??= ROWS_BY_PROFILE[opts.profile]
  opts.port ??= Number(process.env.BEECH_PERF_PORT ?? DEFAULT_PORT)
  if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) fail('--port must be an integer between 1 and 65535')
  if (!Number.isInteger(opts.rows) || opts.rows < 1) fail('--rows must be a positive integer')
  return opts
}

/** The Worker started by this run, so `fail` never leaves it behind. */
let worker

function fail(message) {
  console.error(`[perf] ${message}`)
  stopWorker(worker)
  process.exit(1)
}

function pickScenarios(name) {
  if (name === 'all') return SCENARIOS.filter((s) => !s.optIn)
  const found = SCENARIOS.find((s) => s.file === name || s.aliases.includes(name))
  if (!found) fail(`Unknown scenario "${name}". Use one of: all, ${SCENARIOS.map((s) => s.aliases[0]).join(', ')}`)
  return [found]
}

// ── Worker lifecycle ────────────────────────────────────────────────────────────────────────

/** workerd can hold its D1 files for a moment after the process tree is killed (Windows). */
function wipe() {
  rmSync(PERSIST_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}

function resetDatabase() {
  wipe()
  mkdirSync(PERSIST_DIR, { recursive: true })
  const bootstrap = spawnSync('node', [join(ROOT, 'apps/api/scripts/bootstrap-d1.mjs')], {
    cwd: join(ROOT, 'apps/api'),
    stdio: 'inherit',
    env: { ...process.env, BEECH_D1_PERSIST_DIR: PERSIST_DIR },
  })
  if (bootstrap.status !== 0) fail('D1 bootstrap failed')
}

function startWorker({ limiters }) {
  const vars = {
    ENV: 'development',
    JWT_SECRET: 'perf-secret-at-least-32-bytes-long-for-hono-jwt',
    BEECH_SECRET_KEY: SECRET_KEY,
    CORS_ORIGINS: `http://localhost:${PORT}`,
    APP_URL: `http://localhost:${PORT}`,
    MEDIA_BASE_URL: `http://localhost:${PORT}`,
    DISABLE_RATE_LIMITS: limiters ? 'false' : 'true',
    MFA_ENCRYPTION_KEY: MFA_KEY,
  }
  const varArgs = Object.entries(vars).flatMap(([key, value]) => ['--var', `${key}:${value}`])
  const args = ['--filter', '@beechcms/api', 'exec', 'wrangler', 'dev', '--port', String(PORT), '--ip', '0.0.0.0', '--persist-to', PERSIST_DIR, ...varArgs]
  // shell: pnpm is a .cmd shim on Windows. Detached on POSIX so the whole tree can be killed by group.
  const child = spawn('pnpm', args, { cwd: ROOT, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
  const tail = []
  const remember = (chunk) => {
    tail.push(...String(chunk).split('\n'))
    if (tail.length > 40) tail.splice(0, tail.length - 40)
  }
  child.stdout.on('data', remember)
  child.stderr.on('data', remember)
  child.on('exit', (code) => {
    if (code && !child.killedByRunner) console.error(`[perf] wrangler exited with ${code}:\n${tail.join('\n')}`)
  })
  return child
}

function stopWorker(child) {
  if (!child || child.exitCode !== null) return
  child.killedByRunner = true
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else process.kill(-child.pid, 'SIGTERM')
}

async function waitForWorker(base, child) {
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) fail('wrangler dev exited before it became ready (output above)')
    try {
      const res = await fetch(`${base}/auth/setup`, { signal: AbortSignal.timeout(2000) })
      if (res.ok) return
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  fail('wrangler dev did not answer /auth/setup within 180s')
}

// ── Provisioning (HTTP only: every table and row is produced by the Botanical Engine) ─────────

async function call(base, method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) fail(`${method} ${path} -> ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return res.json()
}

const AUTHORS_SEED = {
  slug: 'perfauthors',
  label: 'Perf Author',
  labelPlural: 'Perf Authors',
  displayNameAlias: 'name',
  allowPublicRead: true,
  branches: [{ id: 'br_pa1', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true, policies: { public: true } }],
}

const POSTS_SEED = {
  slug: 'perfposts',
  label: 'Perf Post',
  labelPlural: 'Perf Posts',
  displayNameAlias: 'title',
  allowPublicRead: true,
  allowPublicPost: true,
  allowDrafts: true,
  branches: [
    { id: 'br_pp1', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true, policies: { public: true } },
    { id: 'br_pp2', alias: 'body', label: 'Body', type: 'richtext', policies: { public: true } },
    { id: 'br_pp3', alias: 'view_count', label: 'View Count', type: 'number', policies: { public: true } },
    {
      id: 'br_pp4',
      alias: 'priority',
      label: 'Priority',
      type: 'tags',
      multiple: false,
      options: [
        { value: 'low', color: '#64748b' },
        { value: 'high', color: '#ef4444' },
      ],
      policies: { public: true },
    },
    { id: 'br_pp5', alias: 'author_id', label: 'Author', type: 'relation', targetSeed: 'perfauthors', multiple: false, policies: { public: true } },
  ],
}

/** Runs `task(i)` for i in [0, count) with at most `width` in flight. */
async function pool(count, width, task) {
  let next = 0
  const workers = Array.from({ length: Math.min(width, count) }, async () => {
    while (next < count) await task(next++)
  })
  await Promise.all(workers)
}

async function existingAdminToken(base) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ADMIN),
  })
  return res.ok ? (await res.json()).token : undefined
}

async function provision(base, rows) {
  // A Worker that already has the perf admin (a re-run against a deployed one) only gets more rows.
  const existing = await existingAdminToken(base)
  if (existing) {
    console.log(`[perf] adding ${rows} published rows to the existing seed`)
    const res = await fetch(`${base}/api/v1/public/perfauthors?limit=100&fields=id`, { headers: { 'X-API-Key': PUBLISHABLE_KEY } })
    const authorIds = (await res.json()).data.map((a) => a.id)
    await addPosts(base, existing, rows, authorIds)
    return existing
  }

  console.log(`[perf] provisioning admin, 2 seeds, ${AUTHORS} authors and ${rows} published rows`)
  await call(base, 'POST', '/auth/setup', {
    body: {
      ...ADMIN,
      name: 'Perf',
      surname: 'Admin',
      track: 'developer',
      loadDemoData: false,
      settings: { language: 'en', timezone: 'UTC', currency: 'EUR' },
    },
  })
  const { token } = await call(base, 'POST', '/auth/login', { body: ADMIN })

  await call(base, 'POST', '/api/seeds', { token, body: AUTHORS_SEED })
  await call(base, 'POST', '/api/seeds', { token, body: POSTS_SEED })

  const authorIds = new Array(AUTHORS)
  await pool(AUTHORS, 8, async (i) => {
    const created = await call(base, 'POST', '/api/content/perfauthors', { token, body: { status: 'published', name: `Perf Author ${i}` } })
    authorIds[i] = created.id
  })

  await addPosts(base, token, rows, authorIds)
  return token
}

async function addPosts(base, token, rows, authorIds) {
  const offset = Date.now() % 1_000_000
  await pool(rows, 8, async (i) => {
    await call(base, 'POST', '/api/content/perfposts', {
      token,
      body: {
        status: 'published',
        title: `perf ${offset + i}`,
        body: `<p>load test entry ${offset + i}</p>`,
        view_count: (i * 37) % 1000,
        priority: [i % 2 === 0 ? 'low' : 'high'],
        author_id: authorIds[i % authorIds.length],
      },
    })
  })
}

const hmacSha1Hex = (key, data) => createHmac('sha1', Buffer.from(key)).update(Buffer.from(data)).digest('hex')

/**
 * The code of the previous step, which the API still accepts: enrolment records the step it was confirmed
 * with and refuses it from then on, so this leaves the current one free for the scenario's first login.
 */
async function enrolmentCode(secret) {
  const secondsLeft = TOTP_PERIOD_SECONDS - ((Date.now() / 1000) % TOTP_PERIOD_SECONDS)
  // Too close to the boundary the API could receive it one step later, where it is out of the drift window.
  if (secondsLeft < 5) await new Promise((r) => setTimeout(r, secondsLeft * 1000 + 100))
  return totpCode(hmacSha1Hex, secret, totpStepAt(Date.now() / 1000) - 1)
}

/** Creates `count` accounts and enrols each in TOTP the way a user does: sign in, confirm the password, confirm a code. */
async function provisionMfaUsers(base, adminToken, count) {
  console.log(`[perf] enrolling ${count} accounts in TOTP`)
  const batch = Date.now().toString(36)
  const users = new Array(count)
  await pool(count, 8, async (i) => {
    const credentials = { email: `perf-mfa-${batch}-${i}@beech.local`, password: MFA_PASSWORD }
    await call(base, 'POST', '/api/rbac/users', { token: adminToken, body: credentials })
    const { token } = await call(base, 'POST', '/auth/login', { body: credentials })
    await call(base, 'POST', '/api/settings/reauth', { token, body: { password: MFA_PASSWORD } })
    const { secret } = await call(base, 'POST', '/api/settings/mfa/enrolment', { token })
    await call(base, 'POST', '/api/settings/mfa/enrolment/confirm', { token, body: { code: await enrolmentCode(secret) } })
    users[i] = { ...credentials, secret }
  })
  mkdirSync(PERSIST_DIR, { recursive: true })
  writeFileSync(MFA_USERS_FILE, JSON.stringify(users))
}

/** The accounts the largest scenario of the list needs; 0 when none of them signs in with TOTP. */
function mfaUsersNeeded(list, profile) {
  return Math.max(0, ...list.map((s) => s.mfaUsers?.(profile) ?? 0))
}

async function provisionFor(base, list, rows, profile) {
  const adminToken = await provision(base, rows)
  const count = mfaUsersNeeded(list, profile)
  if (count > 0) await provisionMfaUsers(base, adminToken, count)
}

// ── k6 ──────────────────────────────────────────────────────────────────────────────────────

function hasLocalK6() {
  return spawnSync('k6', ['version'], { stdio: 'ignore', shell: true }).status === 0
}

function hasDocker() {
  return spawnSync('docker', ['info'], { stdio: 'ignore', shell: true }).status === 0
}

function runK6(scenario, baseUrl, profile) {
  const env = {
    PROFILE: profile,
    PUBLISHABLE_KEY,
    SECRET_KEY,
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    // Optional overrides of 07_read_capacity.js, passed through when set.
    ...Object.fromEntries(['STEP_RATES', 'STEP_SECONDS', 'STEP_P95_MS', 'STEP_WARMUP'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
  }

  if (hasLocalK6()) {
    const args = ['run', '--quiet', ...Object.entries({ ...env, BASE_URL: baseUrl }).flatMap(([k, v]) => ['-e', `${k}=${v}`]), join(K6_DIR, 'scenarios', scenario.file)]
    return spawnSync('k6', args, { stdio: 'inherit', shell: true }).status ?? 1
  }

  if (!hasDocker()) fail('Neither k6 nor a running Docker daemon found. Install k6 or start Docker Desktop.')
  const dockerUrl = baseUrl.replace(/localhost|127\.0\.0\.1/, 'host.docker.internal')
  const args = [
    'run', '--rm', '-i',
    '-v', `${K6_DIR}:/k6:ro`,
    ...Object.entries({ ...env, BASE_URL: dockerUrl }).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    'grafana/k6', 'run', '--quiet', `/k6/scenarios/${scenario.file}`,
  ]
  return spawnSync('docker', args, { stdio: 'inherit' }).status ?? 1
}

// ── main ────────────────────────────────────────────────────────────────────────────────────

const opts = parseArgs(process.argv.slice(2))
const scenarios = pickScenarios(opts.scenario)
PORT = opts.port

if (opts.target) {
  // A fresh deployed Worker (tests/k6/cloud.mjs up) has an empty database; seed it over HTTP like the local run does.
  if (opts.provision) await provisionFor(opts.target.replace(/\/$/, ''), scenarios, opts.rows, opts.profile)
  else if (mfaUsersNeeded(scenarios, opts.profile) > 0 && !existsSync(MFA_USERS_FILE)) {
    fail('this scenario signs in with TOTP and no enrolled accounts are on disk: add --provision')
  }
  let exitCode = 0
  for (const scenario of scenarios) exitCode ||= runK6(scenario, opts.target, opts.profile)
  process.exit(exitCode)
}

// Scenarios that need the limiters on and those that need them off cannot share one Worker.
const sessions = [
  { limiters: false, list: scenarios.filter((s) => !s.needsLimiters).sort((a, b) => Number(Boolean(a.last)) - Number(Boolean(b.last))) },
  { limiters: true, list: scenarios.filter((s) => s.needsLimiters) },
].filter((session) => session.list.length > 0)

const base = `http://localhost:${PORT}`
const results = []

process.on('SIGINT', () => {
  stopWorker(worker)
  process.exit(130)
})

try {
  for (const session of sessions) {
    resetDatabase()
    console.log(`[perf] starting Worker on :${PORT} (rate limiters ${session.limiters ? 'ON' : 'OFF'})`)
    worker = startWorker({ limiters: session.limiters })
    await waitForWorker(base, worker)
    await provisionFor(base, session.list, session.limiters ? Math.min(opts.rows, 100) : opts.rows, opts.profile)

    for (const scenario of session.list) {
      console.log(`\n[perf] ${scenario.file} — profile ${opts.profile}\n`)
      results.push({ file: scenario.file, code: runK6(scenario, base, opts.profile) })
    }
    stopWorker(worker)
    worker = undefined
  }
} finally {
  stopWorker(worker)
  if (!opts.keep) wipe()
}

console.log('\n[perf] summary')
for (const { file, code } of results) console.log(`  ${code === 0 ? 'PASS' : 'FAIL'}  ${file}`)
process.exit(results.some((r) => r.code !== 0) ? 1 : 0)
