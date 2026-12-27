// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as p from '@clack/prompts'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { deploy } from '../commands/deploy.js'

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }))
vi.mock('@clack/prompts', () => ({ confirm: vi.fn() }))
vi.mock('node:fs', () => ({ existsSync: vi.fn(() => false), readFileSync: vi.fn() }))

const WORKERS_DEV = 'https://my-app.acme.workers.dev'
const UP_TO_DATE = '✅ No migrations to apply!'
const WRANGLER_OUTPUT = `Deployed my-app triggers (1 sec)\n  ${WORKERS_DEV}\n`

/** Answers each command `deploy` runs. The Wrangler calls go through Node, the project scripts through npm. */
function commandsAnswer({ deploy: deployed, list = UP_TO_DATE, listStatus = 0, applyStatus = 0 }: {
  deploy: string; list?: string; listStatus?: number; applyStatus?: number
}): void {
  vi.mocked(spawnSync).mockImplementation(((_command: string, args: string[]) => {
    if (args.includes('list')) return { status: listStatus, stdout: list, stderr: 'D1 is unreachable' }
    if (args.includes('apply')) return { status: applyStatus, stdout: null, stderr: null }
    return { status: 0, stdout: deployed, stderr: '' }
  }) as unknown as typeof spawnSync)
}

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
    commandsAnswer({ deploy: stdout })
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

describe('deploy command — remote migrations', () => {
  const terminal = { stdin: process.stdin.isTTY, stdout: process.stdout.isTTY }
  const PENDING = 'Migrations to be applied:\n│ Name │\n│ 0061_new.sql │\n'
  let printed: string[]

  beforeEach(() => {
    vi.clearAllMocks()
    printed = []
    const print = (line: string) => { printed.push(line) }
    vi.spyOn(console, 'log').mockImplementation(print)
    vi.spyOn(console, 'error').mockImplementation(print)
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    vi.spyOn(process, 'exit').mockImplementation((code) => { throw new Error(`exit ${code}`) })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ needsSetup: false })))
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify({ scripts: { deploy: 'wrangler deploy' } }))
    process.stdin.isTTY = true
    process.stdout.isTTY = true
  })

  afterEach(() => {
    process.stdin.isTTY = terminal.stdin
    process.stdout.isTTY = terminal.stdout
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  /** The remote actions that ran, in order. */
  function remoteActions(): string[] {
    return vi.mocked(spawnSync).mock.calls
      .map(([, args]) => (args?.includes('apply') ? 'apply' : args?.join(' ') === 'run deploy' ? 'deploy' : ''))
      .filter(Boolean)
  }

  it('applies the pending migrations before the upload once they are confirmed', async () => {
    commandsAnswer({ deploy: WRANGLER_OUTPUT, list: PENDING })
    vi.mocked(p.confirm).mockResolvedValue(true)

    await deploy({ skipCheck: true })

    expect(remoteActions()).toEqual(['apply', 'deploy'])
    expect(printed.join('\n')).toContain('0061_new.sql')
  })

  it('with nothing pending, deploys without asking, even outside a terminal', async () => {
    process.stdin.isTTY = false
    commandsAnswer({ deploy: WRANGLER_OUTPUT })

    await deploy({ skipCheck: true })

    expect(remoteActions()).toEqual(['deploy'])
    expect(p.confirm).not.toHaveBeenCalled()
  })

  it('refused, changes nothing remote and exits 1', async () => {
    commandsAnswer({ deploy: WRANGLER_OUTPUT, list: PENDING })
    vi.mocked(p.confirm).mockResolvedValue(false)

    await expect(deploy({ skipCheck: true })).rejects.toThrow('exit 1')

    expect(remoteActions()).toEqual([])
  })

  it.each(['stdin', 'stdout'] as const)('without a terminal on %s, names the migrations and the command, and exits 1', async (stream) => {
    process[stream].isTTY = false
    commandsAnswer({ deploy: WRANGLER_OUTPUT, list: PENDING })

    await expect(deploy({ skipCheck: true })).rejects.toThrow('exit 1')

    expect(remoteActions()).toEqual([])
    expect(p.confirm).not.toHaveBeenCalled()
    expect(printed.join('\n')).toContain('0061_new.sql')
    expect(printed.join('\n')).toContain('npx wrangler d1 migrations apply DB --remote')
  })

  it('when the migrations cannot be read, does not deploy', async () => {
    commandsAnswer({ deploy: WRANGLER_OUTPUT, listStatus: 1 })

    await expect(deploy({ skipCheck: true })).rejects.toThrow('exit 1')

    expect(remoteActions()).toEqual([])
    expect(printed.join('\n')).toContain('D1 is unreachable')
  })

  it('when a migration fails, does not deploy', async () => {
    commandsAnswer({ deploy: WRANGLER_OUTPUT, list: PENDING, applyStatus: 1 })
    vi.mocked(p.confirm).mockResolvedValue(true)

    await expect(deploy({ skipCheck: true })).rejects.toThrow('exit 1')

    expect(remoteActions()).toEqual(['apply'])
  })
})
