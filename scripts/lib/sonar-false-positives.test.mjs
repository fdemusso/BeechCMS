// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { FALSE_POSITIVES, toScannerParams } from './sonar-false-positives.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('every file named in the list still exists', () => {
  const missing = FALSE_POSITIVES.flatMap(({ files }) => files)
    .filter((file) => !file.includes('*') && !fs.existsSync(path.join(ROOT, file)))

  assert.deepEqual(missing, [])
})

test('toScannerParams numbers one criterion per rule and file', () => {
  const params = toScannerParams([
    { rule: 'S1', files: ['a.ts', 'b/**/*'], reason: 'x' },
    { rule: 'S2', files: ['c.mjs'], reason: 'y' },
  ])

  assert.deepEqual(params, {
    'sonar.issue.ignore.multicriteria': 'e0,e1,e2',
    'sonar.issue.ignore.multicriteria.e0.ruleKey': '*:S1',
    'sonar.issue.ignore.multicriteria.e0.resourceKey': 'a.ts',
    'sonar.issue.ignore.multicriteria.e1.ruleKey': '*:S1',
    'sonar.issue.ignore.multicriteria.e1.resourceKey': 'b/**/*',
    'sonar.issue.ignore.multicriteria.e2.ruleKey': '*:S2',
    'sonar.issue.ignore.multicriteria.e2.resourceKey': 'c.mjs',
  })
})
