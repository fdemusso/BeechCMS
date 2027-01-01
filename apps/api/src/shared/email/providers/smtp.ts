// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { EmailProvider, OutboundEmail } from '@beechcms/core'

export interface SmtpProviderConfig {
  /** Base URL of the Mailpit HTTP API, e.g. http://localhost:8025 */
  baseUrl: string
}

interface MailpitAddress { Name?: string; Email: string }
interface MailpitSendPayload {
  From: MailpitAddress
  To: MailpitAddress[]
  Subject: string
  HTML?: string
  Text?: string
}

function parseAddress(raw: string): MailpitAddress {
  const address = raw.trim()
  const open = address.lastIndexOf('<')
  if (open === -1 || !address.endsWith('>')) return { Email: address }
  const name = address.slice(0, open).trim()
  const email = address.slice(open + 1, -1)
  return name && email && !email.includes('>') ? { Name: name, Email: email } : { Email: address }
}

export class SmtpEmailProvider implements EmailProvider {
  private readonly endpoint: string

  constructor(config: SmtpProviderConfig) {
    this.endpoint = `${config.baseUrl.replace(/\/$/, '')}/api/v1/send`
  }

  async send(email: OutboundEmail): Promise<void> {
    const payload: MailpitSendPayload = {
      From: parseAddress(email.from),
      To: email.to.map(parseAddress),
      Subject: email.subject,
      HTML: email.html,
    }

    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      const body = await response.text().catch(() => `HTTP ${response.status}`)
      throw new Error(`[SmtpEmailProvider] send failed — ${body}`)
    }
  }
}
