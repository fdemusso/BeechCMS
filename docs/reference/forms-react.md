---
title: Forms React SDK
description: Exports of @beechcms/forms-react, the React components and hook for public form submissions.
type: reference
---

# Forms React SDK

`@beechcms/forms-react` renders forms for a Seed and submits them to `POST /api/v1/public/:seed/add`. It needs React 18 or 19. For the concepts behind it, see [Forms](/features/forms).

<PackageManagerTabs command="@beechcms/forms-react" />

## Requirements and limits

- The Seed has `allowPublicPost`.
- The Worker has the `PUBLIC_TIME_TRAP_SECRET` secret ([Configuration](/reference/configuration)).
- Pass `baseUrl`. Without it the component loads no schema and fetches no Time-Trap token.
- For a page on another origin, list that origin in `CORS_ORIGINS` and run the Worker on 0.13.3 or later. Earlier versions refuse the `x-time-trap` header that the hook sends.
- Files are not stored. The API checks each attachment and then discards it; the file field keeps the filename.
- There is no input for `group` or `repeater` Branches. Leave them out with `excludeFields`.
- Versions up to 1.5.2 have no stylesheet, default to Italian, and load the schema without end when an `includeFields` or `excludeFields` array is written inline.

## Stylesheet

```typescript
import '@beechcms/forms-react/styles.css'
```

Styles the `beech-*` class names of the components. Override the `--beech-*` custom properties, such as `--beech-primary` and `--beech-radius`, to match your site.

## `<BeechForm />`

```typescript
BeechForm: FC<BeechFormProps>
```

Renders a `<form>` with the honeypot, the notices and one [`FormField`](#formfield) for each Branch, then the submit button. `BeechFormProps` is [`UseBeechFormOptions`](#options) plus:

| Prop | Type | Default | Description |
|---|---|---|---|
| `className` | `string` | `'beech-form'` | Class of the `<form>` |
| `children` | `ReactNode \| ((form) => ReactNode)` | | Replaces the generated fields and button |

```tsx
import { BeechForm } from '@beechcms/forms-react'
import '@beechcms/forms-react/styles.css'

export function ContactForm() {
  return (
    <BeechForm
      seed="contacts"
      baseUrl="https://cms.example.com"
      excludeFields={['seo']}
    />
  )
}
```

## `useBeechForm(options)`

```typescript
useBeechForm<TValues extends Record<string, unknown>>(
  options: UseBeechFormOptions<TValues>,
): UseBeechFormReturn<TValues>
```

```tsx
import { useBeechForm, Honeypot } from '@beechcms/forms-react'

export function NameForm() {
  const form = useBeechForm<{ name: string }>({
    seed: 'contacts',
    baseUrl: 'https://cms.example.com',
  })

  if (form.isSuccess) return <p>{form.translations.successMessage}</p>

  return (
    <form onSubmit={form.handleSubmit} noValidate>
      <Honeypot form={form} />
      <input {...form.register('name')} />
      {form.errors.name && <p>{form.errors.name}</p>}
      {form.serverError && <p>{form.serverError}</p>}
      <button type="submit" disabled={form.isSubmitting}>Send</button>
    </form>
  )
}
```

### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `seed` | `string \| FormSeedSchema` | Required | Seed slug, or a schema you write |
| `baseUrl` | `string` | `''` | Origin of the Worker |
| `apiKey` | `string` | `''` | Sent as `X-API-Key`. Leave it unset in a browser: a submission with the publishable key is refused with `403`, and the secret key must not reach a browser |
| `locale` | `'it' \| 'en'` | `'en'` | Language of the built-in texts |
| `translations` | `Partial<FormTranslations>` | | Overrides single texts |
| `initialValues` | `Partial<TValues>` | `{}` | Starting values |
| `disableDraft` | `boolean` | `false` | Turns off the [local draft](#local-drafts) |
| `excludeFromDraft` | `string[]` | | More fields to keep out of the draft |
| `draftTtlMs` | `number` | 24 hours | Lifetime of an untouched draft |
| `disableAntiBot` | `boolean` | `false` | Skips the Time-Trap on the client. The API still requires the token |
| `honeypotField` | `string` | `'fax_number'` | Name of the honeypot input |
| `includeFields` | `string[]` | | Renders only these Branches of the loaded schema |
| `excludeFields` | `string[]` | | Leaves these Branches out of the loaded schema |
| `onSuccess` | `(result: { id?: string; data: TValues }) => void` | | After a `2xx` answer |
| `onError` | `(error: { status: number; message: string; details?: unknown }) => void` | | After a refused submission. `status` is `0` for network errors |
| `clock` | `{ now(): number }` | `Date.now` | Time source, for tests |

`includeFields` and `excludeFields` are ignored when `seed` is an object.

### Return value

| Member | Type | Description |
|---|---|---|
| `seedSlug` | `string` | Slug in use |
| `schema` | `FormSeedSchema \| null` | Loaded schema |
| `isLoadingSchema`, `isSubmitting`, `isSuccess`, `isDraftRestored` | `boolean` | State |
| `values` | `TValues` | Current values |
| `errors` | `Record<string, string \| undefined>` | Field errors |
| `touched` | `Record<string, boolean \| undefined>` | Visited fields |
| `serverError` | `string \| null` | Error not tied to a rendered field |
| `timeTrapReady` | `boolean` | A token has arrived |
| `translations` | `FormTranslations` | Texts in use |
| `honeypotName`, `honeypotValue`, `setHoneypotValue` | | Honeypot state |
| `register(field)` | | `name`, `value`, `onChange`, `onBlur` and ARIA attributes for an input |
| `registerHoneypot()` | | Props for your own honeypot input |
| `setFieldValue(field, value)` | | Sets a value and clears its error |
| `setFieldTouched(field, isTouched?)`, `setFieldError(field, error?)` | | Sets field state |
| `isFieldVisible(field)` | `boolean` | Result of the field's `dependsOn` |
| `handleFileChange(field, file)` | `Promise<void>` | Checks the file signature and encodes the file |
| `handleSubmit(event?)` | `Promise<boolean>` | Validates and submits |
| `reset()` | | Clears values, errors and the draft |
| `clearDraft()` | | Deletes the stored draft |

### Submission

`handleSubmit` checks required fields, email and number formats, and the honeypot before it sends anything. Hidden fields are left out of the request.

A Time-Trap token is valid from 1.5 seconds to 1 hour after it is issued, and once. The hook fetches one on mount and another after each answer from the server. A submit before 1.5 seconds shows the `timeTrapWarning` text. A token within a minute of expiry is replaced at submit time, which shows the same warning once.

When the API answers with an `errors[]` array, each message goes to `errors[field]`. `serverError` holds the messages for fields the schema does not contain, or the problem `detail` when there is no array.

A request holds at most 5 attachments and 10 MiB, base64 included.

### Loaded schema

With a slug in `seed`, the hook reads `GET /api/v1/public/:seed/schema` and caches the result in `sessionStorage` under `beech_schema_<seed>`. A load failure is logged to the console and no fields are rendered.

| Branch | Input |
|---|---|
| `email` type, or alias `email` | Email |
| `file` | File |
| `number`, `boolean`, `date` | Number, checkbox, date |
| Any Branch with options | Select |
| `richtext`, or `text` named `message` or `description` | Textarea |
| Others | Text |

A Branch is required when it has `requiredOnCreate`. `dependsOn`, `accept` and `maxSizeMb` work with a schema you write yourself.

## Components

### `FormField`

```typescript
FormField: FC<{ branch: FormBranchSchema; form: UseBeechFormReturn; className?: string }>
```

Renders one labelled input with help text and error. Returns `null` while the field is hidden. `className` defaults to `'beech-form-field'`.

```tsx
{form.schema?.branches.map((branch) => <FormField key={branch.alias} branch={branch} form={form} />)}
```

### `HoneypotField` and `Honeypot`

The same component under two names: an off-screen input that people do not fill in.

| Prop | Type | Description |
|---|---|---|
| `form` | `UseBeechFormReturn` | Binds name, value and label to the hook |
| `name`, `value`, `onChange` | | Used without `form` |
| `label` | `string` | Label text |

```tsx
<Honeypot form={form} />
```

## Local drafts

The hook writes values as plain text to `localStorage` under `beech_form_draft_<seed>` and restores them on the next visit. Fields classified `internal`, `restricted` or `confidential`, files and names starting with `_` are not stored. Unclassified fields count as public: on forms with personal data, use `excludeFromDraft` or `disableDraft`.

| Export | Signature | Description |
|---|---|---|
| `saveFormDraft` | `(seedSlug, values, options?) => boolean` | `options`: `SaveFormDraftOptions` (`exclude`, `ttlMs`, `now`) |
| `loadFormDraft` | `<TValues>(seedSlug, options?) => Partial<TValues> \| null` | Deletes an expired draft |
| `clearFormDraft` | `(seedSlug) => boolean` | Deletes a draft |
| `purgeStaleFormDrafts` | `(options?) => void` | Deletes expired drafts of all forms on the origin |
| `getDraftStorageKey` | `(seedSlug) => string` | Storage key |
| `DEFAULT_DRAFT_TTL_MS` | `number` | 24 hours |

```typescript
import { clearFormDraft } from '@beechcms/forms-react'

clearFormDraft('contacts')
```

## Utilities

| Export | Signature | Description |
|---|---|---|
| `evaluateCondition` | `(condition, values) => boolean` | `true` when there is no rule, or every rule in the array passes |
| `evaluateSingleCondition` | `(rule: ConditionalRule, values) => boolean` | One rule |
| `fetchTimeTrapToken` | `(baseUrl, fetch?) => Promise<{ token, timestamp } \| null>` | `null` on any failure |
| `verifyClientMagicBytes` | `(bytes: Uint8Array, declaredMime) => ClientMagicBytesResult` | `{ valid, error? }` |
| `fileToAttachment` | `(file: File) => Promise<{ attachment, error? }>` | `{ filename, mimeType, data }` with base64 `data` |
| `getTranslations` | `(locale?, custom?) => FormTranslations` | Default locale `en` |
| `translationsEN`, `translationsIT` | `FormTranslations` | Built-in texts |
| `DEFAULT_HONEYPOT_NAME` | `'fax_number'` | |
| `HONEYPOT_DECOYS` | `readonly string[]` | Names the API treats as honeypots |
| `HONEYPOT_CONTAINER_STYLE` | `CSSProperties` | Off-screen style |

```typescript
import { evaluateCondition } from '@beechcms/forms-react'

evaluateCondition({ field: 'topic', op: 'eq', value: 'sales' }, { topic: 'sales' }) // true
```

## Types

| Type | Description |
|---|---|
| `BeechFormProps`, `UseBeechFormOptions`, `UseBeechFormReturn` | See above |
| `FormFieldProps`, `HoneypotFieldProps` | Component props |
| `FormSeedSchema` | `{ slug, label?, branches }` |
| `FormBranchSchema` | `alias`, `type`, `label`, `classification`, `placeholder`, `required`, `options`, `arrayValue`, `defaultValue`, `dependsOn`, `accept`, `maxSizeMb`, `helpText` |
| `FormBranchType` | `'string' \| 'text' \| 'number' \| 'boolean' \| 'select' \| 'date' \| 'file' \| 'email'` |
| `FormDataClassification` | `'public' \| 'internal' \| 'restricted' \| 'confidential'` |
| `ConditionalRule` | `{ field, op, value? }` |
| `ConditionalOperator` | `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, `not_in`, `is_empty`, `is_not_empty`, `contains` |
| `FormFileAttachment` | `{ filename, mimeType, data }` |
| `FormTranslations`, `Locale` | Texts and `'it' \| 'en'` |

```typescript
import type { FormSeedSchema } from '@beechcms/forms-react'

export const contact: FormSeedSchema = {
  slug: 'contacts',
  branches: [
    { alias: 'topic', type: 'select', options: [{ label: 'Sales', value: 'sales' }] },
    { alias: 'company', type: 'string', dependsOn: { field: 'topic', op: 'eq', value: 'sales' } },
  ],
}
```
