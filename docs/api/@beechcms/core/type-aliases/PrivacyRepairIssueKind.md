[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PrivacyRepairIssueKind

# Type Alias: PrivacyRepairIssueKind

> **PrivacyRepairIssueKind** = `"unreadable"` \| `"collision"` \| `"skipped"` \| `"already_hashed"` \| `"slug_exposure"` \| `"masked_value"`

What a repair found and could not, or must not, change by itself.

- `unreadable`: a `v1:` value the key cannot decrypt, left as it is.
- `collision`: a `unique` value another entry holds. Encrypted fields are sealed without a lookup index;
  hashed fields are left as they are.
- `skipped`: written by someone else while the repair was running.
- `already_hashed`: 64 hex characters in a hashed field, taken to be a digest.
- `slug_exposure`: the slug contains the value of a protected field.
- `masked_value`: a masked field holds the mask itself.
