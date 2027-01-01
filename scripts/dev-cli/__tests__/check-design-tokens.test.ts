import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'design-tokens-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Runs the lint on one component and returns the source lines it reports as colour literals. */
function literalsIn(lines: string[]) {
  const file = path.join(dir, 'sample.tsx')
  writeFileSync(file, lines.join('\n'))
  const { stdout } = spawnSync(process.execPath, ['scripts/check-design-tokens.mjs', '--json', file], { encoding: 'utf8' })
  const report = JSON.parse(stdout) as { violations: { line: number; rule: string }[] }
  return report.violations.filter(({ rule }) => rule === 'D2' || rule === 'D7').map(({ line }) => lines[line - 1])
}

describe('check-design-tokens', () => {
  it('reports a colour literal mixed with a token', () => {
    const lines = [
      'const a = "bg-[color-mix(in_oklab,var(--primary)_20%,#ff0000)]"',
      'const b = "bg-[color-mix(in_oklab,#ff0000_20%,var(--primary))]"',
      'const c = "bg-[linear-gradient(var(--primary),rgba(0,0,0,.4))]"',
      'const d = "bg-[linear-gradient(var(--primary),_rgba(0,0,0,.4))]"',
      'const e = "bg-[color-mix(in_oklab,var(--primary)_20%,oklch(0.5_0.1_20))]"',
      "const f = 'rgba(0, 0, 0, var(--primary))'",
    ]

    expect(literalsIn(lines)).toEqual(lines)
  })

  it('accepts a colour built only from tokens', () => {
    const lines = [
      'const a = "bg-[color-mix(in_oklab,var(--primary)_20%,transparent)]"',
      'const b = "bg-[linear-gradient(var(--primary),var(--background))]"',
      "const c = 'hsl(var(--primary))'",
    ]

    expect(literalsIn(lines)).toEqual([])
  })
})
