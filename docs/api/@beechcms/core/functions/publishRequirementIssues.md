[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / publishRequirementIssues

# Function: publishRequirementIssues()

> **publishRequirementIssues**(`seed`, `candidate`, `config`): [`ValidationDetail`](../interfaces/ValidationDetail.md)[]

The required fields that would be empty once the draft is live. The rules are those of the equivalent direct
write: `requiredOnCreate` for the first publication, `requiredOnUpdate` afterwards. A draft may never clear a
field required on create, whose column does not accept an empty value.

On an update, a default translation the live entry already lacks is not reported: the draft did not remove it.

## Parameters

### seed

`Pick`&lt;[`Seed`](../interfaces/Seed.md), `"branches"`&gt;

### candidate

[`PublishCandidate`](../interfaces/PublishCandidate.md)

### config

[`LocaleConfig`](../interfaces/LocaleConfig.md) \| `undefined`

## Returns

[`ValidationDetail`](../interfaces/ValidationDetail.md)[]

One issue per missing field, with paths such as `cover.alt` and `gallery[0].image`, at most
  [MAX\_VALIDATION\_ISSUES](../variables/MAX_VALIDATION_ISSUES.md); empty when complete.
