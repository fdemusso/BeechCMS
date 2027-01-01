[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / SiteSettings

# Interface: SiteSettings

## Properties

### activityRetentionDays

> **activityRetentionDays**: `number`

Days routine activity log entries are kept. `0` = forever (default).

***

### companyAbbreviation

> **companyAbbreviation**: `string` \| `null`

***

### companyName

> **companyName**: `string` \| `null`

***

### companyWebsite

> **companyWebsite**: `string` \| `null`

***

### currency

> **currency**: `string`

***

### defaultLanguage

> **defaultLanguage**: `string`

***

### defaultLocale

> **defaultLocale**: `string` \| `null`

Default content locale. `null` = never configured.

***

### locales

> **locales**: `string`[] \| `null`

Content locales for field-level localization, in display order. `null` = never configured
(resolveLocaleConfig then falls back to `[defaultLanguage]`). Distinct from `defaultLanguage`,
which is the dashboard UI language.

***

### securityActivityRetentionDays

> **securityActivityRetentionDays**: `number`

Days sign-in, account and access-control entries are kept (`SECURITY_ENTITY_TYPES`). `0` = forever (default).

***

### siteTitle

> **siteTitle**: `string`

***

### timezone

> **timezone**: `string`

***

### trashRetentionDays

> **trashRetentionDays**: `number`

Global Trash retention in days; a seed's `retentionDays` overrides it. `0` = never purge. Default 14.
