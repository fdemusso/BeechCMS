// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureDevVarsKey } from '../commands/init.js'
import { GENERATED_ENCRYPTION_KEYS, type GeneratedDevVarsKey } from '../lib/key-model.js'

const HEX_64 = /^[0-9a-f]{64}$/

function keyNamed(name: string): GeneratedDevVarsKey {
  const key = GENERATED_ENCRYPTION_KEYS.find((candidate) => candidate.name === name)
  if (!key) throw new Error(`${name} is not a generated encryption key`)
  return key
}

describe('ensureDevVarsKey', () => {
  // packages/cli has no integration tier: the helper's whole contract is reading and writing a real .dev.vars file.
  let workdir: string
  let devVarsPath: string
  const mfaKey = keyNamed('MFA_ENCRYPTION_KEY')

  beforeEach(() => {
    workdir = mkdtempSync(join(tmpdir(), 'beech-init-dev-vars-'))
    devVarsPath = join(workdir, '.dev.vars')
  })

  afterEach(() => {
    rmSync(workdir, { recursive: true, force: true })
  })

  it('appends the MFA key with its comment when absent and keeps the existing content as a prefix', () => {
    const original = 'ENV=development\n'
    writeFileSync(devVarsPath, original)

    const written = ensureDevVarsKey(devVarsPath, mfaKey)

    expect(written).toBe(true)
    const content = readFileSync(devVarsPath, 'utf8')
    const lines = content.split('\n')
    const entryIndex = lines.findIndex((line) => line.startsWith('MFA_ENCRYPTION_KEY='))
    expect(content.startsWith(original)).toBe(true)
    expect(lines[entryIndex - 1]).toBe(mfaKey.comment)
    expect(lines[entryIndex]).toMatch(/^MFA_ENCRYPTION_KEY=[0-9a-f]{64}$/)
  })

  it('adds a separating newline when the file does not end with one', () => {
    writeFileSync(devVarsPath, 'ENV=development')

    const written = ensureDevVarsKey(devVarsPath, mfaKey)

    expect(written).toBe(true)
    const lines = readFileSync(devVarsPath, 'utf8').split('\n')
    expect(lines[0]).toBe('ENV=development')
    expect(lines.filter((line) => line.startsWith('MFA_ENCRYPTION_KEY='))).toHaveLength(1)
  })

  it('replaces a blank value in place and leaves every other line byte-identical', () => {
    writeFileSync(devVarsPath, 'A=1\nMFA_ENCRYPTION_KEY=\nB=2\n')

    const written = ensureDevVarsKey(devVarsPath, mfaKey)

    expect(written).toBe(true)
    const lines = readFileSync(devVarsPath, 'utf8').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe('A=1')
    expect(lines[1]).toMatch(/^MFA_ENCRYPTION_KEY=[0-9a-f]{64}$/)
    expect(lines[2]).toBe('B=2')
  })

  it('leaves a non-empty value untouched even when it is not 64 hex', () => {
    // Regression guard: overwriting a key locks out enrolled users or makes protected fields unreadable.
    const original = 'MFA_ENCRYPTION_KEY=not-hex\n'
    writeFileSync(devVarsPath, original)

    const written = ensureDevVarsKey(devVarsPath, mfaKey)

    expect(written).toBe(false)
    expect(readFileSync(devVarsPath, 'utf8')).toBe(original)
  })

  it('generates a different value for every generated encryption key in the same file', () => {
    // Regression guard: a shared or reused value would pass every format check.
    writeFileSync(devVarsPath, 'ENV=development\n')
    for (const key of GENERATED_ENCRYPTION_KEYS.slice(0, -1)) ensureDevVarsKey(devVarsPath, key)

    const written = ensureDevVarsKey(devVarsPath, GENERATED_ENCRYPTION_KEYS[GENERATED_ENCRYPTION_KEYS.length - 1])

    expect(written).toBe(true)
    const lines = readFileSync(devVarsPath, 'utf8').split('\n')
    const values = GENERATED_ENCRYPTION_KEYS.map((key) => {
      const entries = lines.filter((line) => line.startsWith(`${key.name}=`))
      expect(entries).toHaveLength(1)
      return entries[0].slice(key.name.length + 1)
    })
    for (const value of values) expect(value).toMatch(HEX_64)
    expect(new Set(values).size).toBe(values.length)
  })
})
