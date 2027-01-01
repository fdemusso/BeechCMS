#!/usr/bin/env node
// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * `pnpm beech sonar [scan|up|mcp|stop|reset] [--coverage]`: local SonarQube Community Build.
 *
 * The first run replaces the default admin password and creates an analysis token; both are
 * kept in `.env.sonar` (git-ignored) in the main checkout, so worktrees share them.
 *
 * The scanner runs on the host, not in a container: pnpm links node_modules with absolute
 * junctions on Windows, which a Linux container cannot follow, and the type-aware rules need
 * those types.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import pc from 'picocolors'
import { isDockerDaemonReachable, tryLaunchDockerDesktopWindows, waitForDockerDaemon } from './docker-autostart.mjs'
import { toScannerParams } from './lib/sonar-false-positives.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const COMPOSE_FILE = path.join(ROOT, 'docker/sonar/docker-compose.yml')
const WORK_DIR = path.join(ROOT, 'coverage/sonar')
const HOST = `http://localhost:${process.env.BEECH_SONAR_PORT || 9010}`
const PROJECT_KEY = 'beechcms'
const SCANNER = '@sonar/scan@5.1.0'
const BOOT_TIMEOUT_MS = 5 * 60_000

function fail(message) {
  console.error(pc.red(`\n  ✗ ${message}\n`))
  process.exit(1)
}

function run(command, args, options = {}) {
  const { status } = spawnSync(command, args, { stdio: 'inherit', cwd: ROOT, ...options })
  if (status !== 0) process.exit(status ?? 1)
}

const compose = (...args) => run('docker', ['compose', '-f', COMPOSE_FILE, ...args])

function credentialsFile() {
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' })
  return path.join(path.dirname(gitDir.trim()), '.env.sonar')
}

function readCredentials() {
  const file = credentialsFile()
  if (!fs.existsSync(file)) return {}
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  return Object.fromEntries(lines.filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
}

function writeCredentials(credentials) {
  const body = Object.entries(credentials).map(([key, value]) => `${key}=${value}`).join('\n')
  fs.writeFileSync(credentialsFile(), `# Local SonarQube (${HOST}), written by scripts/sonar.mjs\n${body}\n`, { mode: 0o600 })
}

/** Calls the SonarQube Web API as admin; `params` makes it a form POST. */
function api(endpoint, password, params) {
  return fetch(`${HOST}/api/${endpoint}`, {
    method: params ? 'POST' : 'GET',
    headers: { Authorization: `Basic ${Buffer.from(`admin:${password}`).toString('base64')}` },
    body: params && new URLSearchParams(params),
  })
}

async function isAdminPassword(password) {
  const response = await api('authentication/validate', password)
  return response.ok && (await response.json()).valid === true
}

async function waitUntilUp() {
  const deadline = Date.now() + BOOT_TIMEOUT_MS
  while (Date.now() < deadline) {
    const status = await fetch(`${HOST}/api/system/status`).then((r) => r.json()).then((b) => b.status).catch(() => undefined)
    if (status === 'UP') return
    if (status === 'DB_MIGRATION_NEEDED') fail(`SonarQube was updated: open ${HOST}/setup, migrate the database, then retry.`)
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  fail('SonarQube did not start in time. Check: docker logs beech-sonarqube')
}

async function createToken(password, name, type) {
  const created = await api('user_tokens/generate', password, { name: `${name}-${Date.now()}`, type })
  if (!created.ok) fail(`Could not create the ${type} token: ${await created.text()}`)
  return (await created.json()).token
}

async function ensureCredentials() {
  const credentials = readCredentials()

  if (!credentials.SONAR_ADMIN_PASSWORD || !(await isAdminPassword(credentials.SONAR_ADMIN_PASSWORD))) {
    if (!(await isAdminPassword('admin'))) {
      fail(`The admin password in ${credentialsFile()} is wrong. Set SONAR_ADMIN_PASSWORD there to the current one.`)
    }
    // The suffix satisfies the server's password policy (upper, lower, digit, special).
    const password = `${randomBytes(18).toString('base64url')}-Aa1!`
    // Saved first: a crash after the change would otherwise lock the user out.
    writeCredentials({ SONAR_ADMIN_PASSWORD: password })
    const changed = await api('users/change_password', 'admin', { login: 'admin', previousPassword: 'admin', password })
    if (!changed.ok) fail(`Could not change the admin password: ${await changed.text()}`)
    credentials.SONAR_ADMIN_PASSWORD = password
    delete credentials.SONAR_TOKEN
    delete credentials.SONAR_USER_TOKEN
  }

  if (!credentials.SONAR_TOKEN) {
    credentials.SONAR_TOKEN = await createToken(credentials.SONAR_ADMIN_PASSWORD, 'beech-cli', 'GLOBAL_ANALYSIS_TOKEN')
    writeCredentials(credentials)
  }
  return credentials
}

async function up() {
  if (!isDockerDaemonReachable() && !(tryLaunchDockerDesktopWindows() && (await waitForDockerDaemon(120_000)))) {
    fail('The Docker daemon is not running.')
  }
  compose('up', '-d')
  console.log(pc.dim('\n  Waiting for SonarQube (the first start takes a couple of minutes)…'))
  await waitUntilUp()
  const credentials = await ensureCredentials()
  console.log(pc.green(`\n  ✓ SonarQube is up: ${HOST}`))
  console.log(pc.dim(`    user admin, password in ${credentialsFile()}\n`))
  return credentials
}

/** Prints the settings of the SonarQube MCP server; it needs a user token, not an analysis one. */
async function mcp() {
  const credentials = await up()
  if (!credentials.SONAR_USER_TOKEN) {
    credentials.SONAR_USER_TOKEN = await createToken(credentials.SONAR_ADMIN_PASSWORD, 'beech-mcp', 'USER_TOKEN')
    writeCredentials(credentials)
  }
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', [process.platform === 'win32' ? 'docker.exe' : 'docker'], { encoding: 'utf8' })
  const settings = {
    sonarqube_token: credentials.SONAR_USER_TOKEN,
    // The MCP server runs in a container, where localhost is the container itself.
    sonarqube_url: HOST.replace('localhost', 'host.docker.internal'),
    docker_path: which.stdout.split(/\r?\n/)[0],
  }
  console.log(JSON.stringify(settings, null, 2))
}

/** Every directory with a vitest.config.ts and its coverage settings. */
async function loadWorkspaces() {
  const { register } = await import('tsx/esm/api')
  register()
  const configs = execFileSync('git', ['ls-files', '--', '*vitest.config.ts'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
  return Promise.all(
    configs.map(async (file) => {
      const { default: config } = await import(pathToFileURL(path.join(ROOT, file)).href)
      // Vitest patterns are relative to its root, which for scripts/dev-cli is the repository.
      const root = config.test.root ? path.relative(ROOT, config.test.root) || '.' : path.posix.dirname(file)
      return { dir: root, exclude: config.test.coverage?.exclude ?? [] }
    }),
  )
}

/** Sonar patterns have no `{a,b}` alternatives. */
function expandBraces(pattern) {
  const match = pattern.match(/^(.*?)\{([^{}]+)\}(.*)$/)
  return match ? match[2].split(',').flatMap((option) => expandBraces(match[1] + option + match[3])) : [pattern]
}

/** Code that no Vitest config describes and no suite can measure: still analysed for bugs. */
const UNMEASURED = [
  // Command-line entry points that spawn processes; their testable logic belongs in scripts/lib
  'scripts/*', 'apps/*/scripts/**', 'packages/*/scripts/**',
  // Terminal UI of the dev command
  'scripts/dev-cli/**/*.tsx',
  // Tool configuration, documentation site and examples
  '*', '**/*.config.*', 'docs/**', '.github/**', 'docker/**',
]

const coverageExclusions = (workspaces) => [
  ...UNMEASURED,
  ...workspaces.flatMap(({ dir, exclude }) => exclude.flatMap(expandBraces).map((pattern) => path.posix.join(dir, pattern))),
]

/** Runs every suite that can be measured; Sonar merges the reports of a file covered by several tiers. */
function runCoverage() {
  const node = (...nodeArgs) => run(process.execPath, nodeArgs)
  const pnpm = (...pnpmArgs) => node('scripts/cpu-slot.mjs', '--', 'pnpm', ...pnpmArgs)
  // The cached result of an unchanged tree does not restore the reports.
  node('scripts/test-runner.mjs', '--coverage', '--nocache')
  // workerd has no V8 coverage, so the integration tier is instrumented with Istanbul.
  pnpm('--filter', '@beechcms/api', 'run', 'test:integration:coverage')
  pnpm('run', 'test:dev-cli', '--coverage')
  const suites = fs.readdirSync(path.join(ROOT, 'scripts/lib')).filter((name) => name.endsWith('.test.mjs')).map((name) => `scripts/lib/${name}`)
  fs.mkdirSync(path.join(ROOT, 'coverage/scripts'), { recursive: true })
  node('--test', '--experimental-test-coverage', '--test-reporter=lcov', '--test-reporter-destination=coverage/scripts/lcov.info', ...suites)
}

/** Merges the lcov reports into one whose paths start at the repository root, or returns undefined. */
function mergeCoverage(workspaces) {
  const candidates = [
    ...workspaces.filter(({ dir }) => dir !== '.').map(({ dir }) => ({ base: dir, file: `${dir}/coverage/lcov.info` })),
    { base: 'apps/api', file: 'apps/api/coverage-integration/lcov.info', linesOnly: true },
    { base: '.', file: 'coverage/dev-cli/lcov.info' },
    { base: '.', file: 'coverage/scripts/lcov.info' },
  ]
  const reports = candidates.filter(({ file }) => fs.existsSync(path.join(ROOT, file)))
  if (reports.length === 0) return undefined
  const merged = reports.map(({ base, file, linesOnly }) => {
    console.log(pc.dim(`  ${file}: ${fs.statSync(path.join(ROOT, file)).mtime.toLocaleString()}`))
    const report = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^SF:(.+)$/gm, (_, source) => {
      const absolute = path.resolve(ROOT, base, source.trim())
      return `SF:${path.relative(ROOT, absolute).replaceAll('\\', '/')}`
    })
    // Istanbul and V8 number branches differently: merging both would count each condition twice.
    return linesOnly ? report.replace(/^BR.*\r?\n/gm, '') : report
  })
  const target = path.join(WORK_DIR, 'lcov.info')
  fs.writeFileSync(target, merged.join('\n'))
  return target
}

async function scan(withCoverage) {
  const { SONAR_TOKEN } = await up()
  if (withCoverage) runCoverage()

  fs.mkdirSync(WORK_DIR, { recursive: true })
  const workspaces = await loadWorkspaces()
  const lcov = mergeCoverage(workspaces)
  if (!lcov) console.log(pc.yellow('  No coverage reports found: add --coverage to run the tests and include them.'))

  const params = {
    // The default "new code" period is "since the previous version".
    'sonar.projectVersion': JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
    'sonar.working.directory': path.join(WORK_DIR, 'work'),
    'sonar.javascript.node.maxspace': '4096',
    ...toScannerParams(),
    'sonar.coverage.exclusions': coverageExclusions(workspaces).join(','),
    ...(lcov && { 'sonar.javascript.lcov.reportPaths': lcov }),
  }
  run(process.execPath, ['scripts/cpu-slot.mjs', '--', 'pnpm', 'dlx', SCANNER], {
    env: { ...process.env, SONAR_HOST_URL: HOST, SONAR_TOKEN, SONAR_SCANNER_JSON_PARAMS: JSON.stringify(params) },
  })
  console.log(pc.green(`\n  ✓ Results: ${HOST}/dashboard?id=${PROJECT_KEY}\n`))
}

const args = process.argv.slice(2)
const action = args.find((arg) => !arg.startsWith('-')) ?? 'scan'

switch (action) {
  case 'scan':
    await scan(args.includes('--coverage'))
    break
  case 'up':
    await up()
    break
  case 'mcp':
    await mcp()
    break
  case 'stop':
    compose('stop')
    break
  case 'reset':
    if (!args.includes('--yes')) fail('This deletes the whole analysis history. Run it again with --yes.')
    compose('down', '-v')
    fs.rmSync(credentialsFile(), { force: true })
    break
  default:
    fail(`Unknown action "${action}". Use scan, up, mcp, stop or reset.`)
}
