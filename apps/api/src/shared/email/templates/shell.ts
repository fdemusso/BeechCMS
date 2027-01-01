// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { EmailLocale } from '../email.types'

/**
 * Content slots that every template must provide to compose a complete email.
 * Each slot corresponds to a visual block in the email card layout.
 */
export interface EmailShellSlots {
  /**
   * H2 heading shown at the top of the card. Keep it under ~50 characters
   * to ensure good readability on mobile clients.
   */
  title: string

  /**
   * Main body text. Rendered as a paragraph.
   * Safe inline HTML is allowed (e.g., `<strong>`, `<a href="...">`),
   * but avoid block elements (`<p>`, `<div>`) that could break
   * the layout structure in rigid email clients (Outlook, Gmail).
   * Dynamic user-provided values interpolated into this string
   * MUST be escaped using `escapeHtml()`.
   */
  body: string

  /** Optional facts under the body, one per line: "When: …", "From: …". */
  details?: ReadonlyArray<{ label: string; value: string }>

  /**
   * Optional call-to-action button, rendered as a dark link-button.
   * Omit for notification-only emails that do not require user action.
   */
  cta?: { label: string; href: string }

  /**
   * Optional warning paragraph. Rendered in red (#ef4444) to attract
   * attention. Use it for security alerts
   * ("if it wasn't you, act immediately").
   */
  warning?: string

  /**
   * Small gray text at the bottom of the card.
   * Used for notes like "automated notification, do not reply".
   */
  footer: string
}

const HTML_ESCAPE_LOOKUP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const HTML_ESCAPE_REGEX = /[&<>"']/g

/**
 * Escapes special HTML characters in strings to prevent Cross-Site Scripting (XSS) / HTML injection.
 */
export function escapeHtml(str: unknown): string {
  if (!str) return ''
  return String(str).replace(HTML_ESCAPE_REGEX, (char) => HTML_ESCAPE_LOOKUP[char] || char)
}

/**
 * Builds the base HTML layout shared by all Beech CMS transactional emails.
 *
 * ─── SINGLE SOURCE OF TRUTH FOR BRANDING ─────────────────────────────────────
 * Modifying this function changes the visual appearance of ALL outgoing emails
 * simultaneously:
 *   - background and card color
 *   - border style and border-radius
 *   - typographic scale and spacing
 *   - CTA button style
 *
 * To change the text or structure of a specific email, instead modify
 * the corresponding template file (`templates/password-reset.ts`, etc.).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @param locale - Used for the `lang` attribute of the `<html>` tag.
 * @param slots  - Content blocks injected into the layout.
 * @returns A complete and self-contained HTML document ready to be sent.
 */
export function buildEmailShell(locale: EmailLocale, slots: EmailShellSlots): string {
  const detailsBlock = slots.details
    ? `<p style="margin:0 0 24px;color:#555;font-size:14px;line-height:1.7">
         ${slots.details.map(({ label, value }) => `<strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}`).join('<br>')}
       </p>`
    : ''

  const ctaBlock = slots.cta
    ? `<a href="${escapeHtml(slots.cta.href)}"
          style="display:inline-block;background:#111;color:#fff;padding:12px 24px;
                 border-radius:6px;text-decoration:none;font-size:15px;font-weight:500;
                 margin-bottom:24px">
         ${escapeHtml(slots.cta.label)}
       </a>`
    : ''

  const warningBlock = slots.warning
    ? `<p style="margin:0 0 24px;color:#ef4444;font-size:15px;line-height:1.5;font-weight:500">
         ${escapeHtml(slots.warning)}
       </p>`
    : ''

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body style="font-family:sans-serif;background:#f9f9f9;margin:0;padding:32px">
  <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:8px;
              padding:32px;border:1px solid #e5e5e5">
    <h2 style="margin:0 0 16px;font-size:20px;color:#111">${escapeHtml(slots.title)}</h2>
    <p style="margin:0 0 24px;color:#555;font-size:15px;line-height:1.5">${slots.body}</p>
    ${detailsBlock}${warningBlock}${ctaBlock}<p style="margin:0;color:#999;font-size:13px">${escapeHtml(slots.footer)}</p>
  </div>
</body>
</html>`
}
