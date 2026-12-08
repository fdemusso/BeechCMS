// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import type { EntryTemplatePrefill } from "@beechcms/core"
import { problemCode } from "@/lib/http/api-error"
import { fetchEntryTemplatePrefill, fetchEntryTemplates } from "../api/entry-templates.api"

export const ENTRY_TEMPLATES_QUERY_KEY = (slug: string) => ["entry-templates", slug] as const

/** The seed's templates. `enabled` is the caller's content:read AND content:create on the seed. */
export function useEntryTemplates(slug: string, options: { enabled: boolean }) {
  return useQuery({
    queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug),
    queryFn: () => fetchEntryTemplates(slug),
    staleTime: 30_000,
    enabled: options.enabled && Boolean(slug),
  })
}

/** mutate(templateId): fetches the prefill for one use. Never cached: expressions resolve at the moment of use. */
export function useApplyEntryTemplate(slug: string) {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  return useMutation({
    mutationFn: (templateId: string) => fetchEntryTemplatePrefill(slug, templateId),
    onSuccess: (prefill: EntryTemplatePrefill) => {
      if (prefill.allValuesDiscarded) {
        toast.info(t("entryTemplates.apply.allValuesDiscarded"))
      } else if (prefill.issues.length > 0) {
        toast.info(t("entryTemplates.apply.valuesLeftOut", { count: prefill.issues.length }))
      }
    },
    onError: (error) => {
      if (problemCode(error) === "content-entry-template-not-found") {
        toast.error(t("entryTemplates.apply.notFound"))
        void queryClient.invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })
        return
      }
      toast.error(t("entryTemplates.apply.failed"))
    },
  })
}
