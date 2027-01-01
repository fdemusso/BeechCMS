// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { init, keyReportLines } from '../commands/init.js'
import { GENERATED_ENCRYPTION_KEYS, LEGACY_KEY_VARS } from '../lib/key-model.js'

const SECRET_KEY = 'beech_sk_live_' + '0123456789abcdef0123456789abcdef'
const LEGACY_NAME = LEGACY_KEY_VARS[0]

describe('keyReportLines', () => {
  it('reports the publishable key from vars in full', () => {
    const lines = keyReportLines({ wranglerVars: { BEECH_PUBLISHABLE_KEY: 'beech_pk_dev' }, devVars: null })

    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('beech_pk_dev')
  })

  it('reports a secret key in .dev.vars as set without printing any part of the value', () => {
    const lines = keyReportLines({
      wranglerVars: { BEECH_PUBLISHABLE_KEY: 'beech_pk_dev' },
      devVars: { BEECH_SECRET_KEY: SECRET_KEY },
    })

    expect(lines.some((line) => line.includes('BEECH_SECRET_KEY = set in .dev.vars'))).toBe(true)
    // A partial mask (first or last characters) would leak a run of the secret.
    for (const run of [SECRET_KEY, SECRET_KEY.slice(0, 8), SECRET_KEY.slice(-8), '0123456789abcdef']) {
      expect(lines.join('\n')).not.toContain(run)
    }
  })

  it('reports a missing or blank secret key in .dev.vars as missing', () => {
    const wranglerVars = { BEECH_PUBLISHABLE_KEY: 'beech_pk_dev' }

    const blank = keyReportLines({ wranglerVars, devVars: { BEECH_SECRET_KEY: '  ' } })
    const absent = keyReportLines({ wranglerVars, devVars: {} })

    expect(blank).toContain('BEECH_SECRET_KEY = missing from .dev.vars: writes answer 403')
    expect(absent).toEqual(blank)
  })

  it('never prints a BEECH_SECRET_KEY placed in wrangler vars', () => {
    const lines = keyReportLines({
      wranglerVars: { BEECH_PUBLISHABLE_KEY: 'beech_pk_dev', BEECH_SECRET_KEY: SECRET_KEY },
      devVars: null,
    })

    expect(lines.join('\n')).not.toContain(SECRET_KEY)
    expect(lines.join('\n')).not.toContain('BEECH_SECRET_KEY')
  })

  it('returns no lines when no new-model key exists anywhere', () => {
    const lines = keyReportLines({
      wranglerVars: { PUBLIC_READ_API_KEY: 'legacy' },
      devVars: { JWT_SECRET: 'x' },
    })

    expect(lines).toEqual([])
  })
})

describe('init', () => {
  // packages/cli has no integration tier: the command's whole job is looking at a project folder.
  let project: string
  let output: string[]

  const add = (name: string, content = '') => writeFileSync(join(project, name), content)
  const read = (name: string) => readFileSync(join(project, name), 'utf8')
  const printed = () => output.join('\n')

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'beech-init-'))
    output = []
    vi.spyOn(process, 'cwd').mockReturnValue(project)
    vi.spyOn(console, 'log').mockImplementation((line: string) => { output.push(line) })
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit') })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(project, { recursive: true, force: true })
  })

  it.each([
    ['worker.ts', ['wrangler.jsonc', '.dev.vars']],
    ['wrangler.jsonc', ['worker.ts', '.dev.vars']],
    ['.dev.vars', ['worker.ts', 'wrangler.jsonc']],
  ])('exits 1 and names %s when a local project lacks it', async (missing, present) => {
    for (const name of present) add(name, name === 'wrangler.jsonc' ? '{}' : '')

    await expect(init({ local: true })).rejects.toThrow('exit')

    expect(process.exit).toHaveBeenCalledWith(1)
    expect(output.find((line) => line.includes('missing'))).toContain(missing)
  })

  it('fills .dev.vars with every encryption key the project lacks', async () => {
    add('worker.ts')
    add('wrangler.jsonc', '{}')
    add('.dev.vars', 'ENV=development\n')

    await init({ local: true })

    for (const { name } of GENERATED_ENCRYPTION_KEYS) {
      expect(read('.dev.vars')).toMatch(new RegExp(`^${name}=[0-9a-f]{64}$`, 'm'))
    }
  })

  it('asks for no .dev.vars and writes none on a remote-only check', async () => {
    add('worker.js')
    add('wrangler.toml')

    await init({ local: false })

    expect(process.exit).not.toHaveBeenCalled()
    expect(existsSync(join(project, '.dev.vars'))).toBe(false)
  })

  it('warns about the 0.10.x key names still committed in the configuration', async () => {
    add('worker.ts')
    // A comment and a trailing comma: the configuration is JSONC.
    add('wrangler.jsonc', `{\n  // keys\n  "vars": { "${LEGACY_NAME}": "old", },\n}`)

    await init({ local: false })

    expect(printed()).toContain(LEGACY_NAME)
    expect(printed()).toContain('beech keys:migrate')
  })

  it('prints the publishable key of the configuration and never the secret one', async () => {
    add('worker.ts')
    add('wrangler.jsonc', '{ "vars": { "BEECH_PUBLISHABLE_KEY": "beech_pk_dev" } }')
    add('.dev.vars', `BEECH_SECRET_KEY=${SECRET_KEY}\n`)

    await init({ local: true })

    expect(printed()).toContain('beech_pk_dev')
    expect(printed()).not.toContain(SECRET_KEY)
  })

  it('still passes the check when the configuration cannot be parsed', async () => {
    add('worker.ts')
    add('wrangler.jsonc', '{ not json')

    await init({ local: false })

    expect(process.exit).not.toHaveBeenCalled()
    expect(printed()).toContain('All required files present')
  })
})
