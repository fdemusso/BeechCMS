[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / parseAccountLanguage

# Function: parseAccountLanguage()

> **parseAccountLanguage**(`raw`): `"en"` \| `"it"` \| `"es"` \| `"de"` \| `"fr"` \| `null`

Reduces an unverified language tag to a supported language: `it-IT` and `de_AT` become their base language.
Returns null for a language outside `ACCOUNT_LANGUAGES` and for any non-string.

## Parameters

### raw

`unknown`

## Returns

`"en"` \| `"it"` \| `"es"` \| `"de"` \| `"fr"` \| `null`
