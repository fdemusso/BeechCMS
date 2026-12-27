// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import * as p from '@clack/prompts'
import pc from 'picocolors'
import { spawnSync } from 'node:child_process'
import { CliError, exitWithError } from '../lib/d1-context.js'
import { applyRemoteMigrations, listPendingRemoteMigrations } from '../lib/remote-migrations.js'
import { issueSetupToken, readDeployEnvironment, setupTokenCommand, setupWizardUrl } from '../lib/setup-token.js'
import { findWranglerConfig, readWranglerConfig } from '../lib/wrangler.js'

export interface DeployOptions {
  skipCheck?: boolean
  /** @deprecated Content schemas are managed in Cloudflare D1; seed:load is no longer executed during deploy. */
  skipSeed?: boolean
}

function readWorkerName(configPath: string | null): string | null {
  if (!configPath) return null
  try {
    return readWranglerConfig(configPath).name ?? null
  } catch {
    return null
  }
}

// Extracts the first workers.dev URL from wrangler deploy stdout.
// wrangler writes progress to stderr (shown live) and the summary to stdout (captured).
function extractWorkerUrl(output: string): string | null {
  const match = output.match(/https:\/\/[a-zA-Z0-9-]+\.[a-zA-Z0-9-]+\.workers\.dev\b/)
  return match?.[0] ?? null
}

// Only an origin wrangler reports as a trigger of this Worker may receive the setup token: a
// `<name>.workers.dev` guess or a URL echoed from `vars` can belong to someone else.
function extractTriggerOrigin(output: string): string | null {
  const customDomain = /^\s*([a-z0-9.-]+)\s+\(custom domain/im.exec(output)?.[1]
  if (customDomain) return `https://${customDomain}`
  return /^\s*(https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev)\s*$/im.exec(output)?.[1] ?? null
}

interface SetupStatus {
  needsSetup: boolean
  environment?: { setupToken?: 'not-required' | 'required' | 'not-configured' }
}

async function readSetupStatus(origin: string): Promise<SetupStatus | null> {
  try {
    const res = await fetch(`${origin}/auth/setup`, { signal: AbortSignal.timeout(12_000) })
    return res.ok ? ((await res.json()) as SetupStatus) : null
  } catch {
    return null
  }
}

/**
 * While no administrator exists, gives the operator a way in: a fresh `SETUP_TOKEN` and the wizard
 * link that carries it. A set secret cannot be read back, so each such deploy replaces it.
 */
async function prepareFirstSetup(origin: string | null): Promise<void> {
  const environment = readDeployEnvironment()
  const status = origin ? await readSetupStatus(origin) : null

  if (status && !status.needsSetup) return

  const manual = () => {
    console.log(pc.cyan(`  → Run:  ${setupTokenCommand(environment)}`))
    console.log(pc.cyan(`  → Then: open ${origin ?? '<your-url>'}/admin/setup and enter the same value\n`))
  }

  if (!status) {
    console.log(pc.yellow('\n  ⚠ Could not check whether the first administrator exists.'))
    console.log(pc.dim('  If setup is still pending, it stays closed until the SETUP_TOKEN secret exists:'))
    manual()
    return
  }

  const state = status.environment?.setupToken
  if (state === 'not-required') {
    console.log(pc.yellow('\n  ⚠ This deployment runs with ENV=development: anyone who reaches it can create the first administrator.'))
    console.log(pc.dim('  Deploy with ENV=production before sharing the URL.\n'))
    return
  }
  if (!state || !origin) return

  const token = issueSetupToken(environment)
  if (!token) {
    console.log(pc.yellow('\n  ⚠ Setup is pending and no setup link was issued (not a terminal, or the secret was not stored).'))
    manual()
    return
  }

  console.log(pc.green('\n  ✓ Create the first administrator with this link (it carries your one-time setup token):'))
  console.log(`  ${setupWizardUrl(origin, token)}\n`)
}

/**
 * Brings the remote database to the schema of the code about to be deployed. Exits instead of returning when it
 * cannot: new code on an old schema fails at the first request.
 */
async function migrateRemoteDatabase(): Promise<void> {
  const environment = readDeployEnvironment()
  let pending: string[]
  try {
    pending = listPendingRemoteMigrations(environment)
  } catch (error) {
    return exitWithError(error)
  }
  if (pending.length === 0) {
    console.log(pc.green('  ✓ The remote database is up to date\n'))
    return
  }

  console.log(pc.yellow(`  ${pending.length} pending on the remote database:`))
  for (const name of pending) console.log(`    ${name}`)
  console.log('')

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return exitWithError(new CliError(
      'Nothing was deployed: the remote database has pending migrations, and there is no terminal to confirm them in.',
      `Apply them first: npx wrangler d1 migrations apply DB --remote${environment ? ` --env ${environment}` : ''}`,
    ))
  }

  const confirmed = await p.confirm({ message: 'Apply them to the remote database, then deploy?', initialValue: false })
  if (confirmed !== true) return exitWithError(new CliError('Nothing was applied and nothing was deployed.'))
  if (!applyRemoteMigrations(environment)) {
    return exitWithError(new CliError(
      'A migration failed, so nothing was deployed.',
      'The migrations before it stay applied. Fix the cause in the output above, then run `npx beech deploy` again.',
    ))
  }
  console.log(pc.green('\n  ✓ Migrations applied\n'))
}

async function checkAdmin(url: string): Promise<{ ok: boolean; status: number | null }> {
  try {
    const res = await fetch(`${url}/admin`, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    })
    return { ok: res.status < 500, status: res.status }
  } catch {
    return { ok: false, status: null }
  }
}

export async function deploy(args: DeployOptions): Promise<void> {
  console.log(pc.cyan('\n  beech deploy\n'))

  // Step 1: the schema first, so that no request meets new code on old tables.
  console.log(pc.dim('  [1/3] Checking the migrations of the remote database…\n'))
  await migrateRemoteDatabase()

  // Step 2: wrangler deploy via npm run deploy.
  // stdout captured to extract the deployed URL; stderr stays on the terminal for live progress.
  console.log(pc.dim('  [2/3] Deploying Worker…\n'))
  const deployResult = spawnSync('npm', ['run', 'deploy'], {
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf-8',
    cwd: process.cwd(),
    shell: true,
  })

  const deployStdout = deployResult.stdout ?? ''
  if (deployStdout) process.stdout.write(deployStdout)

  if (deployResult.status !== 0) {
    console.log(pc.red('\n  ✗ Worker deploy failed\n'))
    console.log(pc.dim('  Check the wrangler output above for details.'))
    console.log(pc.cyan('\n  → Run:  npx wrangler login           # if not authenticated'))
    console.log(pc.cyan('  → Or:   Update wrangler.jsonc        # if database_id is wrong\n'))
    process.exit(1)
  }

  const deployedUrl = extractWorkerUrl(deployStdout)
  console.log(pc.green('\n  ✓ Worker deployed'))

  await prepareFirstSetup(extractTriggerOrigin(deployStdout))

  // Step 3: check /admin reachability.
  // Use URL extracted from deploy output; fall back to worker name from wrangler.jsonc.
  if (args.skipCheck) {
    console.log(pc.dim('\n  [3/3] Skipping admin check (--skip-check)\n'))
    return
  }

  const adminBase = deployedUrl ?? (() => {
    const workerName = readWorkerName(findWranglerConfig())
    // We can't reliably construct the full workers.dev subdomain without knowing the account,
    // so only use the name-based URL as a fallback when nothing better is available.
    return workerName ? `https://${workerName}.workers.dev` : null
  })()

  if (!adminBase) {
    console.log(pc.dim('\n  [3/3] Could not determine worker URL — skipping admin check\n'))
    console.log(pc.dim('  The deployed URL is printed by wrangler above. Open <url>/admin to verify.\n'))
    return
  }

  console.log(pc.dim(`\n  [3/3] Checking ${adminBase}/admin…\n`))
  const { ok, status } = await checkAdmin(adminBase)

  if (ok) {
    console.log(pc.green(`  ✓ Admin reachable at: ${adminBase}/admin\n`))
  } else {
    const statusStr = status != null ? ` (HTTP ${status})` : ''
    console.log(pc.yellow(`  ⚠ Admin returned an error${statusStr} at: ${adminBase}/admin\n`))
    console.log(pc.dim('  The Worker is deployed but does not answer as expected.'))
    console.log(pc.cyan('  → Run: npx wrangler tail   # then open the address again\n'))
  }
}
