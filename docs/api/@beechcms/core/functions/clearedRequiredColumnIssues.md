[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / clearedRequiredColumnIssues

# Function: clearedRequiredColumnIssues()

> **clearedRequiredColumnIssues**(`seed`, `stored`, `merged`): [`ValidationDetail`](../interfaces/ValidationDetail.md)[]

Fields required on create that an update would store as NULL. Without this check the database refuses the write
and the caller gets a server error instead of a validation one.

Judges `merged`, the values about to be stored: clearing the last translation of a localized field empties its
column too. An empty string is a value and is left to `requiredOnUpdate`. A field already NULL in `stored` is not
reported, the write did not empty it: the flag can be newer than the column. Pass `null` when `stored` is unknown.

## Parameters

### seed

`Pick`&lt;[`Seed`](../interfaces/Seed.md), `"branches"`&gt;

### stored

`Record`&lt;`string`, `unknown`&gt; \| `null`

### merged

`Record`&lt;`string`, `unknown`&gt;

## Returns

[`ValidationDetail`](../interfaces/ValidationDetail.md)[]
