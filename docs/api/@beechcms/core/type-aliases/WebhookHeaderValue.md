[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / WebhookHeaderValue

# Type Alias: WebhookHeaderValue

> **WebhookHeaderValue** = `string` \| \{ `sealed`: `string`; \}

A stored webhook header value: encrypted at rest, or clear text. The runner receives clear text, and a value it
still finds sealed could not be decrypted.
