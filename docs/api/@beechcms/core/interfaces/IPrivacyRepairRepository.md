[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IPrivacyRepairRepository

# Interface: IPrivacyRepairRepository

## Methods

### claim()

> **claim**(`id`, `token`, `now`, `leaseSeconds`): `Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

Takes the job for `leaseSeconds`; null while someone else holds it or once it is over.

#### Parameters

##### id

`string`

##### token

`string`

##### now

`number`

##### leaseSeconds

`number`

#### Returns

`Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

***

### dropColumnConstraints()

> **dropColumnConstraints**(`table`, `column`, `sqlType`): `Promise`&lt;`void`&gt;

Replaces the column with one without constraints, keeping its values, indexes and triggers.

#### Parameters

##### table

`string`

##### column

`string`

##### sqlType

`"TEXT"` \| `"REAL"` \| `"INTEGER"`

#### Returns

`Promise`&lt;`void`&gt;

***

### get()

> **get**(`id`): `Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

#### Parameters

##### id

`string`

#### Returns

`Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

***

### getActiveBySlug()

> **getActiveBySlug**(`slug`): `Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

#### Parameters

##### slug

`string`

#### Returns

`Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

***

### getColumns()

> **getColumns**(`table`): `Promise`&lt;`Set`&lt;`string`&gt; \| `null`&gt;

#### Parameters

##### table

`string`

#### Returns

`Promise`&lt;`Set`&lt;`string`&gt; \| `null`&gt;

***

### getLatestBySlug()

> **getLatestBySlug**(`slug`): `Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

#### Parameters

##### slug

`string`

#### Returns

`Promise`&lt;[`PrivacyRepairJob`](PrivacyRepairJob.md) \| `null`&gt;

***

### hasBooleanCheck()

> **hasBooleanCheck**(`table`, `column`): `Promise`&lt;`boolean`&gt;

Whether the column carries the `CHECK (… IN (0, 1))` of a boolean stored in clear.

#### Parameters

##### table

`string`

##### column

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### listPendingIds()

> **listPendingIds**(`limit`): `Promise`&lt;`string`[]&gt;

#### Parameters

##### limit

`number`

#### Returns

`Promise`&lt;`string`[]&gt;

***

### readRows()

> **readRows**(`input`): `Promise`&lt;`Record`&lt;`string`, `unknown`&gt;[]&gt;

The next rows by `keyColumn`, after `after`. `slugTable` adds the slug of the live entry to rows of a
table that has none.

#### Parameters

##### input

###### after

`string`

###### columns

`string`[]

###### keyColumn

`string`

###### limit

`number`

###### slugTable?

`string`

###### table

`string`

#### Returns

`Promise`&lt;`Record`&lt;`string`, `unknown`&gt;[]&gt;

***

### recordFailure()

> **recordFailure**(`id`, `token`, `maxAttempts`, `now`): `Promise`&lt;`void`&gt;

Counts a failed step; the job fails for good at `maxAttempts` in a row.

#### Parameters

##### id

`string`

##### token

`string`

##### maxAttempts

`number`

##### now

`number`

#### Returns

`Promise`&lt;`void`&gt;

***

### redactLogTitles()

> **redactLogTitles**(`input`): `Promise`&lt;`number`&gt;

Replaces the title of the activity log rows about the entries of a seed with the entry id, and returns how
many it replaced. `table` is the content table of the seed. No row is deleted. A dry run only counts.

#### Parameters

##### input

###### dryRun

`boolean`

###### slug

`string`

###### table

`string`

#### Returns

`Promise`&lt;`number`&gt;

***

### release()

> **release**(`id`, `token`): `Promise`&lt;`void`&gt;

#### Parameters

##### id

`string`

##### token

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### replaceValues()

> **replaceValues**(`input`): `Promise`&lt;`"updated"` \| `"stale"`&gt;

Writes `next` only while every column of `expected` still holds that stored value. Never touches
`updated_at`. Throws `UniqueConflictError` when a unique index refuses the value.

#### Parameters

##### input

###### expected

`Record`&lt;`string`, `unknown`&gt;

###### key

`string`

###### keyColumn

`string`

###### next

`Record`&lt;`string`, `unknown`&gt;

###### table

`string`

#### Returns

`Promise`&lt;`"updated"` \| `"stale"`&gt;

***

### request()

> **request**(`input`): `Promise`&lt;`void`&gt;

Creates a job. Throws while the seed already has an active one.

#### Parameters

##### input

[`PrivacyRepairRequest`](PrivacyRepairRequest.md) & `object`

#### Returns

`Promise`&lt;`void`&gt;

***

### restart()

> **restart**(`input`): `Promise`&lt;`string`&gt;

Creates a job, or sends the active one back to the start: the definition changed, so rows it already
passed need another look. Returns the job id.

#### Parameters

##### input

[`PrivacyRepairRequest`](PrivacyRepairRequest.md)

#### Returns

`Promise`&lt;`string`&gt;

***

### sampleSealed()

> **sampleSealed**(`table`, `column`, `limit`): `Promise`&lt;`string`[]&gt;

Stored text values of a column that look like ciphertext.

#### Parameters

##### table

`string`

##### column

`string`

##### limit

`number`

#### Returns

`Promise`&lt;`string`[]&gt;

***

### saveProgress()

> **saveProgress**(`id`, `token`, `progress`, `now`): `Promise`&lt;`void`&gt;

Saves nothing if the lease was taken away meanwhile.

#### Parameters

##### id

`string`

##### token

`string`

##### progress

[`PrivacyRepairProgress`](PrivacyRepairProgress.md)

##### now

`number`

#### Returns

`Promise`&lt;`void`&gt;
