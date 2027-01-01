[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / pieChartWidgetConfigSchema

# Variable: pieChartWidgetConfigSchema

> `const` **pieChartWidgetConfigSchema**: `ZodObject`&lt;\{ `column`: `ZodString`; `donut`: `ZodOptional`&lt;`ZodBoolean`&gt;; `filters`: `ZodOptional`&lt;`ZodArray`&lt;`ZodType`&lt;[`WidgetFilter`](../interfaces/WidgetFilter.md), `unknown`, `$ZodTypeInternals`&lt;[`WidgetFilter`](../interfaces/WidgetFilter.md), `unknown`&gt;&gt;&gt;&gt;; `formula`: `ZodOptional`&lt;`ZodDiscriminatedUnion`&lt;\[`ZodObject`&lt;\{ `op`: `ZodLiteral`&lt;`"count"`&gt;; \}, `$strict`&gt;, `ZodObject`&lt;\{ `column`: `ZodString`; `op`: `ZodLiteral`&lt;`"sum"`&gt;; \}, `$strict`&gt;\], `"op"`&gt;&gt;; `half`: `ZodOptional`&lt;`ZodBoolean`&gt;; `limit`: `ZodOptional`&lt;`ZodNumber`&gt;; `seedSlug`: `ZodString`; `window`: `ZodOptional`&lt;`ZodEnum`&lt;\{ `all`: `"all"`; `month`: `"month"`; `week`: `"week"`; `year`: `"year"`; \}&gt;&gt;; \}, `$strict`&gt;
