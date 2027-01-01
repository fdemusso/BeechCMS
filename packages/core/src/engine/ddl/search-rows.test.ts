// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { beforeEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { generateDropTable } from './ddl.js'
import { planCreateSeed, planExtendSeed, planFtsRebuild } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'
import type { Seed } from '../types.js'

const posts: Seed = {
  slug: 'posts',
  label: 'Posts',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'body', label: 'Body', type: 'text' },
  ],
}
const pages: Seed = { ...posts, slug: 'pages', label: 'Pages' }

describe('generateFtsTriggers — executed against SQLite', () => {
  let db: DatabaseSync

  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    for (const statement of [...planCreateSeed(posts), ...planCreateSeed(pages)]) db.exec(statement)
    for (const id of ['a', 'b', 'c']) add('posts', id, `title ${id}`)
  })

  function add(slug: string, id: string, title: string) {
    db.prepare(`INSERT INTO content_${slug} (id, slug, title, body) VALUES (?, ?, ?, 'same')`).run(id, id, title)
  }

  function search(slug: string, term: string): string[] {
    const rows = db.prepare(`SELECT entry_id FROM fts_${slug} WHERE fts_${slug} MATCH ? ORDER BY entry_id`).all(`"${term}"`)
    return rows.map(row => String(row.entry_id))
  }

  /** What a dump without the row numbers does to a table that has no `INTEGER PRIMARY KEY`. */
  function renumberEntries() {
    db.exec('UPDATE content_posts SET rowid = -rowid')
    db.exec('UPDATE content_posts SET rowid = rowid + 100')
  }

  it('an update replaces the text of its own entry only', () => {
    db.exec(`UPDATE content_posts SET title = 'changed' WHERE id = 'b'`)

    expect(search('posts', 'changed')).toEqual(['b'])
    expect(search('posts', 'title')).toEqual(['a', 'c'])
    expect(search('posts', 'same')).toEqual(['a', 'b', 'c'])
  })

  it('a write reaches its own entry after SQLite renumbered the content table', () => {
    renumberEntries()

    db.exec(`UPDATE content_posts SET title = 'changed' WHERE id = 'a'`)
    db.exec(`DELETE FROM content_posts WHERE id = 'b'`)
    add('posts', 'd', 'title d')

    expect(search('posts', 'changed')).toEqual(['a'])
    expect(search('posts', 'title')).toEqual(['c', 'd'])
  })

  it('two seeds with the same entry id keep separate rows', () => {
    add('pages', 'a', 'page a')

    db.exec(`DELETE FROM content_posts WHERE id = 'a'`)

    expect(search('posts', 'title')).toEqual(['b', 'c'])
    expect(search('pages', 'page')).toEqual(['a'])
  })

  it('a rebuild keeps every entry findable and leaves the other seeds alone', () => {
    add('pages', 'a', 'page a')

    for (const statement of planFtsRebuild(posts, readSqliteState(db, posts))) db.exec(statement)
    db.exec(`UPDATE content_posts SET title = 'changed' WHERE id = 'a'`)

    expect(search('posts', 'title')).toEqual(['b', 'c'])
    expect(search('pages', 'page')).toEqual(['a'])
  })

  it('a rebuild works after the full-text table was dropped by hand for an export', () => {
    db.exec('DROP TABLE fts_posts')
    renumberEntries()

    for (const statement of planFtsRebuild(posts, readSqliteState(db, posts))) db.exec(statement)
    db.exec(`DELETE FROM content_posts WHERE id = 'a'`)

    expect(search('posts', 'title')).toEqual(['b', 'c'])
  })

  it('dropping a seed leaves no row number behind', () => {
    for (const statement of generateDropTable(posts, readSqliteState(db, posts))) db.exec(statement)

    expect(db.prepare(`SELECT COUNT(*) AS n FROM search_rows WHERE seed = 'posts'`).get()).toMatchObject({ n: 0 })
  })

  it('planExtendSeed asks for a rebuild only when the stored triggers are not the current ones', () => {
    const current = planExtendSeed(posts, readSqliteState(db, posts))
    db.exec('DROP TRIGGER fts_posts_delete')
    db.exec('CREATE TRIGGER fts_posts_delete AFTER DELETE ON content_posts BEGIN DELETE FROM fts_posts WHERE entry_id = old.id; END')

    const outdated = planExtendSeed(posts, readSqliteState(db, posts))

    expect([current.ftsRebuildNeeded, outdated.ftsRebuildNeeded]).toEqual([false, true])
  })
})
