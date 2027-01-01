// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as p from '@clack/prompts'
import { forms } from '../commands/forms.js'
import * as fs from 'node:fs'

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
}))

vi.mock('@clack/prompts', () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  select: vi.fn(),
  text: vi.fn(),
  isCancel: vi.fn(() => false),
  cancel: vi.fn(),
}))

vi.mock('picocolors', () => ({
  default: {
    bgCyan: (s: string) => s,
    black: (s: string) => s,
    cyan: (s: string) => s,
    dim: (s: string) => s,
    gray: (s: string) => s,
    green: (s: string) => s,
    red: (s: string) => s,
    yellow: (s: string) => s,
    bold: (s: string) => s,
  },
}))

describe('forms command (multi-framework generator)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('generates React form component in src/components/BeechForm.tsx', async () => {
    await forms({ framework: 'react', seed: 'contact', mode: 'styled', yes: true })

    expect(fs.mkdirSync).toHaveBeenCalledWith(expect.stringMatching(/src[/\\]components$/), { recursive: true })
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.stringMatching(/src[/\\]components[/\\]BeechForm\.tsx$/),
      expect.stringContaining("export function BeechForm"),
      'utf-8'
    )
  })

  it.each([{ yes: true }, { json: true }])('without a seed and without questions (%o), exits 1 and writes nothing', async (flags) => {
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit') })
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(forms({ framework: 'react', ...flags })).rejects.toThrow('exit')

    expect(process.exit).toHaveBeenCalledWith(1)
    expect(printed.mock.calls.flat().join('')).toContain('--seed <slug>')
    expect(fs.writeFileSync).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('generates Vue 3 form component in src/components/BeechForm.vue', async () => {
    await forms({ framework: 'vue', seed: 'leads', mode: 'styled', yes: true })

    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.stringMatching(/src[/\\]components[/\\]BeechForm\.vue$/),
      expect.stringContaining("<script setup lang=\"ts\">"),
      'utf-8'
    )
  })

  it('closes the Vue defineEmits type argument exactly once', async () => {
    await forms({ framework: 'vue', seed: 'leads', mode: 'styled', yes: true })

    const content = String(vi.mocked(fs.writeFileSync).mock.calls[0][1])
    expect(content).toMatch(/defineEmits<\{[^}]*\{[^}]*\}[^}]*\{[^}]*\}[^}]*\}>\(\)/)
  })

  it('generates Svelte 5 form component in src/components/BeechForm.svelte', async () => {
    await forms({ framework: 'svelte', seed: 'contatti', mode: 'headless', yes: true })

    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.stringMatching(/src[/\\]components[/\\]BeechForm\.svelte$/),
      expect.stringContaining("$state"),
      'utf-8'
    )
  })

  it('generates Vanilla JS Web Component in src/components/BeechForm.js', async () => {
    await forms({ framework: 'vanilla', seed: 'newsletter', yes: true })

    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.stringMatching(/src[/\\]components[/\\]BeechForm\.js$/),
      expect.stringContaining("customElements.define('beech-form'"),
      'utf-8'
    )
  })

  it('no generated form template sends X-API-Key or accepts a key prop', async () => {
    const matrix = [
      { framework: 'react', mode: 'styled' },
      { framework: 'react', mode: 'headless' },
      { framework: 'vue', mode: 'styled' },
      { framework: 'svelte', mode: 'headless' },
      { framework: 'vanilla', mode: 'styled' },
    ] as const

    for (const { framework, mode } of matrix) {
      vi.clearAllMocks()

      await forms({ framework, seed: 'contact', mode, yes: true })

      const content = String(vi.mocked(fs.writeFileSync).mock.calls[0][1])
      // The template must be real, otherwise the absence checks below pass vacuously.
      expect(content).toContain('/add')
      expect(content).toContain('timetrap/token')
      for (const forbidden of ['X-API-Key', 'apiKey', 'api-key', 'BEECH_WRITE_KEY']) {
        expect(content, `${framework}/${mode} contains ${forbidden}`).not.toContain(forbidden)
      }
    }
  })
})

describe('forms command, asking its questions', () => {
  let output: string[]

  const written = () => {
    const [path, content] = vi.mocked(fs.writeFileSync).mock.calls[0]
    return { path: String(path), content: String(content) }
  }

  beforeEach(() => {
    vi.resetAllMocks()
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => { output.push(line) })
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit') })
  })

  afterEach(() => vi.restoreAllMocks())

  it('generates the form the answers describe, with the seed trimmed', async () => {
    vi.mocked(p.select).mockResolvedValueOnce('svelte').mockResolvedValueOnce('headless')
    vi.mocked(p.text).mockResolvedValueOnce('  leads  ')

    await forms()

    expect(written().path).toMatch(/BeechForm\.svelte$/)
    expect(written().content).toContain("seed = 'leads'")
    expect(written().content).toContain('class="beech-form"')
  })

  it('asks no styling question for the web component, which has one look', async () => {
    vi.mocked(p.select).mockResolvedValueOnce('vanilla')
    vi.mocked(p.text).mockResolvedValueOnce('contact')

    await forms()

    expect(p.select).toHaveBeenCalledTimes(1)
    expect(written().path).toMatch(/BeechForm\.js$/)
  })

  it('refuses a blank seed at the prompt', async () => {
    vi.mocked(p.select).mockResolvedValue('react')
    vi.mocked(p.text).mockResolvedValueOnce('contact')

    await forms()

    const validate = vi.mocked(p.text).mock.calls[0][0].validate as (value: string) => string | undefined
    expect([validate('  '), validate('contact')]).toEqual([expect.any(String), undefined])
  })

  it.each([
    ['framework', {}],
    ['seed', { framework: 'react' as const }],
    ['styling', { framework: 'react' as const, seed: 'contact' }],
  ])('writes nothing and exits 0 when the %s question is cancelled', async (_question, answered) => {
    vi.mocked(p.isCancel).mockReturnValue(true)

    await expect(forms(answered)).rejects.toThrow('exit')

    expect(process.exit).toHaveBeenCalledWith(0)
    expect(fs.writeFileSync).not.toHaveBeenCalled()
  })

  it.each([
    ['react', "import { BeechForm } from './components/BeechForm'"],
    ['vue', "import BeechForm from './components/BeechForm.vue'"],
    ['svelte', "import BeechForm from './components/BeechForm.svelte'"],
    ['vanilla', '<beech-form seed="contact"></beech-form>'],
  ] as const)('tells how to use the %s form it wrote', async (framework, usage) => {
    await forms({ framework, seed: 'contact', mode: 'styled' })

    expect(output.join('\n')).toContain(usage)
  })

  it('writes to the path given with --out', async () => {
    await forms({ framework: 'react', seed: 'contact', out: 'app/Form.tsx', yes: true })

    expect(written().path).toMatch(/app[/\\]Form\.tsx$/)
  })

  it('answers --json with where the file went and what it holds', async () => {
    await forms({ framework: 'vue', seed: 'leads', json: true })

    expect(JSON.parse(output.join(''))).toEqual({
      success: true,
      file: 'BeechForm.vue',
      path: written().path,
      framework: 'vue',
      seed: 'leads',
      mode: 'styled',
    })
  })
})
