[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MediaUsageIndex

# Interface: MediaUsageIndex

## Properties

### references

> `readonly` **references**: `ReadonlyMap`&lt;`string`, readonly [`MediaReference`](../type-aliases/MediaReference.md)[]&gt;

Every referenced storage key (decoded, as in `media_objects.key`) mapped to its references, one per source.
A key absent from the map is referenced by nothing BeechCMS stores.
