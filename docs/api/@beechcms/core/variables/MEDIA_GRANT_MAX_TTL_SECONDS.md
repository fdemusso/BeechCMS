[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / MEDIA\_GRANT\_MAX\_TTL\_SECONDS

# Variable: MEDIA\_GRANT\_MAX\_TTL\_SECONDS

> `const` **MEDIA\_GRANT\_MAX\_TTL\_SECONDS**: `number`

Longest lifetime, in seconds, a grant may be minted for. A webhook or an email leaves the API and cannot be
refreshed, so its grants are minted for this long; every other grant is short-lived. The serve route refuses a
grant that expires later than this plus one signing window.
