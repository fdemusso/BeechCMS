// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOOKS_INIT_PATHS, HOOKS_TEMPLATE, hooksInit, planHooksInit, type HooksInitFile } from '../commands/hooks-init.js'

const STARTER_WORKER = `/// <reference types="@cloudflare/workers-types" />
import { createBeechWorker } from '@beechcms/api'

export default createBeechWorker({ seeds: [] })
`

describe('planHooksInit', () => {
  const fileAt = (plan: HooksInitFile[], path: string): HooksInitFile => plan.find(file => file.path === path)!

  it('creates hooks.ts and wires a clean starter worker.ts', () => {
    const plan = planHooksInit({
      existing: { [HOOKS_INIT_PATHS.hooks]: null, [HOOKS_INIT_PATHS.worker]: STARTER_WORKER },
      force: false,
    })

    expect(fileAt(plan, HOOKS_INIT_PATHS.hooks)).toEqual({ path: 'hooks.ts', action: 'create', content: HOOKS_TEMPLATE })
    const worker = fileAt(plan, HOOKS_INIT_PATHS.worker)
    expect(worker.action).toBe('update')
    expect(worker.content).toContain("import { hooks } from './hooks'")
    expect(worker.content).toContain('createBeechWorker({ seeds: [], hooks })')
  })

  it('wires the starter worker.ts of a project created before createBeechWorker', () => {
    const plan = planHooksInit({
      existing: { [HOOKS_INIT_PATHS.hooks]: null, [HOOKS_INIT_PATHS.worker]: STARTER_WORKER.replaceAll('createBeechWorker', 'createBeechApp') },
      force: false,
    })

    expect(fileAt(plan, HOOKS_INIT_PATHS.worker).content).toContain('export default createBeechApp({ seeds: [], hooks })')
  })

  it('is idempotent on a second run over its own output', () => {
    const first = planHooksInit({
      existing: { [HOOKS_INIT_PATHS.hooks]: null, [HOOKS_INIT_PATHS.worker]: STARTER_WORKER },
      force: false,
    })
    const second = planHooksInit({
      existing: {
        [HOOKS_INIT_PATHS.hooks]: fileAt(first, HOOKS_INIT_PATHS.hooks).content ?? null,
        [HOOKS_INIT_PATHS.worker]: fileAt(first, HOOKS_INIT_PATHS.worker).content ?? null,
      },
      force: false,
    })

    expect(second.map(file => file.action)).toEqual(['unchanged', 'unchanged'])
  })

  it('skips customized hooks.ts without force and overwrites with force', () => {
    const existing = { [HOOKS_INIT_PATHS.hooks]: '// custom hooks\n', [HOOKS_INIT_PATHS.worker]: null }

    const withoutForce = planHooksInit({ existing, force: false })
    const withForce = planHooksInit({ existing, force: true })

    expect(fileAt(withoutForce, HOOKS_INIT_PATHS.hooks)).toMatchObject({ action: 'skip', reason: expect.stringContaining('--force') })
    expect(fileAt(withForce, HOOKS_INIT_PATHS.hooks)).toMatchObject({ action: 'update', content: HOOKS_TEMPLATE })
  })

  it('never overwrites a customized worker.ts or fails when worker.ts is missing', () => {
    const customWorker = "import { createBeechWorker } from '@beechcms/api'\nexport default createBeechWorker({ seeds: [], customRoutes: () => {} })\n"

    const customPlan = planHooksInit({ existing: { [HOOKS_INIT_PATHS.hooks]: null, [HOOKS_INIT_PATHS.worker]: customWorker }, force: true })
    const missingPlan = planHooksInit({ existing: { [HOOKS_INIT_PATHS.hooks]: null, [HOOKS_INIT_PATHS.worker]: null }, force: false })

    expect(fileAt(customPlan, HOOKS_INIT_PATHS.worker)).toMatchObject({ action: 'skip', reason: expect.stringContaining('customized') })
    expect(fileAt(missingPlan, HOOKS_INIT_PATHS.worker)).toMatchObject({ action: 'skip', reason: expect.stringContaining('not found') })
  })

  it('HOOKS_TEMPLATE survives TypeScript type stripping and imports HookValidationError', () => {
    const stripped = stripTypeScriptTypes(HOOKS_TEMPLATE)

    expect(stripped).toContain('HookValidationError')
    expect(stripped).toContain('export const hooks')
  })
})

describe('hooksInit', () => {
  // packages/cli has no integration tier: the command's whole contract is writing real files into the project root.
  let workdir: string

  beforeEach(() => {
    workdir = mkdtempSync(join(tmpdir(), 'beech-hooks-init-'))
    vi.spyOn(process, 'cwd').mockReturnValue(workdir)
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(workdir, { recursive: true, force: true })
  })

  it('writes hooks.ts and wires the starter worker.ts on disk', async () => {
    writeFileSync(join(workdir, HOOKS_INIT_PATHS.worker), STARTER_WORKER)

    await hooksInit()

    expect(readFileSync(join(workdir, HOOKS_INIT_PATHS.hooks), 'utf8')).toBe(HOOKS_TEMPLATE)
    expect(readFileSync(join(workdir, HOOKS_INIT_PATHS.worker), 'utf8')).toContain('createBeechWorker({ seeds: [], hooks })')
  })

  it('leaves a customized worker.ts untouched and prints the manual wiring snippet', async () => {
    const customWorker = "import { createBeechWorker } from '@beechcms/api'\nexport default createBeechWorker({ seeds: [], customRoutes: () => {} })\n"
    writeFileSync(join(workdir, HOOKS_INIT_PATHS.worker), customWorker)

    await hooksInit()

    expect(readFileSync(join(workdir, HOOKS_INIT_PATHS.worker), 'utf8')).toBe(customWorker)
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain("import { hooks } from './hooks'")
  })

  it('keeps a customized hooks.ts unless force is passed', async () => {
    writeFileSync(join(workdir, HOOKS_INIT_PATHS.hooks), '// custom hooks\n')

    await hooksInit()
    const afterPlainRun = readFileSync(join(workdir, HOOKS_INIT_PATHS.hooks), 'utf8')
    await hooksInit({ force: true })

    expect(afterPlainRun).toBe('// custom hooks\n')
    expect(readFileSync(join(workdir, HOOKS_INIT_PATHS.hooks), 'utf8')).toBe(HOOKS_TEMPLATE)
  })
})
