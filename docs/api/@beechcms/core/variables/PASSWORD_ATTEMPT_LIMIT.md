[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / PASSWORD\_ATTEMPT\_LIMIT

# Variable: PASSWORD\_ATTEMPT\_LIMIT

> `const` **PASSWORD\_ATTEMPT\_LIMIT**: [`AttemptLimit`](../interfaces/AttemptLimit.md)

Cross-isolate bound on password checks per account, shared by sign-in and re-auth.
Ten per fifteen minutes: the default of the large identity providers, far below NIST's ceiling of 100.
