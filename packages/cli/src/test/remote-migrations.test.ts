// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { listPendingRemoteMigrations } from '../lib/remote-migrations.js'

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }))

/** What Wrangler 4.177 prints for two pending migrations. */
const PENDING_OUTPUT = [
  ' ⛅️ wrangler 4.177.0',
  'Resource location: remote',
  '',
  'Migrations to be applied:',
  '┌──────────────────────────────┐',
  '│ Name                         │',
  '├──────────────────────────────┤',
  '│ 0060_media_grants.sql        │',
  '├──────────────────────────────┤',
  '│ 0061_automation_access.sql   │',
  '└──────────────────────────────┘',
].join('\n')

function wranglerAnswers(answer: { status: number; stdout?: string; stderr?: string }): void {
  vi.mocked(spawnSync).mockReturnValue({ stdout: '', stderr: '', ...answer } as unknown as ReturnType<typeof spawnSync>)
}

describe('listPendingRemoteMigrations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reads the names out of the table Wrangler prints', () => {
    wranglerAnswers({ status: 0, stdout: PENDING_OUTPUT })

    const pending = listPendingRemoteMigrations(undefined)

    expect(pending).toEqual(['0060_media_grants.sql', '0061_automation_access.sql'])
  })

  it('is empty when nothing is pending', () => {
    wranglerAnswers({ status: 0, stdout: 'Resource location: remote\n\n✅ No migrations to apply!\n' })

    const pending = listPendingRemoteMigrations(undefined)

    expect(pending).toEqual([])
  })

  it("throws with Wrangler's reason when the command fails", () => {
    wranglerAnswers({ status: 1, stderr: 'Not logged in.' })

    expect(() => listPendingRemoteMigrations(undefined)).toThrow('Not logged in.')
  })

  it('throws on an answer it does not know, instead of reporting nothing pending', () => {
    wranglerAnswers({ status: 0, stdout: 'Something new' })

    expect(() => listPendingRemoteMigrations(undefined)).toThrow('Something new')
  })

  it('asks about the environment it is given', () => {
    wranglerAnswers({ status: 0, stdout: 'No migrations to apply!' })

    listPendingRemoteMigrations('production')

    expect(vi.mocked(spawnSync).mock.calls[0][1]?.slice(1)).toEqual(['d1', 'migrations', 'list', 'DB', '--remote', '--env', 'production'])
  })
})
