[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / DraftSummary

# Interface: DraftSummary

One row of the cross-seed pending-drafts overview. Aggregates the minimum a
reviewer needs to triage a draft without opening it: which seed it belongs to,
a human title, when it was last touched, and who touched it.

## Properties

### hasPendingChanges

> **hasPendingChanges**: `boolean`

True when a saved draft waits on the entry; false for an entry that was simply never published.

***

### id

> **id**: `string`

***

### lastModifiedBy

> **lastModifiedBy**: `object`

#### email

> **email**: `string`

#### name

> **name**: `string` \| `null`

***

### seedLabel

> **seedLabel**: `string`

***

### seedSlug

> **seedSlug**: `string`

***

### title

> **title**: `string`

***

### updatedAt

> **updatedAt**: `number`
