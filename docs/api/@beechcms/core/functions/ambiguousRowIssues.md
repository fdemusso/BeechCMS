[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / ambiguousRowIssues

# Function: ambiguousRowIssues()

> **ambiguousRowIssues**(`seed`, `stored`, `written`, `config`): [`ValidationDetail`](../interfaces/ValidationDetail.md)[]

Issues of repeater writes that would silently drop translations: rows sent without `_id` while a stored row
holding a non-default translation is missing. Reads the raw `written` payload, before ids are minted. At most
[MAX\_VALIDATION\_ISSUES](../variables/MAX_VALIDATION_ISSUES.md) are listed.

## Parameters

### seed

`Pick`&lt;[`Seed`](../interfaces/Seed.md), `"branches"`&gt;

### stored

`Record`&lt;`string`, `unknown`&gt; \| `null`

### written

`Record`&lt;`string`, `unknown`&gt;

### config

[`LocaleConfig`](../interfaces/LocaleConfig.md) \| `undefined`

## Returns

[`ValidationDetail`](../interfaces/ValidationDetail.md)[]
