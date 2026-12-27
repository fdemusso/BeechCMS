[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / verifyTimeTrapToken

# Function: verifyTimeTrapToken()

> **verifyTimeTrapToken**(`token`, `secret`, `clock`, `minDeltaSeconds?`, `maxAgeSeconds?`): `Promise`&lt;\{ `elapsedSeconds?`: `number`; `reason?`: `string`; `valid`: `boolean`; \}&gt;

## Parameters

### token

`string`

### secret

`string`

### clock

[`IClock`](../interfaces/IClock.md)

### minDeltaSeconds?

`number` = `1.5`

### maxAgeSeconds?

`number` = `3600`

## Returns

`Promise`&lt;\{ `elapsedSeconds?`: `number`; `reason?`: `string`; `valid`: `boolean`; \}&gt;
