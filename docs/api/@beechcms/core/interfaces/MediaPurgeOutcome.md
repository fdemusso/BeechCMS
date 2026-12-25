[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaPurgeOutcome

# Interface: MediaPurgeOutcome

What one `purge` call achieved. Every requested key is in exactly one of the two lists.

## Properties

### failed

> **failed**: `string`[]

Keys that were not purged and must be asked again.

***

### purged

> **purged**: `string`[]

Keys whose cached copies were dropped.

***

### rateLimited

> **rateLimited**: `boolean`

The cache provider refused for rate limiting: later batches were not attempted.
