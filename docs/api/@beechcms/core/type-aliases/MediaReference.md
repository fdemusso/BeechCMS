[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaReference

# Type Alias: MediaReference

> **MediaReference** = \{ `entryId`: `string`; `fields`: `string`[]; `kind`: `"entry"`; `seedSlug`: `string`; `state`: [`MediaEntryReferenceState`](MediaEntryReferenceState.md); \} \| \{ `kind`: `"entry_template"`; `seedSlug`: `string`; `templateId`: `string`; \} \| \{ `kind`: `"avatar"`; `userId`: `string`; \}

## Union Members

### Type Literal

\{ `entryId`: `string`; `fields`: `string`[]; `kind`: `"entry"`; `seedSlug`: `string`; `state`: [`MediaEntryReferenceState`](MediaEntryReferenceState.md); \}

#### entryId

> **entryId**: `string`

#### fields

> **fields**: `string`[]

Branch aliases holding the file, in seed definition order, deduplicated across live row and draft.

#### kind

> **kind**: `"entry"`

#### seedSlug

> **seedSlug**: `string`

#### state

> **state**: [`MediaEntryReferenceState`](MediaEntryReferenceState.md)

***

### Type Literal

\{ `kind`: `"entry_template"`; `seedSlug`: `string`; `templateId`: `string`; \}

***

### Type Literal

\{ `kind`: `"avatar"`; `userId`: `string`; \}
