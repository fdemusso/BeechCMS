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

## Serve the API from the page's origin

In 0.13.2, the form components send the timing token in an `x-time-trap` header that the Worker's CORS rules do not allow. A browser therefore blocks the submission when the page and the API are on different origins. Serve `/api` from the same origin as the page.

With Vite, proxy it in `vite.config.ts`:

```typescript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': 'http://localhost:8789' },
  },
})
```

## Render the form

Install the package in your site:

```bash
npm install @beechcms/forms-react
```

Add `ContactForm.tsx`:

```tsx
import { BeechForm } from '@beechcms/forms-react'

export function ContactForm() {
  return (
    <BeechForm
      seed="contact"
      baseUrl={window.location.origin}
      locale="en"
      onSuccess={({ id }) => console.log('created', id)}
    />
  )
}
```

`baseUrl` is required: without it, the component does not load the Seed. `locale` defaults to Italian. The component reads `window`, so render it in the browser only.

The package ships no stylesheet. Style the `beech-*` class names yourself. For your own markup, use the `useBeechForm` hook: see the [forms-react reference](/reference/forms-react).

The form has no input for `group` or `repeater` Branches. Leave them out with `excludeFields`, declaring the array outside the component so that its identity does not change on every render.

The component saves what the visitor types to `localStorage` for 24 hours, except Branches classified above `public`. Set `disableDraft` to turn this off.

## Generate a component instead

The CLI can write a standalone component for React, Vue, Svelte or plain JavaScript. Run it in your site folder:

```bash
npx @beechcms/cli forms --framework react --seed contact --mode headless
```

`--mode` is `styled` or `headless`. The file is written to `src/components/`. It has fixed `name`, `email` and `message` inputs, so edit them to match your Seed. The React version also needs a `baseUrl` prop outside Next.js, because its default reads `process.env`. It sends the same header, so the origin rule above applies.

## Post from your own code

If the page must stay on another origin, send the token in the body instead of the header, and add the page's origin to `CORS_ORIGINS` on the Worker:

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
