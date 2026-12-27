[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / IAutomationRepository

# Interface: IAutomationRepository

## Methods

### create()

> **create**(`input`): `Promise`&lt;`string`&gt;

Seals clear-text webhook header values. Rejects with `PrivacyNotConfiguredError` when there are some and no key.

#### Parameters

##### input

[`CreateAutomationInput`](CreateAutomationInput.md)

#### Returns

`Promise`&lt;`string`&gt;

***

### delete()

> **delete**(`id`): `Promise`&lt;`void`&gt;

#### Parameters

##### id

`string`

#### Returns

`Promise`&lt;`void`&gt;

***

### findActive()

> **findActive**(`seedSlug`, `event`): `Promise`&lt;[`Automation`](Automation.md)[]&gt;

The automations to run, with their webhook header values in clear text.

#### Parameters

##### seedSlug

`string`

##### event

[`AutomationTriggerEvent`](../type-aliases/AutomationTriggerEvent.md)

#### Returns

`Promise`&lt;[`Automation`](Automation.md)[]&gt;

***

### findById()

> **findById**(`id`): `Promise`&lt;[`Automation`](Automation.md) \| `null`&gt;

Webhook header values come back as stored, sealed.

#### Parameters

##### id

`string`

#### Returns

`Promise`&lt;[`Automation`](Automation.md) \| `null`&gt;

***

### list()

> **list**(`seedSlug`): `Promise`&lt;[`Automation`](Automation.md)[]&gt;

Webhook header values come back as stored, sealed.

#### Parameters

##### seedSlug

`string`

#### Returns

`Promise`&lt;[`Automation`](Automation.md)[]&gt;

***

### toggle()

> **toggle**(`id`, `enabled`): `Promise`&lt;`void`&gt;

#### Parameters

##### id

`string`

##### enabled

`boolean`

#### Returns

`Promise`&lt;`void`&gt;

***

### update()

> **update**(`id`, `input`): `Promise`&lt;`void`&gt;

Seals like [create](#create); an already sealed value is stored unchanged.

#### Parameters

##### id

`string`

##### input

[`UpdateAutomationInput`](../type-aliases/UpdateAutomationInput.md)

#### Returns

`Promise`&lt;`void`&gt;
