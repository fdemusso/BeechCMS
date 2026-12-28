[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/widget-sdk](../index.md) / WidgetFilterOperand

# Type Alias: WidgetFilterOperand

> **WidgetFilterOperand** = \{ `kind`: `"value"`; `value`: `string` \| `number` \| `boolean`; \} \| \{ `expression`: `string`; `kind`: `"date"`; \} \| \{ `column`: `string`; `kind`: `"field"`; \}

@beechcms/widget-sdk — public contract for custom dashboard widgets.

Build-time registration only (decision D9): a custom widget is trusted
code compiled into the operator's own dashboard build, not a runtime
plugin. See `docs/custom-widgets.md`.
