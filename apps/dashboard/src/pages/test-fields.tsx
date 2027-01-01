// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import type { Branch } from "@beechcms/core"
import { FieldEdit } from "@/components/fields"
import { AppShell, PageHeader } from "@/features/navigation"
import { sanitizeHtml } from "@/lib/sanitize-html"


/** Hardcoded schema branch definition for testing the RichText field editor. */
const RICHTEXT_BRANCH: Branch = {
  id: "br_01",
  alias: "body",
  label: "Body text",
  type: "richtext",
}

/**
 * TestFieldsPage component.
 * Playground page providing a test sandbox environment for checking field editor inputs
 * (specifically rich text) alongside real-time raw HTML outputs and compiled visual previews.
 *
 * @returns The rendered test page React element.
 */
export function TestFieldsPage() {
  const [html, setHtml] = React.useState<string>(
    "<h2>Sample title</h2><p>Write your <strong>rich</strong> content here.</p><ul><li>First point</li><li>Second point</li></ul>"
  )

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-screen-2xl p-6 space-y-8">
        <PageHeader
          title="Field Playground"
          description={<>Test page for the field <code className="font-mono bg-muted px-1 py-0.5 rounded text-xs">richtext</code></>}
        />

        {/* Editor */}
        <section className="space-y-3">
          <h2 className="font-heading text-base font-medium">Edit — <span className="text-muted-foreground font-normal">FieldEdit type="richtext"</span></h2>
          <div className="max-w-2xl">
            <FieldEdit
              branch={RICHTEXT_BRANCH}
              value={html}
              onChange={(value) => setHtml(value as string)}
            />
          </div>
        </section>

        {/* Rendered HTML preview */}
        <section className="space-y-3">
          <h2 className="font-heading text-base font-medium">Preview — <span className="text-muted-foreground font-normal">Rendered HTML with styles applied</span></h2>
          <div
            className="richtext-content rounded-control border border-input bg-background px-4 py-3 max-w-2xl"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
          />
        </section>

        {/* HTML raw output */}
        <section className="space-y-3">
          <h2 className="font-heading text-base font-medium">Raw HTML output</h2>
          <pre className="rounded-control border border-input bg-muted/30 px-4 py-3 text-xs font-mono whitespace-pre-wrap break-all max-w-2xl max-h-48 overflow-auto">
            {html}
          </pre>
        </section>
      </div>
    </AppShell>
  )
}
