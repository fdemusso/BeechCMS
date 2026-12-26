// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Fails when API or core code reads the system time or creates a UUID directly, instead of through an
 * injected `IClock` or `IIdGenerator` (_config/architecture.md §5). ESLint cannot check this: it does not parse TypeScript in this repo,
 * so the script walks the AST with the root TypeScript 5.9, whose compiler API is public.
 */
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const SCOPES = ['apps/api/src', 'packages/core/src']
const TEST_FILE = /\.test\.ts$|\/test\//

/** Files allowed to use these sources, each with the reason. */
const EXEMPT = new Map([
  ['packages/core/src/common/clock.ts', 'the SystemClock implementation'],
  ['packages/core/src/common/id-generator.ts', 'the SystemIdGenerator implementation'],
  ['packages/core/src/webhooks/webhook-crypto.ts', 'default of a public optional parameter'],
])

const isDate = (node) => ts.isIdentifier(node) && node.text === 'Date'

/** `Date.now` (called or passed along), `new Date()` and `Date()`. `new Date(value)` only converts, so it is fine.
 * `randomUUID` counts on any object and as a named import. */
function directSource(node) {
  if (ts.isPropertyAccessExpression(node) && isDate(node.expression) && node.name.text === 'now') return 'Date.now'
  if (ts.isNewExpression(node) && isDate(node.expression) && !node.arguments?.length) return 'new Date()'
  if (ts.isCallExpression(node) && isDate(node.expression)) return 'Date()'
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'randomUUID') return 'randomUUID'
  if (ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'randomUUID') return 'randomUUID'
  return null
}

/** Direct uses of the system time or of `randomUUID` in `source`, as `{ line, use }`. */
export function findDirectSources(source, fileName = 'source.ts') {
  // Parsing is the slow part, and most files mention neither.
  if (!/\bDate\b|\brandomUUID\b/.test(source)) return []
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest)
  const found = []
  const visit = (node) => {
    const use = directSource(node)
    if (use) found.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, use })
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

function main() {
  const files = execFileSync('git', ['ls-files', ...SCOPES], { encoding: 'utf8' })
    .split('\n')
    .filter((file) => file.endsWith('.ts') && !TEST_FILE.test(file) && existsSync(file))

  const problems = []
  for (const file of files) {
    const uses = findDirectSources(readFileSync(file, 'utf8'), file)
    if (EXEMPT.has(file)) {
      if (uses.length === 0) problems.push(`${file}: no longer uses a direct source; remove it from EXEMPT`)
      continue
    }
    for (const { line, use } of uses) problems.push(`${file}:${line}: ${use}`)
  }

  if (problems.length > 0) {
    console.error(`\n  determinism — ${problems.length} violation(s)\n`)
    for (const problem of problems) console.error(`  ${problem}`)
    console.error('\n  Use an injected IClock (now() in ms, nowSeconds() in s) or IIdGenerator (uuid()).')
    console.error('  Rule: _config/architecture.md §5, "Time & Identifiers".\n')
    process.exit(1)
  }
  console.log(`determinism — OK (${files.length} files)`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
