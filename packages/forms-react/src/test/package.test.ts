// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { existsSync, readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'

describe('package.json', () => {
  it('publishes the stylesheet that ./styles.css points at', () => {
    const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as { files: string[]; exports: Record<string, string> }

    const stylesheet = manifest.exports['./styles.css']

    expect(stylesheet).toBeDefined()
    expect(existsSync(stylesheet)).toBe(true)
    expect(manifest.files.map((entry) => `./${entry}`)).toContain(stylesheet)
  })
})
