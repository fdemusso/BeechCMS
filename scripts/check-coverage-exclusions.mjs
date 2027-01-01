#!/usr/bin/env node
// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * `pnpm lint:coverage`: fails when a `coverage.exclude` pattern of a vitest.config.ts hides a `.ts` file with
 * logic, or matches no file any more.
 *
 * Rules: _config/testing_conventions.md §10. An exclusion those rules allow although its files contain logic
 * (vendored code, an entry point that only wires) takes `// coverage-ok: <reason>` on the line above it.
 *
 * The configuration is read from its syntax tree, not imported: importing it would load every Vite plugin.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

/** Patterns every workspace repeats: they name a kind of file with nothing to measure, present or not. */
const KIND_PATTERN = /\.test\.(ts|\{ts,tsx\})$|\.d\.ts$/
/** Files with nothing to measure, whatever pattern excludes them: tests, their helpers and doubles, type declarations, tool configuration. */
const UNMEASURED_FILE = /\.test\.tsx?$|\.stub\.ts$|\.d\.ts$|\.config\.ts$|(^|\/)(test|__tests__)\//
const ACCEPTED = /\/\/\s*coverage-ok:\s*\S/

const propertyNamed = (object, name) =>
  object.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText() === name)?.initializer

/** The object literal under `test` in a vitest configuration, or undefined. */
function testOptions(node) {
  if (ts.isObjectLiteralExpression(node)) {
    const options = propertyNamed(node, 'test')
    if (options && ts.isObjectLiteralExpression(options)) return options
  }
  return ts.forEachChild(node, testOptions)
}

/**
 * The coverage exclusions of a vitest configuration.
 * @returns {{ isRepoRooted: boolean, patterns: { pattern: string, line: number, isAccepted: boolean }[] }}
 *   `isRepoRooted` when the configuration sets `test.root`: its patterns start from the repository.
 */
export function readExclusions(source, fileName) {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const options = testOptions(file)
  const coverage = options && propertyNamed(options, 'coverage')
  if (!coverage) return { isRepoRooted: false, patterns: [] }

  const exclude = ts.isObjectLiteralExpression(coverage) ? propertyNamed(coverage, 'exclude') : undefined
  if (!exclude) return { isRepoRooted: false, patterns: [] }
  // A computed list would pass unread, so it is refused instead.
  if (!ts.isArrayLiteralExpression(exclude) || !exclude.elements.every(ts.isStringLiteralLike)) {
    throw new Error(`${fileName}: coverage.exclude must be an array of plain strings`)
  }

  const patterns = exclude.elements.map((element) => ({
    pattern: element.text,
    line: file.getLineAndCharacterOfPosition(element.getStart(file)).line + 1,
    isAccepted: ACCEPTED.test(source.slice(element.getFullStart(), element.getStart(file))),
  }))
  return { isRepoRooted: propertyNamed(options, 'root') !== undefined, patterns }
}

/** True when the module has code to test: a function, a method or an accessor with a body. */
export function hasLogic(source, fileName) {
  const visit = (node) =>
    (ts.isFunctionLike(node) && node.body !== undefined) || Boolean(ts.forEachChild(node, (child) => visit(child) || undefined))
  return visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false))
}

/**
 * Checks one workspace's patterns against its files.
 * @param {{ pattern: string, line: number, isAccepted: boolean }[]} patterns
 * @param {string[]} files paths relative to the folder the patterns start from
 * @param {(file: string) => boolean} fileHasLogic
 * @returns {{ line: number, pattern: string, problem: string }[]}
 */
export function checkExclusions(patterns, files, fileHasLogic) {
  const found = []
  for (const { pattern, line, isAccepted } of patterns) {
    if (KIND_PATTERN.test(pattern)) continue
    const matched = files.filter((file) => path.posix.matchesGlob(file, pattern))
    if (matched.length === 0) {
      found.push({ line, pattern, problem: 'matches no file: delete it' })
      continue
    }
    if (isAccepted) continue
    const hidden = matched.filter((file) => file.endsWith('.ts') && !UNMEASURED_FILE.test(file) && fileHasLogic(file))
    if (hidden.length > 0) {
      const others = hidden.length > 1 ? ` and ${hidden.length - 1} more` : ''
      found.push({ line, pattern, problem: `hides logic in ${hidden[0]}${others}` })
    }
  }
  return found
}

function main() {
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter((file) => file && existsSync(file))
  const configs = tracked.filter((file) => /(^|\/)vitest\.([\w-]+\.)?config\.ts$/.test(file))
  let count = 0
  const violations = configs.flatMap((config) => {
    const { isRepoRooted, patterns } = readExclusions(readFileSync(config, 'utf8'), config)
    count += patterns.length
    const prefix = isRepoRooted ? '' : `${path.posix.dirname(config)}/`
    const files = tracked.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length))
    const fileHasLogic = (file) => hasLogic(readFileSync(prefix + file, 'utf8'), file)
    return checkExclusions(patterns, files, fileHasLogic).map((violation) => ({ config, ...violation }))
  })

  if (violations.length === 0) {
    console.log(`  coverage exclusions — OK (${count} patterns in ${configs.length} files)`)
    return
  }
  console.error(`\n  coverage exclusions — ${violations.length} violation(s)\n`)
  for (const { config, line, pattern, problem } of violations) console.error(`  ${config}:${line} '${pattern}' ${problem}`)
  console.error('\n  Rules: _config/testing_conventions.md §10. Allowed by them: // coverage-ok: <reason> on the line above\n')
  process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
