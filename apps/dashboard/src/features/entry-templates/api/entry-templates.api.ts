// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { rpc } from "@/lib/rpc"
import type { EntryTemplate, EntryTemplatePrefill, EntryTemplateSummary } from "@beechcms/core"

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

/** The body the dashboard sends on create and on update: the whole template. */
export interface EntryTemplateBody {
  name: string
  values: Record<string, unknown>
}

/** The authoring shape: expressions as written, confidential values withheld (in `concealed`) without read+create. */
export async function fetchEntryTemplate(slug: string, templateId: string): Promise<EntryTemplate> {
  const response = await rpc.api.content[":slug"]["entry-templates"][":templateId"].$get({ param: { slug, templateId } })
  return (await response.json()) as EntryTemplate
}

export async function createEntryTemplate(slug: string, body: EntryTemplateBody): Promise<EntryTemplate> {
  const response = await rpc.api.content[":slug"]["entry-templates"].$post({ param: { slug }, json: body })
  return (await response.json()) as EntryTemplate
}

/** Replaces name and values; the server keeps confidential values the caller cannot read. */
export async function updateEntryTemplate(
  slug: string,
  templateId: string,
  body: EntryTemplateBody
): Promise<EntryTemplate> {
  const response = await rpc.api.content[":slug"]["entry-templates"][":templateId"].$patch({
    param: { slug, templateId },
    json: body,
  })
  return (await response.json()) as EntryTemplate
}

export async function deleteEntryTemplate(slug: string, templateId: string): Promise<void> {
  await rpc.api.content[":slug"]["entry-templates"][":templateId"].$delete({ param: { slug, templateId } })
}
