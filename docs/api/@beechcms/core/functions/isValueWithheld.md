[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / isValueWithheld

# Function: isValueWithheld()

> **isValueWithheld**(`branch`): `boolean`

True when an authenticated read answers the branch with a mask or leaves it out, so a client cannot send the
stored value back: a `masked` or `hidden` branch, or a `restricted` one.

## Parameters

### branch

[`Branch`](../interfaces/Branch.md)

## Returns

`boolean`
