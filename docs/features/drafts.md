---
title: Drafts
description: Why BeechCMS keeps pending changes in a separate table, how publishing applies them, and when it refuses.
type: explanation
---

# Drafts

A published entry is what your visitors read, so editing it in place shows half-finished work. With drafts on, a Seed (`allowDrafts: true`) keeps the pending changes apart until someone publishes them. To use them, see [Drafts](/manage/drafts).

## A second table

Each Seed with drafts has a mirror table, `content_<slug>_drafts`, next to `content_<slug>`. The live row does not change while you edit, so reads of published content never have to filter out unfinished values.

We chose a second table over a status column because an entry can be published and have pending changes at the same time. The cost is a second schema to keep in step, which the Botanical Engine does when the Seed changes.

The draft records which fields you touched. Publishing applies only those to the live entry, then removes the draft. An unfinished draft may leave required fields empty until you publish it. Values are type-checked and sanitized on every save.

## Publish conflicts

The live entry can change after the draft was created, through another editor, an API client or a bulk edit. Publishing blindly would overwrite that work and delete the only other copy.

The draft therefore remembers the live entry's `updated_at` from the moment it was created, and publishing succeeds only if it still matches. Otherwise the API answers `409` with `draft-publish-conflict` and keeps the draft. There is no automatic merge: compare the two versions, discard the draft and start again from the current one.

Two people saving the same draft at once is a different case. The draft has its own version, and a save that was based on an older one is answered with `409 draft-save-conflict`, so the second person reloads before writing.

## Other reasons for refusal

- A required field would be empty in the published entry: `400 content-validation-failed`, with the list of fields. The draft is kept.
- A relation in the draft points at an entry that was deleted or moved to the Trash: `422 relation-target-not-found`.
- The draft contains a hashed field: `422 content-sensitive-field-edit`. See [Protected fields](/features/confidential-data).
- The Seed has drafts off: `405 draft-not-allowed`.

The endpoints and their bodies are in the [Drafts and Trash API](/reference/drafts-and-trash-api).

## Limits

There is one draft per entry, shared by everyone who edits it, and no version history. Nothing publishes a draft on a schedule. The Kanban view is not available for Seeds with drafts.
