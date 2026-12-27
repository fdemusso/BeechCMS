---
title: Public forms
description: How forms built with @beechcms/forms-react reach your content without a key, and how spam is filtered.
type: explanation
---

# Public forms

A contact form has to let anonymous visitors write to your database, and a browser cannot keep a secret. BeechCMS handles this by opening one operation on one Seed (`allowPublicPost`) and filtering what arrives. To build a form, follow [Add forms](/build/add-forms). Component props are in the [forms-react reference](/reference/forms-react).

## Why the form comes from the Seed

The component reads the public schema of the Seed and renders its fields. A field you add in BeechCMS appears in the form without a new release of your site. The cost is a request before the form can render; the schema is cached in the browser for the next visit.

The generator `npx beech forms` takes the other route and writes a component into your project, which you can restyle freely and must regenerate when fields change.

## Why there is no key

Submissions need no key. The publishable key is refused on them, and the secret key must never reach a browser. In its place are two checks:

- A honeypot field that people do not see and bots tend to fill.
- A time-trap token: signed by the Worker, valid for a single use, from 1.5 seconds to 1 hour after it is issued.

They stop simple bots without asking visitors to solve a puzzle. They do not stop a script written against your form. Rate limiting is a separate matter, see [Configuration](/reference/configuration).

A request made with the secret key is trusted: it skips the time trap and does not need `allowPublicPost`.

## Attachments

A submission carries at most 5 attachments and 10 MiB of body. Base64 encoding counts, so that is about 7.5 MB of files. The Worker checks each file's signature bytes against the type it declares.

## Malware check

With `VIRUSTOTAL_API_KEY` set, the Worker looks up the SHA-256 of each attachment on VirusTotal after the entry is saved. The file itself is not sent. A flagged file raises an error notification. A file that VirusTotal does not know, or a failed lookup, raises **Attachment not verified**.

Nothing is blocked or quarantined, and a new or targeted file is unknown to a hash lookup. Treat unverified attachments as untrusted.

## What stays in the browser

To survive a reload, the form saves typed values in plain text in `localStorage` for 24 hours. Fields classified `internal`, `confidential` or `restricted` are never saved. A field without a classification counts as public, so on a form that collects personal data, classify those fields or turn the draft off.

## Groups and repeaters

The SDK has no input for `group` or `repeater` fields. Exclude them with `excludeFields`.
