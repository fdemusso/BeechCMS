// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { spawnSync } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { update } from '../commands/update.js'

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }))

const exitWith = (status: number) => ({ status }) as ReturnType<typeof spawnSync>

describe('update', () => {
  let output: string[]

  const commands = () => vi.mocked(spawnSync).mock.calls.map(([command, args]) => [command, ...(args as string[])].join(' '))

  beforeEach(() => {
    vi.mocked(spawnSync).mockReset().mockReturnValue(exitWith(0))
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => { output.push(line) })
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit') })
  })

  afterEach(() => vi.restoreAllMocks())

  it('installs the latest packages and then applies the local migrations', async () => {
    await update({})

    expect(commands()).toEqual(['npm install @beechcms/api@latest @beechcms/core@latest', 'npx beech db:migrate'])
  })

  it('exits 1 without touching the database when the install fails', async () => {
    vi.mocked(spawnSync).mockReturnValueOnce(exitWith(1))

    await expect(update({})).rejects.toThrow('exit')

    expect(process.exit).toHaveBeenCalledWith(1)
    expect(commands()).toHaveLength(1)
  })

  it('tells how to finish by hand when the local migrations fail', async () => {
    vi.mocked(spawnSync).mockReturnValueOnce(exitWith(0)).mockReturnValueOnce(exitWith(1))

    await update({})

    expect(process.exit).not.toHaveBeenCalled()
    expect(output.join('\n')).toContain('Run: npx beech db:migrate')
  })
})
