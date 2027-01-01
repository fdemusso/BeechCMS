[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / distributionFormulaSchema

# Variable: distributionFormulaSchema

> `const` **distributionFormulaSchema**: `ZodDiscriminatedUnion`&lt;\[`ZodObject`&lt;\{ `op`: `ZodLiteral`&lt;`"count"`&gt;; \}, `$strict`&gt;, `ZodObject`&lt;\{ `column`: `ZodString`; `op`: `ZodLiteral`&lt;`"sum"`&gt;; \}, `$strict`&gt;\], `"op"`&gt;

The slices of a whole: only these two add up to it.
