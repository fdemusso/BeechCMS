[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/widget-sdk](../index.md) / useWidgetDistribution

# Function: useWidgetDistribution()

> **useWidgetDistribution**(`seedSlug`, `column`, `window`, `limit`, `formula?`, `filters?`): `UseQueryResult`&lt;[`WidgetDistributionResponse`](../interfaces/WidgetDistributionResponse.md), `Error`&gt;

`formula` is what each slice measures: the number of entries, unless you sum a field.

## Parameters

### seedSlug

`string`

### column

`string`

### window

[`WidgetWindow`](../type-aliases/WidgetWindow.md)

### limit

`number`

### formula?

[`DistributionFormula`](../type-aliases/DistributionFormula.md) = `...`

### filters?

readonly [`WidgetFilter`](../interfaces/WidgetFilter.md)[]

## Returns

`UseQueryResult`&lt;[`WidgetDistributionResponse`](../interfaces/WidgetDistributionResponse.md), `Error`&gt;
