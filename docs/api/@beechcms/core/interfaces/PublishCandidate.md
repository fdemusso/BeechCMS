[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PublishCandidate

# Interface: PublishCandidate

What [publishRequirementIssues](../functions/publishRequirementIssues.md) judges: stored values, not a request payload.

## Properties

### draft

> **draft**: `Record`&lt;`string`, `unknown`&gt; \| `null`

Values of the pending draft, `null` when the entry itself is the draft.

***

### isPublished

> **isPublished**: `boolean`

True when the entry is already published: the draft is then an update of it, otherwise its creation.

***

### live

> **live**: `Record`&lt;`string`, `unknown`&gt;

Values of the live entry.
