[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaReferenceRealignment

# Interface: MediaReferenceRealignment

Everything the index needs to match the current schema, applied as one atomic batch.

## Properties

### removedScopes

> **removedScopes**: readonly `string`[]

Scopes of seeds that no longer exist: their references and marks are dropped.

***

### scopes

> **scopes**: readonly [`MediaReferenceScopePlan`](MediaReferenceScopePlan.md)[]

***

### sentinel?

> `optional` **sentinel?**: `string`

Marker of the installed trigger set; older markers are replaced. Omitted by a partial realignment.

***

### statements

> **statements**: readonly `string`[]

Idempotent trigger DDL.
