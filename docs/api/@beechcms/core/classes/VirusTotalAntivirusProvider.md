[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / VirusTotalAntivirusProvider

# Class: VirusTotalAntivirusProvider

Looks files up on VirusTotal by SHA-256 hash. File content and filename are never sent:
submitted files can be downloaded by third parties.

## Implements

- [`IAntivirusProvider`](../interfaces/IAntivirusProvider.md)

## Constructors

### Constructor

> **new VirusTotalAntivirusProvider**(`apiKey?`): `VirusTotalAntivirusProvider`

#### Parameters

##### apiKey?

`string`

#### Returns

`VirusTotalAntivirusProvider`

## Properties

### name

> `readonly` **name**: `"virustotal"` = `'virustotal'`

#### Implementation of

[`IAntivirusProvider`](../interfaces/IAntivirusProvider.md).[`name`](../interfaces/IAntivirusProvider.md#name)

## Methods

### scan()

> **scan**(`fileBuffer`, `_filename`): `Promise`&lt;[`AntivirusScanResult`](../interfaces/AntivirusScanResult.md)&gt;

#### Parameters

##### fileBuffer

`ArrayBuffer` \| `Uint8Array`&lt;`ArrayBufferLike`&gt;

##### \_filename

`string`

#### Returns

`Promise`&lt;[`AntivirusScanResult`](../interfaces/AntivirusScanResult.md)&gt;

#### Implementation of

[`IAntivirusProvider`](../interfaces/IAntivirusProvider.md).[`scan`](../interfaces/IAntivirusProvider.md#scan)
