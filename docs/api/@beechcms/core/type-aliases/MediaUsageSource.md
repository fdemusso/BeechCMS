[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaUsageSource

# Type Alias: MediaUsageSource

> **MediaUsageSource** = \{ `entryId`: `string`; `fields`: [`MediaUsageField`](../interfaces/MediaUsageField.md)[]; `kind`: `"entry"`; `seedLabel`: `string`; `seedSlug`: `string`; `state`: [`MediaEntryReferenceState`](MediaEntryReferenceState.md); `title`: `string` \| `null`; \} \| \{ `kind`: `"entry_template"`; `name`: `string` \| `null`; `seedLabel`: `string`; `seedSlug`: `string`; `templateId`: `string`; \} \| \{ `kind`: `"avatar"`; `name`: `string` \| `null`; `userId`: `string`; \}

## Union Members

### Type Literal

\{ `entryId`: `string`; `fields`: [`MediaUsageField`](../interfaces/MediaUsageField.md)[]; `kind`: `"entry"`; `seedLabel`: `string`; `seedSlug`: `string`; `state`: [`MediaEntryReferenceState`](MediaEntryReferenceState.md); `title`: `string` \| `null`; \}

#### entryId

> **entryId**: `string`

#### fields

> **fields**: [`MediaUsageField`](../interfaces/MediaUsageField.md)[]

#### kind

> **kind**: `"entry"`

#### seedLabel

> **seedLabel**: `string`

#### seedSlug

> **seedSlug**: `string`

#### state

> **state**: [`MediaEntryReferenceState`](MediaEntryReferenceState.md)

#### title

> **title**: `string` \| `null`

Display name as the dashboard shows it; null when unreadable, hidden or not a string.

***

### Type Literal

\{ `kind`: `"entry_template"`; `name`: `string` \| `null`; `seedLabel`: `string`; `seedSlug`: `string`; `templateId`: `string`; \}

***

### Type Literal

\{ `kind`: `"avatar"`; `name`: `string` \| `null`; `userId`: `string`; \}
