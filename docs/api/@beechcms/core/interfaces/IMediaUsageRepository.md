[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IMediaUsageRepository

# Interface: IMediaUsageRepository

## Methods

### readEntryTitles()

> **readEntryTitles**(`seed`, `entryIds`): `Promise`&lt;`ReadonlyMap`&lt;`string`, `unknown`&gt;&gt;

Display-name values of the given entries of `seed`, keyed by entry id. Live and trashed rows are read.
Values are decoded: decrypted when the display branch is `encrypt`-classified. An entry is absent when its
row does not exist, when the display branch is hash-classified or missing, or when its value cannot be
decrypted. Titles are labels, never a usage decision, so this method never rejects for a value. Never cached.

#### Parameters

##### seed

[`Seed`](Seed.md)

##### entryIds

readonly `string`[]

#### Returns

`Promise`&lt;`ReadonlyMap`&lt;`string`, `unknown`&gt;&gt;

***

### scan()

> **scan**(`options?`): `Promise`&lt;[`MediaUsageIndex`](MediaUsageIndex.md)&gt;

The single detection of media usage (feature brief §2 rule 5): every read, delete and purge decision uses it.
Covers live, draft and trashed entries of active and soft-deleted seeds, entry templates (sealed values
included) and profile pictures. Never under-reports: a value it cannot read rejects the whole scan.

A caching implementation may answer from a recent scan; `fresh` forces a new one and is required before any
destructive decision.

#### Parameters

##### options?

###### fresh?

`boolean`

#### Returns

`Promise`&lt;[`MediaUsageIndex`](MediaUsageIndex.md)&gt;
