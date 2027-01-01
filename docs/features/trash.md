---
title: Trash and erasure
description: Why deleting in BeechCMS is reversible, how permanent erasure works, and how it survives a database restore.
type: explanation
---

# Trash and erasure

Deleting an entry moves it to the Trash. Erasing it, called a purge, is a second and separate action that only works on an entry already there. Accidents are common and erasure requests are rare, so the common action is the reversible one. To use the Trash, see [Trash](/manage/trash).

Every Seed has a Trash. The `softDelete` flag on a Seed is deprecated and ignored.

## What deleting does

The row stays in its table with `deleted_at` set. Its junction rows, pending draft and files are left alone, so a restore brings the entry back whole. One condition in the shared query compiler hides trashed rows from lists, single reads, the Public API and relation expansion, so no single handler can forget it.

The slug is renamed to `<slug>_old_<ms>` so that you can use it again. A restore takes it back, or takes `<slug>-restored-<id>` if another entry has it by then.

## Purging

A purge removes the row, its junction and draft rows, and the files that nothing else references. It needs `content:delete`, and there is no undo.

## The deletion ledger

Before it removes the row, a purge writes a small object to R2 under `_deletion-ledger/<slug>/<id>.json`: which entry, when, by whom and why. It holds none of the entry's content. If the ledger cannot be written, the purge fails.

If someone restores the entry while the purge runs, the restore wins: the entry stays, the purge answers `404`, or `409` if it carried `If-Match`, and its event is removed from the ledger.

The ledger is in R2 and not in D1 because of backups. Restoring D1 to an earlier moment rewinds every table, including any record of an erasure. A record outside the database survives.

## Reconciliation after a restore

A restored database can contain entries that were erased. `POST /api/content/:slug/trash/reconcile` reads the ledger of one Seed and purges again whatever is present. It is an operator action with no button in the Dashboard, so add it to your restore procedure. See [Backup and restore](/build/backup-and-restore).

## Retention windows

A trashed entry has a retention time: `retentionDays` of its Seed, otherwise the site setting, which defaults to 14 days. `0` keeps entries forever. A periodic job purges at most 25 expired entries per run, through the same path as a manual purge.

## Limits

The Trash is per Seed, with no global view and no "empty Trash" action. It applies to entries only; deleting a Seed follows its own steps, see [Schema modeling](/build/schema-modeling). Request and response shapes are in the [Drafts and Trash API](/reference/drafts-and-trash-api).
