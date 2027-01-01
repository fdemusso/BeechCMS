[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / generateSearchRowTable

# Function: generateSearchRowTable()

> **generateSearchRowTable**(): `string`

Generates the table that links an entry to its row in `fts_{slug}`. FTS5 finds a row by its text or by its
`rowid`: looking for `entry_id` reads the whole index. The `rowid` of the content table would not do, since
without an `INTEGER PRIMARY KEY` SQLite may renumber it in a `VACUUM` or a dump.

## Returns

`string`

The CREATE TABLE SQL statement.
