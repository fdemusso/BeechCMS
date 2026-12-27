// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { CliError } from './d1-context.js'
import { spawnWrangler } from './wrangler.js'

/** The binding, not the database name: the API requires this one, and it is the same in every environment. */
const DATABASE_BINDING = 'DB'

function migrationArgs(command: 'list' | 'apply', environment: string | undefined): string[] {
  return ['d1', 'migrations', command, DATABASE_BINDING, '--remote', ...(environment ? ['--env', environment] : [])]
}

/** File names of the migrations the remote database still misses. Throws `CliError` when Wrangler cannot tell. */
export function listPendingRemoteMigrations(environment: string | undefined): string[] {
  const result = spawnWrangler(migrationArgs('list', environment), { stdio: ['ignore', 'pipe', 'pipe'] })
  const stdout = result.stdout ?? ''
  if (result.status !== 0) {
    throw new CliError(
      `Wrangler could not read the migrations of the remote database.\n${(result.stderr || stdout).trim()}`,
      'Run `npx wrangler login`, and check `database_id` in wrangler.jsonc.',
    )
  }
  if (stdout.includes('No migrations to apply')) return []
  const pending = stdout.split('Migrations to be applied:')[1]?.match(/[^\s│|]+\.sql/g)
  // An empty list here would let a deploy go on against an old schema.
  if (!pending) throw new CliError(`Wrangler gave an unexpected answer about the remote migrations.\n${stdout.trim()}`)
  return pending
}

/** Applies every pending migration without asking. Returns whether all of them were applied. */
export function applyRemoteMigrations(environment: string | undefined): boolean {
  const result = spawnWrangler([...migrationArgs('apply', environment), '--force'], { stdio: ['ignore', 'inherit', 'inherit'] })
  return result.status === 0
}
