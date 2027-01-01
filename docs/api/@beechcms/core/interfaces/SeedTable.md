[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / SeedTable

# Interface: SeedTable

One table the engine may have created for a seed.

## Properties

### alias?

> `optional` **alias?**: `string`

Alias of the relation a junction table belongs to.

***

### kind

> **kind**: `"content"` \| `"search"` \| `"drafts"` \| `"junction"` \| `"junctionDrafts"`

***

### name

> **name**: `string`

***

### needed

> **needed**: `boolean`

Whether the definition asks for the table. One it does not ask for may be left from an earlier definition.

## Methods

### isOwn()

> **isOwn**(`columns`): `boolean`

Whether a table with these columns is the one meant here. Names are built by concatenation, so the drafts of
`p` and the entries of `p_drafts` share one; the system columns tell them apart.

#### Parameters

##### columns

`ReadonlySet`&lt;`string`&gt;

#### Returns

`boolean`
