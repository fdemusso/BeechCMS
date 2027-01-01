---
title: Relations and backrefs
description: How relations are stored, how BeechCMS finds the entries that point at one, and why deletion can be refused.
type: explanation
---

# Relations and backrefs

A relation is stored on one side only: the article knows its author. A backref is the opposite question, "which entries point at this author". BeechCMS answers it from the Seed definitions, so you do not declare a reverse field.

## How relations are stored

A single relation is a column with a foreign key in the content table. A multiple relation (`multiple: true`) is a junction table named `rel_<slug>_<alias>`. These are real SQLite constraints, not IDs inside a JSON document. To declare one, see [Schema modeling](/build/schema-modeling).

When the Worker loads the Seeds, it builds a reverse map from each target Seed to the branches that point at it. A backref query then reads only those columns and junction tables. The map comes from the definitions, so there is no reverse index to maintain or repair.

## What `onDelete` does

`onDelete` sets what happens to the reference when its target is erased.

| Value | Effect |
|---|---|
| `SET NULL` | The column is emptied. This is the default for an optional single relation |
| `RESTRICT` | The target cannot be deleted while it is referenced. This is the default for a required single relation |
| `CASCADE` | SQLite removes the referencing row. This is the default for junction rows of a multiple relation |

A multiple relation cannot use `SET NULL`, and neither can a required one: its column cannot be left empty.

Moving an entry to the Trash only updates a column, so the database constraint does not fire. The API therefore applies the `RESTRICT` rule itself and answers `409` with the type `relation-in-use` while another active entry still points at the target. Entries already in the Trash do not block the move, but they can still [block the purge](/reference/drafts-and-trash-api#referenced-entries).

## Where you see them

The entry editor shows a **Referenced by** panel when other entries point at the open one. It previews up to three entries per relation, and **Show all** opens a paginated list. When a `RESTRICT` relation blocks deletion, the delete button is disabled and says what to do first. From a list or from the Trash, the refused deletion names the relations and links to the entries that hold the record.

The panel reads `GET /api/content/:slug/:id/backrefs`, described in the [Internal Content API](/reference/internal-content). Names shown there follow the field policies of the source Seed, so a masked value stays masked.

## On your site

The backrefs endpoint is for signed-in users. A frontend asks the question the other way round, by filtering the referencing Seed on the relation: `where({ author: authorId })`. To load a related entry in the same request, use `include`. To filter by a property of the related entry, use `whereRelation`. All three are in the [Client SDK](/reference/client-sdk).

## Limits

The relation graph is one level deep in each query. Public expansion with `include` does not follow relations of the expanded entry, and it respects the target Seed's read access and field policies.
