[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / chartFormulaSchema

# Variable: chartFormulaSchema

> `const` **chartFormulaSchema**: `ZodDiscriminatedUnion`&lt;\[`ZodObject`&lt;\{ `op`: `ZodLiteral`&lt;`"count"`&gt;; \}, `$strict`&gt;, `ZodObject`&lt;\{ `column`: `ZodString`; `op`: `ZodLiteral`&lt;`"sum"`&gt;; \}, `$strict`&gt;, `ZodObject`&lt;\{ `column`: `ZodString`; `op`: `ZodLiteral`&lt;`"avg"`&gt;; \}, `$strict`&gt;\], `"op"`&gt;

The timeseries route computes only these three.
