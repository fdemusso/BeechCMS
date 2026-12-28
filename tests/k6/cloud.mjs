#!/usr/bin/env node
// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * A throwaway Worker + D1 on the logged-in Cloudflare account, for load tests against the real platform.
 *
 *   node tests/k6/cloud.mjs up [--domain sub.example.com]
 *                                   create D1, migrate, deploy, print the URL. --domain also attaches the Worker to
 *                                   a custom domain of a zone on the account: `caches.default` is a no-op on workers.dev,
 *                                   so only a custom domain shows the edge cache.
 *   node tests/k6/cloud.mjs down    delete the Worker and the D1
 *
 * Everything is named `beech-perf*`, so it never touches another Worker or database on the account.
 * No queue, cron or rate-limit binding: reads do not need them, and the limiters are replaced by
 * DISABLE_RATE_LIMITS (a single k6 IP would otherwise be throttled like one very busy visitor).
 * Run the load against it with: pnpm beech test:perf read --target <url> --provision --profile smoke
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const API_DIR = join(ROOT, 'apps/api')
const CONFIG_DIR = join(ROOT, 'tests/k6/.cloud')
const CONFIG = join(CONFIG_DIR, 'wrangler.jsonc')
const NAME = 'beech-perf'
const DB_NAME = 'beech-perf-db'

function fail(message) {
  console.error(`[cloud] ${message}`)
  process.exit(1)
}

function wrangler(args, { capture = false } = {}) {
  const res = spawnSync('npx', ['wrangler', ...args], {
    cwd: API_DIR,
    shell: true,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  })
  if (res.status !== 0) {
    if (capture) console.error(res.stdout, res.stderr)
    fail(`wrangler ${args.join(' ')} failed`)
  }
  return capture ? res.stdout + res.stderr : ''
}

function databaseId() {
  const out = wrangler(['d1', 'list', '--json'], { capture: true })
  // wrangler prints a banner (which may contain brackets) around the JSON array
  const list = JSON.parse(out.match(/\[\s*\{[\s\S]*\}\s*\]|\[\s*\]/)?.[0] ?? '[]')
  return list.find((db) => db.name === DB_NAME)?.uuid
}

function writeConfig(id, domain) {
  mkdirSync(CONFIG_DIR, { recursive: true })
  const toPosix = (p) => p.replaceAll('\\', '/')
  const config = {
    name: NAME,
    main: toPosix(join(API_DIR, 'src/index.ts')),
    compatibility_date: '2026-02-13',
    compatibility_flags: ['nodejs_compat'],
    workers_dev: true,
    ...(domain ? { routes: [{ pattern: domain, custom_domain: true }] } : {}),
    assets: { binding: 'ASSETS', directory: toPosix(join(ROOT, 'apps/dashboard/dist')), not_found_handling: 'none' },
    d1_databases: [{ binding: 'DB', database_name: DB_NAME, database_id: id, migrations_dir: toPosix(join(API_DIR, 'migrations')) }],
    vars: {
      ENV: 'development',
      DISABLE_RATE_LIMITS: 'true',
      JWT_SECRET: 'perf-secret-at-least-32-bytes-long-for-hono-jwt',
      BEECH_SECRET_KEY: 'beech_sk_dev',
      BEECH_PUBLISHABLE_KEY: 'beech_pk_dev',
      PUBLIC_TIME_TRAP_SECRET: 'perf-time-trap-secret',
      MFA_ENCRYPTION_KEY: '0123456789abcdef'.repeat(4),
      PUBLIC_PUBLISHED_ONLY: 'true',
      CORS_ORIGINS: 'https://beech-perf.invalid',
      APP_URL: 'https://beech-perf.invalid',
      MEDIA_BASE_URL: 'https://beech-perf.invalid',
    },
  }
  writeFileSync(CONFIG, JSON.stringify(config, null, 2))
}

function up(domain) {
  let id = databaseId()
  if (!id) {
    wrangler(['d1', 'create', DB_NAME])
    id = databaseId()
  }
  if (!id) fail(`could not find ${DB_NAME} after creating it`)
  writeConfig(id, domain)
  wrangler(['d1', 'migrations', 'apply', DB_NAME, '--remote', '-c', CONFIG])
  const out = wrangler(['deploy', '-c', CONFIG], { capture: true })
  const url = out.match(/https:\/\/[^\s]+\.workers\.dev/)?.[0]
  console.log(out)
  console.log(url ? `\n[cloud] ready: ${url}` : '\n[cloud] deployed, but no workers.dev URL found in the output')
}

function down() {
  if (databaseId()) wrangler(['d1', 'delete', DB_NAME, '--skip-confirmation'])
  spawnSync('npx', ['wrangler', 'delete', '--name', NAME, '--force'], { cwd: API_DIR, shell: true, stdio: 'inherit' })
  rmSync(CONFIG_DIR, { recursive: true, force: true })
  console.log('[cloud] removed')
}

const command = process.argv[2]
const domainFlag = process.argv.indexOf('--domain')
if (command === 'up') up(domainFlag > 0 ? process.argv[domainFlag + 1] : undefined)
else if (command === 'down') down()
else fail('Usage: node tests/k6/cloud.mjs up|down')
