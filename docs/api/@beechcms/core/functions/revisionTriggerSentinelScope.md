[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / revisionTriggerSentinelScope

# Function: revisionTriggerSentinelScope()

> **revisionTriggerSentinelScope**(`schemaFingerprint`): `string`

Marker row written once the triggers of a given schema are installed. It lives in the same table
as the revisions, so the reader learns "triggers installed" in the query it already runs.

## Parameters

### schemaFingerprint

`string`

## Returns

`string`
