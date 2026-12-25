[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/client](../index.md) / BeechClientBaseConfig

# Interface: BeechClientBaseConfig

Options shared by the browser and the server client.

## Extended by

- [`BeechBrowserClientConfig`](BeechBrowserClientConfig.md)
- [`BeechServerClientConfig`](BeechServerClientConfig.md)

## Properties

### baseUrl

> **baseUrl**: `string`

***

### fetch?

> `optional` **fetch?**: \{(`input`, `init?`): `Promise`&lt;`Response`&gt;; (`input`, `init?`): `Promise`&lt;`Response`&gt;; \}

#### Call Signature

> (`input`, `init?`): `Promise`&lt;`Response`&gt;

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

##### Parameters

###### input

`URL` \| `RequestInfo`

###### init?

`RequestInit`

##### Returns

`Promise`&lt;`Response`&gt;

#### Call Signature

> (`input`, `init?`): `Promise`&lt;`Response`&gt;

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

##### Parameters

###### input

`string` \| `URL` \| `Request`

###### init?

`RequestInit`

##### Returns

`Promise`&lt;`Response`&gt;

***

### headers?

> `optional` **headers?**: `Record`&lt;`string`, `string`&gt; \| `Headers`

***

### schemaFingerprint?

> `optional` **schemaFingerprint?**: `string`

`SCHEMA_FINGERPRINT` exported by `beech types generate`. When set, a response whose `X-Schema-Revision`
differs returns a 409 `schema_drift` problem instead of data typed against a stale schema.
