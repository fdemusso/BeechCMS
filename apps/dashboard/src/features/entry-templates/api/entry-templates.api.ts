// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { rpc } from "@/lib/rpc"
import type { EntryTemplatePrefill, EntryTemplateSummary } from "@beechcms/core"

/** The seed's templates without values, in creation order. Needs content:read on the seed. */
export async function fetchEntryTemplates(slug: string): Promise<EntryTemplateSummary[]> {
  const response = await rpc.api.content[":slug"]["entry-templates"].$get({ param: { slug } })
  return response.json()
}

/**
 * The template's values for a new entry, resolved now: dates evaluated, confidential values decrypted, values that no
 * longer fit their field left out and listed in `issues`. Needs content:read and content:create on the seed.
 */
export async function fetchEntryTemplatePrefill(slug: string, templateId: string): Promise<EntryTemplatePrefill> {
  const response = await rpc.api.content[":slug"]["entry-templates"][":templateId"].prefill.$get({
    param: { slug, templateId },
  })
  return response.json()
}
