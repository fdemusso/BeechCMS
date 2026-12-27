[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / WidgetConfigIssue

# Interface: WidgetConfigIssue

## Properties

### code

> **code**: [`WidgetConfigIssueCode`](../type-aliases/WidgetConfigIssueCode.md)

***

### expected

> **expected**: `string`

***

### message

> **message**: `string`

English, complete on its own.

***

### option

> **option**: `string`

Dotted path inside `config`, e.g. `formula.column`; '' for `unknown_type`.

***

### received

> **received**: `string`

JSON of the value, cut at 80 characters; '' when missing.

***

### suggestion?

> `optional` **suggestion?**: `string`

***

### widgetId

> **widgetId**: `string`

***

### widgetType

> **widgetType**: `string`
