// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Pure decisions behind scripts/test-coverage-diff.mjs: what a change obliges the tests to prove,
// which node:test suite answers for a script, and whether a tier that selected nothing is excused.
// No I/O: callers pass file contents, suite sources and tier results in.

import path from 'node:path'

/** Scripts a `node --test` suite can run directly: plain JS under a `scripts/` directory. */
const NODE_SCRIPT_RE = /(^|\/)scripts\/.+\.(?:js|mjs|cjs)$/

/**
 * Whether two versions of a source file compile to different JavaScript. Types, comments and
 * type-only declarations are erased by the compiler, so a change confined to them has nothing a
 * test could execute. A version that does not parse counts as a change.
 * @param {typeof import('typescript')} ts
 * @param {{ file: string, before: string | null, after: string }} versions `before` is null for a new file
 */
export function hasExecutableChange(ts, { file, before, after }) {
  const emit = (source) => {
    const { outputText, diagnostics } = ts.transpileModule(source, {
      // Only the extension matters: it tells the parser whether to expect TS, TSX or plain JS.
      fileName: `module${path.posix.extname(file)}`,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        allowJs: true,
        removeComments: true,
      },
    })
    // A module with nothing left in it is emitted as a bare `export {};`.
    return diagnostics?.length ? null : outputText.replace(/^export \{\};\s*/gm, '').trim()
  }

  const next = emit(after)
  const previous = emit(before ?? '')
  return next === null || previous === null || next !== previous
}

/**
 * The `node --test` suites that answer for a script: those that name its repo-relative path in a
 * string literal or import it. Only scripts qualify, so a path quoted as fixture data by a suite
 * never takes a workspace source file away from Vitest.
 * @param {string} file repo-relative posix path
 * @param {{ path: string, source: string }[]} suites repo-relative posix paths and their contents
 * @returns {string[]} suite paths
 */
export function findScriptSuites(file, suites) {
  if (!NODE_SCRIPT_RE.test(file)) return []

  return suites
    .filter((suite) =>
      [...suite.source.matchAll(/(['"`])([^'"`\n]+)\1/g)].some(([, , literal]) =>
        literal === file ||
        (literal.startsWith('.') && path.posix.join(path.posix.dirname(suite.path), literal) === file),
      ),
    )
    .map((suite) => suite.path)
}

/**
 * @typedef {object} TierResult
 * @property {string}          tier
 * @property {'related'|'all'} mode
 * @property {boolean}         ran        false = nothing to hand this tier, Vitest was not started
 * @property {boolean}         passed     Vitest exit status 0 (ignored when `ran` is false)
 * @property {boolean}         testsRun   at least one test executed
 * @property {string[]}        ownedTests changed test files this tier's config includes
 * @property {boolean}        [exercises] the whole tier exists to exercise this workspace (the harness and apps/api integration)
 */

/**
 * Judges one workspace after its selected tiers ran.
 *
 * Evidence that the change was tested: a related run that executed tests, or a full-tier run that
 * passed and includes a test the change brings. A full-tier run without one says nothing about
 * the change, because it cannot tell which files it exercised, unless every test of it goes
 * through the workspace (`exercises`).
 *
 * A related tier that executed nothing is skipped when there is nothing to test or when another
 * tier produced evidence; otherwise it fails.
 *
 * @param {object} input
 * @param {TierResult[]} input.results
 * @param {string[]} input.executableSources changed source files whose compiled code changed
 * @param {{ file: string, owners: string[] }[]} input.changedTests with every tier that includes them
 * @param {string[]} input.selectableTiers tiers `--diff` may run at all
 */
export function judgeWorkspace({ results, executableSources, changedTests, selectableTiers }) {
  const selected = new Set(results.map((r) => r.tier))
  const evidence = results.filter((r) => r.ran && r.passed && (r.mode === 'related' ? r.testsRun : r.exercises || r.ownedTests.length > 0))

  const orphans = changedTests.filter((t) => t.owners.length === 0)
  // Tests of a tier `--diff` never runs (scale) carry no obligation here.
  const notRun = changedTests.filter(
    (t) => t.owners.some((o) => selectableTiers.includes(o)) && !t.owners.some((o) => selected.has(o)),
  )
  const unproven = [...executableSources, ...notRun.map((t) => t.file)]

  const failures = orphans.map((t) => `${t.file}: no test tier includes this test file, so nothing runs it.`)
  /** @type {{ tier: string, status: 'SKIPPED'|'FAIL', reason: string }[]} */
  const emptyTiers = []

  for (const r of results) {
    if (r.mode !== 'related' || (r.ran && (!r.passed || r.testsRun))) continue

    if (r.ran && r.ownedTests.length > 0) {
      emptyTiers.push({ tier: r.tier, status: 'FAIL', reason: `no test ran in ${r.ownedTests.join(', ')}` })
    } else if (unproven.length === 0) {
      emptyTiers.push({ tier: r.tier, status: 'SKIPPED', reason: 'nothing to test: no executable change and no changed test of this tier' })
    } else if (evidence.length > 0) {
      emptyTiers.push({ tier: r.tier, status: 'SKIPPED', reason: `no test to select; the change is tested by: ${evidence.map((e) => e.tier).join(', ')}` })
    } else {
      emptyTiers.push({ tier: r.tier, status: 'FAIL', reason: `no tests were run for: ${unproven.join(', ')}. Add a test or fix test selection.` })
    }
  }

  return { emptyTiers, failures, notRun }
}
