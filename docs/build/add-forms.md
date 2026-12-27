---
title: Add a public form
description: Let visitors create entries from your site with @beechcms/forms-react or your own markup.
type: how-to
---

# Add a public form

A public form creates an entry without a key. The Worker protects it with a signed timing token and a hidden decoy field.

You need a running BeechCMS project and a React site.

## Open the Seed to submissions

1. Create a Seed (**Content type** in the Dashboard), for example `contact`, with the Branches `name`, `email` and `message`.
2. Under **Public access**, turn on **Create**.

A submission is saved as a draft, so unmoderated input does not reach the public list. To change that, set `defaultPublicStatus` on the Seed.

Anonymous submissions can write `public` and `confidential` Branches. Classify personal data as `confidential` to store it encrypted: see [Protect fields with policies](/build/field-policies).

## Allow the origin of your site

If your site and the Worker are on different origins, add the site's origin to `CORS_ORIGINS` in the Worker's `wrangler.jsonc`, separated by commas, and deploy it. In development, any `localhost` origin is allowed.

The Worker must run 0.13.3 or later: earlier versions do not accept the `x-time-trap` header that the form components send, and the browser blocks the submission.

## Render the form

Install the package in your site:

```bash
npm install @beechcms/forms-react
```

Add `ContactForm.tsx`:

```tsx
import { BeechForm } from '@beechcms/forms-react'
import '@beechcms/forms-react/styles.css'

export function ContactForm() {
  return (
    <BeechForm
      seed="contact"
      baseUrl="http://localhost:8789"
      onSuccess={({ id }) => console.log('created', id)}
    />
  )
}
```

`baseUrl` is the address of the Worker. It is required: without it, the component does not load the Seed. The built-in texts are in English. Set `locale="it"` for Italian, or replace single texts with `translations`.

`styles.css` holds the default look, and its colors and radius are `--beech-*` custom properties you can override. Leave the import out to style the `beech-*` class names yourself. The stylesheet needs a version later than 1.5.2, where the default language was also Italian. For your own markup, use the `useBeechForm` hook: see the [forms-react reference](/reference/forms-react).

The form has no input for `group` or `repeater` Branches. Leave them out with `excludeFields`.

The component saves what the visitor types to `localStorage` for 24 hours, except Branches classified above `public`. Set `disableDraft` to turn this off.

## Generate a component instead

The CLI can write a standalone component for React, Vue, Svelte or plain JavaScript. Run it in your site folder:

```bash
npx @beechcms/cli forms --framework react --seed contact --mode headless
```

`--mode` is `styled` or `headless`. The file is written to `src/components/`. It has fixed `name`, `email` and `message` inputs, so edit them to match your Seed. The React version also needs a `baseUrl` prop outside Next.js, because its default reads `process.env`. The origin rule above applies to it too.

## Post from your own code

You can also send the token in the body, as `_timeTrapToken`:

```typescript
const api = 'https://cms.example.com/api/v1/public'

// Fetch the token when the form appears: it is valid from 1.5 seconds to 1 hour, once.
export async function fetchToken(): Promise<string> {
  const response = await fetch(`${api}/timetrap/token`)
  const { token } = (await response.json()) as { token: string }
  return token
}

export async function submitContact(token: string, data: { name: string; email: string; message: string }) {
  const response = await fetch(`${api}/contact/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data, _timeTrapToken: token }),
  })
  if (!response.ok) throw new Error(`Submission failed with status ${response.status}`)
}
```

Never put an API key in browser code.

## Check the result

Submit the form, then open the Seed in the Dashboard: the entry is there as a draft. To be told about new submissions, [create an automation](/build/create-automations) on **Entry created**.

For the deployed Worker, set the token secret once:

```bash
npx wrangler secret put PUBLIC_TIME_TRAP_SECRET
```

## Fix a refused submission

| Response | Cause |
| :--- | :--- |
| `403 operation-not-allowed` | **Create** is off under **Public access** |
| `422 time-trap-violation` | Sent less than 1.5 seconds or more than 1 hour after the token was issued |
| `422 time-trap-replayed` | The token was already used; fetch a new one |
| `422 sensitive-field-write` | The data names an `internal`, `restricted` or `public: false` Branch |
| `413 too-many-attachments` | More than 5 files |

## Related

- [forms-react reference](/reference/forms-react)
- [Public API](/reference/public-api)
- [Forms](/features/forms)
