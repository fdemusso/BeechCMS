// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Starts the API and the built Dashboard for the documentation screenshots, on ports and a database of their own:
// 8789/5173 belong to `pnpm beech dev` and 8799/5273 to the e2e tier.

import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const E2E_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = resolve(E2E_DIR, '..')
const PERSIST_DIR = join(E2E_DIR, '.wrangler-docs')
// Wrangler resolves the paths of a config from its own folder, so the copy sits next to the original.
const WRANGLER_CONFIG = join(ROOT, 'apps/api/wrangler.docs-shots.jsonc')
const API_PORT = 8797
const DASHBOARD_PORT = 5277

export const API = `http://127.0.0.1:${API_PORT}`
export const DASHBOARD = `http://localhost:${DASHBOARD_PORT}`

// No R2 credentials: with a bucket binding and ENV=development the Worker stores uploads itself, without Docker.
const VARS = {
  ENV: 'development',
  JWT_SECRET: 'docs-shots-secret-at-least-32-bytes-long',
  BEECH_SECRET_KEY: 'beech_sk_dev',
  PRIVACY_MASTER_KEY: 'd0c5'.repeat(16),
  MFA_ENCRYPTION_KEY: 'd0c6'.repeat(16),
  CORS_ORIGINS: DASHBOARD,
  APP_URL: DASHBOARD,
  MEDIA_BASE_URL: DASHBOARD,
  // A site that can send email, so no page shows the notice for one that cannot. Nothing listens on the port.
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1',
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const ready = await fetch(url, { signal: AbortSignal.timeout(2000) }).then((response) => response.ok, () => false)
    if (ready) return
    await new Promise((done) => setTimeout(done, 1000))
  }
  throw new Error(`${url} did not answer within two minutes`)
}

function stop(child) {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      // Already gone.
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      // Already gone.
    }
  }
}

/** Recreates the database and starts both servers. Returns the function that stops them. */
export async function startServers() {
  rmSync(PERSIST_DIR, { recursive: true, force: true })
  execFileSync('node', [join(ROOT, 'apps/api/scripts/bootstrap-d1.mjs')], {
    cwd: join(ROOT, 'apps/api'),
    stdio: 'ignore',
    env: { ...process.env, BEECH_D1_PERSIST_DIR: PERSIST_DIR },
  })

  const config = readFileSync(join(ROOT, 'apps/api/wrangler.jsonc'), 'utf8')
  writeFileSync(WRANGLER_CONFIG, config
    .replace('{', '{\n  "r2_buckets": [{ "binding": "MEDIA_BUCKET", "bucket_name": "docs-shots" }],')
    // Every screenshot opens a new page, which renews the session: more often than a person is allowed to.
    .replaceAll(/"limit": \d+/g, '"limit": 1000'))

  const vars = Object.entries(VARS).map(([name, value]) => `--var ${name}:${value}`).join(' ')
  const run = (command, env = {}) =>
    spawn(command, { cwd: ROOT, shell: true, stdio: 'ignore', detached: process.platform !== 'win32', env: { ...process.env, ...env } })
  const children = [
    run(`pnpm --filter @beechcms/api exec wrangler dev --config wrangler.docs-shots.jsonc --port ${API_PORT} --persist-to ../../e2e/.wrangler-docs ${vars}`),
    run(`pnpm --filter @beechcms/dashboard exec vite preview --port ${DASHBOARD_PORT} --strictPort`, { BEECH_DEV_API_TARGET: API }),
  ]
  const stopAll = () => {
    children.forEach(stop)
    rmSync(WRANGLER_CONFIG, { force: true })
  }
  try {
    await Promise.all([waitFor(`${API}/auth/setup`), waitFor(`${DASHBOARD}/admin/login`)])
  } catch (error) {
    stopAll()
    throw error
  }
  return stopAll
}
