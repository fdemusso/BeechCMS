[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / stripTags

# Function: stripTags()

> **stripTags**(`text`): `string`

Replaces each tag-like part of a text (`<` up to the next `>`) with a space, in time proportional to its
length. It is meant for plain-text previews and does not make the result safe to use as HTML.

## Parameters

### text

`string`

Text that may contain markup.

## Returns

`string`

The text without tags. A `<` that no `>` follows stays.
