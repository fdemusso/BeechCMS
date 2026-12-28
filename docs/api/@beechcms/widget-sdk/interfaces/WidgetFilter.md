[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/widget-sdk](../index.md) / WidgetFilter

# Interface: WidgetFilter

@beechcms/widget-sdk — public contract for custom dashboard widgets.

Build-time registration only (decision D9): a custom widget is trusted
code compiled into the operator's own dashboard build, not a runtime
plugin. See `docs/custom-widgets.md`.

## Properties

### column

> **column**: `string`

***

### compare?

> `optional` **compare?**: [`WidgetFilterOperand`](../type-aliases/WidgetFilterOperand.md)

***

### op

> **op**: `"eq"` \| `"gt"` \| `"gte"` \| `"lt"` \| `"lte"` \| `"contains"` \| `"is_empty"` \| `"is_not_empty"`
