// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Fails when a dashboard `.tsx` file gains logic that belongs in a `.ts` file (_config/architecture.md §8).
 * ESLint cannot check this: it does not parse TypeScript in this repo, so the script walks the AST with the root
 * TypeScript 5.9, whose compiler API is public.
 *
 *   node scripts/check-tsx-logic.mjs                           new violations (exit 1 on any)
 *   node scripts/check-tsx-logic.mjs --all                     every violation, baselined ones and warnings included
 *   node scripts/check-tsx-logic.mjs --format agent <path...>  one line per new violation, with the fix
 *   node scripts/check-tsx-logic.mjs --update-baseline         drop fixed violations from the baseline; never adds
 *
 * Rules
 *   L1  a .tsx file in a hooks/ or lib/ folder
 *   L2  data loading: useQuery, useMutation, useQueryClient, rpc, fetch…
 *   L3  a useX hook defined in a .tsx file
 *   L4  a module-level function of 8 lines or more that renders nothing
 *   L5  an async function with try inside a component (warning, never fails)
 *
 * A decision written inline in a component is not detected: that is left to review.
 *
 * Accept a deliberate exception with a comment on the same or the previous line (for L1, in the first 15 lines):
 *   // tsx-logic-ok: <reason>
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const SCOPE = 'apps/dashboard/src'
/** Tests, and the vendored shadcn components. */
const SKIP_FILE = /\.(test|stories)\.tsx$|\/test\/|^apps\/dashboard\/src\/components\/ui\//
const BASELINE_FILE = fileURLToPath(new URL('./tsx-logic-baseline.json', import.meta.url))

const DATA_CALLS = new Set([
  'useQuery', 'useQueries', 'useInfiniteQuery', 'useSuspenseQuery', 'useMutation', 'useQueryClient', 'fetch',
])
const HOOK_NAME = /^use[A-Z]/
const COMPONENT_NAME = /^[A-Z]/
const EXCEPTION = /tsx-logic-ok:\s*\S/
const MIN_LOGIC_LINES = 8
const FILE_COMMENT_LINES = 15

const FIXES = {
  L1: 'rename it to .ts and leave the JSX to a component',
  L2: 'move the data loading to a hook in a .ts file',
  L3: 'move the hook to a .ts file under hooks/',
  L4: 'move the function to a .ts file under lib/',
  L5: 'consider moving the action to a hook in a .ts file',
}

const isFunction = (node) =>
  ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)

/** The function's own name, or the name of the variable it is assigned to. */
function functionName(node) {
  if (node.name) return node.name.text
  return ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name) ? node.parent.name.text : null
}

function isModuleLevel(node) {
  if (ts.isSourceFile(node.parent)) return true
  // SourceFile > VariableStatement > VariableDeclarationList > VariableDeclaration > function
  return ts.isVariableDeclaration(node.parent) && ts.isSourceFile(node.parent.parent.parent.parent)
}

function contains(node, matches) {
  return matches(node) || Boolean(ts.forEachChild(node, (child) => contains(child, matches) || undefined))
}

const isJsx = (node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)

/** The data source a call reads, or null. `rpc.api.x[":slug"].$get()` counts once, whatever is chained after it. */
function dataSource(call) {
  let target = call.expression
  if (ts.isIdentifier(target)) return DATA_CALLS.has(target.text) ? target.text : null
  while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) target = target.expression
  return ts.isIdentifier(target) && target.text === 'rpc' ? 'rpc' : null
}

/** Logic found in the `.tsx` file `source`, as `{ line, rule, name }`, accepted exceptions left out. */
export function findTsxLogic(source, fileName) {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const lines = source.split('\n')
  const lineOf = (position) => file.getLineAndCharacterOfPosition(position).line + 1
  const found = []
  const report = (node, rule, name) => {
    const line = lineOf(node.getStart(file))
    if (![lines[line - 1], lines[line - 2] ?? ''].some((text) => EXCEPTION.test(text))) found.push({ line, rule, name })
  }

  if (/\/(hooks|lib)\//.test(fileName) && !lines.slice(0, FILE_COMMENT_LINES).some((text) => EXCEPTION.test(text))) {
    found.push({ line: 1, rule: 'L1', name: fileName.split('/').at(-1) })
  }

  const checkFunction = (node) => {
    const name = functionName(node)
    if (!name || !node.body) return
    if (isModuleLevel(node)) {
      if (HOOK_NAME.test(name)) report(node, 'L3', name)
      else if (!COMPONENT_NAME.test(name)) {
        const length = lineOf(node.body.end) - lineOf(node.body.getStart(file)) + 1
        if (length >= MIN_LOGIC_LINES && !contains(node.body, isJsx)) report(node, 'L4', name)
      }
      return
    }
    const isAsync = node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    if (isAsync && contains(node.body, ts.isTryStatement)) report(node, 'L5', name)
  }

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const name = dataSource(node)
      if (name) report(node, 'L2', name)
    } else if (isFunction(node)) checkFunction(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

const keyOf = ({ file, rule, name }) => `${file} ${rule} ${name}`

/** How many times each violation occurs. Keys carry no line number, so moving code does not change them. */
export function countViolations(violations) {
  const counts = {}
  for (const violation of violations) counts[keyOf(violation)] = (counts[keyOf(violation)] ?? 0) + 1
  return counts
}

/** Splits violations against the baseline: `added` are over it, `fixed` are baseline keys that now occur less. */
export function compareWithBaseline(violations, baseline) {
  const counts = countViolations(violations)
  return {
    added: violations.filter((violation) => counts[keyOf(violation)] > (baseline[keyOf(violation)] ?? 0)),
    fixed: Object.keys(baseline).filter((key) => (counts[key] ?? 0) < baseline[key]),
  }
}

/** The baseline without what was fixed. New violations are never added. */
export function shrinkBaseline(baseline, counts) {
  return Object.fromEntries(
    Object.entries(baseline)
      .map(([key, allowed]) => [key, Math.min(allowed, counts[key] ?? 0)])
      .filter(([, allowed]) => allowed > 0),
  )
}

/** Tracked files, or every file under `paths` (untracked ones included, for work not yet committed). */
function sourceFiles(paths) {
  const listing = paths.length > 0 ? ['--cached', '--others', '--exclude-standard', '--', ...paths] : ['--', SCOPE]
  return [...new Set(execFileSync('git', ['ls-files', ...listing], { encoding: 'utf8' }).split('\n'))]
    .filter((file) => file.startsWith(`${SCOPE}/`) && file.endsWith('.tsx') && !SKIP_FILE.test(file) && existsSync(file))
}

function writeBaseline(baseline) {
  const sorted = Object.fromEntries(Object.entries(baseline).sort(([a], [b]) => (a < b ? -1 : 1)))
  writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`)
}

function main() {
  const args = process.argv.slice(2)
  const isAgentFormat = args[args.indexOf('--format') + 1] === 'agent' && args.includes('--format')
  const paths = args.filter((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--format')
  const files = sourceFiles(paths)
  const violations = files.flatMap((file) =>
    findTsxLogic(readFileSync(file, 'utf8'), file).map((violation) => ({ file, ...violation })))
  const errors = violations.filter(({ rule }) => rule !== 'L5')

  if (args.includes('--update-baseline')) {
    if (paths.length > 0) throw new Error('--update-baseline checks the whole dashboard: pass no path')
    const counts = countViolations(errors)
    // Only the very first run, with no baseline file, records what exists.
    writeBaseline(existsSync(BASELINE_FILE) ? shrinkBaseline(JSON.parse(readFileSync(BASELINE_FILE, 'utf8')), counts) : counts)
  }

  const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'))
  const { added, fixed } = compareWithBaseline(errors, baseline)
  // With explicit paths the other files were not read, so their baseline entries say nothing.
  const stale = paths.length > 0 ? [] : fixed
  const format = ({ file, line, rule, name }) => `${file}:${line} ${rule} ${name} -> ${FIXES[rule]}`

  if (isAgentFormat) {
    for (const violation of added) console.log(format(violation))
  } else {
    if (args.includes('--all')) for (const violation of violations) console.log(`  ${format(violation)}`)
    if (added.length > 0) {
      console.error(`\n  tsx logic — ${added.length} violation(s) over the baseline\n`)
      for (const violation of added) console.error(`  ${format(violation)}`)
      console.error('\n  Rule: _config/architecture.md §8. Deliberate exception: // tsx-logic-ok: <reason>\n')
    }
    if (stale.length > 0) {
      console.error(`\n  tsx logic — ${stale.length} baseline entr${stale.length === 1 ? 'y is' : 'ies are'} fixed\n`)
      for (const key of stale) console.error(`  ${key}`)
      console.error('\n  Run `node scripts/check-tsx-logic.mjs --update-baseline` and commit the result.\n')
    }
    if (added.length + stale.length === 0) {
      console.log(`  tsx logic — OK (${files.length} files, ${errors.length} known, ${violations.length - errors.length} warnings)`)
    }
  }
  if (added.length + stale.length > 0) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
