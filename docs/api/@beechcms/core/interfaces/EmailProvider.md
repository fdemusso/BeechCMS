[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / EmailProvider

# Interface: EmailProvider

Sends the emails of a project. Resend is the service built into BeechCMS. To use another one, implement this
interface in your project and pass it to `createBeechWorker` as `emailProvider`.

`emailProvider` is a function: it receives the bindings of the Worker and returns your implementation. All the emails
then go through it, those of automations included, and the Dashboard treats the email service as configured. Return
`null` when the service cannot send, for example because its key is missing. The features that need email are then
off: BeechCMS does not fall back to Resend.

The Worker calls the function each time it needs the service, so read the bindings there and leave network calls to
`send`.

`EMAIL_PROVIDER=smtp` wins over `emailProvider`, so you can still read the emails of your local project in Mailpit.

## Example

This implementation sends through [Postmark](https://postmarkapp.com/developer/api/email-api). Save it as `email.ts`,
next to `worker.ts`:

```ts
import { EmailSendError, type EmailProvider, type OutboundEmail } from '@beechcms/core'

export class PostmarkEmailProvider implements EmailProvider {
  constructor(private readonly token: string) {}

  async send(email: OutboundEmail): Promise<void> {
    const response = await fetch('https://api.postmarkapp.com/email', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Postmark-Server-Token': this.token,
      },
      body: JSON.stringify({
        From: email.from,
        To: email.to.join(','),
        Subject: email.subject,
        HtmlBody: email.html,
      }),
    })

    if (!response.ok) {
      throw new EmailSendError(`Postmark refused the email: HTTP ${response.status}`, {
        temporary: response.status === 429 || response.status === 503,
      })
    }
  }
}
```

Connect it in `worker.ts`:

```ts
import { createBeechWorker } from '@beechcms/api'
import { PostmarkEmailProvider } from './email'

export default createBeechWorker({
  seeds: [],
  emailProvider: ({ EMAIL_API_KEY }) =>
    EMAIL_API_KEY ? new PostmarkEmailProvider(EMAIL_API_KEY) : null,
})
```

Store the key of the service as a secret of the Worker:

```bash
npx wrangler secret put EMAIL_API_KEY
```

Set `EMAIL_FROM` in the `vars` of `wrangler.jsonc` to a sender your service accepts. Without it the sender is the
test address of Resend, which other services refuse.

## Methods

### send()

> **send**(`email`): `Promise`&lt;`void`&gt;

Sends one email. Resolve only once the service has accepted it. BeechCMS waits 8 seconds for an answer, then counts
the email as not sent and does not try again.

#### Parameters

##### email

[`OutboundEmail`](OutboundEmail.md)

#### Returns

`Promise`&lt;`void`&gt;

#### Throws

When the service refuses the email. With `temporary: true` BeechCMS calls `send` again.

#### Throws

For any other failure. BeechCMS does not try again. The text of the error ends up in the logs of the
                Worker, so leave keys out of it. BeechCMS removes addresses and links.
