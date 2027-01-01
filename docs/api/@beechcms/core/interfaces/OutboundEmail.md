[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / OutboundEmail

# Interface: OutboundEmail

A message ready to send. BeechCMS has already filled in the template and the language.

## Properties

### from

> **from**: `string`

Sender, as in `Example <noreply@example.com>`. The value of `EMAIL_FROM` when it is set.

***

### html

> **html**: `string`

A complete HTML document.

***

### subject

> **subject**: `string`

***

### to

> **to**: `string`[]

Addresses of the recipients, at least one.
