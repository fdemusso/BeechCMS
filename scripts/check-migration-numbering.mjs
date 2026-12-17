// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Fails when the D1 migrations in apps/api/migrations are not numbered one after another with no
 * duplicates. Two branches can each take the next free number and both merge, because each was
 * correct when it was rebased; only a check on the merged tree sees it, so it runs in CI.
 * `0000_v040_base.sql` is followed by `0030_*`: the files between live in `_archive/` and are never renumbered.
 */
import { readdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const MIGRATIONS_DIR = path.join(import.meta.dirname, '..', 'apps', 'api', 'migrations')
const NAME = /^(\d{4})_[a-z0-9_]+\.sql$/
/** The archived range between the base schema and the first live migration. */
const ARCHIVE_GAP = { after: 0, next: 30 }

const files = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
  .sort()

const problems = []
const numbers = []
for (const file of files) {
  const match = NAME.exec(file)
  if (!match) {
    problems.push(`${file}: the name must be NNNN_snake_case_description.sql`)
    continue
  }
  numbers.push({ file, number: Number(match[1]) })
}

for (let index = 1; index < numbers.length; index++) {
  const previous = numbers[index - 1]
  const current = numbers[index]
  if (current.number === previous.number) {
    problems.push(`${previous.file} and ${current.file} share the number ${String(current.number).padStart(4, '0')}`)
    continue
  }
  const expected = previous.number === ARCHIVE_GAP.after ? ARCHIVE_GAP.next : previous.number + 1
  if (current.number !== expected) {
    problems.push(`${current.file}: expected ${String(expected).padStart(4, '0')} after ${previous.file}`)
  }
}

if (problems.length > 0) {
  console.error('Migration numbering is broken (_config/database_workflow.md, "Migration Rules"):')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log(`migration numbering — OK (${numbers.length} migrations)`)
