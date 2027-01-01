// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { checkExclusions, hasLogic, readExclusions } from '../../check-coverage-exclusions.mjs'

const configWith = (exclude: string, test = '') =>
  `export default defineConfig({ plugins: [react()], test: { ${test} exclude: ["e2e/**"], coverage: { include: ["src/**"], exclude: ${exclude} } } })`

const exclusion = (pattern: string, isAccepted = false) => ({ pattern, line: 1, isAccepted })
const withLogic = () => true
const withoutLogic = () => false

describe('readExclusions', () => {
  it('reads the coverage list and not the test one', () => {
    const { patterns, isRepoRooted } = readExclusions(configWith('["src/a.ts", \'src/b.ts\']'), 'vitest.config.ts')

    expect(patterns.map(({ pattern }) => pattern)).toEqual(['src/a.ts', 'src/b.ts'])
    expect(isRepoRooted).toBe(false)
  })

  it('accepts only the pattern right below a comment that gives a reason', () => {
    const list = '[\n// coverage-ok: vendored\n"src/a.ts",\n"src/b.ts",\n// coverage-ok:\n"src/c.ts",\n// vendored\n"src/d.ts"]'

    const { patterns } = readExclusions(configWith(list), 'vitest.config.ts')

    expect(patterns.map(({ isAccepted }) => isAccepted)).toEqual([true, false, false, false])
  })

  it('starts from the repository when the configuration sets its root', () => {
    const { isRepoRooted } = readExclusions(configWith('[]', 'root: repoRoot,'), 'vitest.config.ts')

    expect(isRepoRooted).toBe(true)
  })

  it('reads a configuration without coverage as an empty list', () => {
    const { patterns } = readExclusions('export default defineConfig({ test: {} })', 'vitest.config.ts')

    expect(patterns).toEqual([])
  })

  it('refuses a list it cannot read', () => {
    const read = () => readExclusions(configWith('[...shared, "src/a.ts"]'), 'vitest.config.ts')

    expect(read).toThrow('must be an array of plain strings')
  })
})

describe('hasLogic', () => {
  it.each([
    ['a function', 'export function add(a: number) { return a }', true],
    ['an arrow function', 'export const add = (a: number) => a', true],
    ['a method', 'export class Store { get() { return 1 } }', true],
    ['a barrel', 'export * from "./a"', false],
    ['types', 'export interface Store { get(): number }\nexport type Add = (a: number) => number', false],
    ['constants', 'export const LIMITS = { max: 10 }', false],
  ])('judges %s', (_case, source, expected) => {
    const result = hasLogic(source, 'file.ts')

    expect(result).toBe(expected)
  })
})

describe('checkExclusions', () => {
  it('reports a pattern that hides logic, with the first file it hides', () => {
    const found = checkExclusions([exclusion('src/editor/**')], ['src/editor/form.ts', 'src/editor/save.ts'], withLogic)

    expect(found).toEqual([{ line: 1, pattern: 'src/editor/**', problem: 'hides logic in src/editor/form.ts and 1 more' }])
  })

  it('reports a pattern that matches nothing, even an accepted one', () => {
    const found = checkExclusions([exclusion('src/gone.ts', true)], ['src/form.ts'], withLogic)

    expect(found).toEqual([{ line: 1, pattern: 'src/gone.ts', problem: 'matches no file: delete it' }])
  })

  it.each([
    ['an accepted pattern', exclusion('src/vendor/**', true), 'src/vendor/a.ts', withLogic],
    ['a file without logic', exclusion('src/types.ts'), 'src/types.ts', withoutLogic],
    ['test helpers', exclusion('src/test/**'), 'src/test/setup.ts', withLogic],
    ['components', exclusion('src/**/*.tsx'), 'src/form.tsx', withLogic],
    ['the test pattern of a workspace without tests', exclusion('src/**/*.test.{ts,tsx}'), 'src/form.ts', withLogic],
  ])('accepts %s', (_case, pattern, file, fileHasLogic) => {
    const found = checkExclusions([pattern], [file], fileHasLogic)

    expect(found).toEqual([])
  })
})
