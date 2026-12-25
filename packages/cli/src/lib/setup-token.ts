// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** The wrangler environment the project's `deploy` script targets, if any: a secret belongs to one environment. */
export function readDeployEnvironment(): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'))
    return /(?:--env|\s-e)[\s=]+([A-Za-z0-9_-]+)/.exec(String(pkg?.scripts?.deploy ?? ''))?.[1]
  } catch {
    return undefined
  }
}

function secretPutArgs(environment: string | undefined): string[] {
  return ['wrangler', 'secret', 'put', 'SETUP_TOKEN', ...(environment ? ['--env', environment] : [])]
}

/** The command an operator runs to set the token by hand. */
export function setupTokenCommand(environment: string | undefined): string {
  return `npx ${secretPutArgs(environment).join(' ')}`
}

/**
 * Stores a fresh `SETUP_TOKEN` and returns it, or `null` when the secret was not stored. Also `null`
 * outside a terminal: the caller has to print the token, and CI logs are kept and shared.
 */
export function issueSetupToken(environment: string | undefined): string | null {
  if (!process.stdout.isTTY) return null
  const token = randomBytes(32).toString('hex')
  const result = spawnSync('npx', secretPutArgs(environment), {
    input: token,
    encoding: 'utf-8',
    shell: true,
    cwd: process.cwd(),
  })
  return result.status === 0 ? token : null
}

/** The token goes in the fragment, which the browser does not send to the server or its logs. */
export function setupWizardUrl(origin: string, token: string): string {
  return `${origin}/admin/setup#token=${token}`
}
