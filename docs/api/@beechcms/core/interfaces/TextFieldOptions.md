[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / TextFieldOptions

# Interface: TextFieldOptions

Value constraints of a `text` branch, enforced on every write. Empty values are left to `requiredOnCreate`.

## Properties

### maxLength?

> `optional` **maxLength?**: `number`

Maximum number of characters. A `pattern` without it caps values at `PATTERN_DEFAULT_MAX_LENGTH`.

***

### minLength?

> `optional` **minLength?**: `number`

Minimum number of characters.

***

### pattern?

> `optional` **pattern?**: `string`

Regular expression (`u` flag) the whole value must match, as with the HTML `pattern` attribute.
