[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PrivacyRepairReport

# Interface: PrivacyRepairReport

## Properties

### fields

> **fields**: `Record`&lt;`string`, [`PrivacyRepairFieldCounts`](PrivacyRepairFieldCounts.md)&gt;

***

### issues

> **issues**: `Partial`&lt;`Record`&lt;[`PrivacyRepairIssueKind`](../type-aliases/PrivacyRepairIssueKind.md), \{ `count`: `number`; `entries`: [`PrivacyRepairRef`](PrivacyRepairRef.md)[]; \}&gt;&gt;

`entries` is capped; `count` keeps counting.

***

### rebuiltColumns

> **rebuiltColumns**: `string`[]

`table.column` of every value `CHECK` that had to be removed.

***

### redactedLogTitles?

> `optional` **redactedLogTitles?**: `number`

Activity log titles replaced with the entry id, or that a dry run would replace.
