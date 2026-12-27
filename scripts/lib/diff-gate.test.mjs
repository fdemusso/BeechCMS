// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ts from 'typescript'

import { findScriptSuites, hasExecutableChange, judgeWorkspace } from './diff-gate.mjs'

const SELECTABLE = ['unit', 'flow', 'integration']
const INTEGRATION_TEST = 'apps/api/src/features/x/test/integration/x.integration.test.ts'

const unit = (over = {}) => ({ tier: 'unit', mode: 'related', ran: true, passed: true, testsRun: false, ownedTests: [], ...over })
const integration = (over = {}) => ({ tier: 'integration', mode: 'all', ran: true, passed: true, testsRun: true, ownedTests: [], ...over })
const judge = (input) => judgeWorkspace({ executableSources: [], changedTests: [], selectableTiers: SELECTABLE, ...input })
const statuses = (verdict) => verdict.emptyTiers.map((t) => `${t.tier}:${t.status}`)

describe('hasExecutableChange', () => {
  const changed = (before, after, file = 'a.ts') => hasExecutableChange(ts, { file, before, after })

  it('reports no change for JSDoc, comment and type-only edits', () => {
    const cases = [
      ['export interface A { x: string }\n', '/** Doc. */\nexport interface A { x: string; y?: number }\n'],
      ['export const a = 1\n', '// why\nexport const a = 1 // one\n'],
      ['export const f = (x: string) => x\n', 'type X = string\nexport const f = (x: X): X => x\n'],
      ["import { b } from './b'\nexport const a = b\n", "import { b } from './b'\nimport type { C } from './c'\nexport const a = b as C\n"],
      ['export const A = () => <p>x</p>\n', 'export const A = () => <p>{/* note */}x</p>\n', 'a.tsx'],
      ['export const a = 1\n', '// why\nexport const a = 1\n', 'a.mjs'],
    ]

    const results = cases.map(([before, after, file]) => changed(before, after, file))

    assert.deepEqual(results, cases.map(() => false))
  })

  it('reports a change for edits that alter the compiled code', () => {
    const cases = [
      ['export const a = 1\n', 'export const a = 2\n'],
      ['export type A = string\n', "export type A = string\nexport const b = 'x'\n"],
      ["import type { B } from './b'\n", "import './b'\n"],
      ['enum E { A }\n', 'enum E { A, B }\n'],
    ]

    const results = cases.map(([before, after]) => changed(before, after))

    assert.deepEqual(results, cases.map(() => true))
  })

  it('judges a new file by whether it compiles to any code', () => {
    const results = [
      changed(null, 'export interface A { x: string }\n'),
      changed(null, 'declare module "x" { const y: number }\n', 'env.d.ts'),
      changed(null, 'export const a = 1\n'),
    ]

    assert.deepEqual(results, [false, false, true])
  })

  it('reports a change when a version does not parse', () => {
    const result = changed('export const a = 1\n', 'export const = \n')

    assert.equal(result, true)
  })
})

describe('findScriptSuites', () => {
  const suites = [
    { path: 'scripts/lib/bootstrap.test.mjs', source: "join(ROOT, 'apps/demo/scripts/seed-db.mjs')" },
    { path: 'scripts/lib/import.test.mjs', source: "import { x } from '../../packages/demo/scripts/bundle.mjs'" },
    { path: 'scripts/lib/fixtures.test.mjs', source: "const files = ['packages/client/src/client.ts']" },
  ]

  it('returns the suites that name or import the script', () => {
    const results = [
      findScriptSuites('apps/demo/scripts/seed-db.mjs', suites),
      findScriptSuites('packages/demo/scripts/bundle.mjs', suites),
      findScriptSuites('apps/api/scripts/other.mjs', suites),
    ]

    assert.deepEqual(results, [['scripts/lib/bootstrap.test.mjs'], ['scripts/lib/import.test.mjs'], []])
  })

  it('never claims a workspace source that a suite only quotes as fixture data', () => {
    const result = findScriptSuites('packages/client/src/client.ts', suites)

    assert.deepEqual(result, [])
  })
})

describe('judgeWorkspace', () => {
  it('skips the unit tier for an integration-test-only change', () => {
    const changedTests = [{ file: INTEGRATION_TEST, owners: ['integration'] }]

    const verdict = judge({ results: [unit({ ran: false }), integration({ ownedTests: [INTEGRATION_TEST] })], changedTests })

    assert.deepEqual([statuses(verdict), verdict.failures, verdict.notRun], [['unit:SKIPPED'], [], []])
  })

  it('skips a tier that selected nothing when no source has an executable change', () => {
    const verdict = judge({ results: [unit(), integration()] })

    assert.deepEqual(statuses(verdict), ['unit:SKIPPED'])
  })

  it('skips the unit tier for a source change that brings a passing integration test', () => {
    const changedTests = [{ file: INTEGRATION_TEST, owners: ['integration'] }]

    const verdict = judge({
      results: [unit(), integration({ ownedTests: [INTEGRATION_TEST] })],
      executableSources: ['apps/api/src/a.ts'],
      changedTests,
    })

    assert.deepEqual(statuses(verdict), ['unit:SKIPPED'])
  })

  it('skips the unit tier when another related tier executed tests', () => {
    const verdict = judge({
      results: [unit(), unit({ tier: 'flow', testsRun: true })],
      executableSources: ['apps/api/src/a.ts'],
    })

    assert.deepEqual(statuses(verdict), ['unit:SKIPPED'])
  })

  it('fails and names the file when an executable change has no test anywhere', () => {
    const verdict = judge({ results: [unit(), integration()], executableSources: ['apps/api/src/a.ts'] })

    assert.deepEqual(statuses(verdict), ['unit:FAIL'])
    assert.match(verdict.emptyTiers[0].reason, /apps\/api\/src\/a\.ts/)
  })

  it('fails when the only other tier failed or did not run', () => {
    const changedTests = [{ file: INTEGRATION_TEST, owners: ['integration'] }]
    const failed = integration({ passed: false, ownedTests: [INTEGRATION_TEST] })

    const verdicts = [
      judge({ results: [unit(), failed], executableSources: ['a.ts'], changedTests }),
      judge({ results: [unit()], executableSources: ['a.ts'] }),
    ]

    assert.deepEqual(verdicts.map(statuses), [['unit:FAIL'], ['unit:FAIL']])
  })

  it('fails a tier that executed nothing from its own changed test', () => {
    const test = 'packages/core/src/a.test.ts'

    const verdict = judge({ results: [unit({ ownedTests: [test] })], changedTests: [{ file: test, owners: ['unit'] }] })

    assert.deepEqual(statuses(verdict), ['unit:FAIL'])
  })

  it('fails when the only change is a test of a tier that was not selected', () => {
    const changedTests = [{ file: 'apps/api/test/flow-a.test.ts', owners: ['flow'] }]

    const verdict = judge({ results: [unit({ ran: false }), integration()], changedTests })

    assert.deepEqual([statuses(verdict), verdict.notRun], [['unit:FAIL'], changedTests])
  })

  it('lists an unselected tier test as not run when the selected tiers tested the change', () => {
    const changedTests = [{ file: 'apps/api/test/flow-a.test.ts', owners: ['flow'] }]

    const verdict = judge({ results: [unit({ testsRun: true })], executableSources: ['a.ts'], changedTests })

    assert.deepEqual([statuses(verdict), verdict.notRun], [[], changedTests])
  })

  it('asks nothing of a test whose tier --diff never runs', () => {
    const changedTests = [{ file: 'apps/api/src/x/test/scale/a.test.ts', owners: ['scale'] }]

    const verdict = judge({ results: [unit({ ran: false })], changedTests })

    assert.deepEqual([statuses(verdict), verdict.notRun], [['unit:SKIPPED'], []])
  })

  it('counts a passed full tier as evidence only when it exercises the workspace', () => {
    const integration = { tier: 'integration', mode: 'all', ran: true, passed: true, testsRun: true, ownedTests: [] }
    const executableSources = ['packages/testing/src/harness.ts']

    const exercised = judge({ results: [unit({ testsRun: false }), { ...integration, exercises: true }], executableSources })
    const unrelated = judge({ results: [unit({ testsRun: false }), integration], executableSources })

    assert.deepEqual([statuses(exercised), statuses(unrelated)], [['unit:SKIPPED'], ['unit:FAIL']])
  })

  it('fails a changed test file that no tier includes', () => {
    const verdict = judge({ results: [unit({ testsRun: true })], changedTests: [{ file: 'apps/api/x.test.ts', owners: [] }] })

    assert.equal(verdict.failures.length, 1)
  })
})
