[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / chartWidgetConfigSchema

# Variable: chartWidgetConfigSchema

> `const` **chartWidgetConfigSchema**: `ZodObject`&lt;\{ `color`: `ZodOptional`&lt;`ZodString`&gt;; `formula`: `ZodOptional`&lt;`ZodDiscriminatedUnion`&lt;\[`ZodObject`&lt;\{ `op`: `ZodLiteral`&lt;`"count"`&gt;; \}, `$strict`&gt;, `ZodObject`&lt;\{ `column`: `ZodString`; `op`: `ZodLiteral`&lt;`"sum"`&gt;; \}, `$strict`&gt;, `ZodObject`&lt;\{ `column`: `ZodString`; `op`: `ZodLiteral`&lt;`"avg"`&gt;; \}, `$strict`&gt;\], `"op"`&gt;&gt;; `groupColumn`: `ZodOptional`&lt;`ZodString`&gt;; `seedSlug`: `ZodString`; `window`: `ZodOptional`&lt;`ZodEnum`&lt;\{ `all`: `"all"`; `month`: `"month"`; `week`: `"week"`; `year`: `"year"`; \}&gt;&gt;; \}, `$strict`&gt;
