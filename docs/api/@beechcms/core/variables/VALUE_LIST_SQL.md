[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / VALUE\_LIST\_SQL

# Variable: VALUE\_LIST\_SQL

> `const` **VALUE\_LIST\_SQL**: `"(SELECT value FROM json_each(?))"` = `'(SELECT value FROM json_each(?))'`

The right side of an `IN` over a list of values. D1 allows 100 bound parameters per statement, so the
whole list is one parameter, built with [valueListParam](../functions/valueListParam.md), whatever its length.
