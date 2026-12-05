// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { ensureMfaEncryptionKey, ensurePrivacyMasterKey } = await import('../orchestrator')

const MFA_COMMENT = '# Encrypts two-factor (TOTP) secrets. Do NOT change once a user has enrolled.'

describe('ensureMfaEncryptionKey', () => {
  // scripts/dev-cli has no integration tier: the function's whole contract is reading and writing a real .dev.vars file.
  let workdir: string
  let devVarsPath: string

  beforeEach(() => {
    workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'beech-dev-vars-'))
    fs.mkdirSync(path.join(workdir, 'apps', 'api'), { recursive: true })
    devVarsPath = path.join(workdir, 'apps', 'api', '.dev.vars')
    vi.spyOn(process, 'cwd').mockReturnValue(workdir)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(workdir, { recursive: true, force: true })
  })

  it('appends a 64-hex key under its comment when absent', () => {
    fs.writeFileSync(devVarsPath, 'ENV=development\n')

    const written = ensureMfaEncryptionKey()

    expect(written).toBe(true)
    const content = fs.readFileSync(devVarsPath, 'utf8')
    const lines = content.split('\n')
    const entryIndex = lines.findIndex((line) => line.startsWith('MFA_ENCRYPTION_KEY='))
    expect(content.startsWith('ENV=development\n')).toBe(true)
    expect(lines[entryIndex - 1]).toBe(MFA_COMMENT)
    expect(lines[entryIndex]).toMatch(/^MFA_ENCRYPTION_KEY=[0-9a-f]{64}$/)
  })

  it('replaces a blank value in place', () => {
    fs.writeFileSync(devVarsPath, 'ENV=development\nMFA_ENCRYPTION_KEY=\nOTHER=1\n')

    const written = ensureMfaEncryptionKey()

    expect(written).toBe(true)
    const lines = fs.readFileSync(devVarsPath, 'utf8').split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe('ENV=development')
    expect(lines[1]).toMatch(/^MFA_ENCRYPTION_KEY=[0-9a-f]{64}$/)
    expect(lines[2]).toBe('OTHER=1')
  })

  it('leaves an existing value untouched', () => {
    const original = 'MFA_ENCRYPTION_KEY=existing-value\n'
    fs.writeFileSync(devVarsPath, original)

    const written = ensureMfaEncryptionKey()

    expect(written).toBe(false)
    expect(fs.readFileSync(devVarsPath, 'utf8')).toBe(original)
  })

  it('returns false when .dev.vars is missing', () => {
    const written = ensureMfaEncryptionKey()

    expect(written).toBe(false)
    expect(fs.existsSync(devVarsPath)).toBe(false)
  })

  it('generates a key different from PRIVACY_MASTER_KEY in the same file', () => {
    // Regression guard: a reused value would pass every format check.
    fs.writeFileSync(devVarsPath, 'ENV=development\n')
    ensurePrivacyMasterKey()

    const written = ensureMfaEncryptionKey()

    expect(written).toBe(true)
    const content = fs.readFileSync(devVarsPath, 'utf8')
    const privacyKey = content.match(/^PRIVACY_MASTER_KEY=(.+)$/m)?.[1]
    const mfaKey = content.match(/^MFA_ENCRYPTION_KEY=(.+)$/m)?.[1]
    expect(mfaKey).toMatch(/^[0-9a-f]{64}$/)
    expect(mfaKey).not.toBe(privacyKey)
  })
})
