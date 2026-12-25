// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { deploy } from '../commands/deploy.js'

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }))
vi.mock('node:fs', () => ({ existsSync: vi.fn(() => false), readFileSync: vi.fn() }))

const WORKERS_DEV = 'https://my-app.acme.workers.dev'
const WRANGLER_OUTPUT = `Deployed my-app triggers (1 sec)\n  ${WORKERS_DEV}\n`

describe('deploy command — first-run setup token', () => {
  const wasTTY = process.stdout.isTTY
  let printed: string[]
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    vi.clearAllMocks()
    printed = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => { printed.push(line) })
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({ scripts: { deploy: 'wrangler deploy --env production' } }))
    process.stdout.isTTY = true
    deployPrints(WRANGLER_OUTPUT)
  })

  afterEach(() => {
    process.stdout.isTTY = wasTTY
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function deployPrints(stdout: string): void {
    vi.mocked(spawnSync).mockReturnValue({ status: 0, stdout, stderr: '' } as unknown as ReturnType<typeof spawnSync>)
  }

  function setupAnswers(body: unknown): void {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))
  }

  function secretPuts() {
    return vi.mocked(spawnSync).mock.calls.filter(([, args]) => Array.isArray(args) && args.includes('SETUP_TOKEN'))
  }

  it('while setup is pending, stores a random token in the deployed environment and prints it in the URL fragment', async () => {
    setupAnswers({ needsSetup: true, environment: { setupToken: 'not-configured' } })

    await deploy({ skipCheck: true })

    const [[command, args, options]] = secretPuts()
    expect([command, args]).toEqual(['npx', ['wrangler', 'secret', 'put', 'SETUP_TOKEN', '--env', 'production']])
    const token = String(options?.input)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(printed.join('\n')).toContain(`${WORKERS_DEV}/admin/setup#token=${token}`)
    expect(fetchMock.mock.calls[0][0]).toBe(`${WORKERS_DEV}/auth/setup`)
  })

  it('an installation that already has an administrator gets no secret', async () => {
    setupAnswers({ needsSetup: false })

    await deploy({ skipCheck: true })

    expect(secretPuts()).toHaveLength(0)
    expect(printed.join('\n')).not.toContain('SETUP_TOKEN')
  })

  it('outside a terminal no token is generated, and the manual command is printed', async () => {
    process.stdout.isTTY = false
    setupAnswers({ needsSetup: true, environment: { setupToken: 'not-configured' } })

    await deploy({ skipCheck: true })

    expect(secretPuts()).toHaveLength(0)
    expect(printed.join('\n')).toContain('wrangler secret put SETUP_TOKEN --env production')
  })

  it('a custom domain reported by wrangler receives the link', async () => {
    deployPrints('Deployed my-app triggers (1 sec)\n  cms.example.com (custom domain)\n')
    setupAnswers({ needsSetup: true, environment: { setupToken: 'required' } })

    await deploy({ skipCheck: true })

    expect(printed.join('\n')).toContain('https://cms.example.com/admin/setup#token=')
  })

  it('a workers.dev URL echoed from vars is not treated as this Worker', async () => {
    deployPrints('env.APP_URL ("https://other.acme.workers.dev")  Environment Variable\n')

    await deploy({ skipCheck: true })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(secretPuts()).toHaveLength(0)
    expect(printed.join('\n')).toContain('wrangler secret put SETUP_TOKEN')
  })
})
