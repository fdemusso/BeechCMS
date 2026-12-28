[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / mergedCompositeIssues

# Function: mergedCompositeIssues()

> **mergedCompositeIssues**(`seed`, `stored`, `merged`, `config`): [`ValidationDetail`](../interfaces/ValidationDetail.md)[]

Required-field issues of the groups and repeater rows with localized sub-fields in `merged` (the output of `mergeLocalizedFields`
on an update). Such a write is partial, so only the merged value tells whether it is complete. A default translation already
missing in `stored` is not reported: the write did not cause it. At most [MAX\_VALIDATION\_ISSUES](../variables/MAX_VALIDATION_ISSUES.md) are listed.

## Parameters

### seed

`Pick`&lt;[`Seed`](../interfaces/Seed.md), `"branches"`&gt;

### stored

`Record`&lt;`string`, `unknown`&gt; \| `null`

### merged

`Record`&lt;`string`, `unknown`&gt;

### config

[`LocaleConfig`](../interfaces/LocaleConfig.md) \| `undefined`

## Returns

[`ValidationDetail`](../interfaces/ValidationDetail.md)[]
