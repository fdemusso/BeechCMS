[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/search-client](../index.md) / isSupersededSearch

# Function: isSupersededSearch()

> **isSupersededSearch**(`results`): `boolean`

Whether `search()` resolved to this empty list only because a newer call replaced it before it ran. Skip such
a list instead of rendering "no results" while the user is still typing.

## Parameters

### results

[`SearchResult`](../interfaces/SearchResult.md)[]

## Returns

`boolean`
