[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaDeleteFailure

# Interface: MediaDeleteFailure

## Properties

### key

> **key**: `string`

***

### reason

> **reason**: `"not_tracked"` \| `"lookup"` \| `"storage"` \| `"cache_purge"` \| `"tracking"`

not_tracked: no row any more. lookup: the row read failed. storage: the object delete failed (row and
 counter unchanged). cache_purge: the object is gone but its CDN purge was not queued (row and counter
 unchanged, so a retry queues it again). tracking: the object is gone but the row or the counter update failed.
