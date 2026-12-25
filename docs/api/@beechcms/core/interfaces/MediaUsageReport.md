[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaUsageReport

# Interface: MediaUsageReport

## Properties

### hiddenCount

> **hiddenCount**: `number`

References in seeds the actor may not read (entries and templates): counted, never named.

***

### key

> **key**: `string`

***

### sources

> **sources**: [`MediaUsageSource`](../type-aliases/MediaUsageSource.md)[]

***

### total

> **total**: `number`

Every reference, readable or not: sources.length + hiddenCount.
