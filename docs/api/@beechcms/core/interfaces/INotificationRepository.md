[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / INotificationRepository

# Interface: INotificationRepository

## Methods

### create()

> **create**(`record`): `Promise`&lt;`string`&gt;

Insert a new notification and return its generated id so callers (e.g.
the public form submission flow) can correlate the notification with the
triggering request. With `dedupeKey`, a repeated key stores nothing and returns the id of the
notification the first call created.

#### Parameters

##### record

[`CreateNotificationRecord`](../type-aliases/CreateNotificationRecord.md)

#### Returns

`Promise`&lt;`string`&gt;

***

### delete()

> **delete**(`notificationId`): `Promise`&lt;`boolean`&gt;

Resolve `false` when no notification has this id, so the caller can answer 404.

#### Parameters

##### notificationId

`string`

#### Returns

`Promise`&lt;`boolean`&gt;

***

### list()

> **list**(`limit`, `scope`): `Promise`&lt;[`NotificationRecord`](NotificationRecord.md)[]&gt;

Return the most recent notifications, newest first.

The `limit` parameter is required to prevent unbounded reads — the inbox
could grow large over time and clients only ever render a window.

#### Parameters

##### limit

`number`

##### scope

[`NotificationScope`](../type-aliases/NotificationScope.md)

#### Returns

`Promise`&lt;[`NotificationRecord`](NotificationRecord.md)[]&gt;

***

### markAllRead()

> **markAllRead**(): `Promise`&lt;`void`&gt;

#### Returns

`Promise`&lt;`void`&gt;

***

### markRead()

> **markRead**(`notificationId`, `scope`): `Promise`&lt;`boolean`&gt;

Resolve `false` when no notification in the scope has this id, so the caller can answer 404.

#### Parameters

##### notificationId

`string`

##### scope

[`NotificationScope`](../type-aliases/NotificationScope.md)

#### Returns

`Promise`&lt;`boolean`&gt;

***

### markUnread()

> **markUnread**(`notificationId`, `scope`): `Promise`&lt;`boolean`&gt;

Resolve `false` when no notification in the scope has this id, so the caller can answer 404.

#### Parameters

##### notificationId

`string`

##### scope

[`NotificationScope`](../type-aliases/NotificationScope.md)

#### Returns

`Promise`&lt;`boolean`&gt;
